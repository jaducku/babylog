import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type CallAudit, logError } from "./audit.js";
import type { User } from "./auth.js";
import { config } from "./config.js";
import { ago, describeRecord, describeSummary } from "./format.js";
import * as repo from "./repo.js";

const UI_URI = "ui://baby-log/app.html";
const UI_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "ui", "index.html");

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const atSchema = z
  .string()
  .describe("기록 시각. 'HH:MM'(가장 최근의 그 시각) 또는 ISO 8601. 생략하면 지금.");
const babySchema = z.string().describe("아기 이름 또는 id. 아기가 한 명이면 생략.");

function ok(text: string, structuredContent?: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text }], ...(structuredContent ? { structuredContent } : {}) };
}


async function dashboard(user: User, babyRef?: string, date?: string) {
  const ctx = await repo.getFamilyContext(user);
  const now = new Date();
  if (!ctx) {
    return { now: now.toISOString(), me: { name: user.name ?? user.email }, family: null } as const;
  }
  const today = await repo.today(ctx.timezone);
  const day = date ?? today;
  const baby = ctx.babies.length ? repo.resolveBaby(ctx, babyRef ?? ctx.babies[0]!.id) : null;
  const [records, last, members] = await Promise.all([
    baby ? repo.listRecords(ctx, { babyId: baby.id, from: day, days: 1 }) : Promise.resolve([]),
    baby ? repo.lastRecords(ctx, baby.id) : Promise.resolve({ feeding: null, diaper: null }),
    repo.listMembers(ctx),
  ]);
  const summary = repo.summarize(records)[0] ?? {
    date: day, feedings: 0, formula_ml: 0, pumped_ml: 0, breast_min: 0, diapers: 0, wet: 0, dirty: 0,
  };
  return {
    now: now.toISOString(),
    me: { name: user.name ?? user.email },
    family: { name: ctx.familyName, timezone: ctx.timezone, role: ctx.role, members },
    babies: ctx.babies,
    baby,
    today,
    date: day,
    last,
    summary: { ...summary, date: day },
    records,
  };
}

