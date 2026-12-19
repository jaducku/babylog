import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type CallAudit, logError } from "./audit.js";
import type { User } from "./auth.js";
import { config } from "./config.js";
import { ago, describeRecord, describeSummary, won } from "./format.js";
import * as formula from "./formula.js";
import * as repo from "./repo.js";
import { brandUrl } from "./web/assets.js";

const UI_URI = "ui://baby-log/app.html";
const UI_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "ui", "index.html");

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const atSchema = z
  .string()
  .describe("기록 시각. 'HH:MM'(가장 최근의 그 시각) 또는 ISO 8601. 생략하면 지금.");
const babySchema = z.string().describe("아기 이름 또는 id. 아기가 한 명이면 생략.");
const formulaSchema = z.string().describe("분유 제품 이름 또는 id (manage_formula 에 등록한 것). 분유 수유에만 쓴다.");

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
  const [records, last, members, inventory] = await Promise.all([
    baby ? repo.listRecords(ctx, { babyId: baby.id, from: day, days: 1 }) : Promise.resolve([]),
    baby ? repo.lastRecords(ctx, baby.id) : Promise.resolve({ feeding: null, diaper: null }),
    repo.listMembers(ctx),
    formula.inventory(ctx),
  ]);
  const summary = repo.summarize(records)[0] ?? {
    date: day, feedings: 0, formula_ml: 0, formula_cost: 0, pumped_ml: 0, breast_min: 0, diapers: 0, wet: 0, dirty: 0,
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
    formula: { products: inventory.products, alerts: inventory.alerts },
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
        { src: `${config.publicUrl}${brandUrl("icon-512.png")}`, mimeType: "image/png", sizes: ["512x512"] },
        { src: `${config.publicUrl}${brandUrl("icon-192.png")}`, mimeType: "image/png", sizes: ["192x192"] },
      ],
    },
    {
      instructions:
        "아기 수유·기저귀 기록 서비스. 가족이 함께 기록을 공유한다. " +
        "처음이면 manage_family(status)로 상태를 확인하고 create 또는 join 을 안내한다. " +
        "기록 화면이 필요하면 show_baby_log 를 호출한다. 시각은 가족 시간대 기준이다. " +
        "분유는 manage_formula 에 제품을 등록해 두고(통별 유통기한·개봉·재고) 분유 수유 때 formula 로 고른다. " +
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
      description:
        "수유를 기록한다. 분유/유축은 amount_ml, 직수는 side 와 duration_min 을 주로 쓴다. " +
        "분유는 formula 로 등록된 제품을 고르고, 생략하면 마지막에 쓴 제품으로 기록한다.",
      inputSchema: z.object({
        kind: z.enum(repo.FEED_KINDS).describe("breast=직수, formula=분유, pumped=유축 모유"),
        amount_ml: z.number().int().min(0).max(1000).optional(),
        formula: formulaSchema.optional(),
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
      const product = a.kind === "formula" ? await formula.formulaFor(ctx, a.formula) : null;
      const r = await repo.addRecord(
        ctx, user, baby,
        {
          type: "feeding", feed_kind: a.kind, side: a.side, amount_ml: a.amount_ml, duration_min: a.duration_min,
          formula_product_id: product?.id ?? null,
        },
        a.at, a.memo,
      );
      let hint = "";
      if (product && r.amount_ml != null && r.formula_cost_won == null) {
        const p = (await formula.inventory(ctx)).products.find((x) => x.id === product.id);
        const missing = p ? formula.missingPricing(p) : [];
        if (missing.length) hint = `\n(분유 비용은 아직 계산되지 않았습니다. manage_formula 로 넣으면 이 기록에도 채워집니다: ${missing.join(", ")})`;
      }
      return ok(`기록했습니다: ${describeRecord(r)}${hint}`, { record: r });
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
        formula: formulaSchema.nullable().optional(),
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
      if (a.formula !== undefined) {
        patch.formula_product_id = a.formula === null ? null : (await formula.formulaFor(ctx, a.formula))!.id;
      } else if (patch.feed_kind === "formula" && !current.formula_product_id) {
        patch.formula_product_id = (await formula.formulaFor(ctx, undefined))?.id ?? null;
      }
      const r = await repo.updateRecord(ctx, a.id, patch);
      return ok(`수정했습니다: ${describeRecord(r)}`, { record: r });
    }),
  );

  // ------------------------------------------------------------ formula
  const pricedText = (n: number) => (n ? ` 비용이 없던 지난 수유 ${n}건에 비용을 계산해 넣었습니다.` : "");
  const pricing = (a: { price?: number | null; can_grams?: number | null; serving_g?: number | null; serving_ml?: number | null }) => ({
    priceWon: a.price,
    canGrams: a.can_grams,
    servingG: a.serving_g,
    servingMl: a.serving_ml,
  });
  registerAppTool(
    server,
    "manage_formula",
    {
      title: "분유 관리",
      description:
        "분유 제품과 통(재고·유통기한)을 관리하고 분유 화면을 연다. " +
        "list=제품별 새 통 개수, 사용 중인 통, 유통기한 임박 알림 보기. " +
        "add_product=제품 등록(name, 개봉 후 사용 일수 use_within_days 기본 28, count·expires_on 을 주면 통도 함께 추가). " +
        "비용: 제품에 용량 can_grams(1통 g)·조유 기준(분유 serving_g g당 물 serving_ml ml, 통 뒷면 조유표)을 넣고, " +
        "가격은 통마다 넣는다(add_cans·add_product 의 price=1통 가격 또는 total_price=묶음 총액, " +
        "이미 있는 통은 update_can 의 can_id+price; 지금 쓰는 통은 list 의 '사용 중' id). " +
        "제품의 price 는 가격 없는 통에 쓰는 기본값. 그러면 분유 수유마다 그날 쓰던 통 가격으로 비용을 계산해 기록에 남기고, " +
        "가격이 없던 지난 수유도 채운다. 사용자가 가격을 말하면 저장할 수 있으니 저장한다. " +
        "update_product / remove_product=제품 수정·목록에서 빼기(product). " +
        "add_cans=통 추가(product, count, 통마다 유통기한 expires_on; 유통기한이 다르면 나눠서 호출). " +
        "open_can=새 통 개봉(product 면 유통기한이 가장 이른 통, 또는 can_id; 쓰던 통은 다 쓴 것으로 처리). " +
        "finish_can=사용 중인 통을 다 씀(product 또는 can_id). update_can=통의 유통기한·개봉일 고치기(can_id). " +
        "remove_can=잘못 넣은 통 삭제(can_id). 날짜는 가족 시간대 기준이며 on 을 생략하면 오늘.",
      inputSchema: z.object({
        action: z.enum([
          "list", "add_product", "update_product", "remove_product",
          "add_cans", "open_can", "finish_can", "update_can", "remove_can",
        ]),
        product: z.string().optional().describe("분유 이름 또는 id"),
        name: z.string().min(1).max(60).optional().describe("제품 이름 (add_product, update_product)"),
        use_within_days: z.number().int().min(1).max(365).optional().describe("개봉 후 사용 일수"),
        memo: z.string().max(200).nullable().optional(),
        price: z
          .number()
          .int()
          .min(0)
          .max(10_000_000)
          .nullable()
          .optional()
          .describe("1통 가격(원). add_cans·add_product(통과 함께)·update_can 은 그 통의 가격, update_product 는 기본 가격"),
        total_price: z.number().int().min(0).max(100_000_000).optional().describe("여러 통을 묶음으로 산 총액(원). count 로 나눠 통마다 넣는다 (add_cans, add_product)"),
        can_grams: z.number().int().min(1).max(100_000).nullable().optional().describe("용량: 1통 분유 무게(g)"),
        serving_g: z.number().positive().max(1000).nullable().optional().describe("조유 기준: 분유 몇 g에 (예: 스푼 1개 4.3g)"),
        serving_ml: z.number().int().min(1).max(1000).nullable().optional().describe("조유 기준: 물 몇 ml (예: 30ml)"),
        count: z.number().int().min(1).max(24).optional().describe("추가할 통 개수. 기본 1"),
        expires_on: dateSchema.nullable().optional().describe("통의 유통기한 YYYY-MM-DD"),
        opened_on: dateSchema.optional().describe("개봉일 고치기 (update_can)"),
        on: dateSchema.optional().describe("개봉/다 쓴 날짜. 기본 오늘"),
        can_id: z.string().optional(),
      }),
      annotations: { destructiveHint: true },
      _meta: { ui: { resourceUri: UI_URI } },
    },
    guard(async (a) => {
      const ctx = await repo.requireFamily(user);
      let message: string | null = null;
      switch (a.action) {
        case "list":
          break;
        case "add_product": {
          if (!a.name) throw new repo.UserError("MISSING_ARG", "name(분유 이름)이 필요합니다.");
          const n = a.count ?? (a.expires_on || a.total_price != null ? 1 : 0);
          // The price of the cans bought with it also becomes the product's default price.
          const each = formula.canPrice(a.price, a.total_price, Math.max(n, 1));
          const p = await formula.addProduct(ctx, {
            name: a.name,
            useWithinDays: a.use_within_days,
            memo: a.memo ?? undefined,
            ...pricing({ ...a, price: each }),
          });
          if (n) await formula.addCans(ctx, user, p.id, n, a.expires_on ?? undefined, each);
          const facts = [n && `새 통 ${n}개`, n && a.expires_on && `유통기한 ${a.expires_on}`, each != null && `1통 ${won(each)}`].filter(Boolean).join(", ");
          message = `분유 '${p.name}'을(를) 등록했습니다${facts ? ` (${facts})` : ""}.`;
          break;
        }
        case "update_product": {
          const p = await formula.findProduct(ctx, a.product);
          const row = await formula.updateProduct(ctx, p.id, { name: a.name, useWithinDays: a.use_within_days, memo: a.memo, ...pricing(a) });
          message = `분유 '${row.name}'을(를) 수정했습니다.${pricedText(row.priced)}`;
          break;
        }
        case "remove_product": {
          const p = await formula.findProduct(ctx, a.product);
          await formula.archiveProduct(ctx, p.id);
          message = `분유 '${p.name}'을(를) 목록에서 뺐습니다. 지난 수유 기록의 제품 이름은 그대로 남습니다.`;
          break;
        }
        case "add_cans": {
          const p = await formula.findProduct(ctx, a.product);
          const n = a.count ?? 1;
          const each = formula.canPrice(a.price, a.total_price, n);
          await formula.addCans(ctx, user, p.id, n, a.expires_on ?? undefined, each);
          // The latest purchase price becomes the default for cans added without one.
          const priced = each != null ? (await formula.updateProduct(ctx, p.id, { priceWon: each })).priced : 0;
          const facts = [a.expires_on && `유통기한 ${a.expires_on}`, each != null && `1통 ${won(each)}`].filter(Boolean).join(", ");
          message = `${p.name} 새 통 ${n}개를 추가했습니다${facts ? ` (${facts})` : ""}.${pricedText(priced)}`;
          break;
        }
        case "open_can":
        case "finish_can": {
          const productId = a.can_id ? undefined : (await formula.findProduct(ctx, a.product)).id;
          const opts = { productId, canId: a.can_id, on: a.on };
          if (a.action === "open_can") await formula.openCan(ctx, opts);
          else await formula.finishCan(ctx, opts);
          message = a.action === "open_can" ? `새 통을 개봉했습니다${a.on ? ` (${a.on})` : ""}.` : "사용 중인 통을 다 쓴 것으로 표시했습니다.";
          break;
        }
        case "update_can": {
          if (!a.can_id) throw new repo.UserError("MISSING_ARG", "can_id 가 필요합니다.");
          const { priced } = await formula.updateCan(ctx, a.can_id, { expiresOn: a.expires_on, openedOn: a.opened_on, priceWon: a.price });
          message = `통 정보를 수정했습니다.${pricedText(priced)}`;
          break;
        }
        case "remove_can": {
          if (!a.can_id) throw new repo.UserError("MISSING_ARG", "can_id 가 필요합니다.");
          await formula.removeCan(ctx, a.can_id);
          message = "통을 삭제했습니다.";
          break;
        }
      }
      const inv = await formula.inventory(ctx);
      const text = formula.describeInventory(inv);
      return ok(message ? `${message}\n\n${text}` : text, { view: "formula", message, ...inv });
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
