/**
 * Smoke test of the MCP App (the in-chat screen) on a phone-sized viewport,
 * through a minimal MCP Apps host (scripts/ui-harness) against a running local stack.
 *
 *   npx tsx scripts/ui-smoke.ts            (SHOTS=<dir> to save screenshots)
 *
 * New account → start a family → log, correct and delete records in place → the calendar and an
 * earlier day → the folded subjects (weight, trends, family, vaccinations, formula) → what each
 * tool opens. Claude receives what was done in the screen through updateModelContext.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { chromium, type Frame, type Page } from "playwright";
import { createServer } from "vite";

const MCP_URL = process.env.MCP_URL ?? "http://localhost:3000/mcp";
const SHOTS = process.env.SHOTS;

function check(cond: unknown, what: string) {
  if (!cond) throw new Error(`FAIL: ${what}`);
  console.log(`ok - ${what}`);
}

const out = execFileSync("npx", ["tsx", "scripts/smoke.ts"], {
  env: { ...process.env, PRINT_TOKEN: "1", MCP_URL },
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
const token = /TOKEN=(\S+)/.exec(out)?.[1];
if (!token) throw new Error("no token from smoke.ts");

const vite = await createServer({
  root: path.join(import.meta.dirname, "ui-harness"),
  configFile: false,
  logLevel: "warn",
  server: { port: 5174, strictPort: true },
});
await vite.listen();

const browser = await chromium.launch();
const shots: [string, string][] = [];
async function open(theme: "light" | "dark", extra = "", width = 390): Promise<{ page: Page; app: Frame }> {
  const page = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, locale: "ko-KR" });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`http://localhost:5174/#token=${token}&theme=${theme}&mcp=${encodeURIComponent(MCP_URL)}${extra}`);
  await page.waitForFunction(() => (window as { ready?: boolean }).ready === true, null, { timeout: 20_000 });
  const app = page.frames().find((f) => f !== page.mainFrame())!;
  return { page, app };
}
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(500); // forms unfold and marks move into place
  await page.screenshot({ path: `${SHOTS}/ui-${name}.png`, fullPage: true });
};
/** No sideways scroll once the screen has slid in; a screen that stays too wide fails. */
const fits = (app: Frame) =>
  app
    .waitForFunction(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth, null, { timeout: 3000 })
    .then(() => true, () => false);
const modelContext = (page: Page) => page.evaluate(() => (window as { modelContext?: string }).modelContext ?? "");

/** Unfold one of the subjects at the end of the screen. */
const unfold = (app: Frame, id: string) => app.click(`[data-section=${id}] > button`);
const row = (text: string) => `button.row:has-text('${text}')`;
/** Every control can be hit with a thumb. */
async function tappable(app: Frame, what: string) {
  const small = await app.$$eval("button, [role=tab], [role=radio], summary", (els) =>
    els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().height < 43.9).map((e) => e.textContent || e.getAttribute("aria-label")),
  );
  check(small.length === 0, `${what}: tap targets are at least 44px tall${small.length ? `: ${small.join(", ")}` : ""}`);
  check(await fits(app), `${what}: no sideways scroll`);
}

