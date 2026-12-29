import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { CallAudit } from "@babylog/core/audit";
import { guarded, ok } from "@babylog/mcp-kit";
import type { User } from "@babylog/core/auth";
import { config } from "./config.js";
import { ago, babyAge, describeRecord, describeSummary, measureDelta, measureText, SEX } from "@babylog/core/format";
import * as catalog from "@babylog/core/catalog";
import * as formula from "@babylog/core/formula";
import { dayNutrition, describeNutrition, SUPPLEMENT_NUTRIENTS } from "@babylog/core/nutrition";
import * as repo from "@babylog/core/repo";
import * as supplements from "@babylog/core/supplements";
import * as vaccines from "@babylog/core/vaccines";
import { brandUrl } from "@babylog/web-kit/assets";

const UI_URI = "ui://baby-log/app.html";
const UI_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "ui", "index.html");

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const atSchema = z
  .string()
  .describe("기록 시각. 'HH:MM'(가장 최근의 그 시각) 또는 ISO 8601. 생략하면 지금.");
const babySchema = z.string().describe("아기 이름 또는 id. 아기가 한 명이면 생략.");
/** An argument per kind of measurement, with the range the database accepts. */
const measureSchema = (type: repo.MeasureType, example: number) => {
  const { unit, min, max } = repo.MEASURES[type];
  return z.number().min(min).max(max).describe(`${repo.TYPE_NAME[type]}(${unit}). 예: ${example}`);
};
const measureArgs = {
  weight_kg: measureSchema("weight", 6.24).optional(),
  temperature_c: measureSchema("temperature", 36.8).optional(),
  height_cm: measureSchema("height", 62.5).optional(),
  head_cm: measureSchema("head", 41.2).optional(),
};
type MeasureArgs = { [K in keyof typeof measureArgs]?: number };
/** The measurements given in a tool call, as stored. */
const measuresIn = (a: MeasureArgs) =>
  repo.MEASURE_TYPES.flatMap((type) => {
    const value = a[repo.MEASURES[type].arg];
    return value === undefined ? [] : [{ type, value: repo.toStored(type, value) }];
  });
const formulaSchema = z.string().describe("분유 제품 이름 또는 id (manage_formula 에 등록한 것). 분유 수유에만 쓴다.");
const doseSchema = z.number().positive().max(1000).describe("영양제를 먹인 양, 제품 단위로 (2방울이면 2)");

/** Everything the MCP App's pages show for a baby and a chosen day (the month around it for the calendar). */
async function dashboard(user: User, babyRef?: string, date?: string) {
  const ctx = await repo.getFamilyContext(user);
  const now = new Date();
  if (!ctx) {
    return { now: now.toISOString(), me: { name: user.name ?? user.email }, family: null } as const;
  }
  const today = await repo.today(ctx.timezone);
  const day = date ?? today;
  const baby = ctx.babies.length ? repo.resolveBaby(ctx, babyRef ?? ctx.babies[0]!.id) : null;
  // The calendar's month, with the days of its first and last week.
  const monthStart = repo.shiftDate(`${day.slice(0, 7)}-01`, -6);
  const weekStart = repo.shiftDate(today, -6);
  const [month, week, last, members, inventory, shots, foods, measured, supplementList, supplementFoods] = await Promise.all([
    baby ? repo.listRecords(ctx, { babyId: baby.id, from: monthStart, days: 43, limit: 3000 }) : Promise.resolve([]),
    baby ? repo.listRecords(ctx, { babyId: baby.id, from: weekStart, days: 7 }) : Promise.resolve([]),
    baby ? repo.lastRecords(ctx, baby.id) : Promise.resolve(null),
    repo.listMembers(ctx),
    formula.inventory(ctx),
    baby ? vaccines.listVaccinations(ctx, baby.id) : Promise.resolve([]),
    formula.foods(ctx),
    baby ? repo.listMeasurements(ctx, baby.id) : Promise.resolve([]),
    supplements.listSupplements(ctx),
    supplements.supplementFoods(ctx),
  ]);
  const plan = baby?.birth_date ? vaccines.vaccinePlan(baby.birth_date, today, shots) : null;
  const days = repo.summarize(month);
  const records = month.filter((r) => r.local_date === day);
  const summary = days.find((s) => s.date === day) ?? repo.emptySummary(day);
  const facts = { foods, supplements: supplementFoods, weights: measured, birthDate: baby?.birth_date ?? null };
  // Beside an unfinished today: what the full days before it came to.
  const past = [1, 2, 3, 4, 5, 6].flatMap((i) => dayNutrition(repo.shiftDate(today, -i), { records: week, ...facts })?.kcal ?? []);
  return {
    now: now.toISOString(),
    me: { name: user.name ?? user.email },
    family: { name: ctx.familyName, timezone: ctx.timezone, role: ctx.role, members },
    babies: ctx.babies,
    baby,
    today,
    date: day,
    last,
    today_summary: repo.summarize(week).find((s) => s.date === today) ?? repo.emptySummary(today),
    usual: { feeding: repo.usualGap(week, "feeding"), diaper: repo.usualGap(week, "diaper") },
    days,
    summary,
    records,
    nutrition: dayNutrition(day, { records, ...facts }),
    average_kcal: day === today && past.length ? Math.round(past.reduce((a, b) => a + b, 0) / past.length) : null,
    measures: repo.measurements(measured, 100),
    formula: { products: inventory.products, alerts: inventory.alerts },
    supplements: supplementList.map(({ id, name, unit, serving }) => ({ id, name, unit, serving })),
    // shots to see to now: past their window or in it
    vaccines: plan ? plan.items.filter((i) => i.status === "overdue" || i.status === "due") : [],
    vaccine_counts: plan?.counts ?? null,
    web_url: config.webUrl ?? null,
  };
}

