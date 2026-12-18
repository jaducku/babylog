/**
 * Smoke test of the MCP App (the in-chat screen) on a phone-sized viewport,
 * through a minimal MCP Apps host (scripts/ui-harness) against a running local stack.
 *
 *   npx tsx scripts/ui-smoke.ts            (SHOTS=<dir> to save screenshots)
 *
 * New account → start a family → log feedings and a diaper → the next feeding form
 * starts from the last one (other breast) → edit, delete → invite code → Claude
 * receives what was done in the screen through updateModelContext.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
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
async function open(theme: "light" | "dark"): Promise<{ page: Page; app: Frame }> {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, locale: "ko-KR" });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`http://localhost:5174/#token=${token}&theme=${theme}&mcp=${encodeURIComponent(MCP_URL)}`);
  await page.waitForFunction(() => (window as { ready?: boolean }).ready === true, null, { timeout: 20_000 });
  const app = page.frames().find((f) => f !== page.mainFrame())!;
  return { page, app };
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ui-${name}.png`, fullPage: true });
};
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

  const small = await app.$$eval("button", (els) =>
    els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().height < 40).map((e) => e.textContent || e.getAttribute("aria-label")),
  );
  check(small.length === 0, `tap targets are at least 40px tall${small.length ? `: ${small.join(", ")}` : ""}`);
  const overflow = await app.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  check(!overflow, "no horizontal overflow at 390px");

  if (SHOTS) {
    const dark = await open("dark");
    await dark.app.waitForSelector("button.row");
    await shot(dark.page, "6-home-dark");
  }
  console.log("\nui smoke passed");
} finally {
  await browser.close();
  await vite.close();
}