try {
  const { page, app } = await open("light");
  await app.waitForSelector("text=새로 시작");
  await shot(page, "1-setup");
  await app.fill("input[placeholder='아기 이름']", "하율");
  await app.click("button:has-text('시작하기')");
  await app.waitForSelector("h1:has-text('하율')");
  check(true, "family created from the setup screen");

  // the birth date is asked for where it is missing
  const seoul = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
  const inDays = (n: number) => seoul(new Date(Date.now() + n * 86_400_000));
  await app.click("button:has-text('생일 등록하기')");
  await app.fill("header input[type=date]", inDays(-66));
  await app.click("header button:has-text('저장')");
  await app.waitForSelector("header:has-text('생후 67일째')");
  check(true, "the birthday is set in the header");

  // formula 120 (defaults)
  await app.click("button[aria-label='수유 기록']");
  await app.click("[role=radio]:has-text('분유')");
  await app.click(".recorder button:has-text('저장')");
  await app.waitForSelector(row("120ml"));
  check(await app.locator("[role=status]:has-text('기록했어요'):has-text('120ml')").count(), "formula feeding saved with default 120ml, and the screen says so");
  await app.waitForSelector(".recorder .record-form", { state: "detached" });
  check(/방금|1분 전/.test((await app.textContent("section[aria-label='지금']"))!), "the top panel counts from the new feeding");

  // breast, left, 15 min
  await app.click("button[aria-label='수유 기록']");
  await app.click("[role=radio]:has-text('직수')");
  await app.click("[role=radio]:has-text('왼쪽')");
  await shot(page, "2-feed-form");
  await app.click(".recorder button:has-text('저장')");
  await app.waitForSelector(row("왼쪽"));
  check(true, "breast feeding saved");

  // next feeding starts from the last one, other side; another button switches the form
  await app.waitForSelector(".recorder .record-form", { state: "detached" });
  await app.click("button[aria-label='수유 기록']");
  check(await app.locator("[role=radio][data-state=on]:has-text('직수')").count(), "new feeding form defaults to the last kind");
  check(await app.locator("[role=radio][data-state=on]:has-text('오른쪽')").count(), "new feeding form switches to the other breast");
  await app.click("button[aria-label='기저귀 기록']");
  await app.click("[role=radio]:has-text('둘 다')");
  check((await app.locator(".recorder .record-form").count()) === 1, "another button switches the form in place");
  await app.click(".swatches [aria-label='노랑']");
  check(await app.locator(".swatch-label:has-text('노랑')").count(), "selected stool color is named");
  await app.click("[role=radio]:has-text('보통')");
  await app.fill("input[placeholder='선택']", "양 많음");
  await shot(page, "3-diaper-form");
  await app.click(".recorder button:has-text('저장')");
  await app.waitForSelector(row("양 많음"));
  check(true, "diaper with color, texture and memo saved");
  const ctx = await modelContext(page);
  check(ctx.includes("기록했습니다") && ctx.includes("다시 기록하지 말 것"), "Claude is told what was recorded in the screen");

  // edit in the record's own row, then delete
  await app.click(row("120ml"));
  await app.click(".day .stepper button[aria-label='늘리기']");
  await shot(page, "4-edit");
  await app.click(".day button:has-text('저장')");
  await app.waitForSelector(row("130ml"));
  await app.waitForSelector(".day .record-form", { state: "detached" });
  check(true, "record edited in its row");
  await app.click(row("130ml"));
  await app.click(".day button:has-text('삭제')");
  await app.click(".day button:has-text('정말 삭제')");
  await app.waitForSelector(row("130ml"), { state: "detached" });
  check((await modelContext(page)).includes("삭제했습니다"), "record deleted and Claude told");

  // a week of past records over MCP
  const mcp = new Client({ name: "ui-smoke", version: "0" });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(MCP_URL), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  for (let i = 1; i <= 8; i++) {
    const day = inDays(-i);
    for (const [h, ml] of [["03:00", 90 + i * 10], ["09:00", 120], ["15:00", 110 + (i % 3) * 20]] as const)
      await mcp.callTool({ name: "log_feeding", arguments: { kind: "formula", amount_ml: ml, at: `${day}T${h}` } });
    for (let k = 0; k < 3 + (i % 3); k++)
      await mcp.callTool({ name: "log_diaper", arguments: { kind: (["wet", "dirty", "both"] as const)[(k + i) % 3], at: `${day}T${String(8 + k * 3).padStart(2, "0")}:30` } });
    if (i % 2 === 0) await mcp.callTool({ name: "log_weight", arguments: { weight_kg: 4.3 - i * 0.03, at: `${day}T10:00` } });
  }

  // calendar: a week, the week before, the month; a day shows its records and takes new ones
  await app.click("button[aria-label='이전 주']");
  await app.waitForSelector(`[aria-current=date][data-cal-date='${inDays(-7)}']`);
  check((await app.locator("[data-cal-grid] tbody tr").count()) === 1, "the calendar shows a week, and goes back by one");
  await app.waitForSelector(row("160ml"));
  check((await app.locator(".day [aria-label='이 날 기록 추가']").count()) === 1, "an earlier day has its own buttons to record");
  await app.click(".day button[aria-label='기저귀 기록']");
  check(await app.locator(`.day label:has-text('${inDays(-7).slice(5).replace("-", "/")} 시각')`).count(), "a record for an earlier day asks for its time");
  await app.click(".day button:has-text('취소')");
  await app.click("button:has-text('한 달 보기')");
  await app.waitForFunction(() => document.querySelectorAll("[data-cal-grid] tbody tr").length >= 4);
  check(true, "the calendar unfolds to the month");
  await shot(page, "5-month");
  await app.click("button:has-text('한 주만 보기')");
  await app.click("[data-cal-title] + a, [data-cal-title] + button");
  await app.waitForSelector(`[aria-current=date][data-cal-date='${inDays(0)}']`);
  await app.waitForSelector(row("양 많음"));
  check((await app.locator("circle[data-ring]").count()) === 2, "the rings fill toward the usual gap");

  // weight: the form starts from the last weighing and tells the change; the section draws the line
  await app.click("button[aria-label='몸무게 기록']");
  check((await app.inputValue("input[aria-label='몸무게 (kg)']")) === "4.24", "weight form starts from the last weighing");
  await app.click("button[aria-label='50g 늘리기']");
  check(await app.locator("text=지난번 4.24kg보다 +50g").count(), "weight form shows the change");
  await app.click(".recorder button:has-text('저장')");
  await app.waitForSelector("[data-section=weight]:has-text('4.29kg')");
  await unfold(app, "weight");
  await app.waitForSelector("[data-section=weight] svg[aria-label^='몸무게 변화']");
  check(true, "a weighing logged, and the weight section draws the line");
  await unfold(app, "weight");

  // trends
  await unfold(app, "period");
  await app.waitForSelector("[data-section=period] svg[aria-label='일별 수유']");
  await app.click("[data-section=period] svg[aria-label='일별 수유']", { position: { x: 80, y: 60 } });
  check(/\d+회 · \d+ml/.test((await app.textContent("[data-section=period] [aria-live=polite]")) ?? ""), "tapping a day of the trend reads its values");
  await app.click("[data-section=period] [role=radio]:has-text('14일')");
  await app.waitForFunction(() => document.querySelector("[data-section=period]")?.textContent?.includes("하루 평균") && document.querySelector("[data-section=period] [data-state=on]")?.textContent === "14일");
  check(true, "the trend covers a longer period");
  await shot(page, "6-trend");
  await unfold(app, "period");

  // family: invite
  await unfold(app, "family");
  await app.click("[data-section=family] button:has-text('가족 초대')");
  await app.waitForSelector(".invite code");
  check(/(\/join\/)?[A-Z0-9]{8}$/.test((await app.textContent(".invite code"))!.trim()), "an invite to send is shown");
  await tappable(app, "family");
  await shot(page, "7-family");
  await unfold(app, "family");

  // vaccinations: due at two months, recorded in place
  await unfold(app, "vaccines");
  await app.waitForSelector(".todo .shot");
  const before = await app.locator(".todo .shot").count();
  await app.click(".todo .shot button >> nth=0");
  await app.click(".todo button:has-text('맞았어요')");
  await app.waitForFunction((n) => document.querySelectorAll(".todo .shot").length < n, before);
  check(true, "a due vaccination is recorded in its row");
  await app.click("[data-section=vaccines] button:has-text('국가예방접종 전체')");
  await tappable(app, "vaccinations");
  await shot(page, "8-vaccines");
  await unfold(app, "vaccines");

  // formula: register from the catalog list or by hand, open a can, add more
  await unfold(app, "formula");
  await app.fill(".catalog-picker input[type=search]", "1단계");
  await app.waitForSelector(".catalog-hits button");
  check(true, "catalog search lists products");
  await shot(page, "9-formula-catalog");
  await app.click(".catalog-hits button >> nth=0");
  check((await app.locator(".add-product input[placeholder='예: 800']").count()) === 0, "a catalog product asks only for cans, expiry and price");
  await shot(page, "9-formula-picked");
  await app.click(".add-product button:has-text('조유 기준 고치기')");
  check((await app.inputValue(".add-product input[placeholder='예: 800']")) !== "", "what the catalog filled in can be corrected");
  await app.click(".add-product button[aria-label='다시 찾기']");
  await app.click(".catalog-picker button:has-text('직접 입력')");
  await app.fill("input[placeholder='예: 앱솔루트 명작 2단계']", "앱솔루트 명작 2단계");
  await app.click(".add-product button[aria-label='통 늘리기']");
  await app.fill(".add-product input[type=date]", inDays(10));
  await app.fill(".add-product input[placeholder='예: 32000']", "32000");
  await app.fill(".add-product input[placeholder='예: 800']", "800");
  await app.fill(".add-product input[placeholder='예: 4.3']", "4.3");
  await app.fill(".add-product input[placeholder='예: 30']", "30");
  await app.click(".add-product button:has-text('등록')");
  await app.waitForSelector(".product:has-text('새 통 2개')");
  check(await app.locator(".product .price:has-text('100ml당 약 573원')").count(), "product registered with two cans, its price and cost per 100ml");
  await app.click(".cans button:has-text('개봉') >> nth=0");
  await app.waitForSelector(".product:has-text('새 통 1개') .opened:has-text('사용 중')");
  check(true, "a can opened from the list");
  await app.click(".product button:has-text('통 추가')");
  await app.fill(".add-cans input[type=date]", inDays(20));
  await app.click(".add-cans button:has-text('추가')");
  await app.waitForSelector(".product:has-text('새 통 2개')");
  check(await app.locator(".formula-alerts:has-text('미개봉')").count(), "can expiring within 30 days is flagged");
  await app.click("button[aria-label='사용 중인 통 가격 고치기']");
  await app.fill(".can-price input", "25000");
  await app.click(".can-price button:has-text('저장')");
  await app.waitForSelector(".opened .can-price-text:has-text('25,000원')");
  check(await app.locator(".product .price:has-text('100ml당 약 448원')").count(), "pricing the open can changes the cost per 100ml");
  check((await app.locator(".cans .can-price-text:has-text('32,000원')").count()) === 2, "new cans keep their own price");
  await app.click(".cans button[aria-label$='통 고치기'] >> nth=1");
  await app.click(".cans button:has-text('통 삭제')");
  await app.click(".cans button:has-text('정말 삭제')");
  await app.waitForSelector(".product:has-text('새 통 1개')");
  check(true, "a can is removed from inside its row");
  await tappable(app, "formula");
  await shot(page, "10-formula");
  await unfold(app, "formula");

  // a notice leads to its subject alone, and one button back
  await app.click(".notices button:has-text('유통기한')");
  await app.waitForSelector("button:has-text('전체 기록 보기')");
  await app.waitForSelector(".product");
  check((await app.locator("section[aria-label='지금']").count()) === 0, "a notice opens its subject alone");
  await app.click("button:has-text('전체 기록 보기')");
  await app.waitForSelector("section[aria-label='지금']");
  check(true, "one button leads back to the whole screen");

  await app.click("button[aria-label='수유 기록']");
  await app.click("[role=radio]:has-text('분유')");
  check(await app.locator(".products [role=radio][data-state=on]:has-text('앱솔루트')").count(), "feeding form preselects the formula product");
  await shot(page, "11-feed-formula");
  await app.click(".recorder button:has-text('저장')");
  await app.waitForSelector(row("앱솔루트 명작 2단계 · 538원"));
  check(true, "formula feeding saved with its product and cost");

  // what each tool opens
  const tool = (name: string, args: object, theme: "light" | "dark" = "light") => open(theme, `&tool=${name}&args=${encodeURIComponent(JSON.stringify(args))}`);
  await mcp.callTool({ name: "manage_supplements", arguments: { action: "add", name: "비타민D", unit: "방울", serving: 2, nutrients: { vitamin_d_ug: 10 } } });
  await mcp.callTool({ name: "manage_supplements", arguments: { action: "add", name: "유산균", unit: "포", nutrients: { probiotics_cfu: 10 } } });
  await mcp.callTool({ name: "manage_formula", arguments: { action: "add_product", catalog: "aptamil-de-pronutra-1-powder-800" } });
  await mcp.callTool({ name: "log_feeding", arguments: { kind: "formula", amount_ml: 200, formula: "압타밀" } });

  await Promise.all([
    (async () => {
      const t = await tool("manage_formula", { action: "list" });
      await t.app.waitForSelector(".product:has-text('100ml당 68kcal')");
      check((await t.app.locator("section[aria-label='지금']").count()) === 0, "manage_formula opens the formula alone, with its energy");
      await tappable(t.app, "formula alone");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("manage_vaccines", { action: "schedule" });
      await t.app.waitForSelector("[data-section=vaccines] .todo .shot");
      await tappable(t.app, "vaccinations alone");
      await t.app.click("button:has-text('전체 기록 보기')");
      await t.app.waitForSelector("section[aria-label='지금']");
      check(true, "manage_vaccines opens the schedule alone, then the whole screen");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("get_records", { type: "feeding", days: 7 });
      await t.app.waitForSelector("h2:has-text('수유 추이')");
      await t.app.waitForSelector("svg[aria-label='일별 수유']");
      check((await t.app.locator("svg[aria-label='일별 기저귀']").count()) === 0 && /136kcal/.test((await t.app.textContent(".period")) ?? ""), "get_records over days opens the trend of that type, with average energy");
      await tappable(t.app, "trend");
      await shot(t.page, "12-trend-feeding");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("get_records", { type: "weight", days: 30 });
      await t.app.waitForSelector("svg[aria-label^='몸무게 변화']");
      check(true, "get_records for weight opens the weight line");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("get_records", { date: inDays(-2), days: 1 });
      await t.app.waitForSelector(".day h2:has-text('일 (')");
      await t.app.waitForSelector(row("110ml"));
      check(true, "get_records for one day opens that day's card");
      await t.page.close();
    })(),
  ]);

  const nutrition = await tool("get_records", { type: "feeding", days: 1 });
  await nutrition.app.waitForSelector("section[aria-label='영양']:has-text('136kcal')");
  check(/단백질/.test((await nutrition.app.textContent("section[aria-label='영양']")) ?? ""), "the day shows nutrition from the formula");
  check(await fits(nutrition.app), "the day has no sideways scroll");
  await shot(nutrition.page, "13-day");
  await nutrition.page.close();

  // supplements: one tap logs the usual dose; again, or on an earlier day, the form asks
  const sup = await open("light");
  await sup.app.click(".supplements button:has-text('비타민D')");
  await sup.app.waitForSelector(row("비타민D"));
  await sup.app.waitForSelector(".supplements button[aria-label*='비타민D'][aria-label*='더 먹임']");
  check(true, "one tap logs a supplement, and its button shows when");
  await shot(sup.page, "14-home");
  await sup.app.click(".supplements button:has-text('비타민D')");
  await sup.app.waitForSelector(".recorder input[aria-label='먹인 양']");
  check(true, "a second dose is asked about first");
  await sup.app.click(".recorder button:has-text('취소')");
  await sup.app.click(row("비타민D"));
  await sup.app.click(".day button[aria-label='줄이기']");
  await sup.app.click(".day button:has-text('저장')");
  await sup.app.waitForSelector(row("1방울"));
  check(true, "a supplement's dose can be fixed");
  await sup.app.click("button[aria-label='이전 주']");
  await sup.app.click(".day .supplements button:has-text('비타민D')");
  await sup.app.waitForSelector(".day input[aria-label='먹인 양']");
  check(await sup.app.locator(".recorder button[aria-label*='비타민D'][aria-label*='오늘 먹임']").count(), "with another day chosen, today's buttons still say what was given today");
  check((await sup.app.locator(".day .recorder input[type=time]").count()) === 1, "an earlier day asks for the time");
  await sup.app.click(".day .recorder button:has-text('저장')");
  await sup.app.waitForSelector(row("2방울"));
  await tappable(sup.app, "the whole screen");
  await sup.page.close();
  const supReport = await tool("get_records", { type: "supplement", days: 14 });
  await supReport.app.waitForSelector(".supplement-days:has-text('14일 중 2일')");
  check(await fits(supReport.app), "the supplement trend counts the days");
  await supReport.page.close();
  await mcp.close();

  // a second baby: tabs on top switch between them, and an open trend follows
  const two = await open("light");
  await two.app.waitForSelector("button.row");
  await unfold(two.app, "period");
  await two.app.waitForSelector("svg[aria-label='일별 수유']");
  await unfold(two.app, "family");
  await two.app.click("[data-section=family] button:has-text('아기 추가')");
  await two.app.fill("[data-section=family] input[aria-label='아기 이름']", "하준");
  await two.app.click("[data-section=family] button:text-is('추가')");
  await two.app.click("[role=tab]:has-text('하준')");
  await two.app.waitForSelector("h1:has-text('하준')");
  await two.app.waitForSelector("text=기록이 없어요");
  await two.app.click("button[aria-label='기저귀 기록']");
  await two.app.click(".recorder button:has-text('저장')");
  await two.app.waitForSelector(row("소변"));
  await two.app.click("[role=tab]:has-text('하율')");
  await two.app.waitForSelector(row("비타민D"));
  check(await fits(two.app), "tabs switch between two babies");
  await shot(two.page, "16-two-babies");
  await two.page.close();

  if (SHOTS) {
    const dark = await open("dark");
    await dark.app.waitForSelector("button.row");
    await unfold(dark.app, "weight");
    await dark.page.waitForTimeout(600);
    await shot(dark.page, "15-home-dark");

    const wide = await open("light", "", 1280);
    await wide.app.waitForSelector("button.row");
    await shot(wide.page, "17-home-desktop");
  }
  console.log("\nui smoke passed");
} finally {
  await browser.close();
  await vite.close();
}
