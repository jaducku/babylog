/**
 * Smoke test of the MCP App (the in-chat screen) on a phone-sized viewport,
 * through a minimal MCP Apps host (scripts/ui-harness) against a running local stack.
 *
 *   npx tsx scripts/ui-smoke.ts            (SHOTS=<dir> to save screenshots)
 *
 * New account → start a family → log, correct and delete records in place → the records tab (calendar,
 * an earlier day, trends) → the baby tab (facts, measurements, vaccinations) → the rest (formula, family)
 * → the page each tool opens. Claude receives what was done in the screen through updateModelContext.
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
  // The page scrolls inside its frame: stretch the frame so the picture has all of it.
  const frame = page.locator("iframe");
  const before = await frame.evaluate((e) => (e as HTMLElement).style.height);
  // An open sheet is taken as it stands in the frame.
  const tall = await page.frames()[1]!.evaluate(() => (document.querySelector("[data-sheet]") ? 0 : document.querySelector("main")!.scrollHeight - document.querySelector("main")!.clientHeight));
  await frame.evaluate((e, h) => ((e as HTMLElement).style.height = `${e.clientHeight + h}px`), tall);
  await page.screenshot({ path: `${SHOTS}/ui-${name}.png`, fullPage: true });
  await frame.evaluate((e, h) => ((e as HTMLElement).style.height = h), before);
};
/** The tabs are at the bottom edge of the frame, and the frame fits the screen. */
const barFits = (app: Frame) =>
  app.evaluate(() => {
    const bar = document.querySelector("[data-tabbar]")!.getBoundingClientRect();
    return Math.abs(bar.bottom - innerHeight) < 1 && bar.left === 0 && bar.width === innerWidth && innerHeight <= screen.height && document.documentElement.scrollHeight <= innerHeight;
  });
/** No sideways scroll once the screen has slid in; a screen that stays too wide fails. */
const fits = (app: Frame) =>
  app
    .waitForFunction(() => [document.documentElement, document.querySelector("main")!].every((e) => e.scrollWidth <= e.clientWidth), null, { timeout: 3000 })
    .then(() => true, () => false);
const modelContext = (page: Page) => page.evaluate(() => (window as { modelContext?: string }).modelContext ?? "");

