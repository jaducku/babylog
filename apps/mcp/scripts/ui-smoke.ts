/**
 * Smoke test of the MCP App (the in-chat screen) on a phone-sized viewport,
 * through a minimal MCP Apps host (scripts/ui-harness) against a running local stack.
 *
 *   npx tsx scripts/ui-smoke.ts            (SHOTS=<dir> to save screenshots)
 *
 * New account → start a family → log feedings and a diaper → the next feeding form
 * starts from the last one (other breast) → edit, delete → invite code → Claude
 * receives what was done in the screen through updateModelContext → the feeding and
 * diaper report screens (from the home cards and from a get_records call), with charts →
 * formula products and cans (register with expiry, open, add cans, warnings, pick when logging).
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
async function open(theme: "light" | "dark", extra = ""): Promise<{ page: Page; app: Frame }> {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, locale: "ko-KR" });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`http://localhost:5174/#token=${token}&theme=${theme}&mcp=${encodeURIComponent(MCP_URL)}${extra}`);
  await page.waitForFunction(() => (window as { ready?: boolean }).ready === true, null, { timeout: 20_000 });
  const app = page.frames().find((f) => f !== page.mainFrame())!;
  return { page, app };
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ui-${name}.png`, fullPage: true });
};
/** No sideways scroll once the screen has slid in; a screen that stays too wide fails. */
const fits = (app: Frame) =>
  app
    .waitForFunction(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth, null, { timeout: 3000 })
    .then(() => true, () => false);
const modelContext = (page: Page) => page.evaluate(() => (window as { modelContext?: string }).modelContext ?? "");

