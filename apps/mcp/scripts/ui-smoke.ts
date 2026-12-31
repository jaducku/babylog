/**
 * Smoke test of the MCP App (the in-chat screen) on a phone-sized viewport,
 * through a minimal MCP Apps host (scripts/ui-harness) against a running local stack.
 *
 *   npx tsx scripts/ui-smoke.ts            (SHOTS=<dir> to save screenshots)
 *
 * The view shows one small card for what was asked: now, a day, the trends, a measurement, the baby, the diary,
 * the community, the vaccinations, the formula, the family. New account → start a family → log from the now card → correct and
 * delete in the day card (another day, the calendar, trends) → the baby, family and formula cards, each opened
 * by its tool call → what every tool opens. Claude receives what was done in the screen through updateModelContext.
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

/** Signs a new account up and returns its token. */
function account(): string {
  const out = execFileSync("npx", ["tsx", "scripts/smoke.ts"], {
    env: { ...process.env, PRINT_TOKEN: "1", MCP_URL },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  const token = /TOKEN=(\S+)/.exec(out)?.[1];
  if (!token) throw new Error("no token from smoke.ts");
  return token;
}
const token = account();

const vite = await createServer({
  root: path.join(import.meta.dirname, "ui-harness"),
  configFile: false,
  logLevel: "warn",
  server: { port: 5174, strictPort: true },
});
await vite.listen();

const browser = await chromium.launch();
const shots: [string, string][] = [];
/** `slow`: how long the screen waits for what it reads again, as on a slow line. */
async function open(theme: "light" | "dark", extra = "", width = 390, as = token, slow = 0): Promise<{ page: Page; app: Frame }> {
  const page = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, locale: "ko-KR" });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  if (slow)
    await page.route("**/mcp", async (route) => {
      if (route.request().postData()?.includes("get_dashboard")) await new Promise((r) => setTimeout(r, slow));
      await route.continue();
    });
  await page.goto(`http://localhost:5174/#token=${as}&theme=${theme}&mcp=${encodeURIComponent(MCP_URL)}${extra}`);
  await page.waitForFunction(() => (window as { ready?: boolean }).ready === true, null, { timeout: 20_000 });
  const app = page.frames().find((f) => f !== page.mainFrame())!;
  return { page, app };
}
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(500); // forms unfold and marks move into place
  await page.screenshot({ path: `${SHOTS}/ui-${name}.png`, fullPage: true });
};
/** The frame is as tall as the card in it: nothing scrolls inside, and nothing is left empty below. */
const hugs = (page: Page, app: Frame) =>
  page
    .waitForFunction(
      () => {
        const frame = document.querySelector("iframe")!;
        const doc = frame.contentDocument!;
        const card = doc.querySelector("[data-sheet], main:not([hidden]) [data-page]")?.getBoundingClientRect();
        return !!card && doc.documentElement.scrollHeight <= frame.clientHeight + 1 && frame.clientHeight - card.bottom < 16;
      },
      null,
      { timeout: 3000 },
    )
    .then(() => true, () => false);
/** No sideways scroll; a screen that stays too wide fails. */
const fits = (app: Frame) =>
  app
    .waitForFunction(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth, null, { timeout: 3000 })
    .then(() => true, () => false);
const modelContext = (page: Page) => page.evaluate(() => (window as { modelContext?: string }).modelContext ?? "");