/** " · 생후 49일째 · 1개월 18일" when the birth date is known, else nothing. */
function ageNote(baby: { birth_date: string | null } | null | undefined, today: string): string {
  const age = baby?.birth_date ? babyAge(baby.birth_date, today) : null;
  return age ? ` · ${age}` : "";
}

/** " · 여아 · 출생 3.2kg, 50cm": the rest of a baby's basic facts, as far as they are known. */
function birthNote(baby: repo.Baby): string {
  const size = [
    ...(baby.birth_weight_g != null ? [measureText("weight", baby.birth_weight_g)] : []),
    ...(baby.birth_height_mm != null ? [measureText("height", baby.birth_height_mm)] : []),
  ];
  return `${baby.sex ? ` · ${SEX[baby.sex]}` : ""}${size.length ? ` · 출생 ${size.join(", ")}` : ""}`;
}

/** " (지난번 6.1kg보다 +140g, 5일 만)" after a measurement, or nothing when it is the first of its type. */
function measureChange(r: repo.RecordRow, prev: repo.RecordRow | null): string {
  if (!prev || !repo.isMeasure(r.type)) return "";
  const { column } = repo.MEASURES[r.type];
  const [now, before] = [r[column], prev[column]];
  if (now == null || before == null) return "";
  const days = Math.round((Date.parse(r.local_date) - Date.parse(prev.local_date)) / 86_400_000);
  const when = days === 0 ? "같은 날" : `${days}일 만`;
  return ` (지난번 ${measureText(r.type, before)}보다 ${measureDelta(r.type, now - before)}, ${when})`;
}

/** "최근 몸무게: …", a line for each type that was ever measured. */
const latestMeasures = (last: repo.LastRecords | null): string[] =>
  repo.MEASURE_TYPES.flatMap((t) => (last?.[t] ? [`최근 ${repo.TYPE_NAME[t]}: ${describeRecord(last[t])}`] : []));