/** Goes to a tab, or opens a page inside the one that shows, and waits until the last page is gone. */
const arrive = (app: Frame, page: string) => app.waitForFunction((p) => document.querySelectorAll("[data-page]").length === 1 && document.querySelector(`[data-page=${p}]`), page);
async function tab(app: Frame, name: string) {
  await app.click(`[data-tab=${name}]`);
  await arrive(app, name);
}
async function into(app: Frame, page: string) {
  await app.click(`[data-to=${page}]`);
  await arrive(app, page);
}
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
  check((await app.locator("[data-tabs] [data-tab]").count()) === 4, "family created from the setup screen, and the tabs come with it");

  check(await barFits(app), "the tabs stand at the bottom of a frame that fits the screen");
  // the birth date is asked for where it is missing
  const seoul = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
  const inDays = (n: number) => seoul(new Date(Date.now() + n * 86_400_000));
  await app.click("button:has-text('생일 등록하기')");
  await app.fill(".baby input[type=date]", inDays(-66));
  await app.click(".baby button:has-text('저장')");
  await app.waitForSelector("[data-topbar]:has-text('생후 67일째')");
  check(true, "the birthday is set in the header");

  // formula 120 (defaults)
  await app.click("button[aria-label='수유 기록']");
  await app.click("[role=radio]:has-text('분유')");
  await app.click("[data-sheet] button:has-text('저장')", { clickCount: 2 }); // a second tap while it saves
  await app.waitForSelector(row("120ml"));
  await app.waitForSelector("[data-sheet]", { state: "detached" });
  check((await app.locator(".day button.row").count()) === 1, "a second tap on the button does not save twice");
  check(await app.locator("[role=status]:has-text('기록했어요'):has-text('120ml')").count(), "formula feeding saved with default 120ml, and the screen says so");
  await app.waitForSelector("[data-sheet]", { state: "detached" });
  check(/방금|1분 전/.test((await app.textContent("section[aria-label='지금']"))!), "the top panel counts from the new feeding");

  // breast, left, 15 min
  await app.click("button[aria-label='수유 기록']");
  await app.click("[role=radio]:has-text('직수')");
  await app.click("[role=radio]:has-text('왼쪽')");
  await shot(page, "2-feed-form");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector(row("왼쪽"));
  check(true, "breast feeding saved");

  // next feeding starts from the last one, other side; another button switches the form
  await app.waitForSelector("[data-sheet]", { state: "detached" });
  await app.click("button[aria-label='수유 기록']");
  check(await app.locator("[role=radio][data-state=on]:has-text('직수')").count(), "new feeding form defaults to the last kind");
  check(await app.locator("[role=radio][data-state=on]:has-text('오른쪽')").count(), "new feeding form switches to the other breast");
  check((await app.locator("[data-sheet] .times button").count()) === 3 && (await app.evaluate(() => getComputedStyle(document.querySelector("main")!).overflowY)) === "auto", "the form comes up in a sheet over the page, with steps back in time");
  const [typed, stepped] = [await app.inputValue("[data-sheet] input[type=time]"), await app.click("[data-sheet] button[aria-label='15분 앞으로']").then(() => app.inputValue("[data-sheet] input[type=time]"))];
  const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
  check((mins(typed) - mins(stepped) + 1440) % 1440 === 15, "a tap sets the time a quarter of an hour back");
  await app.click("[data-sheet] button[aria-label='닫기']");
  await app.waitForSelector("[data-sheet]", { state: "detached" });
  check(true, "the sheet closes without saving");
  await app.click("button[aria-label='기저귀 기록']");
  await app.click("[role=radio]:has-text('둘 다')");
  await app.click(".swatches [aria-label='노랑']");
  check(await app.locator(".swatch-label:has-text('노랑')").count(), "selected stool color is named");
  await app.click("[role=radio]:has-text('보통')");
  await app.fill("input[placeholder='선택']", "양 많음");
  await shot(page, "3-diaper-form");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector(row("양 많음"));
  check(true, "diaper with color, texture and memo saved");
  // a slip of the thumb is taken back from the notice
  await app.waitForSelector("[data-sheet]", { state: "detached" });
  await app.click("button[aria-label='기저귀 기록']");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForFunction(() => document.querySelectorAll(".day button.row").length === 4);
  await app.click("[role=status] button:has-text('되돌리기')");
  await app.waitForFunction(() => document.querySelectorAll(".day button.row").length === 3);
  await app.waitForSelector("[role=status]:has-text('기록을 되돌렸어요')");
  check(true, "a record just made is taken back from its notice");
  const times = await app.$$eval(".day button.row", (els) => els.map((e) => /\d\d:\d\d/.exec(e.textContent ?? "")?.[0] ?? ""));
  check(times.length === 3 && times.every((t, i) => i === 0 || times[i - 1]! <= t) && (await app.locator(".day button.row").last().innerText()).includes("양 많음"), "today's records are in the order they happened");
  const ctx = await modelContext(page);
  check(ctx.includes("기록했습니다") && ctx.includes("다시 기록하지 말 것"), "Claude is told what was recorded in the screen");

  // edit in the record's own row, then delete
  await app.click(row("120ml"));
  await app.click("[data-sheet] .stepper button[aria-label='늘리기']");
  await shot(page, "4-edit");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector(row("130ml"));
  await app.waitForSelector("[data-sheet]", { state: "detached" });
  check(true, "record edited in its row");
  await app.click(row("130ml"));
  await app.click("[data-sheet] button:has-text('삭제')");
  await app.click("[data-sheet] button:has-text('정말 삭제')");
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
    if (i % 3 === 0) await mcp.callTool({ name: "log_measurement", arguments: { temperature_c: 36.5 + i * 0.1, height_cm: 57 - i * 0.2, at: `${day}T19:00` } });
  }
  // a day of fever copied from a notebook in one call, and the medicine given
  await mcp.callTool({ name: "log_measurement", arguments: { entries: [["08:00", 37.1], ["14:00", 37.6], ["18:00", 38.3], ["22:00", 37.5]].map(([t, c]) => ({ at: `${inDays(-1)}T${t}`, temperature_c: c })) } });
  await mcp.callTool({ name: "manage_supplements", arguments: { action: "add", name: "해열제", kind: "medicine", unit: "ml", serving: 2.5 } });
  await mcp.callTool({ name: "manage_supplements", arguments: { action: "log", supplement: "해열제", at: `${inDays(-1)}T18:20` } });

  // tabs: today's page gives way to the records, and comes back
  await tab(app, "records");
  check((await app.locator("section[aria-label='지금']").count()) === 0 && (await app.getAttribute("[data-tab=records]", "aria-current")) === "page", "the records tab opens in place of today");
  await tappable(app, "records");
  await app.evaluate(() => document.querySelector("main")!.scrollTo(0, 9999));
  const scrolled = await app.evaluate(() => document.querySelector("main")!.scrollTop);
  check(scrolled > 0 && (await barFits(app)), "a long page scrolls above the tabs, which stay");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ui-28-fit.png` });
  // the whole screen, and back into the chat
  const inline = await app.evaluate(() => innerHeight);
  await app.click("[data-display=inline]");
  await app.waitForSelector("[data-display=fullscreen]");
  await app.waitForFunction((h) => innerHeight === h, page.viewportSize()!.height);
  check(await barFits(app), "the screen can take the whole window, with the tabs at its bottom");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ui-30-fullscreen.png` });
  await app.click("[data-display=fullscreen]");
  await app.waitForSelector("[data-display=inline]");
  await app.waitForFunction((h) => innerHeight === h, inline);
  check(await barFits(app), "and goes back into the chat at the height it had");
  await into(app, "trend");
  check((await app.evaluate(() => document.querySelector("main")!.scrollTop)) === 0, "a page opens at its top");
  await app.click("[data-back]");
  await arrive(app, "records");
  await app.waitForFunction((y) => Math.abs(document.querySelector("main")!.scrollTop - y) < 2, scrolled);
  check(true, "back returns to where the tab was scrolled to");

  // calendar: a week, the week before, the month; a day shows its records and takes new ones
  await app.click("button[aria-label='이전 주']");
  await app.waitForSelector(`[aria-current=date][data-cal-date='${inDays(-7)}']`);
  check((await app.locator("[data-cal-grid] tbody tr").count()) === 1, "the calendar shows a week, and goes back by one");
  await app.waitForSelector(row("160ml"));
  check((await app.locator(".day [aria-label='이 날 기록 추가']").count()) === 1, "an earlier day has its own buttons to record");
  await app.click(".day button[aria-label='기저귀 기록']");
  check(await app.locator(`[data-sheet] label:has-text('${inDays(-7).slice(5).replace("-", "/")} 시각')`).count(), "a record for an earlier day asks for its time");
  await app.click("[data-sheet] button[aria-label='닫기']");
  await shot(page, "5-week");
  await app.click(".calendar button[aria-expanded=false]:has([data-cal-title])");
  await app.waitForFunction(() => document.querySelectorAll("[data-cal-grid] tbody tr").length >= 4);
  check(true, "the calendar unfolds to the month");
  await shot(page, "5-month");
  await app.click(".calendar button[aria-expanded=true]:has([data-cal-title])");
  await app.waitForFunction(() => document.querySelectorAll("[data-cal-grid] tbody tr").length === 1);
  check(true, "and folds back to the week from its title");
  await app.click(".calendar :text-is('오늘')");
  await app.waitForSelector(`[aria-current=date][data-cal-date='${inDays(0)}']`);
  await app.waitForSelector(row("양 많음"));

  // trends
  await into(app, "trend");
  await app.waitForSelector("[data-section=period] svg[aria-label='일별 수유']");
  await app.click("[data-section=period] svg[aria-label='일별 수유']", { position: { x: 80, y: 60 } });
  check(/\d+회 · \d+ml/.test((await app.textContent("[data-section=period] [aria-live=polite]")) ?? ""), "tapping a day of the trend reads its values");
  await app.click("[data-section=period] [role=radio]:has-text('14일')");
  await app.waitForFunction(() => document.querySelector("[data-section=period]")?.textContent?.includes("하루 평균") && document.querySelector("[data-section=period] [data-state=on]")?.textContent === "14일");
  check(true, "the trend covers a longer period");
  await shot(page, "6-trend");
  await app.click("[data-back]:has-text('기록')");
  await arrive(app, "records");
  check(true, "back leads to the tab the page was opened from");

  // measurements: one button, one form for all four; weight starts from the last one, a temperature is read afresh
  await tab(app, "today");
  check((await app.locator("circle[data-ring]").count()) === 2, "the rings fill toward the usual gap");
  await app.click("button[aria-label='측정 기록']");
  check((await app.inputValue("input[aria-label='몸무게 (kg)']")) === "4.24", "weight form starts from the last weighing");
  await app.click("button[aria-label='50g 늘리기']");
  check(await app.locator("text=지난번 4.24kg보다 +50g").count(), "weight form shows the change");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector(row("4.29kg"));
  await app.waitForSelector("[data-sheet]", { state: "detached" });
  await app.click("button[aria-label='측정 기록']");
  await app.click("[data-sheet] [role=radio]:has-text('체온')");
  check((await app.inputValue("input[aria-label='체온 (℃)']")) === "", "the temperature field starts empty");
  check(await app.locator("[data-sheet] button:has-text('저장')").isDisabled(), "nothing to save before a temperature is typed");
  await app.fill("input[aria-label='체온 (℃)']", "98");
  check(await app.locator("text=30 ~ 43℃ 사이로 적어 주세요").count(), "an impossible temperature is pointed out");
  await app.fill("input[aria-label='체온 (℃)']", "38.2");
  await tappable(app, "measurement form");
  await shot(page, "18-temperature-form");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector(row("38.2℃"));
  check((await app.innerText(row("38.2℃"))).includes("38℃ 이상"), "a temperature is logged, and a high one says so in words");
  await shot(page, "19-today");

  // the baby: facts, and the latest of each measurement
  await tab(app, "baby");
  await tappable(app, "baby");
  const facts = "[data-section=profile]";
  await app.click(`${facts} button:has-text('고치기')`);
  await app.click(`${facts} [role=radio]:has-text('여아')`);
  await app.fill(`${facts} input[aria-label='출생 몸무게']`, "32");
  check(await app.locator(`${facts} button:has-text('저장')`).isDisabled(), "an impossible weight at birth is not saved");
  await app.fill(`${facts} input[aria-label='출생 몸무게']`, "3.2");
  await app.fill(`${facts} input[aria-label='출생 키']`, "50.5");
  await tappable(app, "the baby's facts, open");
  await shot(page, "20-baby-edit");
  await app.click(`${facts} button:has-text('저장')`);
  await app.waitForSelector("[data-profile]:has-text('3.2kg'):has-text('50.5cm'):has-text('여아')");
  check(true, "the basic facts are filled in on the baby page");
  const birthField = `${facts} input[aria-label='생일']`;
  await app.click(`${facts} button:has-text('고치기')`);
  await app.focus(birthField);
  await page.keyboard.press("Backspace"); // empties one part of the date only
  check(await app.locator(birthField).evaluate((e: HTMLInputElement) => e.value === "" && e.validity.badInput), "the birthday is half typed");
  await app.click(`${facts} button:has-text('저장')`);
  await app.waitForTimeout(600);
  check(await app.locator(birthField).isVisible(), "a half-typed birthday is not saved");
  await app.fill(birthField, "");
  await app.click(`${facts} button:has-text('저장')`);
  await app.waitForFunction(() => /생일\s*없음/.test(document.querySelector("[data-profile]")?.textContent ?? ""));
  check(true, "a cleared birthday is gone");
  await app.click(`${facts} button:has-text('고치기')`);
  await app.fill(birthField, inDays(-66));
  await app.click(`${facts} button:has-text('저장')`);
  await app.waitForSelector("[data-profile]:has-text('생후 67일째')");
  check(await app.locator("[data-to=weight]:has-text('4.29kg')").count() && await app.locator("[data-to=temperature]:has-text('38.2℃')").count(), "the latest of each measurement is listed");
  await app.waitForTimeout(400);
  await shot(page, "21-baby");
  await into(app, "weight");
  await app.waitForSelector("[data-section=weight] svg[aria-label^='몸무게 변화']");
  check((await app.textContent("[data-section=weight] [data-stats]"))!.includes("출생 때보다") && (await app.textContent("[data-section=weight] [data-line]"))!.includes("출생"), "the weight line starts at birth and says how much was gained");
  check(true, "a measurement opens its own page with the line");
  await shot(page, "22-weight");
  await app.click("[data-back]");
  await arrive(app, "baby");
  await into(app, "temperature");
  await app.click("button:has-text('체온 기록하기')");
  await app.fill("input[aria-label='체온 (℃)']", "37.4");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector("[data-section=temperature] li:has-text('37.4℃')");
  const listed = await app.$$eval("[data-section=temperature] li", (els) => els.map((e) => e.textContent ?? ""));
  check(listed.at(-1)!.includes("37.4℃") && listed.at(-2)!.includes("38.2℃"), "a new temperature is added at the end of its list");
  check(await app.locator("[data-section=temperature] [data-high-line]").count(), "the temperature line has 38℃ drawn in");
  check((await app.locator("[data-section=temperature] [data-dose-mark]").count()) === 1 && (await app.locator("[data-section=temperature] li[data-dose]:has-text('해열제')").count()) === 1, "and the medicine given, on the line and in the list");
  check((await app.textContent("[data-section=temperature] [data-stats]"))!.includes("최고"), "with the highest of the last days");
  await tappable(app, "temperature");
  await shot(page, "23-temperature");
  await app.click("[data-back]");
  await arrive(app, "baby");

  // family: invite
  await tab(app, "more");
  await tappable(app, "more");
  await shot(page, "24-more");
  await into(app, "family");
  await app.click("[data-section=family] button:has-text('가족 초대')");
  await app.waitForSelector(".invite code");
  check(/(\/join\/)?[A-Z0-9]{8}$/.test((await app.textContent(".invite code"))!.trim()), "an invite to send is shown");
  await tappable(app, "family");
  await shot(page, "7-family");

  // vaccinations: due at two months, recorded in place
  await tab(app, "baby");
  await into(app, "vaccines");
  await app.waitForSelector(".todo .shot");
  const before = await app.locator(".todo .shot").count();
  await app.click(".todo .shot button >> nth=0");
  await app.click(".todo button:has-text('맞았어요')");
  await app.waitForFunction((n) => document.querySelectorAll(".todo .shot").length < n, before);
  check(true, "a due vaccination is recorded in its row");
  await app.click("[data-section=vaccines] button:has-text('국가예방접종 전체')");
  await tappable(app, "vaccinations");
  await shot(page, "8-vaccines");

  // formula: register from the catalog list or by hand, open a can, add more
  await tab(app, "more");
  await into(app, "formula");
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

  // a notice leads to its page, and back to today
  await tab(app, "today");
  await app.click(".notices button:has-text('유통기한')");
  await arrive(app, "formula");
  await app.waitForSelector(".product");
  await app.click("[data-back]:has-text('오늘')");
  await arrive(app, "today");
  check(true, "a notice opens its page, and back leads to today");

  await app.click("button[aria-label='수유 기록']");
  await app.click("[role=radio]:has-text('분유')");
  check(await app.locator(".products [role=radio][data-state=on]:has-text('앱솔루트')").count(), "feeding form preselects the formula product");
  await shot(page, "11-feed-formula");
  await app.click("[data-sheet] button:has-text('저장')");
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
      check((await t.app.locator("section[aria-label='지금']").count()) === 0, "manage_formula opens the formula page, with its energy");
      await tappable(t.app, "formula page");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("manage_vaccines", { action: "schedule" });
      await t.app.waitForSelector("[data-section=vaccines] .todo .shot");
      await tappable(t.app, "vaccinations page");
      await tab(t.app, "today");
      await t.app.waitForSelector("section[aria-label='지금']");
      check(true, "manage_vaccines opens the schedule, and the tabs lead on from there");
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
      check(true, "get_records for weight opens the weight page");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("get_records", { type: "temperature", days: 1 });
      await t.app.waitForSelector("[data-page=temperature] svg[aria-label^='체온 변화']");
      check(true, "get_records for temperature opens the temperature page");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("show_baby_log", { date: inDays(-3) });
      await t.app.waitForSelector(`[data-page=records] [aria-current=date][data-cal-date='${inDays(-3)}']`);
      await t.app.waitForSelector(row("36.8℃"));
      check(true, "show_baby_log for a day opens the records tab on it");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("get_records", { date: inDays(-2), days: 1 });
      await t.app.waitForSelector(".day h2:has-text('일 (')");
      await t.app.waitForSelector(row("110ml"));
      check(true, "get_records for one day opens the records tab on that day");
      await t.page.close();
    })(),
  ]);

  const nutrition = await tool("get_records", { type: "feeding", days: 1 });
  await nutrition.app.waitForSelector("section[aria-label='영양']:has-text('136kcal')");
  check(/단백질/.test((await nutrition.app.textContent("section[aria-label='영양']")) ?? ""), "the day shows nutrition from the formula");
  check(await fits(nutrition.app), "the day has no sideways scroll");
  await shot(nutrition.page, "13-day");
  await nutrition.page.close();

  // a conversation opened again hands over the result of the old call: the screen reads what it is now
  const old = await open("light", "&old=1");
  await old.app.waitForSelector(row("200ml"));
  check(true, "an old result is read again as the screen opens");
  await old.page.close();

  // supplements: one tap logs the usual dose; again, or on an earlier day, the form asks
  const sup = await open("light");
  await sup.app.click(".supplements button:has-text('비타민D')");
  await sup.app.waitForSelector(row("비타민D"));
  await sup.app.waitForSelector(".supplements button[aria-label*='비타민D'][aria-label*='더 먹임']");
  check(true, "one tap logs a supplement, and its button shows when");
  await shot(sup.page, "14-home");
  await sup.app.click(".supplements button:has-text('비타민D')");
  await sup.app.waitForSelector("[data-sheet] input[aria-label='먹인 양']");
  check(true, "a second dose is asked about first");
  await sup.app.click("[data-sheet] button[aria-label='닫기']");
  await sup.app.click(row("비타민D"));
  await sup.app.click("[data-sheet] button[aria-label='줄이기']");
  await sup.app.click("[data-sheet] button:has-text('저장')");
  await sup.app.waitForSelector(row("1방울"));
  check(true, "a supplement's dose can be fixed");
  await tab(sup.app, "records");
  await sup.app.click("button[aria-label='이전 주']");
  await sup.app.click(".day .supplements button:has-text('비타민D')");
  await sup.app.waitForSelector("[data-sheet] input[aria-label='먹인 양']");
  check((await sup.app.locator("[data-sheet] input[type=time]").count()) === 1, "an earlier day asks for the time");
  await sup.app.click("[data-sheet] button:has-text('저장')");
  await sup.app.waitForSelector(row("2방울"));
  await tab(sup.app, "today");
  await sup.app.waitForSelector(".supplements button[aria-label*='비타민D'][aria-label*='더 먹임']");
  check(true, "the today tab is today again, whatever day was open");
  await sup.app.click(".supplements button:has-text('해열제')");
  await sup.app.waitForSelector("[data-sheet] input[aria-label='먹인 양']");
  check((await sup.app.inputValue("[data-sheet] input[aria-label='먹인 양']")) === "2.5", "a medicine is never logged by one tap: its dose is asked first");
  await shot(sup.page, "15-medicine-form");
  await sup.app.click("[data-sheet] button[aria-label='닫기']");
  await tappable(sup.app, "today");
  await sup.page.close();
  const supReport = await tool("get_records", { type: "supplement", days: 14 });
  await supReport.app.waitForSelector(".supplement-days:has-text('14일 중 2일')");
  check(await fits(supReport.app), "the supplement trend counts the days");
  check(await supReport.app.locator(".medicine-days:has-text('해열제')").count(), "and medicines have their own days");
  await supReport.page.close();

  // a second baby: tabs above the name switch between them
  const two = await open("light");
  await two.app.waitForSelector("button.row");
  await tab(two.app, "more");
  await into(two.app, "family");
  await two.app.click("[data-section=family] button:has-text('아기 추가')");
  await two.app.fill("[data-section=family] input[aria-label='아기 이름']", "하준");
  await two.app.click("[data-section=family] button:text-is('추가')");
  await two.app.waitForSelector("[data-section=family] li:has-text('하준')");
  await tab(two.app, "today");
  await two.app.click("[role=tab]:has-text('하준')");
  await two.app.waitForSelector("h1:has-text('하준')");
  await two.app.waitForSelector("text=기록이 없어요");
  await two.app.click("button[aria-label='기저귀 기록']");
  await two.app.click("[data-sheet] button:has-text('저장')");
  await two.app.waitForSelector(row("소변"));
  await two.app.click("[role=tab]:has-text('하율')");
  await two.app.waitForSelector(row("비타민D"));
  check(await fits(two.app), "tabs switch between two babies");
  // two babies' weights are two series: their change is told for a chosen baby only
  await mcp.callTool({ name: "log_measurement", arguments: { baby: "하준", weight_kg: 7 } });
  const said = async (args: object) => ((await mcp.callTool({ name: "get_records", arguments: { type: "weight", date: inDays(-10), days: 11, ...args } })).content as { text?: string }[]).map((c) => c.text ?? "").join("\n");
  check(!(await said({})).includes("기간 중 몸무게") && (await said({ baby: "하율" })).includes("기간 중 몸무게"), "a measurement's change is not told across babies");
  await mcp.close();
  await shot(two.page, "16-two-babies");
  await two.page.close();

  if (SHOTS) {
    const dark = await open("dark");
    await dark.app.waitForSelector("button.row");
    await shot(dark.page, "15-home-dark");
    await tab(dark.app, "baby");
    await shot(dark.page, "25-baby-dark");
    await into(dark.app, "temperature");
    await shot(dark.page, "26-temperature-dark");

    const wide = await open("light", "", 1280);
    await wide.app.waitForSelector("button.row");
    await shot(wide.page, "17-home-desktop");
    await wide.page.screenshot({ path: `${SHOTS}/ui-29-fit-desktop.png` });
    await tab(wide.app, "records");
    await shot(wide.page, "27-records-desktop");
  }
  console.log("\nui smoke passed");
} finally {
  await browser.close();
  await vite.close();
}