try {
  const { page, app } = await open("light");
  await app.waitForSelector("text=새로 시작");
  await shot(page, "1-setup");
  await app.fill("input[placeholder='아기 이름']", "하율");
  await app.click("button:has-text('시작하기')");
  await app.waitForSelector("h1:has-text('하율')");
  check(true, "family created from the setup screen");

  // formula 120 (defaults)
  await app.click("button:has-text('수유 기록')");
  await app.click("[role=radio]:has-text('분유')");
  await app.click("button:has-text('저장')");
  await app.waitForSelector("button.row:has-text('분유 · 120ml')");
  check(true, "formula feeding saved with default 120ml");

  // breast, left, 15 min
  await app.click("button:has-text('수유 기록')");
  await app.click("[role=radio]:has-text('직수')");
  await app.click("[role=radio]:has-text('왼쪽')");
  await shot(page, "2-feed-form");
  await app.click("button:has-text('저장')");
  await app.waitForSelector("button.row:has-text('직수 · 왼쪽 · 15분')");
  check(true, "breast feeding saved");

  // next feeding starts from the last one, other side
  await app.click("button:has-text('수유 기록')");
  check(await app.locator("[role=radio][data-state=on]:has-text('직수')").count(), "new feeding form defaults to the last kind");
  check(await app.locator("[role=radio][data-state=on]:has-text('오른쪽')").count(), "new feeding form switches to the other breast");
  await app.click("button[aria-label='닫기']");

  // diaper with color
  await app.click("button:has-text('기저귀 기록')");
  await app.click("[role=radio]:has-text('둘 다')");
  await app.click(".swatches [aria-label='노랑']");
  check(await app.locator(".swatch-label:has-text('노랑')").count(), "selected stool color is named");
  await app.click("[role=radio]:has-text('보통')");
  await app.fill("input[placeholder='선택']", "양 많음");
  await shot(page, "3-diaper-form");
  await app.click("button:has-text('저장')");
  await app.waitForSelector("button.row:has-text('양 많음')");
  check(true, "diaper with color, texture and memo saved");
  await shot(page, "4-home");

  const ctx = await modelContext(page);
  check(ctx.includes("기록했습니다") && ctx.includes("다시 기록하지 말 것"), "Claude is told what was recorded in the screen");

  // edit then delete the formula record
  await app.click("button.row:has-text('분유 · 120ml')");
  await app.click(".stepper button[aria-label='늘리기']");
  await app.click("button:has-text('저장')");
  await app.waitForSelector("button.row:has-text('분유 · 130ml')");
  check(true, "record edited");
  await app.click("button.row:has-text('분유 · 130ml')");
  await app.click("button:has-text('삭제')");
  await app.click("button:has-text('정말 삭제')");
  await app.waitForSelector("button.row:has-text('분유')", { state: "detached" });
  check((await modelContext(page)).includes("삭제했습니다"), "record deleted and Claude told");

  // family panel and invite
  await app.click("button:has-text('가족')");
  await app.click("button:has-text('초대 코드 만들기')");
  await app.waitForSelector(".invite strong");
  check(/^[A-Z0-9]{8}$/.test((await app.textContent(".invite strong"))!.trim()), "invite code shown");
  await shot(page, "5-family");

  // a week of past records over MCP, so the report charts have days to draw
  const mcp = new Client({ name: "ui-smoke", version: "0" });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(MCP_URL), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const seoul = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
  for (let i = 1; i <= 6; i++) {
    const day = seoul(new Date(Date.now() - i * 86_400_000));
    for (const [h, ml] of [["03:00", 90 + i * 10], ["09:00", 120], ["15:00", 110 + (i % 3) * 20]] as const)
      await mcp.callTool({ name: "log_feeding", arguments: { kind: "formula", amount_ml: ml, at: `${day}T${h}` } });
    for (let k = 0; k < 3 + (i % 3); k++)
      await mcp.callTool({ name: "log_diaper", arguments: { kind: (["wet", "dirty", "both"] as const)[(k + i) % 3], at: `${day}T${String(8 + k * 3).padStart(2, "0")}:30` } });
    if (i % 2 === 0) await mcp.callTool({ name: "log_weight", arguments: { weight_kg: 4.3 - i * 0.03, at: `${day}T10:00` } });
  }
  await mcp.close();

  // report screens: feeding (7 days) from the home card, then diaper, then one day
  await app.click("button:has-text('가족')");
  await app.click(".last:has-text('마지막 수유')");
  await app.waitForSelector("h1:has-text('수유 기록')");
  check(await app.locator("svg[role=img]").count(), "feeding report draws a 7-day chart");
  check(await app.locator("[role=tab][data-state=active]:has-text('양')").count(), "feeding chart starts on amount (ml)");
  await app.click("svg[role=img] >> nth=0", { position: { x: 300, y: 100 } });
  check(/ml/.test((await app.textContent("[aria-live=polite]")) ?? ""), "tapping a day reads its value");
  await shot(page, "6-feeding-report");
  await app.click("[role=tab]:has-text('기저귀')");
  await app.waitForSelector("h1:has-text('기저귀 기록')");
  check(await app.locator("text=소변만").count() && (await app.locator("text=대변만").count()), "diaper chart separates pee and poop");
  await shot(page, "7-diaper-report");
  await app.click("[role=tab]:has-text('몸무게')");
  await app.waitForSelector("h1:has-text('몸무게 기록')");
  await app.waitForSelector("svg[aria-label='몸무게 변화 그래프']"); // drawn once the card's width is known
  check(true, "weight report draws the weighings as a line");
  await shot(page, "7b-weight-report");
  await app.click("[role=tab]:has-text('기저귀')");
  await app.waitForSelector("h1:has-text('기저귀 기록')");
  await app.click("button[aria-pressed]:has-text('오늘')");
  await app.waitForSelector("text=양 많음");
  check(true, "one-day diaper report lists the records");
  await app.click("button[aria-label='기록 화면으로']");
  await app.waitForSelector("h1:has-text('하율')");
  check(true, "back to the record screen");

  // weight: the form starts from the last weighing and tells the change
  await app.click("button:has-text('몸무게 기록')");
  await app.waitForSelector("input[aria-label='몸무게 (kg)']");
  check((await app.inputValue("input[aria-label='몸무게 (kg)']")) === "4.24", "weight form starts from the last weighing");
  await app.click("button[aria-label='50g 늘리기']");
  check(await app.locator("text=지난번 4.24kg보다 +50g").count(), "weight form shows the change");
  await app.click("button:has-text('저장')");
  await app.waitForSelector("button:has-text('몸무게 기록'):has-text('4.29kg')");
  check(true, "a weighing logged from the screen");

  // formula: register a product with cans, open one, add more, then pick it when logging
  const inDays = (n: number) => seoul(new Date(Date.now() + n * 86_400_000));
  await app.click("header button:has-text('분유')");
  await app.waitForSelector("h1:has-text('분유')");
  // the catalog: search, pick (fills can size and mixing ratio), go back, then type one in by hand
  await app.fill(".catalog-picker input[type=search]", "1단계");
  await app.waitForSelector(".catalog-hits button");
  check(true, "catalog search lists products");
  await shot(page, "14-formula-catalog");
  await app.click(".catalog-hits button >> nth=0");
  check((await app.inputValue(".add-product input[placeholder='예: 800']")) !== "", "picking a catalog product fills the can size");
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
  check(true, "product registered with two cans and their expiry");
  check(await app.locator(".product .price:has-text('100ml당 약 573원')").count(), "product shows price and cost per 100ml");
  await app.click(".cans button:has-text('개봉') >> nth=0");
  await app.waitForSelector(".product:has-text('새 통 1개') .opened:has-text('사용 중')");
  check(true, "a can opened from the list");
  await app.click(".product button:has-text('통 추가')");
  await app.fill(".add-cans input[type=date]", inDays(20));
  await app.click(".add-cans button:has-text('추가')");
  await app.waitForSelector(".product:has-text('새 통 2개')");
  check(await app.locator(".formula-alerts:has-text('미개봉')").count(), "can expiring within 30 days is flagged");
  await shot(page, "10-formula");
  await app.click(".product button[aria-label$='수정']");
  check((await app.inputValue(".edit-product input[placeholder='예: 32000']")) === "32000", "edit form shows the saved price");
  await shot(page, "13-formula-edit");
  await app.click(".product button[aria-label$='수정']");
  await app.click("button[aria-label='사용 중인 통 가격 고치기']");
  await app.fill(".can-price input", "25000");
  await app.click(".can-price button:has-text('저장')");
  await app.waitForSelector(".opened .can-price-text:has-text('25,000원')");
  check(await app.locator(".product .price:has-text('100ml당 약 448원')").count(), "pricing the open can changes the cost per 100ml");
  check(await app.locator(".cans .can-price-text:has-text('32,000원')").count() === 2, "new cans keep their own price");
  await app.click("button[aria-label='기록 화면으로']");
  await app.waitForSelector(".formula-warning");
  check(true, "home shows the formula warning");
  await app.click("button:has-text('수유 기록')");
  await app.click("[role=radio]:has-text('분유')");
  check(await app.locator(".products [role=radio][data-state=on]:has-text('앱솔루트')").count(), "feeding form preselects the formula product");
  await shot(page, "11-feed-formula");
  await app.click("button:has-text('저장')");
  await app.waitForSelector("button.row:has-text('분유 · 앱솔루트 명작 2단계')");
  check(true, "formula feeding saved with its product");
  check(await app.locator("button.row:has-text('120ml · 538원')").count(), "formula feeding shows its cost");

  const viaFormula = await open("light", `&tool=manage_formula&args=${encodeURIComponent(JSON.stringify({ action: "list" }))}`);
  await viaFormula.app.waitForSelector(".product:has-text('앱솔루트')");
  const small3 = await viaFormula.app.$$eval("button", (els) =>
    els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().height < 40).map((e) => e.textContent || e.getAttribute("aria-label")),
  );
  check(small3.length === 0, `formula tap targets are at least 40px tall${small3.length ? `: ${small3.join(", ")}` : ""}`);
  check(await fits(viaFormula.app), "formula screen has no horizontal overflow");
  await viaFormula.page.close();

  const viaTool = await open("light", `&tool=get_records&args=${encodeURIComponent(JSON.stringify({ type: "feeding", days: 7 }))}`);
  await viaTool.app.waitForSelector("h1:has-text('수유 기록')");
  check(await viaTool.app.locator("svg[role=img]").count(), "get_records opens the feeding report with a chart");
  const small2 = await viaTool.app.$$eval("button, [role=tab]", (els) =>
    els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().height < 40).map((e) => e.textContent),
  );
  check(small2.length === 0, `report tap targets are at least 40px tall${small2.length ? `: ${small2.join(", ")}` : ""}`);
  check(await fits(viaTool.app), "report has no horizontal overflow");
  await viaTool.page.close();

  // nutrition: a catalog product with label values, one feeding, then the day's report
  const tool = (name: string, args: object) => {
    return open("light", `&tool=${name}&args=${encodeURIComponent(JSON.stringify(args))}`);
  };
  const added = await tool("manage_formula", { action: "add_product", catalog: "aptamil-de-pronutra-1-powder-800" });
  await added.app.waitForSelector(".product:has-text('100ml당 68kcal')");
  check(true, "a catalog product shows its energy");
  await added.page.close();
  await (await tool("log_feeding", { kind: "formula", amount_ml: 200, formula: "압타밀" })).page.close();
  const nutrition = await tool("get_records", { type: "feeding", days: 1 });
  await nutrition.app.waitForSelector(".nutrition:has-text('136kcal')");
  check(/단백질/.test((await nutrition.app.textContent(".nutrition")) ?? ""), "the day's report shows nutrition from the formula");
  check(await fits(nutrition.app), "nutrition has no horizontal overflow");
  await shot(nutrition.page, "15-nutrition");
  await nutrition.app.click("button[aria-pressed]:has-text('7일')");
  await nutrition.app.waitForSelector(".nutrition:has-text('하루 평균 136kcal'):has-text('15g')");
  check((await nutrition.app.locator(".nutrition svg[role=img]").count()) === 0, "a period shows daily averages in numbers, no chart");
  await shot(nutrition.page, "15-nutrition-week");
  await nutrition.page.close();

  // supplements: one tap logs the usual dose, the time opens the record, the report counts days
  await (await tool("manage_supplements", { action: "add", name: "비타민D", unit: "방울", serving: 2, nutrients: { vitamin_d_ug: 10 } })).page.close();
  await (await tool("manage_supplements", { action: "add", name: "유산균", unit: "포", nutrients: { probiotics_cfu: 10 } })).page.close();
  const sup = await open("light");
  await sup.app.click(".supplements button:has-text('먹임') >> nth=0");
  await sup.app.waitForSelector(".supplements button[aria-label^='비타민D'][aria-label$='기록 수정']");
  await sup.app.waitForSelector("button.row:has-text('비타민D · 2방울')");
  check(true, "one tap logs a supplement");
  await shot(sup.page, "16-supplements");
  await sup.app.click(".supplements button[aria-label$='기록 수정']");
  await sup.app.waitForSelector("input[aria-label='먹인 양']");
  await sup.app.click("button[aria-label='줄이기']");
  await sup.app.click("button:has-text('저장')");
  await sup.app.waitForSelector("button.row:has-text('비타민D · 1방울')");
  check(true, "a supplement's dose can be fixed");
  await sup.app.click("button[aria-label='이전 날']");
  await sup.app.click(".supplements:has-text('이 날 영양제') button:has-text('먹임') >> nth=0");
  await sup.app.waitForSelector("input[aria-label='먹인 양']");
  check((await sup.app.locator("input[type=time]").count()) === 1, "an earlier day asks for the time");
  await sup.app.click("button:has-text('저장')");
  await sup.app.waitForSelector("button.row:has-text('비타민D · 2방울')");
  await sup.page.close();
  const supReport = await tool("get_records", { type: "supplement", days: 7 });
  await supReport.app.waitForSelector(".supplement-report:has-text('7일 중 2일')");
  check(await fits(supReport.app), "the supplement report has no horizontal overflow");
  await shot(supReport.page, "17-supplement-report");
  await supReport.page.close();

  await app.click("button:has-text('가족')");
  const small = await app.$$eval("button", (els) =>
    els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().height < 40).map((e) => e.textContent || e.getAttribute("aria-label")),
  );
  check(small.length === 0, `tap targets are at least 40px tall${small.length ? `: ${small.join(", ")}` : ""}`);
  const overflow = await app.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  check(!overflow, "no horizontal overflow at 390px");

  if (SHOTS) {
    const dark = await open("dark");
    await dark.app.waitForSelector("button.row");
    await shot(dark.page, "8-home-dark");
    const darkReport = await open("dark", `&tool=get_records&args=${encodeURIComponent(JSON.stringify({ type: "diaper", days: 7 }))}`);
    await darkReport.app.waitForSelector("svg[role=img]");
    await shot(darkReport.page, "9-diaper-report-dark");
    const darkFormula = await open("dark", `&tool=manage_formula&args=${encodeURIComponent(JSON.stringify({ action: "list" }))}`);
    await darkFormula.app.waitForSelector(".product");
    await shot(darkFormula.page, "12-formula-dark");
  }
  console.log("\nui smoke passed");
} finally {
  await browser.close();
  await vite.close();
}