export function createMcpServer(user: User, audit: CallAudit | null = null): McpServer {
  const guard = guarded(audit);

  const server = new McpServer(
    {
      name: "baby-log",
      title: "베이비로그",
      version: "0.1.0",
      websiteUrl: config.webUrl ?? config.publicUrl,
      icons: [
        { src: `${config.publicUrl}${brandUrl("icon-512.png")}`, mimeType: "image/png", sizes: ["512x512"] },
        { src: `${config.publicUrl}${brandUrl("icon-192.png")}`, mimeType: "image/png", sizes: ["192x192"] },
      ],
    },
    {
      instructions:
        "아기 수유·기저귀·측정(몸무게·체온·키·머리둘레)·영양제 기록 서비스. 가족이 함께 기록을 공유한다. " +
        "처음이면 manage_family(status)로 상태를 확인하고 create 또는 join 을 안내한다. " +
        "기록 화면이 필요하면 show_baby_log 를 호출한다. 시각은 가족 시간대 기준이다. " +
        "분유는 manage_formula 에 제품을 등록해 두고(통별 유통기한·개봉·재고) 분유 수유 때 formula 로 고른다. " +
        "등록할 때는 먼저 manage_formula(catalog)로 국내 판매 분유 목록에서 찾아 그 code 로 등록한다. " +
        "예방접종은 manage_vaccines 로 국가예방접종 일정을 보고 맞은 접종을 기록한다. " +
        "비타민D·유산균 같은 영양제는 manage_supplements 에 라벨의 성분으로 등록해 두고 먹일 때마다 log 로 기록한다." +
        (config.webUrl ? ` 긴 기간 그래프·표나 CSV 내려받기는 웹 리포트(${config.webUrl}/app, 같은 계정으로 로그인)를 안내한다.` : ""),
    },
  );

  // ------------------------------------------------------------ UI
  registerAppResource(server, "아기 기록", UI_URI, { mimeType: RESOURCE_MIME_TYPE }, async () => ({
    contents: [{ uri: UI_URI, mimeType: RESOURCE_MIME_TYPE, text: await readFile(UI_FILE, "utf8"), _meta: { ui: { availableDisplayModes: ["inline", "fullscreen"] } } }],
  }));

  registerAppTool(
    server,
    "show_baby_log",
    {
      title: "아기 기록 화면",
      description:
        "베이비로그 화면을 연다. 오늘(마지막 수유/기저귀 경과 시간, 빠른 기록, 오늘 기록), 기록(달력과 날짜별 기록), 아기(기본정보, 몸무게·체온·키·머리둘레, 예방접종), 더보기(분유, 가족) 네 탭이다. date 를 주면 기록 탭에서 그날을 연다. " +
        "가족이 없으면 시작/참여 화면이 나온다.",
      inputSchema: z.object({ baby: babySchema.optional(), date: dateSchema.optional().describe("볼 날짜. 생략하면 오늘 탭") }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: UI_URI } },
    },
    guard(async ({ baby, date }) => {
      const data = await dashboard(user, baby, date);
      if (!data.family) return ok("아직 가족이 없습니다. 화면에서 새로 시작하거나 초대 코드로 참여하세요.", data);
      const lines = [
        `${data.family.name} · ${data.baby?.name ?? "아기 없음"}${ageNote(data.baby, data.today)} · ${data.date}`,
        data.last?.feeding ? `마지막 수유: ${ago(data.last.feeding.at)} (${describeRecord(data.last.feeding)})` : "수유 기록 없음",
        data.last?.diaper ? `마지막 기저귀: ${ago(data.last.diaper.at)} (${describeRecord(data.last.diaper)})` : "기저귀 기록 없음",
        ...latestMeasures(data.last),
        ...(data.vaccines.length
          ? [`챙길 예방접종: ${data.vaccines.map((v) => `${v.name} ${v.dose}차${v.status === "overdue" ? "(시기 지남)" : ""}`).join(", ")} (manage_vaccines)`]
          : []),
        describeSummary(data.summary),
        ...(data.supplements.length ? [`등록된 영양제: ${data.supplements.map((s) => s.name).join(", ")}`] : []),
        ...(data.nutrition ? [describeNutrition(data.nutrition)] : []),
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

  const whenArgs = { at: atSchema.optional(), baby: babySchema.optional(), memo: z.string().max(500).optional() };
  const logMeasurement = async (a: MeasureArgs & { at?: string; baby?: string; memo?: string }) => {
    const values = measuresIn(a);
    if (values.length === 0) {
      throw new repo.UserError("MISSING_ARG", `잰 값이 필요합니다: ${repo.MEASURE_TYPES.map((t) => repo.MEASURES[t].arg).join(", ")} 중 하나 이상.`);
    }
    const ctx = await repo.requireFamily(user);
    const baby = repo.resolveBaby(ctx, a.baby);
    const saved: { record: repo.RecordRow; previous: repo.RecordRow | null }[] = [];
    for (const v of values) {
      const record = await repo.addRecord(ctx, user, baby, v, a.at, a.memo);
      saved.push({ record, previous: await repo.previousMeasurement(ctx, record) });
    }
    return ok(saved.map((x) => `기록했습니다: ${describeRecord(x.record)}${measureChange(x.record, x.previous)}`).join("\n"), {
      ...saved[0]!,
      records: saved.map((x) => x.record),
    });
  };
  server.registerTool(
    "log_measurement",
    {
      title: "측정 기록",
      description:
        "아기를 잰 값을 기록한다: 몸무게(weight_kg), 체온(temperature_c), 키(height_cm), 머리둘레(head_cm). 함께 잰 것은 한 번에 넣는다. " +
        "지난번 값과의 차이를 알려준다. 태어났을 때의 몸무게·키는 여기가 아니라 manage_family update_baby 에 넣는다.",
      inputSchema: z.object({ ...measureArgs, ...whenArgs }),
    },
    guard(logMeasurement),
  );
  // The name this had when it took weights only. Programs that remember the old tool list, and screens
  // opened before the change, still call it; it is kept from the model.
  registerAppTool(
    server,
    "log_weight",
    {
      title: "몸무게 기록",
      description: "log_measurement 의 예전 이름.",
      inputSchema: z.object({ weight_kg: measureSchema("weight", 6.24), ...whenArgs }),
      _meta: { ui: { resourceUri: UI_URI, visibility: ["app"] } },
    },
    guard(logMeasurement),
  );

  registerAppTool(
    server,
    "get_records",
    {
      title: "기록 조회",
      description:
        "수유·기저귀·측정·영양제 기록을 기간으로 조회하고 화면으로 보여준다. 기록은 이른 시각부터 나온다. 오늘 수유량, 최근 며칠 수유 추이, 기저귀 소변/대변 횟수, 몸무게·체온 변화, 영양제를 먹였는지, 분유와 영양제로 먹은 열량과 영양소 균형 같은 질문에 쓴다. " +
        "type=feeding 이면 수유 화면(양·횟수·직수 시간, 기간이면 일별 차트), type=diaper 면 기저귀 화면(소변·대변 구분, 기간이면 일별 차트), " +
        "type=weight·temperature·height·head 면 그 측정의 화면(변화와 그래프), type=supplement 면 영양제 화면(제품별 먹인 날), 없으면 전부. 날짜별 요약과 마지막 수유/기저귀 시각도 함께 준다. 영양은 등록한 분유와 영양제의 제품 표시값으로 계산하며 모유는 빠진다(의학적 판단이 아님).",
      inputSchema: z.object({
        date: dateSchema.optional().describe("시작 날짜. 없으면 오늘로 끝나는 days일 (예: days=7 은 최근 7일)"),
        days: z.number().int().min(1).max(31).default(1).describe("date 부터 며칠"),
        type: z.enum(repo.RECORD_TYPES).optional().describe("feeding=수유, diaper=기저귀, weight=몸무게, temperature=체온, height=키, head=머리둘레, supplement=영양제만. 없으면 전부"),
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
      // Nutrition adds feedings and supplements up, so a feeding or supplement report reads both.
      const withNutrition = !a.type || a.type === "feeding" || a.type === "supplement";
      const all = await repo.listRecords(ctx, { babyId: baby?.id, from, days: a.days, type: withNutrition ? undefined : a.type, limit: 3000 });
      const records = a.type ? all.filter((r) => r.type === a.type) : all;
      const summary = repo.summarize(records);
      const last = baby ? await repo.lastRecords(ctx, baby.id) : null;
      const [foods, given, weights] =
        baby && withNutrition
          ? await Promise.all([formula.foods(ctx), supplements.supplementFoods(ctx), repo.listMeasurements(ctx, baby.id)])
          : [{}, {}, []];
      const nutrition = summary.flatMap((s) => dayNutrition(s.date, { records: all, foods, supplements: given, weights, birthDate: baby?.birth_date ?? null }) ?? []);
      const to = repo.shiftDate(from, a.days - 1);
      const lines = [
        `기간: ${a.days === 1 ? from : `${from} ~ ${to}`} (${ctx.timezone})${baby ? ` · ${baby.name}` : ""}`,
        ...(last?.feeding ? [`마지막 수유: ${ago(last.feeding.at)}`] : []),
        ...(last?.diaper ? [`마지막 기저귀: ${ago(last.diaper.at)}`] : []),
        ...latestMeasures(last),
        "",
        ...(summary.length ? summary.flatMap((s) => {
              const n = nutrition.find((x) => x.date === s.date);
              return [describeSummary(s, a.type), ...(n ? [`  ${describeNutrition(n)}`] : [])];
            }) : ["기록 없음"]),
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
        nutrition,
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
        kind: z.string().optional().describe("수유면 breast/formula/pumped, 기저귀면 wet/dirty/both (측정·영양제 기록에는 없음)"),
        ...measureArgs,
        supplement: z.string().optional().describe("영양제 기록의 제품 이름 또는 id"),
        dose: doseSchema.optional(),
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
        ...Object.fromEntries(measuresIn(a).map((x) => [repo.MEASURES[x.type].column, x.value])),
        supplement_id: a.supplement !== undefined ? (await supplements.findSupplement(ctx, a.supplement)).id : undefined,
        dose: a.dose,
      };
      if (a.kind !== undefined) {
        if (repo.isMeasure(current.type)) {
          throw new repo.UserError("BAD_KIND", `${repo.TYPE_NAME[current.type]} 기록에는 kind 가 없습니다. ${repo.MEASURES[current.type].arg} 로 고치세요.`);
        }
        if (current.type === "supplement") throw new repo.UserError("BAD_KIND", "영양제 기록에는 kind 가 없습니다. supplement·dose 로 고치세요.");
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
  const pricing = (a: {
    price?: number | null;
    can_grams?: number | null;
    serving_g?: number | null;
    serving_ml?: number | null;
    serving_basis?: "water" | "finished" | null;
  }) => ({
    priceWon: a.price,
    canGrams: a.can_grams,
    servingG: a.serving_g,
    servingMl: a.serving_ml,
    servingBasis: a.serving_basis,
  });
  registerAppTool(
    server,
    "manage_formula",
    {
      title: "분유 관리",
      description:
        "분유 제품과 통(재고·유통기한)을 관리하고 분유 화면을 연다. " +
        "list=제품별 새 통 개수, 사용 중인 통, 유통기한 임박 알림 보기. " +
        "catalog=국내 판매 분유 목록 찾기(query: 제품·브랜드·단계·별칭, 예 '명작 2단계', '독일 압타밀 1'). " +
        "add_product=제품 등록: 먼저 catalog 로 찾아 catalog 에 그 code 를 주면 이름·용량·조유 기준·개봉 후 사용 일수가 채워진다. " +
        "목록에 없으면 name(개봉 후 사용 일수 use_within_days 기본 28)으로 직접 등록. count·expires_on 을 주면 통도 함께 추가. " +
        "비용: 제품의 용량 can_grams·조유 기준 serving_g/serving_ml 과 통 가격 price(add_cans·update_can, " +
        "update_product 는 가격 없는 통의 기본값)가 있으면 분유 수유마다 그날 쓰던 통 가격으로 비용을 기록한다. " +
        "update_product / remove_product=제품 수정·목록에서 빼기(product). update_product 에 catalog 를 주면 목록 제품과 연결하고 값을 채운다. " +
        "add_cans=통 추가(product, count, 통마다 유통기한 expires_on; 유통기한이 다르면 나눠서 호출). " +
        "open_can=새 통 개봉(product 면 유통기한이 가장 이른 통, 또는 can_id; 쓰던 통은 다 쓴 것으로 처리). " +
        "finish_can=사용 중인 통을 다 씀(product 또는 can_id). update_can=통의 유통기한·개봉일 고치기(can_id). " +
        "remove_can=잘못 넣은 통 삭제(can_id). 날짜는 가족 시간대 기준이며 on 을 생략하면 오늘.",
      inputSchema: z.object({
        action: z.enum([
          "list", "catalog", "add_product", "update_product", "remove_product",
          "add_cans", "open_can", "finish_can", "update_can", "remove_can",
        ]),
        product: z.string().optional().describe("분유 이름 또는 id"),
        query: z.string().max(100).optional().describe("분유 목록 검색어 (catalog)"),
        catalog: z.string().max(100).optional().describe("분유 목록 제품 code (catalog 결과). add_product, update_product"),
        name: z.string().min(1).max(60).optional().describe("제품 이름 (add_product, update_product)"),
        use_within_days: z.number().int().min(1).max(365).optional().describe("개봉 후 사용 일수"),
        memo: z.string().max(200).nullable().optional(),
        price: z.number().int().min(0).max(10_000_000).nullable().optional().describe("1통 가격(원)"),
        can_grams: z.number().int().min(1).max(100_000).nullable().optional().describe("용량: 1통 분유 무게(g)"),
        serving_g: z.number().positive().max(1000).nullable().optional().describe("조유 기준: 분유 몇 g에 (예: 스푼 1개 4.3g)"),
        serving_ml: z.number().int().min(1).max(1000).nullable().optional().describe("조유 기준: 물 몇 ml (예: 30ml), 또는 완성량 ml"),
        serving_basis: z.enum(["water", "finished"]).nullable().optional()
          .describe("serving_ml 이 물 양이면 water, 완성량이면 finished('1스푼으로 40ml'). catalog 로 등록하면 채워진다"),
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
        case "catalog": {
          const hits = await catalog.searchCatalog(a.query ?? "", 30);
          const text = hits.length
            ? `분유 목록 '${a.query ?? ""}' 검색 결과 ${hits.length}개${hits.length === 30 ? "(더 있으면 검색어를 좁히세요)" : ""}:\n` +
              hits.map((h) => `- ${catalog.describeCatalog(h)}`).join("\n")
            : `분유 목록에서 '${a.query ?? ""}'을(를) 찾지 못했습니다. 다른 이름으로 찾거나 name 으로 직접 등록하세요.`;
          const inv = await formula.inventory(ctx);
          return ok(text, { view: "formula", message: null, ...inv, catalog: hits.map(({ nutrients: _, ...h }) => h) });
        }
        case "add_product": {
          if (!a.name && !a.catalog) throw new repo.UserError("MISSING_ARG", "catalog(분유 목록 code) 또는 name(분유 이름)이 필요합니다.");
          const picked = a.catalog ? await catalog.resolveCatalog(a.catalog) : undefined;
          const p = await formula.addProduct(ctx, {
            name: a.name,
            catalog: picked,
            useWithinDays: a.use_within_days,
            memo: a.memo ?? undefined,
            ...pricing(a),
          });
          const n = a.count ?? (a.expires_on ? 1 : 0);
          if (n) await formula.addCans(ctx, user, p.id, n, a.expires_on ?? undefined, a.price ?? undefined);
          message = `분유 '${p.name}'을(를) 등록했습니다${n ? ` (새 통 ${n}개${a.expires_on ? `, 유통기한 ${a.expires_on}` : ""})` : ""}.`;
          break;
        }
        case "update_product": {
          const p = await formula.findProduct(ctx, a.product);
          const picked = a.catalog ? await catalog.resolveCatalog(a.catalog) : undefined;
          const row = await formula.updateProduct(ctx, p.id, {
            name: a.name,
            catalog: picked,
            useWithinDays: a.use_within_days,
            memo: a.memo,
            ...pricing(a),
          });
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
          await formula.addCans(ctx, user, p.id, n, a.expires_on ?? undefined, a.price ?? undefined);
          const priced = a.price != null ? await formula.priceUncosted(ctx, p.id) : 0;
          message = `${p.name} 새 통 ${n}개를 추가했습니다${a.expires_on ? ` (유통기한 ${a.expires_on})` : ""}.${pricedText(priced)}`;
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

  // ------------------------------------------------------------ supplements
  server.registerTool(
    "manage_supplements",
    {
      title: "영양제",
      description:
        "아기에게 먹이는 영양제(비타민D, 유산균, 종합비타민, 철분제 등)를 등록하고 먹인 것을 기록한다. " +
        "log=먹인 기록(supplement: 등록된 이름, 하나뿐이면 생략; dose 생략하면 1회분). 여러 개를 먹였으면 하나씩 호출한다. " +
        "list=등록된 영양제와 성분(기본). add=등록: name, unit(방울·포·정·ml), serving(라벨의 1회 섭취량, 2방울이면 2), nutrients(그 1회 섭취량에 든 양). " +
        "update=고치기(supplement 와 바꿀 항목; nutrients 는 통째로 바뀌고 지난 기록의 계산에도 적용된다. 제품이 바뀌었으면 새로 add). " +
        "remove=목록에서 빼기(지난 기록은 남는다). " +
        "성분은 사용자가 준 라벨 값이나 제조사 표시값만 넣는다. 모르면 비워 두고 라벨 사진이나 성분표를 부탁하며, 추측해서 채우지 않는다. " +
        "등록한 성분은 분유와 합쳐 하루 영양과 상한 섭취량 비교에 쓰인다. 얼마나 먹일지는 정해 주지 말고 의사·약사에게 묻게 한다.",
      inputSchema: z.object({
        action: z.enum(["list", "log", "add", "update", "remove"]).default("list"),
        supplement: z.string().max(60).optional().describe("영양제 이름 또는 id (log, update, remove)"),
        dose: doseSchema.optional(),
        at: atSchema.optional(),
        baby: babySchema.optional(),
        name: z.string().min(1).max(60).optional().describe("제품 이름 (add, update)"),
        unit: z.string().min(1).max(10).optional().describe("먹이는 단위: 방울, 포, 정, ml. 기본 '회'"),
        serving: z.number().positive().max(1000).optional().describe("라벨의 1회 섭취량, unit 단위로. 기본 1"),
        nutrients: z.record(z.string(), z.number()).nullable().optional().describe(
          "1회 섭취량에 든 성분 {이름: 양}. 라벨에 있는 것만. 비타민D 는 40IU = 1µg, 유산균은 억 CFU(보장균수). 이름: " +
            SUPPLEMENT_NUTRIENTS.map((n) => `${n.key}(${n.name} ${n.unit})`).join(", "),
        ),
        memo: z.string().max(500).nullable().optional().describe("log 면 기록의 메모, add·update 면 제품의 메모"),
      }),
      annotations: { destructiveHint: true },
    },
    guard(async (a) => {
      const ctx = await repo.requireFamily(user);
      const product = { name: a.name, unit: a.unit, serving: a.serving, nutrients: a.nutrients, memo: a.memo };
      let message: string | null = null;
      switch (a.action) {
        case "list":
          break;
        case "log": {
          const baby = repo.resolveBaby(ctx, a.baby);
          const s = await supplements.findSupplement(ctx, a.supplement);
          const r = await repo.addRecord(
            ctx, user, baby, { type: "supplement", supplement_id: s.id, dose: a.dose ?? s.serving }, a.at, a.memo ?? undefined,
          );
          const day = await repo.listRecords(ctx, { babyId: baby.id, from: r.local_date, days: 1, type: "supplement" });
          const times = day.filter((x) => x.supplement_id === s.id).length;
          const again = times > 1 ? ` 이 날 ${s.name}을(를) ${times}번 기록했습니다. 중복이면 edit_record 로 지우세요.` : "";
          return ok(`기록했습니다: ${describeRecord(r)}${again}`, { record: r, times });
        }
        case "add": {
          if (!a.name) throw new repo.UserError("MISSING_ARG", "name(영양제 이름)이 필요합니다.");
          const s = await supplements.addSupplement(ctx, user, { ...product, name: a.name });
          message = `영양제를 등록했습니다: ${s.name}`;
          break;
        }
        case "update": {
          const s = await supplements.findSupplement(ctx, a.supplement);
          await supplements.updateSupplement(ctx, s.id, product);
          message = `영양제를 수정했습니다: ${a.name?.trim() || s.name}`;
          break;
        }
        case "remove": {
          if (!a.supplement) throw new repo.UserError("MISSING_ARG", "supplement(영양제 이름 또는 id)가 필요합니다.");
          const s = await supplements.findSupplement(ctx, a.supplement);
          await supplements.archiveSupplement(ctx, s.id);
          message = `영양제 '${s.name}'을(를) 목록에서 뺐습니다. 지난 기록은 그대로 남습니다.`;
          break;
        }
      }
      const list = await supplements.listSupplements(ctx);
      const text = list.length ? list.map((s) => `- ${supplements.describeSupplement(s)}`).join("\n") : "등록된 영양제가 없습니다.";
      return ok(message ? `${message}\n\n${text}` : text, { message, supplements: list });
    }),
  );

  // ------------------------------------------------------------ vaccines
  registerAppTool(
    server,
    "manage_vaccines",
    {
      title: "예방접종",
      description:
        "아기 예방접종을 관리하고 접종 화면을 연다. 한국 국가예방접종(표준예방접종일정) 시기를 아기 생일로 계산해 " +
        "지난 접종·지금 맞을 접종·다가오는 접종을 보여 주고, 맞은 접종을 기록한다. " +
        "schedule=일정과 기록 보기(기본). record=맞은 접종 기록: vaccine 에 접종 이름·질병·제품명(예: 'B형간염', 'DTaP', '폐구균', '로타텍', " +
        "'일본뇌염 생백신', '독감', '수막구균', 혼합백신 '펜탁심'·'테트락심'은 들어 있는 접종을 한 번에), dose 생략하면 다음 차수, date 생략하면 오늘. " +
        "목록에 없는 선택 접종은 vaccine='기타'와 name. update=기록 고치기(id 와 date·dose·product·place·memo), remove=기록 삭제(id). " +
        "생일이 없으면 시기 계산이 안 되니 manage_family update_baby 로 생일을 먼저 받는다.",
      inputSchema: z.object({
        action: z.enum(["schedule", "record", "update", "remove"]).default("schedule"),
        baby: babySchema.optional(),
        vaccine: z.string().max(60).optional().describe("접종 이름·질병·제품명 (record)"),
        dose: z.number().int().min(1).max(20).optional().describe("차수. 생략하면 다음 차수"),
        date: dateSchema.optional().describe("접종일 YYYY-MM-DD. 기본 오늘"),
        name: z.string().max(60).optional().describe("기타 접종의 이름"),
        product: z.string().max(60).nullable().optional().describe("백신 제품명"),
        place: z.string().max(60).nullable().optional().describe("접종 기관"),
        memo: z.string().max(300).nullable().optional(),
        id: z.string().optional().describe("접종 기록 id (update, remove)"),
      }),
      annotations: { destructiveHint: true },
      _meta: { ui: { resourceUri: UI_URI } },
    },
    guard(async (a) => {
      const ctx = await repo.requireFamily(user);
      const baby = repo.resolveBaby(ctx, a.baby);
      const today = await repo.today(ctx.timezone);
      let message: string | null = null;
      switch (a.action) {
        case "schedule":
          break;
        case "record": {
          if (!a.vaccine) throw new repo.UserError("MISSING_ARG", "vaccine(접종 이름)이 필요합니다.");
          const rows = await vaccines.recordVaccination(
            ctx, user, baby,
            { vaccine: a.vaccine, dose: a.dose, name: a.name, givenOn: a.date ?? today, product: a.product ?? undefined, place: a.place ?? undefined, memo: a.memo ?? undefined },
            today,
          );
          message = `기록했습니다: ${rows.map(vaccines.describeVaccination).join(", ")}`;
          break;
        }
        case "update": {
          if (!a.id) throw new repo.UserError("MISSING_ARG", "id 가 필요합니다.");
          const r = await vaccines.updateVaccination(ctx, a.id, { givenOn: a.date, dose: a.dose, product: a.product, place: a.place, memo: a.memo }, today);
          message = `수정했습니다: ${vaccines.describeVaccination(r)}`;
          break;
        }
        case "remove": {
          if (!a.id) throw new repo.UserError("MISSING_ARG", "id 가 필요합니다.");
          const r = await vaccines.removeVaccination(ctx, a.id);
          message = `삭제했습니다: ${vaccines.vaccinationLabel(r)} (${r.given_on})`;
          break;
        }
      }
      const given = await vaccines.listVaccinations(ctx, baby.id);
      const plan = vaccines.vaccinePlan(baby.birth_date, today, given);
      const text = vaccines.describePlan(baby.name, plan);
      return ok(message ? `${message}\n\n${text}` : text, {
        view: "vaccines",
        message,
        baby: { id: baby.id, name: baby.name, birth_date: baby.birth_date },
        babies: ctx.babies.map((b) => ({ id: b.id, name: b.name })),
        ...plan,
        records: given,
        optional: vaccines.VACCINES.filter((v) => !v.national || v.code === "flu").map((v) => ({ code: v.code, name: v.name, disease: v.disease, note: v.note ?? null })),
      });
    }),
  );

  // ------------------------------------------------------------ family
  server.registerTool(
    "manage_family",
    {
      title: "가족·아기 관리",
      description:
        "status=현재 가족·아기(생일·나이)·구성원 보기, create=가족을 새로 만들고 첫 아기 등록(baby_name 필수), " +
        "add_baby=아기 추가, update_baby=아기 기본정보 수정(baby 지정; 이름·생일·성별·출생 몸무게·출생 키 중 바꿀 것만, null 이면 비움), invite=가족 초대 코드 발급(7일, 1회용), " +
        "join=초대 코드로 참여(code), leave=가족에서 나가기. " +
        "아기 나이(생후 며칠째·몇 개월)는 생일 birth_date 로 계산해 보여 준다. 나이를 알려 주면 생일을 물어 update_baby 로 기록한다.",
      inputSchema: z.object({
        action: z.enum(["status", "create", "add_baby", "update_baby", "invite", "join", "leave"]),
        baby_name: z.string().min(1).max(50).optional(),
        birth_date: dateSchema.nullable().optional().describe("아기 생일 YYYY-MM-DD (나이 계산에 씀)"),
        sex: z.enum(repo.SEXES).nullable().optional().describe("female=여아, male=남아"),
        birth_weight_kg: z.number().min(0.3).max(8).nullable().optional().describe("태어났을 때 몸무게(kg). 지금 몸무게는 log_measurement"),
        birth_height_cm: z.number().min(20).max(70).nullable().optional().describe("태어났을 때 키(cm)"),
        baby: z.string().optional(),
        family_name: z.string().max(50).optional(),
        timezone: z.string().optional().describe("IANA 시간대. 기본 Asia/Seoul"),
        code: z.string().optional(),
      }),
      annotations: { destructiveHint: true },
    },
    guard(async (a) => {
      const stored = (type: "weight" | "height", v: number | null | undefined) => (v == null ? v : repo.toStored(type, v));
      const facts: repo.BabyInput = {
        birthDate: a.birth_date, sex: a.sex, birthWeightG: stored("weight", a.birth_weight_kg), birthHeightMm: stored("height", a.birth_height_cm),
      };
      switch (a.action) {
        case "status": {
          const ctx = await repo.getFamilyContext(user);
          if (!ctx) return ok("아직 가족이 없습니다. create 로 시작하거나 초대 코드로 join 하세요.", { family: null });
          const [members, today] = await Promise.all([repo.listMembers(ctx), repo.today(ctx.timezone)]);
          return ok(
            [
              `가족: ${ctx.familyName} (${ctx.timezone}) · 내 역할: ${ctx.role}`,
              `아기: ${ctx.babies.map((b) => `${b.name}${b.birth_date ? ` (${b.birth_date} 출생${ageNote(b, today)}${birthNote(b)})` : ` (생일 미등록${birthNote(b)})`}`).join(", ") || "없음"}`,
              `구성원: ${members.map((m) => m.name ?? m.email).join(", ")}`,
            ].join("\n"),
            {
              family: { name: ctx.familyName, timezone: ctx.timezone, role: ctx.role },
              babies: ctx.babies.map((b) => ({ ...b, age: b.birth_date ? babyAge(b.birth_date, today) : null })),
              members,
            },
          );
        }
        case "create": {
          if (!a.baby_name) throw new repo.UserError("MISSING_ARG", "baby_name 이 필요합니다.");
          const ctx = await repo.createFamily(user, {
            familyName: a.family_name, timezone: a.timezone, baby: { ...facts, name: a.baby_name },
          });
          return ok(`'${ctx.familyName}' 가족을 만들고 ${ctx.babies[0]!.name}을(를) 등록했습니다.`, { babies: ctx.babies });
        }
        case "add_baby": {
          if (!a.baby_name) throw new repo.UserError("MISSING_ARG", "baby_name 이 필요합니다.");
          const ctx = await repo.requireFamily(user);
          const baby = await repo.addBaby(ctx, { ...facts, name: a.baby_name });
          return ok(`${baby.name}을(를) 등록했습니다.`, { baby });
        }
        case "update_baby": {
          const ctx = await repo.requireFamily(user);
          const baby = await repo.updateBaby(ctx, repo.resolveBaby(ctx, a.baby), { ...facts, name: a.baby_name });
          const today = await repo.today(ctx.timezone);
          return ok(`수정했습니다: ${baby.name}${baby.birth_date ? ` (${baby.birth_date} 출생${ageNote(baby, today)}${birthNote(baby)})` : birthNote(baby)}`, { baby });
        }
        case "invite": {
          const ctx = await repo.requireFamily(user);
          const invite = await repo.createInvite(ctx, user);
          return ok(
            `초대 코드: ${invite.code} (${invite.expires_at}까지, 1회용). ` +
              (config.webUrl
                ? `상대방에게 이 링크를 보내면 웹에서 가입하고 바로 참여합니다: ${config.webUrl}/join/${invite.code} . 베이비로그 커넥터에서 코드로 참여해도 됩니다.`
                : "상대방이 베이비로그 커넥터에서 이 코드로 참여하면 됩니다."),
            { ...invite, url: config.webUrl ? `${config.webUrl}/join/${invite.code}` : null },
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