export function createMcpServer(user: User, audit: CallAudit | null = null): McpServer {
  /** Run a handler, turning domain errors into tool errors the model can read, and audit the outcome. */
  function guard<A>(fn: (args: A) => Promise<CallToolResult>) {
    return async (args: A): Promise<CallToolResult> => {
      try {
        const result = await fn(args);
        audit?.record("ok");
        return result;
      } catch (err) {
        if (err instanceof repo.UserError) {
          audit?.record("user_error", err.code);
          return { isError: true, content: [{ type: "text", text: err.message }] };
        }
        audit?.record("server_error", "INTERNAL");
        logError(`tool ${audit?.tool ?? "?"}`, err);
        return { isError: true, content: [{ type: "text", text: "서버 오류가 발생했습니다. 잠시 후 다시 시도하세요." }] };
      }
    };
  }

  const server = new McpServer(
    {
      name: "baby-log",
      title: "베이비로그",
      version: "0.1.0",
      websiteUrl: config.publicUrl,
      icons: [
        { src: `${config.publicUrl}/static/brand/icon-512.png`, mimeType: "image/png", sizes: ["512x512"] },
        { src: `${config.publicUrl}/static/brand/icon-192.png`, mimeType: "image/png", sizes: ["192x192"] },
      ],
    },
    {
      instructions:
        "아기 수유·기저귀 기록 서비스. 가족이 함께 기록을 공유한다. " +
        "처음이면 manage_family(status)로 상태를 확인하고 create 또는 join 을 안내한다. " +
        "기록 화면이 필요하면 show_baby_log 를 호출한다. 시각은 가족 시간대 기준이다. " +
        `긴 기간 그래프·표나 CSV 내려받기는 웹 리포트(${config.publicUrl}/app, 같은 계정으로 로그인)를 안내한다.`,
    },
  );

  // ------------------------------------------------------------ UI
  registerAppResource(server, "아기 기록", UI_URI, { mimeType: RESOURCE_MIME_TYPE }, async () => ({
    contents: [{ uri: UI_URI, mimeType: RESOURCE_MIME_TYPE, text: await readFile(UI_FILE, "utf8") }],
  }));

  registerAppTool(
    server,
    "show_baby_log",
    {
      title: "아기 기록 화면",
      description:
        "수유·기저귀 기록 화면을 연다. 마지막 수유/기저귀 경과 시간, 하루 요약, 타임라인, 빠른 기록 버튼을 보여준다. " +
        "가족이 없으면 시작/참여 화면이 나온다.",
      inputSchema: z.object({ baby: babySchema.optional(), date: dateSchema.optional().describe("볼 날짜. 기본 오늘") }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: UI_URI } },
    },
    guard(async ({ baby, date }) => {
      const data = await dashboard(user, baby, date);
      if (!data.family) return ok("아직 가족이 없습니다. 화면에서 새로 시작하거나 초대 코드로 참여하세요.", data);
      const lines = [
        `${data.family.name} · ${data.baby?.name ?? "아기 없음"} · ${data.date}`,
        data.last.feeding ? `마지막 수유: ${ago(data.last.feeding.at)} (${describeRecord(data.last.feeding)})` : "수유 기록 없음",
        data.last.diaper ? `마지막 기저귀: ${ago(data.last.diaper.at)} (${describeRecord(data.last.diaper)})` : "기저귀 기록 없음",
        describeSummary(data.summary),
      ];
      return ok(lines.join("\n"), data);
    }),
  );

  registerAppTool(
    server,
    "get_dashboard",
    {
      title: "화면 데이터",
      description: "기록 화면이 쓰는 데이터 조회 (앱 전용).",
      inputSchema: z.object({ baby: z.string().optional(), date: dateSchema.optional() }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: UI_URI, visibility: ["app"] } },
    },
    guard(async ({ baby, date }) => ok("ok", await dashboard(user, baby, date))),
  );

  // ------------------------------------------------------------ records
  server.registerTool(
    "log_feeding",
    {
      title: "수유 기록",
      description: "수유를 기록한다. 분유/유축은 amount_ml, 직수는 side 와 duration_min 을 주로 쓴다.",
      inputSchema: z.object({
        kind: z.enum(repo.FEED_KINDS).describe("breast=직수, formula=분유, pumped=유축 모유"),
        amount_ml: z.number().int().min(0).max(1000).optional(),
        duration_min: z.number().int().min(0).max(300).optional(),
        side: z.enum(repo.SIDES).optional().describe("직수일 때 왼쪽/오른쪽/양쪽"),
        at: atSchema.optional(),
        baby: babySchema.optional(),
        memo: z.string().max(500).optional(),
      }),
    },
    guard(async (a) => {
      const ctx = await repo.requireFamily(user);
      const baby = repo.resolveBaby(ctx, a.baby);
      const r = await repo.addRecord(
        ctx, user, baby,
        { type: "feeding", feed_kind: a.kind, side: a.side, amount_ml: a.amount_ml, duration_min: a.duration_min },
        a.at, a.memo,
      );
      return ok(`기록했습니다: ${describeRecord(r)}`, { record: r });
    }),
  );

  server.registerTool(
    "log_diaper",
    {
      title: "기저귀 기록",
      description: "기저귀 교체를 기록한다. 대변이면 색과 상태를 함께 남길 수 있다.",
      inputSchema: z.object({
        kind: z.enum(repo.DIAPER_KINDS).describe("wet=소변, dirty=대변, both=둘 다"),
        stool_color: z.enum(repo.STOOL_COLORS).optional(),
        stool_texture: z.enum(repo.STOOL_TEXTURES).optional().describe("watery=물변, loose=묽음, soft=보통, formed=된변, hard=딱딱함"),
        at: atSchema.optional(),
        baby: babySchema.optional(),
        memo: z.string().max(500).optional(),
      }),
    },
    guard(async (a) => {
      const ctx = await repo.requireFamily(user);
      const baby = repo.resolveBaby(ctx, a.baby);
      const r = await repo.addRecord(
        ctx, user, baby,
        { type: "diaper", diaper_kind: a.kind, stool_color: a.stool_color, stool_texture: a.stool_texture },
        a.at, a.memo,
      );
      return ok(`기록했습니다: ${describeRecord(r)}`, { record: r });
    }),
  );

  registerAppTool(
    server,
    "get_records",
    {
      title: "기록 조회",
      description:
        "수유·기저귀 기록을 기간으로 조회하고 화면으로 보여준다. 오늘 수유량, 최근 며칠 수유 추이, 기저귀 소변/대변 횟수 같은 질문에 쓴다. " +
        "type=feeding 이면 수유 화면(양·횟수·직수 시간, 기간이면 일별 차트), type=diaper 면 기저귀 화면(소변·대변 구분, 기간이면 일별 차트), " +
        "없으면 둘 다. 날짜별 요약과 마지막 수유/기저귀 시각도 함께 준다.",
      inputSchema: z.object({
        date: dateSchema.optional().describe("시작 날짜. 없으면 오늘로 끝나는 days일 (예: days=7 은 최근 7일)"),
        days: z.number().int().min(1).max(31).default(1).describe("date 부터 며칠"),
        type: z.enum(["feeding", "diaper"]).optional().describe("feeding=수유만, diaper=기저귀만, 없으면 둘 다"),
        baby: babySchema.optional(),
      }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: UI_URI } },
    },
    guard(async (a) => {
      const ctx = await repo.requireFamily(user);
      const baby = a.baby || ctx.babies.length === 1 ? repo.resolveBaby(ctx, a.baby) : undefined;
      const today = await repo.today(ctx.timezone);
      const from = a.date ?? repo.shiftDate(today, 1 - a.days);
      const records = await repo.listRecords(ctx, { babyId: baby?.id, from, days: a.days, type: a.type });
      const summary = repo.summarize(records);
      const last = baby ? await repo.lastRecords(ctx, baby.id) : null;
      const to = repo.shiftDate(from, a.days - 1);
      const lines = [
        `기간: ${a.days === 1 ? from : `${from} ~ ${to}`} (${ctx.timezone})${baby ? ` · ${baby.name}` : ""}`,
        ...(last?.feeding ? [`마지막 수유: ${ago(last.feeding.at)}`] : []),
        ...(last?.diaper ? [`마지막 기저귀: ${ago(last.diaper.at)}`] : []),
        "",
        ...(summary.length ? summary.map(describeSummary) : ["기록 없음"]),
        ...(records.length ? ["", ...records.map(describeRecord)] : []),
      ];
      return ok(lines.join("\n"), {
        view: "records",
        type: a.type ?? null,
        from,
        days: a.days,
        today,
        timezone: ctx.timezone,
        baby: baby ? { id: baby.id, name: baby.name } : null,
        babies: ctx.babies.map((b) => ({ id: b.id, name: b.name })),
        summary,
        records,
        last,
      });
    }),
  );

  server.registerTool(
    "edit_record",
    {
      title: "기록 수정/삭제",
      description: "기록 하나를 고치거나 지운다. id 는 get_records 결과에 있다. delete=true 면 삭제. null 을 주면 그 항목을 비운다.",
      inputSchema: z.object({
        id: z.string(),
        delete: z.boolean().optional(),
        at: atSchema.optional(),
        baby: z.string().optional(),
        kind: z.string().optional().describe("수유면 breast/formula/pumped, 기저귀면 wet/dirty/both"),
        amount_ml: z.number().int().min(0).max(1000).nullable().optional(),
        duration_min: z.number().int().min(0).max(300).nullable().optional(),
        side: z.enum(repo.SIDES).nullable().optional(),
        stool_color: z.enum(repo.STOOL_COLORS).nullable().optional(),
        stool_texture: z.enum(repo.STOOL_TEXTURES).nullable().optional(),
        memo: z.string().max(500).nullable().optional(),
      }),
      annotations: { destructiveHint: true },
    },
    guard(async (a) => {
      const ctx = await repo.requireFamily(user);
      if (a.delete) {
        const r = await repo.deleteRecord(ctx, a.id);
        return ok(`삭제했습니다: ${describeRecord(r)}`, { deleted: r });
      }
      const current = await repo.getRecord(ctx, a.id);
      const patch: repo.RecordPatch = {
        at: a.at, baby: a.baby, amount_ml: a.amount_ml, duration_min: a.duration_min, side: a.side,
        stool_color: a.stool_color, stool_texture: a.stool_texture, memo: a.memo,
      };
      if (a.kind !== undefined) {
        const allowed: readonly string[] = current.type === "feeding" ? repo.FEED_KINDS : repo.DIAPER_KINDS;
        if (!allowed.includes(a.kind)) throw new repo.UserError("BAD_KIND", `kind 는 ${allowed.join("/")} 중 하나여야 합니다.`);
        if (current.type === "feeding") patch.feed_kind = a.kind as repo.FeedingInput["feed_kind"];
        else patch.diaper_kind = a.kind as repo.DiaperInput["diaper_kind"];
      }
      const r = await repo.updateRecord(ctx, a.id, patch);
      return ok(`수정했습니다: ${describeRecord(r)}`, { record: r });
    }),
  );

  // ------------------------------------------------------------ family
  server.registerTool(
    "manage_family",
    {
      title: "가족·아기 관리",
      description:
        "status=현재 가족·아기·구성원 보기, create=가족을 새로 만들고 첫 아기 등록(baby_name 필수), " +
        "add_baby=아기 추가, update_baby=아기 이름/생일 수정(baby 지정), invite=가족 초대 코드 발급(7일, 1회용), " +
        "join=초대 코드로 참여(code), leave=가족에서 나가기.",
      inputSchema: z.object({
        action: z.enum(["status", "create", "add_baby", "update_baby", "invite", "join", "leave"]),
        baby_name: z.string().min(1).max(50).optional(),
        birth_date: dateSchema.optional(),
        baby: z.string().optional(),
        family_name: z.string().max(50).optional(),
        timezone: z.string().optional().describe("IANA 시간대. 기본 Asia/Seoul"),
        code: z.string().optional(),
      }),
      annotations: { destructiveHint: true },
    },
    guard(async (a) => {
      switch (a.action) {
        case "status": {
          const ctx = await repo.getFamilyContext(user);
          if (!ctx) return ok("아직 가족이 없습니다. create 로 시작하거나 초대 코드로 join 하세요.", { family: null });
          const members = await repo.listMembers(ctx);
          return ok(
            [
              `가족: ${ctx.familyName} (${ctx.timezone}) · 내 역할: ${ctx.role}`,
              `아기: ${ctx.babies.map((b) => `${b.name}${b.birth_date ? ` (${b.birth_date})` : ""}`).join(", ") || "없음"}`,
              `구성원: ${members.map((m) => m.name ?? m.email).join(", ")}`,
            ].join("\n"),
            { family: { name: ctx.familyName, timezone: ctx.timezone, role: ctx.role }, babies: ctx.babies, members },
          );
        }
        case "create": {
          if (!a.baby_name) throw new repo.UserError("MISSING_ARG", "baby_name 이 필요합니다.");
          const ctx = await repo.createFamily(user, {
            familyName: a.family_name, babyName: a.baby_name, birthDate: a.birth_date, timezone: a.timezone,
          });
          return ok(`'${ctx.familyName}' 가족을 만들고 ${ctx.babies[0]!.name}을(를) 등록했습니다.`, { babies: ctx.babies });
        }
        case "add_baby": {
          if (!a.baby_name) throw new repo.UserError("MISSING_ARG", "baby_name 이 필요합니다.");
          const ctx = await repo.requireFamily(user);
          const baby = await repo.addBaby(ctx, a.baby_name, a.birth_date);
          return ok(`${baby.name}을(를) 등록했습니다.`, { baby });
        }
        case "update_baby": {
          const ctx = await repo.requireFamily(user);
          const baby = await repo.updateBaby(ctx, repo.resolveBaby(ctx, a.baby), { name: a.baby_name, birthDate: a.birth_date });
          return ok(`수정했습니다: ${baby.name}${baby.birth_date ? ` (${baby.birth_date})` : ""}`, { baby });
        }
        case "invite": {
          const ctx = await repo.requireFamily(user);
          const invite = await repo.createInvite(ctx, user);
          return ok(
            `초대 코드: ${invite.code} (${invite.expires_at}까지, 1회용). 상대방이 베이비로그 커넥터에서 이 코드로 참여하면 됩니다.`,
            invite,
          );
        }
        case "join": {
          if (!a.code) throw new repo.UserError("MISSING_ARG", "code 가 필요합니다.");
          const ctx = await repo.joinFamily(user, a.code);
          return ok(`'${ctx.familyName}' 가족에 참여했습니다. 아기: ${ctx.babies.map((b) => b.name).join(", ")}`, {
            babies: ctx.babies,
          });
        }
        case "leave": {
          const ctx = await repo.requireFamily(user);
          const { familyDeleted } = await repo.leaveFamily(user, ctx);
          return ok(familyDeleted ? "가족에서 나왔고, 남은 구성원이 없어 가족 기록을 삭제했습니다." : "가족에서 나왔습니다.");
        }
      }
    }),
  );

  return server;
}