/** Opens a related screen from a line of the one that shows, and waits until the last one is gone. */
const arrive = (app: Frame, page: string) => app.waitForFunction((p) => document.querySelectorAll("[data-page]").length === 1 && document.querySelector(`[data-page=${p}]`), page);
async function into(app: Frame, page: string) {
  await app.click(`[data-to=${page}]`);
  await arrive(app, page);
}
async function back(app: Frame, page: string) {
  await app.click("[data-back]");
  await arrive(app, page);
}
const row = (text: string) => `button.row:has-text('${text}')`;
/** The day's records stay folded under the line that counts them: unfolds them, where they are not yet. */
async function unfold(app: Frame) {
  await app.waitForSelector("[data-list]");
  if ((await app.getAttribute("[data-list]", "aria-expanded")) !== "true") await app.click("[data-list]");
  await app.waitForSelector(".day button.row");
}
/** How many records the now card says today has. */
const count = (n: number) => `[data-to=records] [data-count='${n}']`;
const closed = (app: Frame) => app.waitForSelector("[data-sheet]", { state: "detached" });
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
  check((await app.locator("[data-tabs], [data-tabbar], [data-topbar]").count()) === 0 && (await app.locator("[data-back]").count()) === 0, "family created from the setup screen: the now card, with no tabs and no way back");
  check(await hugs(page, app), "the frame is as tall as the card");

  // the birth date is asked for where it is missing
  const seoul = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
  const inDays = (n: number) => seoul(new Date(Date.now() + n * 86_400_000));
  const label = (n: number) => `${Number(inDays(n).slice(5, 7))}월 ${Number(inDays(n).slice(8))}일`;
  await app.click("button:has-text('생일 등록하기')");
  await app.fill(".baby input[type=date]", inDays(-66));
  await app.click(".baby button:has-text('저장')");
  await app.waitForSelector("[data-unit-head]:has-text('생후 67일째')");
  check(true, "the birthday is set at the top of the card");

  // formula 120 (defaults)
  await app.click("button[aria-label='수유 기록']");
  await app.click("[role=radio]:has-text('분유')");
  check((await app.locator("main[hidden]").count()) === 1 && (await hugs(page, app)), "the form takes the place of the card, and the frame follows it");
  await app.click("[data-sheet] button:has-text('저장')", { clickCount: 2 }); // a second tap while it saves
  await app.waitForSelector("[role=status]:has-text('기록했어요'):has-text('120ml')");
  await closed(app);
  await app.waitForTimeout(600);
  check(await app.locator(count(1)).count(), "formula feeding saved with default 120ml, the screen says so, and a second tap does not save twice");
  check(/방금|1분 전/.test((await app.textContent("section[aria-label='지금']"))!), "the top panel counts from the new feeding");
  {
    const rows = await app.$$eval("section[aria-label='지금'] [data-since]", (els) =>
      els.map((e) => ({ h: Math.round(e.getBoundingClientRect().height), size: getComputedStyle(e.querySelector("[data-elapsed]")!).fontSize, today: e.querySelector("[data-today]")!.textContent ?? "" })),
    );
    check(rows.length === 2 && rows[0]!.h === rows[1]!.h && rows[0]!.size === rows[1]!.size && rows[0]!.today.includes("120ml"), "now is two rows alike, as on the web's home: since the last feeding and the last diaper, each with what today has come to");
    check((await app.innerText("[data-to=records]")).includes("수유 1회 · 기저귀 0회"), "and the line to today's records counts its feedings and diapers");
  }

  // breast, left, 15 min
  await app.click("button[aria-label='수유 기록']");
  await app.click("[role=radio]:has-text('직수')");
  await app.click("[role=radio]:has-text('왼쪽')");
  await shot(page, "2-feed-form");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector(count(2));
  check(true, "breast feeding saved");

  // next feeding starts from the last one, other side; another button switches the form
  await closed(app);
  await app.click("button[aria-label='수유 기록']");
  check(await app.locator("[role=radio][data-state=on]:has-text('직수')").count(), "new feeding form defaults to the last kind");
  check(await app.locator("[role=radio][data-state=on]:has-text('오른쪽')").count(), "new feeding form switches to the other breast");
  check((await app.locator("[data-sheet] .times button").count()) === 3, "the form has steps back in time");
  const [typed, stepped] = [await app.inputValue("[data-sheet] input[type=time]"), await app.click("[data-sheet] button[aria-label='15분 앞으로']").then(() => app.inputValue("[data-sheet] input[type=time]"))];
  const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
  check((mins(typed) - mins(stepped) + 1440) % 1440 === 15, "a tap sets the time a quarter of an hour back");
  await app.click("[data-sheet] button[aria-label='닫기']");
  await closed(app);
  check((await app.locator("main[hidden]").count()) === 0 && (await app.locator(count(2)).count()) === 1, "the form closes without saving, and the card is back");
  await app.click("button[aria-label='기저귀 기록']");
  await app.click("[role=radio]:has-text('둘 다')");
  await app.click(".swatches [aria-label='노랑']");
  check(await app.locator(".swatch-label:has-text('노랑')").count(), "selected stool color is named");
  await app.click("[role=radio]:has-text('보통')");
  await app.fill("input[placeholder='선택']", "양 많음");
  await shot(page, "3-diaper-form");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector(count(3));
  check(true, "diaper with color, texture and memo saved");
  // a slip of the thumb is taken back from the notice
  await closed(app);
  await app.click("button[aria-label='기저귀 기록']");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector(count(4));
  await app.click("[role=status] button:has-text('되돌리기')");
  await app.waitForSelector(count(3));
  await app.waitForSelector("[role=status]:has-text('기록을 되돌렸어요')");
  check(true, "a record just made is taken back from its notice");
  const ctx = await modelContext(page);
  check(ctx.includes("기록했습니다") && ctx.includes("다시 기록하지 말 것"), "Claude is told what was recorded in the screen");
  await tappable(app, "now");
  await shot(page, "14-now");

  // the day's records are a card of their own, opened from the line that counts them
  await into(app, "records");
  await app.waitForSelector("[data-list]");
  check((await app.locator(".day button.row").count()) === 0 && (await app.innerText("[data-list]")).includes("3건"), "the day's records are folded under a line that counts them");
  {
    // the feedings stand down the line of the day, as on the web
    const fed = await app.$$eval(".day [data-feed-line] [data-fed]", (els) => els.map((e) => ({ text: e.querySelector("text")!.textContent ?? "", cy: parseFloat(e.querySelector("circle")!.getAttribute("cy")!) })));
    const at = (t: string) => ((Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))) / 1440) * 100;
    check(fed.length > 0 && fed.some((f) => f.text.includes("120ml")) && fed.every((f) => Math.abs(f.cy - at(/\d\d:\d\d/.exec(f.text)![0])) < 0.01), "the day's feedings are dots down the line of the day, each at its time, with its amount");
    check(/^지금(방금|(\d+시간)?(\d+분)?째)$/.test((await app.textContent(".day [data-feed-line] [data-now-mark]"))!.replace(/\s/g, "")) && (await app.locator(".day [data-track]").count()) === 0, "today's line marks now, and there is no other timeline");
  }
  await unfold(app);
  await app.waitForSelector(row("노랑"));
  const times = await app.$$eval(".day button.row", (els) => els.map((e) => /\d\d:\d\d/.exec(e.textContent ?? "")?.[0] ?? ""));
  check(times.length === 3 && times.every((t, i) => i === 0 || times[i - 1]! <= t) && (await app.locator(".day button.row").last().innerText()).includes("노랑"), "the day's records are in the order they happened");
  check(!(await app.locator(".day").innerText()).includes("양 많음") && (await app.locator("[data-to=diary]:has-text('1건')").count()) === 1, "a record's memo is not on its row: the day counts it with its diary");
  check((await app.locator("section[aria-label='지금']").count()) === 0 && (await app.locator("[data-back]").count()) === 1 && (await hugs(page, app)), "the day replaces the now card, with a way back, and the frame follows");

  // the diary of the day: the memos of its records, and what is written here about the day or a moment of it
  await into(app, "diary");
  await app.waitForSelector("[data-diary-line=memo]:has-text('양 많음')");
  check((await app.locator("[data-diary-line=memo]").innerText()).includes("기저귀") && (await app.locator("[data-diary-line=memo] button").count()) === 0, "the diary reads a record's memo with the record it belongs to, which is corrected elsewhere");
  check(await hugs(page, app), "the diary card is as tall as what is in it");
  await app.click("button:has-text('일기 쓰기')");
  check(await app.locator("[data-sheet] button:has-text('저장')").isDisabled(), "an empty entry cannot be saved");
  await app.fill("[data-sheet] textarea", "처음으로 뒤집었다.\n아빠가 영상으로 남겼다.");
  await shot(page, "28-diary-form");
  check(await hugs(page, app), "the diary form is as tall as what is in it");
  await tappable(app, "diary form");
  await app.click("[data-sheet] button:has-text('저장')");
  await closed(app);
  await app.waitForSelector("[data-diary-line=entry]:has-text('처음으로 뒤집었다.')");
  check((await app.locator("[data-diary] li").first().getAttribute("data-diary-line")) === "entry" && (await app.locator("[data-diary-line=entry]").innerText()).startsWith("일기"), "what is written about the day leads it, without a time");
  check((await modelContext(page)).includes("일기에 썼습니다"), "Claude is told what was written");
  await app.click("button:has-text('일기 쓰기')");
  await app.fill("[data-sheet] textarea", "목욕");
  await app.click("[data-sheet] button:has-text('지금')");
  check(/^\d\d:\d\d$/.test(await app.inputValue("[data-sheet] input[type=time]")), "a moment takes the time now with a tap");
  await app.click("[data-sheet] button:has-text('저장')");
  await closed(app);
  await app.waitForSelector("[data-diary-line=entry]:has-text('목욕')");
  await app.click("[role=status] button:has-text('되돌리기')");
  await app.waitForSelector("[data-diary-line=entry]:has-text('목욕')", { state: "detached" });
  check(true, "an entry just written is taken back from its notice");
  await app.click("[data-diary-line=entry] button");
  check((await app.inputValue("[data-sheet] textarea")).startsWith("처음으로 뒤집었다."), "an entry opens in its form");
  await app.fill("[data-sheet] textarea", "처음으로 뒤집었다!");
  await app.fill("[data-sheet] input[type=time]", "00:05");
  await app.click("[data-sheet] button:has-text('저장')");
  await closed(app);
  await app.waitForSelector("[data-diary-line=entry]:has-text('처음으로 뒤집었다!')");
  check((await app.locator("[data-diary-line=entry]").innerText()).startsWith("00:05"), "an entry is corrected, and given a time");
  await tappable(app, "diary");
  await shot(page, "29-diary");
  await app.click("button[aria-label='전날']");
  await app.waitForSelector("text=이 날 쓴 일기가 없어요");
  check(await app.locator("h1").filter({ hasText: label(-1) }).count(), "the arrows turn the diary a day back");
  await app.click("button[aria-label='다음 날']");
  await app.waitForSelector("[data-diary-line=entry]:has-text('처음으로 뒤집었다!')");
  await back(app, "records");
  await app.waitForSelector("[data-to=diary]:has-text('2건')");
  check(true, "back leads to the day, which counts what was written");

  // edit in the record's own row, then delete
  await unfold(app);
  await app.click(row("120ml"));
  await app.click("[data-sheet] .stepper button[aria-label='늘리기']");
  await shot(page, "4-edit");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector(row("130ml"));
  await closed(app);
  check(true, "record edited from its row");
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

  // the day before, by the arrow: its feedings down the line, its records on request
  await app.click("button[aria-label='전날']");
  await app.waitForSelector(`[data-day-title]:has-text('${label(-1)}')`);
  await app.waitForSelector(row("38.3℃"));
  await app.click("[data-list]");
  await app.waitForSelector(".day button.row", { state: "detached" });
  {
    const line = ".day [data-feed-line]";
    const gaps = await app.$$eval(`${line} [data-gap]`, (els) => els.map((e) => e.textContent!.trim()));
    check((await app.locator(`${line} [data-fed]`).count()) === 3 && (await app.locator(`${line} [data-now-mark]`).count()) === 0 && (await hugs(page, app)), "an earlier day has its feedings down the line and no now, in a frame as tall as the card");
    check(gaps.length > 0 && gaps.every((g) => /^텀 (\d+시간( \d+분)?|\d+분)$/.test(g)), "the line tells the time since the feeding before");
    // Words on the line do not run into each other or into the gap at the far end.
    const clear = await app.$$eval(`${line} [data-fed]`, (els) =>
      els.every((e) => {
        const [words, gap] = [e.querySelector("text")!.getBoundingClientRect(), e.querySelector("[data-gap]")?.getBoundingClientRect()];
        return !gap || words.right + 4 <= gap.left;
      }),
    );
    check(clear, "the words of a feeding stand clear of its gap");
  }
  await tappable(app, "day");
  await shot(page, "5-day");
  await unfold(app);
  await app.waitForSelector(row("100ml"));
  check((await app.locator(".day button.row").count()) > 5 && (await hugs(page, app)), "the day's records unfold on request, all of them, in a frame that grows with them");
  {
    const gaps = await app.$$eval(".day button.row [data-gap]", (els) => els.map((e) => e.textContent!.trim()));
    check(gaps.length > 0 && gaps.every((g) => /^텀 (\d+시간( \d+분)?|\d+분)$/.test(g)), "a feeding tells the time since the feeding before it");
    check((await app.locator(".day button.row:has-text('기저귀') [data-gap]").count()) === 0, "a diaper does not");
    await shot(page, "5-day-all");
  }
  check(await app.locator("button[aria-label='다음 날']").isEnabled(), "the next day can be gone to from an earlier one");

  // the month unfolds from the date; a day picked there shows its records and takes new ones
  await app.click("[data-day-title]");
  await app.waitForSelector("[data-cal-grid]");
  check((await app.locator("[data-cal-grid] tbody tr").count()) >= 4 && (await hugs(page, app)), "the date unfolds the month");
  await shot(page, "5-month");
  if (inDays(-7).slice(0, 7) !== inDays(-1).slice(0, 7)) await app.click("[data-cal-link=prev][aria-label^='이전']");
  await app.click(`[data-cal-date='${inDays(-7)}']`);
  await app.waitForSelector(`[data-day-title]:has-text('${label(-7)}')`);
  await app.waitForSelector("[data-cal-grid]", { state: "detached" });
  check(true, "a day picked in the month opens, and the month folds away");
  await app.click("[data-add]:has-text('이 날 기록 추가')");
  await app.click(".day button[aria-label='기저귀 기록']");
  check(await app.locator(`[data-sheet] label:has-text('${inDays(-7).slice(5).replace("-", "/")} 시각')`).count(), "a record for an earlier day asks for its time");
  await app.click("[data-sheet] button[aria-label='닫기']");
  await closed(app);

  // trends
  await into(app, "trend");
  await app.waitForSelector("[data-section=period] svg[aria-label='일별 수유']");
  await app.click("[data-section=period] svg[aria-label='일별 수유']", { position: { x: 80, y: 60 } });
  check(/\d+ml · \d+회/.test((await app.textContent("[data-section=period] [aria-live=polite]")) ?? ""), "tapping a day of the trend reads its values, the amount its bars are of first");
  await app.click("[data-section=period] [role=radio]:has-text('14일')");
  await app.waitForFunction(() => document.querySelector("[data-section=period]")?.textContent?.includes("하루 평균") && document.querySelector("[data-section=period] [data-state=on]")?.textContent === "14일");
  check(true, "the trend covers a longer period");
  await tappable(app, "trend");
  await shot(page, "6-trend");
  await back(app, "records");
  await app.waitForSelector(`[data-day-title]:has-text('${label(-7)}')`);
  await back(app, "today");
  await app.waitForSelector(count(2));
  check((await app.locator("[data-back]").count()) === 0, "back leads to the day, then to now, which is about today again");

  // measurements: one button, one form for all four; weight starts from the last one, a temperature is read afresh
  check((await app.locator("circle[data-ring]").count()) === 2, "the rings fill toward the usual gap");
  await app.click("button[aria-label='측정 기록']");
  check((await app.inputValue("input[aria-label='몸무게 (kg)']")) === "4.24", "weight form starts from the last weighing");
  await app.click("button[aria-label='50g 늘리기']");
  check(await app.locator("text=지난번 4.24kg보다 +50g").count(), "weight form shows the change");
  await app.click("[data-sheet] button:has-text('저장')");
  await app.waitForSelector("[role=status]:has-text('4.29kg')");
  await closed(app);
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
  await app.waitForSelector(count(4));
  await into(app, "records");
  await unfold(app);
  check((await app.innerText(row("38.2℃"))).includes("38℃ 이상"), "a temperature is logged, and a high one says so in words");
  await shot(page, "19-today");

  // what each call opens: the tool call says which card
  const tool = (name: string, args: object, theme: "light" | "dark" = "light") => open(theme, `&tool=${name}&args=${encodeURIComponent(JSON.stringify(args))}`);

  // the baby: facts, and the latest of each measurement
  {
    const { page, app } = await tool("show_baby_log", { view: "baby" });
    await arrive(app, "baby");
    check((await app.locator("section[aria-label='지금'], [data-back]").count()) === 0 && (await hugs(page, app)), "show_baby_log(view=baby) opens the baby card alone");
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
    check(true, "the basic facts are filled in on the baby card");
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
    check(true, "a measurement opens its own card with the line");
    await shot(page, "22-weight");
    await back(app, "baby");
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
    await back(app, "baby");

    // vaccinations: due at two months, recorded in place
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
    await page.close();
  }

  // family: invite
  {
    const { page, app } = await tool("show_baby_log", { view: "family" });
    await arrive(app, "family");
    await app.click("[data-section=family] button:has-text('가족 초대')");
    await app.waitForSelector(".invite code");
    check(/(\/join\/)?[A-Z0-9]{8}$/.test((await app.textContent(".invite code"))!.trim()), "show_baby_log(view=family) opens the family card, where an invite to send is made");
    check((await app.locator("[data-section=family] .members li:has-text('관리자')").count()) === 1, "and the members are listed with their part, as on the web");
    await tappable(app, "family");
    await shot(page, "7-family");
    await page.close();
  }

  // formula: register from the catalog list or by hand, open a can, add more
  {
    const { page, app } = await tool("show_baby_log", { view: "formula" });
    await arrive(app, "formula");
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
    check(await app.locator(".cans li:has-text('D-10') .text-destructive").count(), "can expiring within 30 days is flagged on its own line");
    check((await app.locator(".formula-alerts").count()) === 0, "and not a second time above the products");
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
    check(await hugs(page, app), "the formula card is as tall as what is in it");
    await shot(page, "10-formula");
    await page.close();
  }

  // a line of the now card leads to what it is about, and back
  {
    const { page, app } = await open("light");
    await app.click(".links button:has-text('유통기한')");
    await arrive(app, "formula");
    await app.waitForSelector(".product");
    await back(app, "today");
    check(true, "a notice opens its card, and back leads to now");

    await app.click("button[aria-label='수유 기록']");
    await app.click("[role=radio]:has-text('분유')");
    check(await app.locator(".products [role=radio][data-state=on]:has-text('앱솔루트')").count(), "feeding form preselects the formula product");
    await shot(page, "11-feed-formula");
    await app.click("[data-sheet] button:has-text('저장')");
    await closed(app);
    await into(app, "records");
    await unfold(app);
    await app.waitForSelector(row("앱솔루트 명작 2단계"));
    check((await app.locator(row("538원")).count()) === 0 && (await app.locator(":text('분유 비용 538원')").count()) > 0, "formula feeding saved with its product; its cost is in the day's total, not on its line");
    await page.close();
  }

  // what the other tools open
  await mcp.callTool({ name: "manage_supplements", arguments: { action: "add", name: "비타민D", unit: "방울", serving: 2, nutrients: { vitamin_d_ug: 10 } } });
  await mcp.callTool({ name: "manage_supplements", arguments: { action: "add", name: "유산균", unit: "포", nutrients: { probiotics_cfu: 10 } } });
  await mcp.callTool({ name: "manage_formula", arguments: { action: "add_product", catalog: "aptamil-de-pronutra-1-powder-800" } });
  await mcp.callTool({ name: "log_feeding", arguments: { kind: "formula", amount_ml: 200, formula: "압타밀" } });

  await Promise.all([
    (async () => {
      const t = await tool("show_baby_log", { view: "formula" });
      await t.app.waitForSelector(".product:has-text('100ml당 68kcal')");
      check((await t.app.locator("section[aria-label='지금'], [data-back]").count()) === 0, "view=formula opens the formula card alone, with its energy");
      await tappable(t.app, "formula card");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("show_baby_log", { view: "vaccines" });
      await t.app.waitForSelector("[data-section=vaccines] .todo .shot");
      await tappable(t.app, "vaccinations card");
      check((await t.app.locator("section[aria-label='지금'], [data-back]").count()) === 0, "view=vaccines opens the schedule alone");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("show_baby_log", { view: "trend", type: "feeding", days: 7 });
      await t.app.waitForSelector("h1:has-text('수유 추이')");
      await t.app.waitForSelector("svg[aria-label='일별 수유']");
      const period = (await t.app.textContent(".period")) ?? "";
      check((await t.app.locator("svg[aria-label='일별 기저귀']").count()) === 0 && period.includes("기록한 날의 하루 평균(오늘 제외)"), "view=trend opens the trend of that type");
      // Today's energy (136kcal so far) is of a day that is not over: it is not taken for an average.
      check(!period.includes("136kcal"), "an average leaves out today, which is not over");
      await tappable(t.app, "trend");
      check(await hugs(t.page, t.app), "the trend card is as tall as what is in it");
      await shot(t.page, "12-trend-feeding");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("show_baby_log", { view: "weight" });
      await t.app.waitForSelector("[data-page=weight] svg[aria-label^='몸무게 변화']");
      check((await t.app.locator("[data-back]").count()) === 0, "view=weight opens the weight card");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("show_baby_log", { view: "temperature" });
      await t.app.waitForSelector("[data-page=temperature] svg[aria-label^='체온 변화']");
      check(true, "view=temperature opens the temperature card");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("show_baby_log", { date: inDays(-3) });
      await t.app.waitForSelector(`[data-page=records] [data-day-title]:has-text('${label(-3)}')`);
      await unfold(t.app);
      await t.app.waitForSelector(row("36.8℃"));
      check((await t.app.locator("[data-back]").count()) === 0, "show_baby_log for a day opens the day card on it");
      await t.page.close();
    })(),
    (async () => {
      const t = await tool("show_baby_log", { view: "day" });
      await t.app.waitForSelector(`[data-page=records] [data-day-title]:has-text('오늘')`);
      check(await t.app.locator("button[aria-label='다음 날']").isDisabled(), "view=day opens today's records, which have no next day");
      await t.page.close();
    })(),
    (async () => {
      // a conversation from before the tools were sorted hands over the result of a tool that had a screen of its own
      const t = await tool("get_records", { date: inDays(-2), days: 1 });
      await t.app.waitForSelector(`.day [data-day-title]:has-text('${label(-2)}')`);
      await unfold(t.app);
      await t.app.waitForSelector(row("150ml"));
      check(true, "an older result of get_records still opens its day");
      await t.page.close();
    })(),
  ]);

  const nutrition = await tool("show_baby_log", { view: "day" });
  await nutrition.app.click("[data-intake]:has-text('136kcal')");
  await nutrition.app.waitForSelector("section[aria-label='영양']:has-text('136kcal')");
  check(/단백질/.test((await nutrition.app.textContent("section[aria-label='영양']")) ?? ""), "the day's intake unfolds from its line, from the formula");
  check(await fits(nutrition.app), "the day has no sideways scroll");
  await shot(nutrition.page, "13-day");
  await nutrition.page.close();

  // the diary card on its own, and an entry deleted from its form
  const diary = await tool("show_baby_log", { view: "diary" });
  await diary.app.waitForSelector("[data-page=diary] [data-diary-line=entry]:has-text('처음으로 뒤집었다!')");
  check((await diary.app.locator("[data-back]").count()) === 0 && (await diary.app.locator("button[aria-label='다음 날']").isDisabled()), "view=diary opens today's diary alone");
  await diary.app.click("[data-diary-line=entry] button");
  await diary.app.click("[data-sheet] button:has-text('삭제')");
  await diary.app.click("[data-sheet] button:has-text('정말 삭제')");
  await diary.app.waitForSelector("[data-diary-line=entry]", { state: "detached" });
  check((await modelContext(diary.page)).includes("일기를 지웠습니다"), "an entry is deleted from its form, and Claude told");
  await mcp.callTool({ name: "manage_diary", arguments: { action: "write", entries: [{ text: "처음으로 뒤집었다!\n아빠가 영상으로 남겼다.", date: inDays(0) }, { text: "목욕", at: "00:10" }] } });
  await diary.page.close();

  // the community card: a nickname first; then a post that shares the day is written, opened with its comments, liked, answered and deleted
  const comm = await tool("show_baby_log", { view: "community" });
  await comm.app.waitForSelector("[data-page=community] [data-nickname-form]");
  check((await comm.app.locator("button:has-text('글쓰기')").count()) === 0 && (await comm.app.locator("[data-back]").count()) === 0, "view=community opens the community alone, and nothing is written before a nickname is chosen");
  const nick = `화면${String(Date.now()).slice(-6)}`;
  await comm.app.fill("[data-nickname-form] input", nick);
  await comm.app.click("[data-nickname-form] button[type=submit]");
  await comm.app.waitForSelector(`[data-unit-head]:has-text('${nick}')`);
  /** A notice has its place under the card for a few seconds: the card is measured once it has left. */
  const quiet = () => comm.app.waitForFunction(() => !document.querySelector("[role=status]")?.childElementCount, null, { timeout: 10_000 });
  await quiet();
  await comm.app.click("button:has-text('글쓰기')");
  // Everyone's posts are in the list, those of earlier runs too: this one is told by its writer's name.
  await comm.app.fill("[data-sheet] textarea", `${nick}의 글\n오늘 하루를 나눠요.`);
  await comm.app.click("[data-sheet] [role=radio]:has-text('하루 기록')");
  await comm.app.waitForSelector("[data-sheet] [data-share-note]");
  await shot(comm.page, "32-community-form");
  check(await hugs(comm.page, comm.app), "the post form is as tall as what is in it");
  await tappable(comm.app, "post form");
  await comm.app.click("[data-sheet] button:has-text('올리기')");
  await closed(comm.app);
  const mine = `[data-posts] [data-post]:has-text('${nick}의 글')`;
  await comm.app.waitForSelector(mine);
  const listed = await comm.app.locator(mine).first().innerText();
  check(listed.startsWith(nick) && /생후 \d+일째/.test(listed) && listed.includes("수유") && !listed.includes("하율"), "a post is written with the day's records: under the nickname, with the baby's age and not its name");
  check((await modelContext(comm.page)).includes("커뮤니티에 글을 올렸습니다"), "and Claude is told");
  await tappable(comm.app, "community");
  await shot(comm.page, "33-community");
  await comm.app.locator(mine).first().click();
  await comm.app.waitForSelector("[data-section=post] [data-shared=day] [data-feed-line]");
  check((await comm.app.locator("[data-back]").count()) === 1 && (await comm.app.locator("[data-section=community]").count()) === 0, "a post opens in the place of the list, with a way back");
  await comm.app.click("[data-section=post] > [data-post] [data-like]");
  await comm.app.waitForSelector("[data-section=post] > [data-post] [data-like][aria-pressed=true]:has-text('1')");
  await comm.app.click("button:has-text('댓글 쓰기')");
  await comm.app.fill("[data-sheet] textarea", "첫 댓글");
  await comm.app.click("[data-sheet] button:has-text('등록')");
  await closed(comm.app);
  await comm.app.waitForSelector("[data-comment]:has-text('첫 댓글')");
  await comm.app.click("[data-comment] [data-reply]");
  await comm.app.fill("[data-sheet] textarea", "첫 답글");
  await comm.app.click("[data-sheet] button:has-text('등록')");
  await closed(comm.app);
  await comm.app.waitForSelector("[data-replies][open] [data-comment]:has-text('첫 답글')");
  check((await comm.app.locator("[data-replies] summary").innerText()).includes("답글 1개") && (await comm.app.locator("[data-unit-head]").innerText()).includes("댓글 2개"), "a reply lies under its comment, folded behind their count");
  await quiet();
  check(await hugs(comm.page, comm.app), "the post card is as tall as what is in it");
  await tappable(comm.app, "community post");
  await shot(comm.page, "34-community-post");
  await comm.app.click("[data-section=post] > [data-post] button:has-text('삭제')");
  await comm.app.click("[data-sheet] button:has-text('삭제')");
  await comm.app.click("[data-sheet] button:has-text('정말 삭제')");
  await comm.app.waitForSelector("[data-section=community]");
  await comm.app.waitForSelector(mine, { state: "detached" });
  check((await comm.app.locator("[data-back]").count()) === 0, "one's own post is deleted, and the list is back without it");
  await mcp.callTool({ name: "manage_community", arguments: { action: "post", text: "밤에 다섯 시간을 내리 잤어요!\n다들 언제부터 통잠 잤나요?", share_day: inDays(0) } });
  await comm.page.close();

  // a conversation opened again hands over the result of the old call: the screen reads what it is now
  const old = await open("light", "&old=1");
  await old.app.waitForFunction(() => Number(document.querySelector<HTMLElement>("[data-to=records] [data-count]")?.dataset.count) > 0);
  check(true, "an old result is read again as the screen opens");
  await old.page.close();
  // a day card kept from before there was a diary has none in its result: it is drawn all the same, then read again
  const oldDay = await open("light", `&old=1&tool=show_baby_log&args=${encodeURIComponent(JSON.stringify({ view: "day" }))}`, 390, token, 3000);
  await oldDay.app.waitForSelector("[data-page=records] [data-to=diary]:has-text('쓰기')", { timeout: 2500 });
  check(true, "a day card from before the diary is drawn from its old result, which has none");
  await oldDay.app.waitForSelector("[data-page=records] [data-to=diary]:has-text('건')", { timeout: 10_000 });
  check(true, "and counts what was written once it has read again");
  await oldDay.page.close();

  // supplements: one tap logs the usual dose; again, or on an earlier day, the form asks
  const sup = await open("light");
  await sup.app.click(".supplements button:has-text('비타민D')");
  await sup.app.waitForSelector(".supplements button[aria-label*='비타민D'][aria-label*='더 먹임']");
  check(await sup.app.locator("[role=status]:has-text('비타민D')").count(), "one tap logs a supplement, and its button shows when");
  await sup.app.click(".supplements button:has-text('비타민D')");
  await sup.app.waitForSelector("[data-sheet] input[aria-label='먹인 양']");
  check(true, "a second dose is asked about first");
  await sup.app.click("[data-sheet] button[aria-label='닫기']");
  await into(sup.app, "records");
  await unfold(sup.app);
  await sup.app.click(row("비타민D"));
  await sup.app.click("[data-sheet] button[aria-label='줄이기']");
  await sup.app.click("[data-sheet] button:has-text('저장')");
  await sup.app.waitForSelector(row("1방울"));
  check(true, "a supplement's dose can be fixed");
  await sup.app.click("button[aria-label='전날']");
  await sup.app.waitForSelector(`[data-day-title]:has-text('${label(-1)}')`);
  await sup.app.click("[data-add]");
  await sup.app.click(".day .supplements button:has-text('비타민D')");
  await sup.app.waitForSelector("[data-sheet] input[aria-label='먹인 양']");
  check((await sup.app.locator("[data-sheet] input[type=time]").count()) === 1, "an earlier day asks for the time");
  await sup.app.click("[data-sheet] button:has-text('저장')");
  await sup.app.waitForSelector(row("2방울"));
  await back(sup.app, "today");
  await sup.app.waitForSelector(".supplements button[aria-label*='비타민D'][aria-label*='더 먹임']");
  check(true, "now is about today again, whatever day was open");
  await sup.app.click(".supplements button:has-text('해열제')");
  await sup.app.waitForSelector("[data-sheet] input[aria-label='먹인 양']");
  check((await sup.app.inputValue("[data-sheet] input[aria-label='먹인 양']")) === "2.5", "a medicine is never logged by one tap: its dose is asked first");
  await shot(sup.page, "15-medicine-form");
  await sup.app.click("[data-sheet] button[aria-label='닫기']");
  await tappable(sup.app, "now");
  await sup.page.close();
  const supReport = await tool("show_baby_log", { view: "trend", type: "supplement", days: 14 });
  await supReport.app.waitForSelector(".supplement-days:has-text('14일 중 2일')");
  check(await fits(supReport.app), "the supplement trend counts the days");
  check(await supReport.app.locator(".medicine-days:has-text('해열제')").count(), "and medicines have their own days");
  await supReport.page.close();

  // a second baby: added in the family card, then tabs in the cards switch between them
  const fam = await tool("show_baby_log", { view: "family" });
  await fam.app.click("[data-section=family] button:has-text('아기 추가')");
  await fam.app.fill("[data-section=family] input[aria-label='아기 이름']", "하준");
  await fam.app.click("[data-section=family] button:text-is('추가')");
  await fam.app.waitForSelector("[data-section=family] li:has-text('하준')");
  await fam.page.close();
  const two = await open("light");
  await two.app.click("[role=tab]:has-text('하준')");
  await two.app.waitForSelector("h1:has-text('하준')");
  await two.app.waitForSelector(count(0));
  await two.app.click("button[aria-label='기저귀 기록']");
  await two.app.click("[data-sheet] button:has-text('저장')");
  await two.app.waitForSelector(count(1));
  await two.app.click("[role=tab]:has-text('하율')");
  await two.app.waitForSelector("h1:has-text('하율')");
  check(await fits(two.app), "tabs switch between two babies");
  // two babies' weights are two series: their change is told for a chosen baby only
  await mcp.callTool({ name: "log_measurement", arguments: { baby: "하준", weight_kg: 7 } });
  const said = async (args: object) => ((await mcp.callTool({ name: "get_records", arguments: { type: "weight", date: inDays(-10), days: 11, ...args } })).content as { text?: string }[]).map((c) => c.text ?? "").join("\n");
  check(!(await said({})).includes("기간 중 몸무게") && (await said({ baby: "하율" })).includes("기간 중 몸무게"), "a measurement's change is not told across babies");
  await mcp.close();
  await shot(two.page, "16-two-babies");
  await two.page.close();

  // someone without a family asks for a card: the family is set up first, then the card asked for shows
  const fresh = await open("light", `&tool=show_baby_log&args=${encodeURIComponent(JSON.stringify({ view: "trend" }))}`, 390, account());
  await fresh.app.fill("input[placeholder='아기 이름']", "새봄");
  await fresh.app.click("button:has-text('시작하기')");
  await fresh.app.waitForSelector("[data-section=period] [role=radio][data-state=on]:has-text('7일')");
  check((await fresh.app.locator("[data-section=period] [aria-label='불러오는 중']").count()) === 0, "the card asked for before there was a family is drawn once the family is set up");
  await fresh.page.close();

  if (SHOTS) {
    const dark = await open("dark");
    await dark.app.waitForSelector("section[aria-label='지금']");
    await shot(dark.page, "15-now-dark");
    await into(dark.app, "records");
    await shot(dark.page, "25-day-dark");
    await into(dark.app, "diary");
    await dark.app.waitForSelector("[data-diary-line=entry]");
    await shot(dark.page, "30-diary-dark");
    const darkComm = await tool("show_baby_log", { view: "community" }, "dark");
    await darkComm.app.waitForSelector("[data-posts] [data-post]");
    await shot(darkComm.page, "35-community-dark");
    const darkBaby = await tool("show_baby_log", { view: "baby" }, "dark");
    await into(darkBaby.app, "temperature");
    await shot(darkBaby.page, "26-temperature-dark");

    const wide = await open("light", "", 1280);
    await wide.app.waitForSelector("section[aria-label='지금']");
    await shot(wide.page, "17-now-desktop");
    await into(wide.app, "records");
    await shot(wide.page, "27-day-desktop");
    await into(wide.app, "diary");
    await wide.app.waitForSelector("[data-diary-line=entry]");
    await shot(wide.page, "31-diary-desktop");
  }
  console.log("\nui smoke passed");
} finally {
  await browser.close();
  await vite.close();
}
