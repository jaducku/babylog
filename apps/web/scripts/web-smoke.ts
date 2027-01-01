/**
 * Smoke test of the user web app and the admin portal against a running local stack
 * (all four apps running, plus docker compose).
 *
 *   npm run smoke            (in apps/web)
 *
 * 1. Sign up through the web app → empty report; the admin portal refuses the account.
 * 2. Run apps/mcp's smoke.ts as the same user (creates a family and records over MCP).
 * 3. Report shows the records and the diary. The community: read and written by two members, a post reported.
 *    Installed app: new records only on a pull, the calendar and reopening work offline, logout deletes them.
 * 4. Grant the realm role `admin` (Keycloak admin API), log in to the admin portal → every
 *    observation page renders and none contains the baby's name, the memo or the user's email;
 *    account management lists the account by email; a program added in the portal can register with Keycloak at once;
 *    the reported post is hidden and shown again.
 *    Access tokens: made and revoked on the web, used over MCP, refused for a suspended account.
 *
 * Env: BASE (http://localhost:3002), ADMIN (http://localhost:3003), MCP_URL (http://localhost:3000/mcp), ADMIN_MCP_URL (http://localhost:3001/mcp),
 *      KC_URL (http://localhost:8180), KC_ADMIN / KC_ADMIN_PASSWORD (admin/admin).
 */
import { execFileSync } from "node:child_process";
import { chromium, type Page } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:3002";
const ADMIN = process.env.ADMIN ?? "http://localhost:3003";
const MCP_URL = process.env.MCP_URL ?? "http://localhost:3000/mcp";
const ADMIN_MCP_URL = process.env.ADMIN_MCP_URL ?? "http://localhost:3001/mcp";
const KC = process.env.KC_URL ?? "http://localhost:8180";
const email = `web-${Date.now()}@example.com`;
const password = "Smoke-test-123!";

function check(cond: unknown, what: string) {
  if (!cond && process.env.SOFT) return console.log(`not ok - ${what}`);
  if (!cond) throw new Error(`FAIL: ${what}`);
  console.log(`ok - ${what}`);
}

async function text(page: Page) {
  return page.locator("body").innerText();
}

/** Every control can be hit with a thumb. A checkbox or radio is as big as its label. */
async function tappable(page: Page, what: string) {
  const small = await page.$$eval("a, button, select, summary, label:has(input), input:not([type=hidden], label input)", (els) =>
    els
      .map((e) => ({ r: e.getBoundingClientRect(), name: e.getAttribute("aria-label") || e.textContent?.trim() || e.getAttribute("name") }))
      .filter(({ r }) => r.width > 0 && r.height > 0 && (r.width < 43.9 || r.height < 43.9))
      .map(({ r, name }) => `${name} ${Math.round(r.width)}×${Math.round(r.height)}`),
  );
  check(small.length === 0, `${what}: tap targets are at least 44px${small.length ? `: ${small.join(", ")}` : ""}`);
}

/** Fill the Keycloak login form if it shows (an existing Keycloak session skips it). */
async function keycloakLogin(page: Page, base: string) {
  await page.waitForURL((u) => u.toString().startsWith(base) || u.toString().startsWith(KC));
  if (page.url().startsWith(base)) return;
  await page.waitForSelector("#kc-form-login");
  await page.fill("#username", email);
  await page.fill("#password", password);
  await page.click("[type=submit]");
  await page.waitForURL((u) => u.toString().startsWith(base));
}

const browser = await chromium.launch();
const page = await browser.newPage({ locale: "ko-KR" });

/** The Keycloak page that is open, on a phone and on a desktop. */
async function loginShots(name: string) {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await tappable(page, name);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} has no horizontal overflow at 390px`);
  for (const [w, h, tag] of [[390, 844, "m"], [1280, 900, "d"]] as const) {
    if (!process.env.SHOTS) break;
    await page.setViewportSize({ width: w, height: h });
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: `${process.env.SHOTS}/web-${tag}-${scheme}-${name}.png`, fullPage: true, animations: "disabled" });
    }
  }
  await page.emulateMedia({ colorScheme: null });
  await page.setViewportSize(size);
}

// 1. sign up
await page.goto(BASE);
check((await text(page)).includes("회원가입"), "landing page offers sign-up");
check((await text(page)).includes(MCP_URL), "landing page shows the connector URL");
await page.click("a[href='/signup']");
await page.waitForSelector("#kc-register-form");
check(await page.locator("link[href*='/css/login.']").count(), "Keycloak serves the baby-log login theme");
check(!(await page.locator("#lastName").count()), "sign-up asks for one name field");
await loginShots("signup");
await page.fill("#email", email);
await page.fill("#password", password);
await page.fill("#password-confirm", password);
if (await page.locator("#firstName").count()) await page.fill("#firstName", "웹");
if (await page.locator("#lastName").count()) await page.fill("#lastName", "테스트");
await page.click("[type=submit]");
await page.waitForURL((u) => u.origin === BASE && u.pathname === "/app");
check((await text(page)).includes("아직 기록이 없어요"), "new account sees the empty report");
await page.goto(ADMIN);
await keycloakLogin(page, ADMIN);
check((await text(page)).includes("권한이 없습니다"), "admin portal refuses an account without the admin role");
await page.click("button:has-text('로그아웃')");
await page.waitForURL((u) => u.toString().startsWith(KC)); // signed out, the portal goes straight to the login
await page.goto(`${BASE}/login`);
await keycloakLogin(page, BASE);

// 2. records over MCP as the same user
execFileSync("npx", ["tsx", "scripts/smoke.ts", email, password], {
  cwd: new URL("../../mcp/", import.meta.url),
  env: { ...process.env, LOGIN: "1", MCP_URL },
  stdio: ["ignore", "ignore", "inherit"],
});
console.log("ok - MCP smoke created a family and records");

// 3. report
await page.goto(`${BASE}/app`);
let body = await text(page);
check(body.includes("하율"), "report shows the baby");
check((await page.locator("[data-summary] a[data-to]").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.to).join())) === "baby,records,doses,diary", "the home has one tile for each tab beside it: the baby, feedings and diapers, what was given and the vaccinations, the diary");
check(/투약 \d+건/.test((await page.textContent("[data-summary] [data-to=doses]"))!) && (await page.textContent("[data-summary] [data-to=baby]"))!.includes("4.25kg"), "each line says what matters of it today");
check(/오늘 2건/.test((await page.textContent("[data-summary] [data-to=diary]"))!) && (await page.textContent("[data-summary] [data-to=diary]"))!.includes("양 많음"), "the diary's says how much there is to read of today, and the last words");
check((await page.locator("[data-summary] svg[data-glance]").count()) === 4 && (await page.locator("[data-cal-day]").count()) === 0, "with a small figure of its week, and no list of records");
await page.waitForFunction(() => [...document.querySelectorAll("[data-summary] :is([data-grow], [data-pop], [data-draw])")].every((e) => getComputedStyle(e).opacity === "1"));
check(true, "the small figures are drawn in once the page script has run");
{
  // The heartbeat by the baby's name: red for every baby, running once the script has it.
  const beat = page.locator("[data-heartbeat]");
  check((await beat.count()) === 1 && /\btext-chart-1\b/.test((await beat.getAttribute("class"))!) && (await beat.getAttribute("aria-hidden")) === "true", "the home has a heartbeat by the baby's name, in red");
  await page.waitForFunction(() => document.querySelector<HTMLElement>("[data-heartbeat]")?.dataset.heartbeat === "on");
  const at = () => page.evaluate(() => Number(document.querySelector("[data-heartbeat] [data-sweep]")!.getAttribute("stroke-dashoffset")));
  const first = await at();
  await page.waitForFunction((was) => Number(document.querySelector("[data-heartbeat] [data-sweep]")!.getAttribute("stroke-dashoffset")) !== was, first);
  check(true, "a light runs along its line");
  const box = await page.evaluate(() => {
    const [name, beat, gear] = ["[data-baby-row] h1 > span", "[data-heartbeat] svg", "[data-baby-row] [data-to=more]"].map((sel) => document.querySelector(sel)!.getBoundingClientRect());
    return beat.left >= name.right && beat.right <= gear.left && beat.width >= 48;
  });
  check(box, "it sits between the name and the buttons");
  // Reduced motion turned on while the page is open: the heartbeat stops and is drawn whole, and starts again when turned off.
  // In the middle of a beat, the heart larger than at rest.
  // (Sizes are told in rem: on a wide screen the app is drawn larger.)
  const heart = () => page.evaluate(() => document.querySelector("[data-heartbeat] [data-beat]")!.getBoundingClientRect().width / parseFloat(getComputedStyle(document.documentElement).fontSize));
  await page.waitForFunction(() => document.querySelector("[data-heartbeat] [data-beat]")!.getBoundingClientRect().width / parseFloat(getComputedStyle(document.documentElement).fontSize) > 1.09, null, { polling: "raf" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => document.querySelector<HTMLElement>("[data-heartbeat]")?.dataset.heartbeat === "");
  const still = await at();
  await page.waitForTimeout(300);
  check(
    (await at()) === still && Math.abs((await heart()) - 1) < 0.01 && (await page.evaluate(() => getComputedStyle(document.querySelector("[data-heartbeat] [data-sweep]")!).display === "none" && getComputedStyle(document.querySelector("[data-heartbeat] [data-trace]")!).opacity === "1")),
    "with reduced motion turned on meanwhile the heartbeat stops, drawn whole and the heart at its own size",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForFunction(() => document.querySelector<HTMLElement>("[data-heartbeat]")?.dataset.heartbeat === "on");
  check(true, "and runs again when it is turned off");
}
{
  // now: the two rows are alike, and each holds the time since the last one and today's total, nothing more
  const rows = await page.locator("[data-since]").evaluateAll((els) =>
    els.map((e) => ({ tone: (e as HTMLElement).dataset.since, size: getComputedStyle(e.querySelector("[data-elapsed]")!).fontSize, height: Math.round(e.getBoundingClientRect().height), today: e.querySelector("[data-today]")!.textContent ?? "" })),
  );
  check(rows.map((r) => r.tone).join() === "feeding,diaper" && rows[0]!.size === rows[1]!.size && rows[0]!.height === rows[1]!.height, `the feeding and the diaper of now are the same size (${rows.map((r) => `${r.size} ${r.height}px`).join(", ")})`);
  check(/^오늘 \d+ml/.test(rows[0]!.today) && /^오늘 소변 \d+회 · 대변 \d+회$/.test(rows[1]!.today), `each with what today has come to (${rows.map((r) => r.today).join(" / ")})`);
  check(!/보통|간격|분유|노랑/.test((await page.textContent("section[aria-label='지금']"))!), "and neither what the last record held nor the usual gap");

  // Nearly time: the icon in the ring blinks from ten minutes before the usual gap (here 3 hours) is up.
  const icon = "[data-since=feeding] [data-ring-icon]";
  const fedAgo = (min: number) =>
    page.evaluate(
      ([sel, min]) => {
        const el = document.querySelector<HTMLElement>(sel)!;
        el.dataset.at = new Date(Date.now() - min * 60_000).toISOString();
        el.dataset.usual = "180";
        // The page looks at the time again, as it does every half minute.
        document.dispatchEvent(new Event("visibilitychange"));
      },
      [icon, min] as const,
    );
  const dims = () => page.waitForFunction((sel) => Number(getComputedStyle(document.querySelector(sel)!).opacity) < 0.9, icon, { polling: "raf" });
  const steady = async () => {
    // Over a quarter of a blink: it would have dimmed by then.
    for (let i = 0; i < 12; i++) {
      if ((await page.evaluate((sel) => getComputedStyle(document.querySelector(sel)!).opacity, icon)) !== "1") return false;
      await page.waitForTimeout(50);
    }
    return true;
  };
  await fedAgo(169);
  check(await steady(), "the icon of a ring is steady eleven minutes before the usual gap is up");
  await fedAgo(171);
  await dims();
  check(true, "and blinks from ten minutes before");
  await page.emulateMedia({ reducedMotion: "reduce" });
  // The page hears of the setting a moment later.
  await page.waitForFunction((sel) => document.querySelector(sel)!.getAnimations().length === 0 && getComputedStyle(document.querySelector(sel)!).opacity === "1", icon);
  check(await steady(), "not with reduced motion");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await dims();
  await fedAgo(1);
  check(await steady(), "nor once there is a new record");
}
{
  const sizes = await page.locator("[data-summary] a[data-to]").evaluateAll((els) => els.map((e) => `${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
  check(new Set(sizes).size === 1, `the four tiles are the same size (${sizes.join(", ")})`);
}
{
  // The narrowest phone: a tile's figure is whole, with a count of two digits too.
  const narrow = await browser.newContext({ viewport: { width: 360, height: 740 }, locale: "ko-KR", storageState: await page.context().storageState() });
  const n = await narrow.newPage();
  await n.goto(`${BASE}/app`);
  const fits = await n.locator("[data-summary] a[data-to] [data-figure]").evaluateAll((els) =>
    els.map((e) => {
      if (e.textContent!.startsWith("수유")) e.textContent = "수유 12회";
      const row = e.parentElement!.getBoundingClientRect();
      const viz = e.nextElementSibling?.getBoundingClientRect();
      return e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= row.right && (!viz || (viz.left >= e.getBoundingClientRect().right && viz.right <= row.right + 0.5));
    }),
  );
  check(fits.length === 4 && fits.every(Boolean), "at 360px a tile's figure is not cut, and its small picture stays inside the tile");
  check(await n.locator("[data-summary] a[data-to] [data-title]").evaluateAll((els) => els.length === 4 && els.every((e) => e.scrollWidth <= e.clientWidth)), "nor is its name");
  check(await n.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "and the home does not scroll sideways");
  check(
    await n.evaluate(() => {
      const [heart, gear, name] = ["[data-heartbeat] [data-beat]", "[data-baby-row] [data-to=more]", "[data-baby-row] h1 > span"].map((sel) => document.querySelector(sel)!.getBoundingClientRect());
      return heart.width === 16 && heart.left >= name.left && heart.right <= gear.left;
    }),
    "the heart of the heartbeat is there at 360px too, before the buttons",
  );
  await narrow.close();
}
check(/^(방금|\d+분 전|\d+시간)/.test((await page.textContent("time[data-ago]")) ?? ""), "last feeding shows elapsed time");
check((await page.locator("circle[data-ring]").count()) + (await page.locator("time[data-ago]").count()) > 0, "report shows the time since the last records");
await page.waitForFunction(() => [...document.querySelectorAll("[data-rise]")].every((e) => getComputedStyle(e).opacity === "1"));
check(true, "held-back elements are shown once the page script has run");

// pages: a tab swaps the page without loading it, and the browser's back leads through them
/** Follows a tab or a line, and waits until the page it opens has slid in. */
const turn = async (p: Page, link: string, view: string) => {
  await p.click(link);
  await p.waitForFunction((v) => document.querySelector<HTMLElement>("[data-report]")?.dataset.view === v && !document.documentElement.dataset.pageNav, view);
};
await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
await turn(page, "[data-tab=baby]", "baby");
check(page.url() === `${BASE}/app?view=baby` && (await page.getAttribute("[data-tab=baby]", "aria-current")) === "page", "a tab opens its page");
check((await page.locator("[data-heartbeat]").count()) === 1 && (await page.getAttribute("[data-heartbeat]", "data-heartbeat")) === "on", "the heartbeat is by the baby's name on every tab, and goes on beating");
{
  const was = await page.evaluate(() => document.querySelector("[data-heartbeat] [data-sweep]")!.getAttribute("stroke-dashoffset"));
  await page.waitForFunction((was) => document.querySelector("[data-heartbeat] [data-sweep]")!.getAttribute("stroke-dashoffset") !== was, was);
}
check(/여아/.test((await page.textContent("[data-profile]")) ?? "") && (await page.textContent("[data-profile]"))!.includes("3.25kg"), "the baby page has the basic facts");
check((await page.textContent("[data-to=weight]"))!.includes("4.25kg") && (await page.textContent("[data-to=temperature]"))!.includes("36.9℃"), "and the latest of each measurement");
// the baby, drawn at its age, with the measurements around it
{
  // (The ring draws in from empty: read it once it has.)
  await page.waitForFunction(() => Number(document.querySelector("[data-baby-figure] circle[data-draw]")?.getAttribute("stroke-dashoffset")) < 85);
  await page.waitForTimeout(900);
  const fig = await page.evaluate(() => {
    const f = document.querySelector<HTMLElement>("[data-baby-figure]")!;
    const arc = f.querySelector("circle[data-draw]");
    return {
      stage: f.dataset.stage,
      age: f.querySelector("[data-fig-age]")?.textContent ?? "",
      chips: [...f.querySelectorAll<HTMLElement>("[data-fig-chip]")].map((c) => c.dataset.figChip),
      arc: arc ? 100 - Number(arc.getAttribute("stroke-dashoffset")) : 0,
      girl: arc?.classList.contains("stroke-chart-1"),
      tools: [...f.querySelectorAll<SVGElement>("[data-fig-tool]")].map((t) => t.dataset.figTool).sort().join(),
      hidden: f.querySelector("svg")!.getAttribute("aria-hidden"),
      // What lifts it off the page: the disc's shadow, the cards' shadows, and the shadow the baby casts on the scale.
      raised: [f.querySelector("[data-fig-disc]"), ...f.querySelectorAll("[data-fig-chip]")].every((e) => e != null && getComputedStyle(e).boxShadow !== "none") && f.querySelector("[data-fig-shadow]") != null,
      width: f.getBoundingClientRect().width,
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
    };
  });
  check(fig.stage === "1" && /생후 61일째/.test(fig.age) && /돌까지 305일/.test(fig.age), `the baby is drawn at its age (two months: swaddled), and says how far the first birthday is (${fig.age})`);
  check(fig.chips.join() === "height,head,temperature,weight" && fig.tools === "head,height,temperature,weight", "with the four measurements around it, each by the tool that takes it");
  check(fig.arc > 15 && fig.arc < 18 && fig.girl === true && fig.hidden === "true", `the ring is as full as the first year is over (${fig.arc.toFixed(1)}%), in a girl's colour, and the drawing is not read out`);
  check(fig.raised, "the figure is raised over the page: its disc and the cards around it cast shadows, and the baby casts one on the scale");
  check(fig.width > 300 && fig.width <= 22.5 * fig.rem + 0.5, `the figure is no wider than a phone's page (${Math.round(fig.width)}px)`);
  // It is never quite still: the page script moves it (Motion), not the stylesheet.
  const pose = () => page.evaluate(() => ["bob", "tilt"].map((n) => getComputedStyle(document.querySelector(`[data-fig-${n}]`)!).transform));
  const before = await pose();
  await page.waitForFunction((was) => ["bob", "tilt"].every((n, i) => getComputedStyle(document.querySelector(`[data-fig-${n}]`)!).transform !== was[i]), before);
  check(true, "the baby moves: it rises and settles, and tilts its head");
  check(await page.evaluate(() => [...document.querySelectorAll("[data-baby-figure] [data-fig-bob], [data-baby-figure] [data-fig-bob] *")].every((e) => getComputedStyle(e).animationName === "none")), "by the page script, with no keyframes in the stylesheet");
  await page.click("[data-fig-tickle]");
  await page.waitForSelector("[data-baby-figure][data-giggle]");
  check(await page.evaluate(() => getComputedStyle(document.querySelector("[data-fig-face=giggle]")!).display !== "none" && getComputedStyle(document.querySelector("[data-fig-face=calm]")!).display === "none"), "a tap on the baby makes it laugh");
  await page.waitForSelector("[data-baby-figure]:not([data-giggle])");
  check(await page.evaluate(() => getComputedStyle(document.querySelector("[data-fig-face=giggle]")!).display === "none"), "once");
}
// a measurement opens beside the baby: the figure stays as it is, and only what is read changes
await page.evaluate(() => Object.assign(window, { __fig: document.querySelector("[data-baby-figure]"), __bar: document.querySelector("[data-tabbar]") }));
const kept = () => page.evaluate(() => ((w) => w.__fig === document.querySelector("[data-baby-figure]") && w.__bar === document.querySelector("[data-tabbar]") && document.querySelectorAll("[data-report] > [data-page]").length === 1)(window as unknown as { __fig: Element; __bar: Element }));
await turn(page, "[data-to=weight]", "weight");
check(page.url() === `${BASE}/app?view=weight` && (await kept()), "choosing a measurement changes what is read, and leaves the baby and the tabs as they were: nothing slides, nothing is drawn again");
check((await page.getAttribute("[data-fig-chip=weight]", "aria-current")) === "page" && (await page.textContent("[data-back]"))!.includes("아기") && (await page.locator("[data-baby-facts]").count()) === 0, "the measurement chosen stands out on the figure, and there is a way back to the baby");
check((await page.locator("[data-line=weight] circle").count()) >= 2, "report draws the weight line");
await page.waitForFunction(() => [...document.querySelectorAll("[data-line] circle")].every((e) => getComputedStyle(e).opacity === "1"));
check(true, "weight points are shown once the page is open");
await turn(page, "[data-fig-chip=temperature]", "temperature");
check((await kept()) && (await page.getAttribute("[data-fig-chip=temperature]", "aria-current")) === "page" && (await page.locator("[data-fig-chip=weight][aria-current]").count()) === 0, "another measurement is chosen the same way, from the figure");
await turn(page, "[data-back]", "baby");
check((await kept()) && (await page.locator("[data-baby-facts]").count()) === 1 && (await page.locator("[data-fig-chip][aria-current]").count()) === 0, "and so is the way back to the basic facts");
await turn(page, "[data-to=temperature]", "temperature");
check((await page.textContent("[data-measure=temperature]"))!.includes("38℃ 이상"), "a high temperature says so in words");
check((await page.locator("[data-measure=temperature] [data-high-line]").count()) === 1 && (await page.locator("[data-measure=temperature] [data-dose-mark]").count()) === 2, "the temperature line has 38℃ drawn in, and the medicines given");
check((await page.textContent("[data-line=temperature]"))!.includes("21:40"), "a medicine given after the last reading widens the line to its own time");
check((await page.locator("[data-measure=temperature] li").count()) >= 2 && !(await text(page)).includes("접종 후"), "a measurement's memo is not on its line: it is read in the diary");
await page.goBack();
await page.waitForFunction(() => document.querySelector<HTMLElement>("[data-report]")?.dataset.view === "baby");
check(true, "browser back returns to the page before");
// the diary: a tab of its own, a month of days with what was written and the memos of the records
await page.waitForFunction(() => !document.documentElement.dataset.pageNav);
const tabs = await page.locator("[data-tabbar] [data-tab]").evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.tab}=${e.textContent?.trim()}`).join());
check(tabs === "today=홈,baby=아기,records=수유·기저귀,doses=투약·접종,diary=일기·수다", `there are five tabs: the home, the baby, feedings and diapers, what was given with the vaccinations, the diary with the community (${tabs})`);
await turn(page, "[data-tab=diary]", "diary");
check(page.url() === `${BASE}/app?view=diary` && (await page.getAttribute("[data-tab=diary]", "aria-current")) === "page" && (await page.locator("[data-back]").count()) === 0, "the diary has its own tab");
{
  // On the first day of a month, what smoke.ts wrote about yesterday lies in the month before.
  const kstDay = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date(t));
  const yesterdayHere = kstDay(Date.now() - 86_400_000).slice(0, 7) === kstDay(Date.now()).slice(0, 7);
  const days = await page.$$eval("[data-diary-day]", (els) => els.map((e) => (e as HTMLElement).dataset.diaryDay!));
  check(days.length >= (yesterdayHere ? 2 : 1) && days.every((d, i) => i === 0 || days[i - 1]! > d), "the diary has the days of the month with something to read, the latest first");
  const first = page.locator("[data-diary-day]").first();
  check((await first.locator("[data-diary-line]").first().innerText()).startsWith("일기") && (await first.innerText()).includes("목욕하고 로션"), "what was written about a day leads it");
  check((await first.locator("[data-diary-line=memo]:has-text('양 많음')").innerText()).includes("기저귀"), "a record's memo is read here, with the record it was kept with");
  check(!yesterdayHere || ((await text(page)).includes("접종 후") && (await text(page)).includes("할머니가 다녀가셨다.")), "and so are the memos of measurements and the entries of other days");
  check((await page.locator("[data-diary-switch] a[aria-current=page]").innerText()) === "내 일기" && (await page.getAttribute("[data-diary-switch] a:not([aria-current])", "href")) === "/app/community", "the diary tab has two halves: the family's diary, and the community");
  check((await page.locator("[data-diary-page] :is(textarea, input, form, button[type=submit])").count()) === 0, "the web only reads the diary");
  const title = await page.textContent("[data-month-switch] h2");
  check((await page.locator("[data-month-switch] button[aria-label='다음 달'][disabled]").count()) === 1, "nothing lies after this month");
  await page.click("[data-month-link][aria-label='이전 달']");
  await page.waitForFunction((t) => document.querySelector("[data-month-switch] h2")?.textContent !== t && !document.documentElement.dataset.pageNav, title);
  check(/view=diary&month=\d{4}-\d{2}/.test(page.url()) && (await text(page)).includes("지난달의 마지막 날") && !(await text(page)).includes("양 많음"), "the month before has its own days");
  check(yesterdayHere || (await text(page)).includes("할머니가 다녀가셨다."), "yesterday's page among them, when this month began today");
  check((await page.locator("[data-month-switch] button[aria-label='이전 달'][disabled]").count()) === 1, "and nothing lies before the first month written in");
  check(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload), "months change without a page load");
  await page.click("[data-month-switch] a:has-text('이번 달')");
  await page.waitForFunction((t) => document.querySelector("[data-month-switch] h2")?.textContent === t && !document.documentElement.dataset.pageNav, title);
  check((await text(page)).includes("양 많음"), "the diary returns to this month");
}
// what the baby was given: one tab for the supplements and medicines of today and the vaccinations to see to
await turn(page, "[data-tab=doses]", "doses");
check((await page.textContent("[data-doses-today]"))!.includes("유산균") && (await page.getAttribute("[data-tab=doses]", "aria-current")) === "page", "what was given today leads its tab");
check((await page.locator("[data-doses-vaccines] svg[role=img]").count()) === 1 && (await page.locator("[data-doses-week], [data-doses-before]").count()) === 0 && !(await text(page)).includes("국가예방접종 전체"), "with how far the vaccinations are; the days before and the whole schedule are not on it");
await turn(page, "[data-doses-vaccines] [data-to=vaccines]", "vaccines");
check((await text(page)).includes("국가예방접종 전체") && (await page.getAttribute("[data-tab=doses]", "aria-current")) === "page" && (await page.textContent("[data-back]"))!.includes("투약·접종"), "the whole schedule is a page of that tab");
await turn(page, "[data-back]", "doses");
await turn(page, "[data-doses-today] [data-to=given]", "given");
check((await page.locator("[data-doses-week] tr[data-given]").count()) >= 3 && (await page.getAttribute("[data-tab=doses]", "aria-current")) === "page", "and so are the days of the week by name");
check((await page.textContent("[data-doses-before]"))!.includes("해열제") && !/간격|용량을|권장/.test((await page.textContent("[data-page]"))!), "with the days before, and no advice on what to give");
await turn(page, "[data-back]", "doses");
await turn(page, "header a[data-to=more]", "more");
check((await page.locator("a:has-text('액세스 토큰')").count()) && (await page.locator("[data-tab][aria-current]").count()) === 0, "account and family are behind the header's button, outside the tabs");
await turn(page, "[data-back]", "today");
await turn(page, "[data-tab=records]", "records");
// the day: its totals, and its feedings as moments down the line of the day; what was written about it is a line away
const clocks = await page.$$eval("[data-cal-day] [data-feed-line] [data-fed] [data-time]", (els) => els.map((e) => e.textContent ?? ""));
check(clocks.length > 3 && clocks.every((t, i) => /^\d\d:\d\d$/.test(t) && (i === 0 || clocks[i - 1]! <= t)), "the day's feedings stand down a line in the order they happened");
check((await page.textContent("[data-cal-day] [data-feed-line]"))!.includes("140ml"), "report reflects the edited amount, beside its dot");
{
  // each feeding is a dot at its own time of the day: the line is the 24 hours
  const dots = await page.$$eval("[data-cal-day] [data-feed-line] [data-fed] circle", (els) => els.map((e) => parseFloat(e.getAttribute("cy")!)));
  const at = clocks.map((t) => ((Number(t.slice(0, 2)) * 60 + Number(t.slice(3))) / 1440) * 100);
  check(dots.length === clocks.length && dots.every((y, i) => Math.abs(y - at[i]!) < 0.01), "each feeding is a dot on the line of the day, at its time");
  check((await page.locator("[data-cal-day] [data-feed-line] rect").count()) === 0, "and has no bar");
  // the words beside the dots never stand on one another, and none runs into the time between at the far end
  const rows = await page.$$eval("[data-cal-day] [data-feed-line] [data-fed]", (els) =>
    els.map((g) => {
      const [words, gap] = [g.querySelector("text:not([data-gap])")!.getBoundingClientRect(), g.querySelector("[data-gap]")?.getBoundingClientRect()];
      return { top: words.top, bottom: words.bottom, clear: !gap || words.right < gap.left };
    }),
  );
  check(rows.every((r, i) => r.clear && (i === 0 || rows[i - 1]!.bottom <= r.top + 1)), "the words of two feedings close together stand clear of each other");
  // on the narrowest phones the line leaves words out rather than letting them run into each other
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: size.height });
  const narrow = await page.$$eval("[data-cal-day] [data-feed-line] [data-fed]", (els) =>
    els.map((g) => {
      const [words, gap] = [g.querySelector("text:not([data-gap])")!.getBoundingClientRect(), g.querySelector("[data-gap]")?.getBoundingClientRect()];
      return !gap || words.right < gap.left;
    }),
  );
  check(narrow.every(Boolean), "at 320px the words still stand clear of the time between");
  await page.setViewportSize(size);
}
{
  // between two feedings, how long the baby went without one, as a time
  const gaps = await page.$$eval("[data-cal-day] [data-feed-line] [data-gap]", (els) => els.map((e) => e.textContent!.trim()));
  check(gaps.length > 0 && gaps.every((g) => /^텀 (\d+시간( \d+분)?|\d+분)$/.test(g)), "the line tells the time between two feedings");
  check(/^지금(방금|(\d+시간)?(\d+분)?째)$/.test((await page.textContent("[data-cal-day] [data-feed-line] [data-now-mark]"))!.replace(/\s/g, "")), "and today's marks now, with how long it has been since the last one");
  const day = (await page.textContent("[data-cal-day]"))!;
  check((await page.locator("[data-cal-day] [data-slot=stack-list], [data-cal-day] [data-track]").count()) === 0 && !/유산균|체온|몸무게|기저귀/.test((await page.textContent("[data-cal-day] [data-feed-line]"))!), "the day has no list of records and no 24-hour track: its line is of feedings only");
  check(/기저귀1회/.test((await page.textContent("[data-cal-day] [data-totals]"))!.replace(/\s/g, "")) && !/노랑|소변\+대변/.test(day), "a diaper is counted, not listed with its time");
}
check(!(await text(page)).includes("양 많음") && /2건/.test((await page.textContent("[data-cal-day] [data-to=diary]")) ?? ""), "a record's memo is not on its line: the day counts it with what was written about it");
await turn(page, "[data-cal-day] [data-to=diary]", "diary");
check(page.url().endsWith("#day-" + (await page.getAttribute("[data-report]", "data-today"))) && (await page.locator("[data-diary-day]").first().innerText()).includes("양 많음"), "and leads to that day of the diary");
await page.goBack();
await page.waitForFunction(() => document.querySelector<HTMLElement>("[data-report]")?.dataset.view === "records");
check((await page.locator("[data-week-card] figure[data-week]").count()) === 2 && (await page.locator("[data-week-card] [data-grow]").count()) >= 2, "the tab charts the feedings and diapers of the last 7 days");
check(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload), "pages change without a page load");
check((await page.locator("#calendar a[aria-current=date]").getAttribute("aria-label"))?.includes("오늘"), "calendar selects today");
check(
  await page.evaluate(() => {
    const r = document.querySelector("[data-tabbar]")!.getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const wide = document.documentElement.clientWidth;
    return Math.abs(innerHeight - r.bottom - rem / 2) < 1 && Math.abs(r.width - 28 * rem) < 1 && Math.abs(r.left + r.right - wide) < 1;
  }),
  "on a wide screen the tabs are a dock in the middle of the bottom, clear of the edge and no wider than on a phone",
);
{
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(400);
  const [y, headerTop, open] = await page.evaluate(() => [scrollY, document.querySelector("body > header")!.getBoundingClientRect().top, [...document.querySelectorAll("[data-tab]")].map((t) => `${t.getAttribute("aria-current") ?? ""}${t.querySelector("svg [fill=currentColor]") ? "+solid" : ""}`).join()] as const);
  check(y > 100 && headerTop === 0, "and there the header stays while the page scrolls");
  check(open === ",,page+solid,,", "the open tab is the one with its icon filled in");
  await page.evaluate(() => scrollTo(0, 0));
}
check(/136kcal/.test((await page.textContent("section[aria-label='영양']")) ?? ""), "the day shows energy from the formula with label values");
check(/비타민 D13µg/.test((await page.textContent("section[aria-label='영양']")) ?? ""), "the day adds supplements to the formula");
check((await page.locator("#calendar a[aria-current=date]").evaluate((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(document.documentElement).fontSize))) < 4, "a day of the calendar is a compact cell (under 4rem)");
const dayTitle = () => page.textContent("[data-cal-day] [data-slot=card-title]");
const todayTitle = await dayTitle();
await page.click("#calendar a[aria-label='이전 달']");
await page.waitForFunction((t) => document.querySelector("[data-cal-day] [data-slot=card-title]")?.textContent !== t, todayTitle);
check(/month=\d{4}-\d{2}/.test(page.url()) && (await page.locator("#calendar a[aria-current=date]").count()) === 1, "calendar goes to the previous month and selects a day");
check(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload), "calendar swaps in place without a page load");
check(!(await page.textContent("[data-cal-day]"))!.includes("140ml"), "previous month's day does not show today's records");
await page.click("#calendar a:has-text('이번 달')");
await page.waitForFunction((t) => document.querySelector("[data-cal-day] [data-slot=card-title]")?.textContent === t, todayTitle);
check((await page.textContent("[data-cal-day]"))!.includes("140ml"), "calendar returns to this month");
await page.goBack();
await page.waitForFunction((t) => document.querySelector("[data-cal-day] [data-slot=card-title]")?.textContent !== t, todayTitle);
check(/month=/.test(page.url()), "browser back returns to the previous month");
await page.goto(`${BASE}/app?month=${new Date().toISOString().slice(0, 7)}`);
check(await page.locator("#calendar").count(), "a link to a month from before there were pages opens the records");
await page.goto(`${BASE}/app`);
{
  // pull to refresh, on a phone with the same session
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "ko-KR", storageState: await page.context().storageState() });
  const p = await phone.newPage();
  await p.goto(`${BASE}/app?view=records`);
  {
    const frame = () =>
      p.evaluate(() => {
        const header = document.querySelector("body > header")!.getBoundingClientRect();
        const tabs = document.querySelector("[data-tabbar]")!.getBoundingClientRect();
        return [Math.round(scrollY), Math.round(header.top), Math.round(innerHeight - tabs.bottom), Math.round(document.querySelector("main")!.getBoundingClientRect().top - header.bottom)];
      });
    /** The header has come to rest: in its place, or out of the screen. */
    const bar = (shown: boolean) =>
      p
        .waitForFunction((s) => ((r) => (s ? r.top === 0 : r.bottom <= 0))(document.querySelector("body > header")!.getBoundingClientRect()), shown, { timeout: 3000 })
        .then(() => true, () => false);
    const top = await frame();
    await p.evaluate(() => scrollTo(0, 400));
    const away = await bar(false);
    const mid = await frame();
    await p.evaluate(() => scrollTo(0, 380));
    const back = await bar(true);
    await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const end = await frame();
    check(top[1] === 0 && top[3] === 0, "the page starts right under the header");
    check(away && back, "on a phone the header leaves as the page is scrolled down and is back as soon as it is scrolled up");
    check(mid[0] === 400 && end[0] > 400 && [top, mid, end].every((f) => f[2] === 8), "the tabs stay where they are while the page scrolls");
    const under = await p.evaluate(() => document.querySelector("[data-tabbar]")!.getBoundingClientRect().top - document.querySelector("main")!.getBoundingClientRect().bottom);
    check(under >= 0, "and the end of the page clears them");
    await p.click("[data-tab=baby]");
    await p.waitForFunction(() => document.querySelector<HTMLElement>("[data-report]")?.dataset.view === "baby");
    check(await bar(true), "and another page starts with the header");
    await p.goto(`${BASE}/app?view=records`);
    check((await p.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY)) === "none", "and the page does not bounce at its ends");
    // While one page gives way to another the screen stays as it is: the page waiting beside it does not widen the
    // viewport (a phone zooms out then), and the page that leaves stays where it was scrolled to.
    await p.waitForSelector("html.pull-on");
    const during = async (act: () => Promise<unknown>, view: string) => {
      // (As text: the script runner's naming of functions does not exist in the page.)
      await p.evaluate(`(() => {
        const seen = (window.__seen = []);
        requestAnimationFrame(function look() {
          if (!document.documentElement.dataset.pageNav) return seen.length || requestAnimationFrame(look);
          const tabs = document.querySelector("[data-tabbar]").getBoundingClientRect();
          seen.push([innerWidth, Math.round(tabs.left), Math.round(innerHeight - tabs.bottom), Math.round(scrollY)].join());
          requestAnimationFrame(look);
        });
      })()`);
      await act();
      await p.waitForFunction((v) => document.querySelector<HTMLElement>("[data-report]")?.dataset.view === v && !document.documentElement.dataset.pageNav, view);
      return p.evaluate(() => [...new Set((window as unknown as { __seen: string[] }).__seen)].join(" "));
    };
    await p.evaluate(() => scrollTo(0, 300));
    const went = await during(() => p.click("[data-tab=today]"), "today");
    check(went === "390,8,8,300", `on a phone the screen keeps its width, its tabs and its place while another page slides in (${went})`);
    const back2 = await during(() => p.goBack(), "records");
    check(back2 === "390,8,8,0" && (await p.evaluate(() => scrollY)) === 300, `and going back the page that leaves does not jump, and the one before is where it was (${back2})`);
  }
  await p.goto(`${BASE}/app`);
  await p.waitForSelector("html.pull-on");
  await p.evaluate(() => document.querySelector("[data-report]")!.setAttribute("data-old", ""));
  const touch = await phone.newCDPSession(p);
  const pull = async (to: number) => {
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 200 }] });
    for (let y = 220; y <= to; y += 20) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await pull(260);
  await p.waitForTimeout(500);
  check((await p.locator("[data-report][data-old]").count()) === 1, "a short pull does not refresh the report");
  await pull(460);
  await p.waitForSelector("[data-report]:not([data-old])");
  check((await p.textContent("[data-pull-label]")) === "새로고침했어요", "pulling down from the top refreshes the report in place");

  // a finger moved sideways turns to the tab beside, the page following it
  {
    const swipe = async (from: number, to: number, hold?: () => Promise<void>, steps = 8, y = 420) => {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
      for (let i = 1; i <= steps; i++) {
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from + ((to - from) * i) / steps, y }] });
        await p.waitForTimeout(16);
      }
      await hold?.();
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const rests = (view: string) => p.waitForFunction((v) => document.querySelector<HTMLElement>("[data-report]")?.dataset.view === v && !document.documentElement.dataset.pageNav && document.querySelectorAll("[data-report] > [data-page]").length === 1, view);
    await p.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
    let mid = { lefts: [] as number[], view: "", tab: "", over: 0, heads: [] as string[] };
    await swipe(330, 120, async () => {
      await p.waitForFunction(() => document.querySelectorAll("[data-report] > [data-page]").length === 2);
      mid = await p.evaluate(() => ({
        lefts: [...document.querySelectorAll("[data-report] > [data-page]")].map((e) => Math.round(e.getBoundingClientRect().left)),
        view: document.querySelector<HTMLElement>("[data-report]")!.dataset.view!,
        tab: document.querySelector<HTMLElement>("[data-tabbar] [aria-current]")!.dataset.tab!,
        over: document.documentElement.scrollWidth - innerWidth,
        heads: [...document.querySelectorAll<HTMLElement>("[data-report] > [data-page] > [data-baby-row]")].map((e) => `${Math.round(e.getBoundingClientRect().left)} ${getComputedStyle(e).opacity === "0" || getComputedStyle(e.querySelector("[data-to=more]")!).visibility === "hidden" ? "hidden" : "visible"}`),
      }));
    });
    check(mid.heads[0] === "16 visible" && !!mid.heads[1]?.endsWith(" hidden"), `the row of the baby stays where it is while the page under it moves (${mid.heads.join()})`);
    check(mid.lefts.length === 2 && mid.lefts[0]! < -100 && mid.lefts[1]! > 100 && mid.lefts[1]! < 390, `a finger moved to the left takes the page with it, and the page of the next tab comes in beside it (${mid.lefts.join()})`);
    check(mid.view === "today" && mid.tab === "today" && mid.over <= 0, "nothing is chosen while the finger is down, and the screen does not scroll sideways");
    await rests("baby");
    check(p.url() === `${BASE}/app?view=baby` && (await p.getAttribute("[data-tab=baby]", "aria-current")) === "page" && (await p.evaluate(() => scrollY)) === 0, "let go past a third of the screen, that tab is the page");
    await swipe(330, 280);
    await p.waitForFunction(() => !document.documentElement.dataset.pageNav);
    check(p.url() === `${BASE}/app?view=baby` && (await p.evaluate(() => document.querySelectorAll("[data-report] > [data-page]").length === 1 && !document.querySelector<HTMLElement>("[data-report] > [data-page]")!.style.transform)), "a short swipe lets the page go back");
    await swipe(300, 200, undefined, 3);
    await rests("records");
    check(true, "a flick turns the page though it is short");
    await swipe(80, 330);
    await rests("baby");
    await swipe(80, 330);
    await rests("today");
    await swipe(80, 330);
    await p.waitForTimeout(400);
    check(p.url() === `${BASE}/app` && (await p.evaluate(() => document.querySelectorAll("[data-report] > [data-page]").length === 1 && !document.documentElement.dataset.pageNav)), "to the right it leads to the tab before, and there is nothing before the first");
    await p.goBack();
    await rests("baby");
    check(true, "the browser's back leads through the pages swiped to");
    await turn(p, "[data-to=weight]", "weight");
    // (The page scrolls there smoothly.)
    await p.waitForFunction(() => ((top) => top >= 0 && top < innerHeight / 2)(document.querySelector("[data-measure=weight]")!.getBoundingClientRect().top));
    check((await p.locator("[data-baby-figure]").count()) === 1, "on a phone the measurement chosen, which is under the baby, is brought into view");
    await swipe(330, 100);
    await p.waitForTimeout(400);
    check(p.url() === `${BASE}/app?view=weight` && (await p.evaluate(() => document.querySelectorAll("[data-report] > [data-page]").length === 1)), "a page opened from a tab does not swipe: it has its way back");
    check(await p.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload), "none of it loads a page");
    // a short page leaves the screen empty under it: a finger there turns the page as well
    await p.goto(`${BASE}/app?view=diary`);
    await p.waitForSelector("html.pull-on");
    const room = await p.evaluate(() => {
      const end = document.querySelector("[data-report] > [data-page]")!.getBoundingClientRect().bottom;
      const y = Math.round((end + document.querySelector("[data-tabbar]")!.getBoundingClientRect().top) / 2);
      return { y, empty: !document.elementFromPoint(200, y)?.closest("[data-page], [data-tabbar], body > header") };
    });
    check(room.empty, `the diary leaves room under it on a phone (${room.y})`);
    await swipe(80, 330, undefined, 8, room.y);
    await rests("doses");
    check(true, "a swipe on the empty room under a short page turns to the tab beside");
    // scrolled, the row of the baby has left its place: the one of the next page is in its place from the start
    await p.evaluate(() => (document.querySelector("[data-tab=records]") as HTMLElement).click());
    await rests("records");
    await p.evaluate(() => scrollTo(0, 200));
    await p.waitForTimeout(300);
    const seen = p.evaluate(
      `new Promise((done) => { const out = new Set(); const t0 = performance.now(); const f = () => { if (document.documentElement.dataset.pageNav) out.add([...document.querySelectorAll("[data-report] > [data-page] > [data-baby-row]")].filter((e) => getComputedStyle(e).opacity !== "0").map((e) => Math.round(e.getBoundingClientRect().left)).join()); performance.now() - t0 < 900 ? requestAnimationFrame(f) : done([...out]); }; requestAnimationFrame(f); })`,
    ) as Promise<string[]>;
    await p.evaluate(() => (document.querySelector("[data-tab=doses]") as HTMLElement).click());
    const rows = await seen;
    check(rows.length === 1 && rows[0] === "16", `from a scrolled tab the row of the baby does not slide by either (${rows.join(" / ")})`);
    await rests("doses");
    await p.goto(`${BASE}/app`);
    await p.waitForSelector("html.pull-on");
  }

  // the service worker draws the report from the records on the device; only a pull asks the server
  await p.waitForFunction(async () => Boolean(navigator.serviceWorker.controller && (await caches.match("/app/snapshot.json"))));
  let syncs = 0;
  phone.on("request", (r) => {
    if (new URL(r.url()).pathname === "/app/snapshot.json") syncs++;
  });
  const reached: string[] = [];
  phone.on("response", (r) => {
    if (new URL(r.url()).pathname === "/app" && !r.fromServiceWorker()) reached.push(r.url());
  });
  await p.reload();
  await p.waitForSelector("html.pull-on");
  await turn(p, "[data-tab=records]", "records");
  const bar = await p.evaluate(() => ((r) => [r.left, innerWidth - r.right, innerHeight - r.bottom, parseFloat(getComputedStyle(document.querySelector("[data-tabbar]")!).borderRadius)].join())(document.querySelector("[data-tabbar]")!.getBoundingClientRect()));
  check(bar === "8,8,8,16", `on a phone the tabs are a dock: rounded, 8px clear of the bottom and the sides of the screen (${bar})`);
  check((await p.locator("section[aria-label='영양']").count()) === 1, "the device works out nutrition too");
  const otherDay = p.locator("#calendar a[data-cal-link=day]:not([aria-current])").first();
  if (await otherDay.count()) {
    const title = await p.textContent("[data-cal-day] [data-slot=card-title]");
    await otherDay.click();
    await p.waitForFunction((t) => {
      const card = document.querySelector("[data-cal-day]")!;
      const top = card.getBoundingClientRect().top;
      return card.querySelector("[data-slot=card-title]")?.textContent !== t && top >= 0 && top < innerHeight / 2;
    }, title);
    check(true, "choosing a day on a phone brings its records, which are under the calendar, into view");
  }
  const month = await p.textContent("[data-cal-title]");
  await p.click("#calendar a[aria-label='이전 달']");
  await p.waitForFunction((t) => document.querySelector("[data-cal-title]")?.textContent !== t, month);
  await p.goto(`${BASE}/app`);
  check(/투약 \d+건/.test(await p.innerText("body")), "the device draws the report from its records");
  check(syncs === 0 && reached.length === 0, "opening and reloading with records just read, the tabs and the calendar do not ask the server for records");
  await p.waitForSelector("html.pull-on");
  await pull(460);
  await p.waitForFunction(() => document.querySelector("[data-pull-label]")?.textContent === "새로고침했어요");
  check(syncs === 1, "a pull syncs once");
  // coming into view (opened, come back to): the records are read again once when they are more than a minute old
  const seen = (aged: boolean) =>
    p.evaluate((aged) => {
      const report = document.querySelector<HTMLElement>("[data-report]")!;
      report.setAttribute("data-old", "");
      // (When they were read is kept by the page script: two minutes pass on the page's clock instead.)
      const now = Date.now;
      if (aged) Date.now = () => now() + 120_000;
      document.dispatchEvent(new Event("visibilitychange"));
      Date.now = now;
    }, aged);
  await seen(false);
  await p.waitForTimeout(500);
  check(syncs === 1 && (await p.locator("[data-report][data-old]").count()) === 1, "coming back to records just read asks nothing");
  await seen(true);
  await p.waitForSelector("[data-report]:not([data-old])");
  await p.waitForTimeout(500);
  check(syncs === 2 && (await p.locator("[data-sync][data-state]").count()) === 0, "coming back to records more than a minute old reads them again, once, in place");
  await phone.setOffline(true);
  await p.goto(`${BASE}/app`);
  check(/투약 \d+건/.test(await p.innerText("body")), "the report opens without a connection");
  await seen(true);
  await p.waitForSelector("[data-sync][data-state=off]");
  if (process.env.SHOTS) await p.waitForTimeout(1600); // the home plays in
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/web-m-light-report-offline.png` });
  check((await p.innerText("[data-sync]")).startsWith("연결 안 됨") && (await p.locator("[data-report][data-old]").count()) === 1, "with records that are not fresh it says there is no connection, and keeps them");
  await turn(p, "[data-tab=baby]", "baby");
  check((await p.innerText("body")).includes("36.9℃"), "and so do its other pages");
  await turn(p, "[data-tab=diary]", "diary");
  check((await p.innerText("body")).includes("목욕하고 로션") && (await p.innerText("body")).includes("양 많음"), "the diary too, with the memos of the records");
  await turn(p, "[data-tab=today]", "today");
  await p.waitForSelector("html.pull-on");
  await pull(460);
  await p.waitForFunction(() => document.querySelector("[data-pull-label]")?.textContent?.startsWith("불러오지 못했어요"));
  check(/투약 \d+건/.test(await p.innerText("body")), "a pull without a connection says so and keeps the records");
  await p.goto(`${BASE}/connect`);
  check((await p.innerText("body")).includes("연결할 수 없어요"), "other pages say there is no connection");
  await phone.setOffline(false);
  await p.goto(`${BASE}/app`);
  await phone.clearCookies({ name: "bl_session" });
  await p.waitForSelector("html.pull-on");
  await seen(true);
  await p.waitForSelector("[data-sync][data-state=out]");
  if (process.env.SHOTS) await p.waitForTimeout(1600); // the home plays in
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/web-m-light-report-signed-out.png` });
  check(new URL(p.url()).pathname === "/app" && /투약 \d+건/.test(await p.innerText("body")), "coming back after the session ended keeps the records on the screen and says the login ended");
  check(await p.evaluate(() => { const line = document.querySelector("[data-sync]")!; return line.scrollWidth <= line.clientWidth; }), "and that line is not cut at 390px");
  await pull(460);
  // Keycloak still knows the person, so this passes through its login without a form.
  await p.waitForURL((u) => u.searchParams.has("sync"));
  await p.waitForURL(`${BASE}/app`);
  await p.waitForSelector("[data-report]");
  check((await phone.cookies(BASE)).some((c) => c.name === "bl_session"), "a pull after the session ended logs in again and comes back to the report");
  const manifest = await (await p.request.get(`${BASE}/manifest.webmanifest`)).json();
  check(manifest.start_url === "/app" && manifest.display === "standalone", "the app is installable");
  check((await p.locator("body > header a[href='/app']:has-text('베이비로그')").isVisible()) && (await p.locator("body > header img").count()) === 1, "the app keeps the brand in the bar at the top");
  await p.click("button:has-text('로그아웃')");
  await p.waitForURL(`${BASE}/`);
  check(!(await p.evaluate(() => caches.match("/app/snapshot.json"))), "logout deletes the records on the device");
  await p.goto(`${BASE}/app`);
  check(p.url().startsWith(KC), "after logout the report asks for a login");
  await phone.close();
}
const gone = await page.request.get(`${BASE}/app/export.csv`);
check(gone.status() === 404, "the records are not handed out as a file");

/** The post written on the web and reported by another member, and a member who did neither: for the operator's part. */
let reported: { url: string; id: string; words: string; onlooker: Page } | null = null;
// family: an invite link from the web, joined by a new account and by one with an unused family
{
  const makeInvite = async () => {
    await page.goto(`${BASE}/app?view=more`);
    await page.click("a:has-text('가족 초대')");
    const before = await page.locator("[data-invite]").count();
    await page.click("form[action='/app/family/invites'] button");
    await page.waitForFunction((n) => document.querySelectorAll("[data-invite]").length === n + 1, before);
    return (await page.locator("[data-invite] [data-copy]").first().getAttribute("data-copy"))!;
  };
  const guest = async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "ko-KR" });
    return { c, p: await c.newPage(), email: `guest-${Date.now()}@example.com` };
  };
  const signUp = async (p: Page, mail: string) => {
    await p.fill("#email", mail);
    await p.fill("#password", password);
    await p.fill("#password-confirm", password);
    if (await p.locator("#firstName").count()) await p.fill("#firstName", "배우자");
    if (await p.locator("#lastName").count()) await p.fill("#lastName", "테스트");
    await p.click("[type=submit]");
  };
  const SHOTS = process.env.SHOTS;
  const shot = async (p: Page, name: string) => void (SHOTS && (await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })));
  const fits = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

  const link = await makeInvite();
  check(link.startsWith(`${BASE}/join/`), "the web makes an invite link");
  const a = await guest();
  await a.p.goto(link);
  check(!(await text(a.p)).includes("하율"), "an invite says nothing about the family before a login");
  await shot(a.p, "join-anon");
  await a.p.click("a:has-text('회원가입') >> nth=-1");
  await signUp(a.p, a.email);
  await a.p.waitForURL(link);
  check((await text(a.p)).includes("하율") && (await fits(a.p)), "signing up from the link comes back to the invite");
  check((await page.request.get(`${BASE}/app/family`).then((r) => r.text())).includes(link), "opening the link does not use it up");
  await shot(a.p, "join");
  await a.p.click("button:has-text('참여하기')");
  await a.p.waitForSelector("[data-report]");
  check(/투약 \d+건/.test(await text(a.p)), "the new member sees the family's records");
  await a.p.goto(`${BASE}/app/family`);
  check((await text(a.p)).includes("구성원 2명") && (await fits(a.p)), "both are listed as members");
  const small = await a.p.$$eval("main a, main button", (els) => els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().height < 44).map((e) => e.textContent));
  check(small.length === 0, `family tap targets are at least 44px tall${small.length ? `: ${small.join(", ")}` : ""}`);

  // signed up before being invited, with a code typed on the empty report
  const b = await guest();
  await b.p.goto(`${BASE}/signup`);
  await signUp(b.p, b.email);
  await b.p.waitForURL(`${BASE}/app**`);
  await b.p.goto(link);
  check((await text(b.p)).includes("쓸 수 없는 초대"), "a used link is refused");
  const second = await makeInvite();
  await shot(page, "family");
  const posted = await fetch(`${BASE}/join/${second.split("/").pop()}`, { method: "POST", redirect: "manual" });
  check(posted.status === 303 && (await page.request.get(second).then((r) => r.text())).includes("이미"), "joining needs a login, and members are told they already belong");
  await b.p.goto(`${BASE}/app`);
  await shot(b.p, "empty");
  await b.p.fill("#code", second.split("/").pop()!.toLowerCase());
  await b.p.click("button:has-text('참여')");
  await b.p.click("button:has-text('참여하기')");
  await b.p.waitForSelector("[data-report]");
  check(/투약 \d+건/.test(await text(b.p)), "an account that already signed up joins by a typed code");

  const third = await makeInvite();
  await page.click("[data-invite] button:has-text('취소')");
  await page.waitForFunction((l) => !document.querySelector(`[data-copy="${l}"]`), third);
  check((await page.request.get(third)).status() === 404, "a cancelled link no longer works");

  // the community: what every family reads, in the diary tab. Written here as well as in Claude (smoke.ts left a post with a day's records
  // and a thread under it). A writer is a nickname; replies lie folded under their comment; a reported post leaves the reporter's list.
  await page.goto(`${BASE}/app?view=diary`);
  await page.click("[data-diary-switch] a:has-text('커뮤니티')");
  await page.waitForURL(`${BASE}/app/community`);
  const feed = await text(page);
  check((await page.getAttribute("[data-tabbar] [data-tab=diary]", "aria-current")) === "page" && (await page.locator("[data-diary-switch] a[aria-current=page]").innerText()) === "커뮤니티", "the community is the other half of the diary tab");
  check(feed.includes("밤에 다섯 시간을") && /생후 \d+일째/.test(feed) && (await page.locator("[data-post] [data-shared=day]").count()) >= 1, "it lists the post made in Claude, with the day it shares");
  // The newest such post is this run's (the list is everyone's, of earlier runs too).
  const own = await page.locator("[data-post]:has-text('밤에 다섯 시간을')").first().innerText();
  check(/^스모크\d+/.test(own) && !own.includes("하율") && !feed.includes(email) && !own.includes("테스트"), "under a nickname: no baby's name, no account");
  await page.click("[data-write]");
  await page.waitForURL(`${BASE}/app/community/new`);
  const words = `웹에서 쓴 글 ${Date.now()}`;
  await page.fill("[data-post-form] textarea", words);
  check((await page.locator("select[name=share] option[value^='day:']").count()) >= 1, "a day of the last week can go with a post");
  await page.selectOption("select[name=share]", (await page.locator("select[name=share] option[value^='diary:']").first().getAttribute("value"))!);
  await tappable(page, "new post");
  await shot(page, "community-new");
  await page.click("[data-post-form] button[type=submit]");
  await page.waitForURL(/\/app\/community\/[0-9a-f-]{36}$/);
  const written = page.url();
  check((await text(page)).includes(words) && (await page.locator("[data-post] [data-shared=diary]").count()) === 1, "a post is written on the web, with a diary entry");
  await page.goto(`${BASE}/app/community?mine=1`);
  const theirs = BASE + (await page.locator("[data-post]:has-text('밤에 다섯 시간을') a[data-open]").first().getAttribute("href"));

  await a.p.goto(`${BASE}/app/community`);
  check((await a.p.locator("[data-nickname-card]").count()) === 1 && (await a.p.locator("[data-write]").count()) === 0, "nothing is written before a nickname is chosen");
  const guestNick = `손님${String(Date.now()).slice(-6)}`;
  await a.p.fill("[data-nickname-card] input[name=nickname]", guestNick);
  await a.p.click("[data-nickname-card] button[type=submit]");
  await a.p.waitForURL(/notice=nickname/);
  await a.p.goto(theirs);
  check((await a.p.locator("[data-post] [data-shared=day] [data-feed-line]").count()) === 1, "a post's own page draws the shared day on its line");
  check((await a.p.locator("[data-post] [data-menu] [data-delete]").count()) === 0 && (await a.p.locator("[data-post] [data-menu] [data-report]").count()) === 1, "someone else's post can be reported, not deleted");
  await a.p.click("[data-post] [data-like]");
  await a.p.waitForSelector("[data-post] [data-like][aria-pressed=true]");
  check((await a.p.locator("[data-replies]").count()) === 1 && !(await a.p.locator("[data-replies]").evaluate((e) => (e as HTMLDetailsElement).open)), "replies lie folded under their comment");
  await a.p.fill("[data-comment-form=comment] textarea", "저희는 8주부터였어요");
  await a.p.click("[data-comment-form=comment] button[type=submit]");
  await a.p.waitForURL(/#c-/);
  await a.p.click("[data-replies] summary");
  await a.p.click("[data-replies] [data-reply]");
  await a.p.waitForSelector("[data-comment-form=reply]");
  await a.p.fill("[data-comment-form=reply] textarea", "저도 궁금해요");
  await a.p.click("[data-comment-form=reply] button[type=submit]");
  await a.p.waitForURL(/open=/);
  const thread = await a.p.locator("[data-replies][open]").innerText();
  check(thread.includes("답글 2개") && /@스모크\d+ 저도 궁금해요/.test(thread) && (await a.p.locator("[data-comments]").innerText()).includes("댓글 4개"), "a reply to a reply joins the same thread and names whom it answers");
  check(await fits(a.p), "a post has no horizontal overflow");
  await tappable(a.p, "community post");
  await shot(a.p, "community-post");
  await a.p.goto(written);
  await a.p.click("[data-post] [data-menu] summary");
  await a.p.selectOption("[data-post] [data-menu] select[name=reason]", "privacy");
  await a.p.click("[data-post] [data-menu] [data-report]");
  await a.p.waitForURL(/notice=reported/);
  check(!(await text(a.p)).includes(words) && (await a.p.request.get(written)).status() === 404, "a reported post is no longer shown to the one who reported it");
  check(await fits(a.p), "the community has no horizontal overflow");
  await tappable(a.p, "community");
  await shot(a.p, "community");
  check((await b.p.request.get(written).then((r) => r.text())).includes(words), "but still to everyone else, until an operator hides it");
  const anon = await fetch(`${BASE}/app/community`, { method: "POST", redirect: "manual", body: new URLSearchParams({ text: "x" }) });
  check(anon.status === 303 && (anon.headers.get("location") ?? "").startsWith("/login"), "writing needs a login");
  reported = { url: written, id: written.split("/").pop()!, words, onlooker: b.p };
  await a.c.close();
}

// 4. admin
const tok = await (
  await fetch(`${KC}/realms/master/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "admin-cli",
      username: process.env.KC_ADMIN ?? "admin",
      password: process.env.KC_ADMIN_PASSWORD ?? "admin",
    }),
  })
).json();
const kc = (path: string, init: RequestInit = {}) =>
  fetch(`${KC}/admin/realms/baby-log${path}`, {
    ...init,
    headers: { authorization: `Bearer ${tok.access_token}`, "content-type": "application/json" },
  });
const [kcUser] = await (await kc(`/users?email=${encodeURIComponent(email)}&exact=true`)).json();
const role = await (await kc("/roles/admin")).json();
check((await kc(`/users/${kcUser.id}/role-mappings/realm`, { method: "POST", body: JSON.stringify([role]) })).ok, "granted admin role");

// personal access tokens: made on the web, used on the service MCP server only, cut off by a suspension or a revoke
{
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "ko-KR", storageState: await page.context().storageState() });
  const p = await phone.newPage();
  const shot = async (name: string) => void (process.env.SHOTS && (await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true })));
  const mcp = async (token: string, url = MCP_URL, call: { name: string; arguments: Record<string, unknown> } = { name: "get_records", arguments: {} }) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: call }),
    });
    return { status: res.status, body: await res.text() };
  };
  await p.goto(`${BASE}/app?view=more`);
  await p.click("a:has-text('액세스 토큰')");
  await p.fill("#name", "스모크 노트북");
  await p.click("button:has-text('토큰 만들기')");
  const token = (await p.locator("[data-new-token] [data-copy]").first().getAttribute("data-copy"))!;
  check(/^blp_[\w-]{43}$/.test(token), "the web makes an access token");
  check((await p.locator("[data-new-token] [data-copy]").nth(1).getAttribute("data-copy"))!.includes(`${MCP_URL} --header "Authorization: Bearer ${token}"`), "with a command to paste");
  check((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, "the token fits a phone");
  const small = await p.$$eval("main a:not(p a), main button, main summary, main label:has(input)", (els) => els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().height < 44).map((e) => e.textContent));
  check(small.length === 0, `token tap targets are at least 44px tall${small.length ? `: ${small.join(", ")}` : ""}`);
  await shot("token-new");
  await p.reload();
  check(!(await p.content()).includes(token) && (await p.locator("[data-token]").count()) === 1, "reloading neither shows it again nor makes another");

  // before its first use, as an active account is remembered for a minute
  const enable = (enabled: boolean) => kc(`/users/${kcUser.id}`, { method: "PUT", body: JSON.stringify({ enabled }) });
  await enable(false);
  check((await mcp(token)).status === 401, "a suspended account's token is refused");
  await enable(true);
  const used = await mcp(token);
  check(used.status === 200 && used.body.includes("하율"), "the token opens the person's records over MCP");
  check((await mcp(`${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`)).status === 401, "a changed token is refused");
  check((await mcp(token, ADMIN_MCP_URL)).status === 401, "the operator MCP server takes no access tokens, even an operator's");

  // more than one baby: the baby's name chooses between them, and the one looked at last is remembered
  {
    const row = () => p.evaluate(() => Math.round(document.querySelector("[data-baby-row]")!.getBoundingClientRect().height));
    const shown = () => p.locator("[data-baby-row] h1 summary span").first().innerText();
    const isOpen = () => p.evaluate(() => document.querySelector<HTMLDetailsElement>("[data-baby-pick]")?.open);
    await p.goto(`${BASE}/app`);
    const one = await row();
    check((await p.locator("[data-baby-pick]").count()) === 0, "with one baby the name is only a name");
    const added = await mcp(token, MCP_URL, { name: "manage_family", arguments: { action: "add_baby", baby_name: "하준", birth_date: "2026-11-02", sex: "male" } });
    check(added.status === 200 && added.body.includes("하준"), "a second baby is added over MCP");
    await p.goto(`${BASE}/app?sync=1`);
    await p.waitForSelector("[data-baby-pick]");
    await p.waitForSelector("html.pull-on");
    check((await shown()) === "하율" && (await row()) === one, `with two, the name chooses between them, and its row is no higher for it (${one}px)`);
    await tappable(p, "the baby's name");
    await p.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
    await p.click("[data-baby-pick] summary");
    const list = await p.evaluate(() => {
      const box = document.querySelector("[data-baby-list]")!.getBoundingClientRect();
      return { names: [...document.querySelectorAll("[data-baby-list] a")].map((a) => `${a.querySelector("span")!.textContent}${a.getAttribute("aria-current") ? "*" : ""}`).join(), inside: box.left >= 0 && box.right <= innerWidth && box.height > 88, over: document.documentElement.scrollWidth - innerWidth };
    });
    check(list.names === "하율*,하준" && list.inside && list.over <= 0, `a tap on the name opens the babies of the family under it, the one shown marked (${list.names})`);
    await tappable(p, "the list of babies");
    if (process.env.SHOTS) await p.waitForTimeout(1600); // the home plays in
    await shot("web-m-light-babies");
    await p.mouse.click(195, 600);
    check((await isOpen()) === false && (await shown()) === "하율" && p.url() === `${BASE}/app?baby=${await p.getAttribute("[data-report]", "data-baby")}`, "a tap anywhere else closes it, and chooses nothing");
    await p.click("[data-baby-pick] summary");
    await p.click("[data-baby-list] a:has-text('하준')");
    await p.waitForFunction(() => document.querySelector("[data-baby-row] h1 summary span")?.textContent === "하준");
    const other = (await p.getAttribute("[data-report]", "data-baby"))!;
    check(p.url() === `${BASE}/app?baby=${other}` && (await isOpen()) === false && (await text(p)).includes("기록 없음") && (await p.evaluate(() => document.querySelectorAll("[data-report] > [data-page]").length)) === 1, "the baby chosen is shown on the tab that is open, in place, and the list closes");
    await turn(p, "[data-tab=baby]", "baby");
    check((await shown()) === "하준" && (await p.locator("[data-baby-figure] circle[data-draw].stroke-chart-2").count()) === 1, "the other tabs go on with that baby");
    check(await p.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload), "without a page load");
    // An address that names no baby (the app opened from the home screen) means the baby looked at last.
    await p.goto(`${BASE}/app`);
    check((await shown()) === "하준" && p.url() === `${BASE}/app?baby=${other}`, "opened without a baby in the address, the app starts with the baby looked at last");
    // The home records a feeding or a diaper in one tap, with nothing to confirm.
    {
      const since = (tone: string) => p.locator(`[data-since=${tone}]`);
      const today = (tone: string, want: string) => p.waitForFunction(([t, w]) => document.querySelector(`[data-since=${t}] [data-today]`)?.textContent?.includes(w!), [tone, want] as const);
      const said = (want: string) => p.waitForFunction((w) => document.querySelector("[data-said][data-on]")?.textContent?.includes(w), want);
      const ready = () => p.waitForFunction(() => [...document.querySelectorAll<HTMLButtonElement>("[data-quick] button")].every((b) => !b.disabled));
      const waited = (await p.evaluate(() => [...document.querySelectorAll("[data-quick] button")].map((b) => b.getBoundingClientRect()).map((r) => r.width >= 48 && r.height >= 48))) as boolean[];
      check(waited.length === 3 && waited.every(Boolean), "the home has a button for a feeding and two for a diaper, 48px at least");
      await p.evaluate(() => ((window as unknown as { __quick: boolean }).__quick = true));
      check((await since("feeding").locator("button").innerText()).includes("120ml"), "with no feeding before it, the button offers 120ml");
      await since("feeding").locator("button").click();
      await said("분유 120ml 기록했어요");
      await today("feeding", "120ml");
      check((await since("feeding").locator("[data-elapsed]").innerText()) === "방금", "a tap records the feeding, and the home shows it at once");
      await ready();
      // Like the last one, whatever that was.
      const fed = async (args: Record<string, unknown>) => {
        await mcp(token, MCP_URL, { name: "log_feeding", arguments: { baby: "하준", ...args } });
        await p.goto(`${BASE}/app?sync=1&baby=${other}`);
        await p.waitForSelector("html.pull-on");
        await p.evaluate(() => ((window as unknown as { __quick: boolean }).__quick = true));
      };
      await fed({ kind: "breast", side: "left", duration_min: 12 });
      await since("feeding").locator("button").click();
      await said("직수 오른쪽 12분 기록했어요");
      await today("feeding", "24분");
      check(true, "after the breast it is the other breast, for as long");
      await ready();
      await fed({ kind: "pumped", amount_ml: 90 });
      check((await since("feeding").locator("button").innerText()).includes("90ml"), "after another amount it offers that amount");
      await since("diaper").locator("button:has-text('소변')").dblclick();
      await said("소변 기저귀 기록했어요");
      await today("diaper", "소변 1회 · 대변 0회");
      await ready();
      await since("diaper").locator("button:has-text('대변')").click();
      await said("대변 기저귀 기록했어요");
      await today("diaper", "소변 1회 · 대변 1회");
      check(await p.evaluate(() => (window as unknown as { __quick?: boolean }).__quick), "a diaper too, wet or dirty, once for a double tap, without a page load");
      await ready();
      await p.context().setOffline(true);
      await since("diaper").locator("button:has-text('소변')").click();
      await said("연결이 없어 기록하지 못했어요");
      await p.context().setOffline(false);
      await ready();
      check((await since("diaper").locator("[data-today]").innerText()).includes("소변 1회"), "with no connection it says that nothing was recorded");
      // The server has written it, but the answer is lost on the way.
      const lost = (url: URL) => url.pathname === "/app/quick";
      await p.route(lost, async (route) => {
        await route.fetch();
        await route.abort("connectionreset");
      });
      await since("diaper").locator("button:has-text('대변')").click();
      await said("응답을 받지 못했어요");
      await today("diaper", "소변 1회 · 대변 2회");
      await p.unroute(lost);
      check(true, "with the answer lost it does not say that nothing was recorded, and reads the records again");
      const post = (form: Record<string, string>) => p.request.post(`${BASE}/app/quick`, { form, headers: { accept: "application/json" }, maxRedirects: 0 });
      check((await post({ baby: "00000000-0000-0000-0000-000000000000", what: "wet" })).status() === 400 && (await post({ baby: other, what: "weight" })).status() === 400, "another family's baby, or anything else to record, is refused");
      const plain = await p.request.post(`${BASE}/app/quick`, { form: { baby: other, what: "wet" }, headers: { accept: "text/html" }, maxRedirects: 0 });
      check(plain.status() === 303 && plain.headers().location === `/app?baby=${other}&sync=1`, "without the script the form leads back to the home");
      check((await fetch(`${BASE}/app/quick`, { method: "POST", redirect: "manual", body: new URLSearchParams({ baby: other, what: "wet" }) })).status === 303, "recording needs a login");
    }
    // (Where the server draws the page, it remembers in a cookie.)
    check((await (await p.request.get(`${BASE}/app?baby=${other}`)).text()).includes(`data-baby="${other}"`) && (await (await p.request.get(`${BASE}/app`)).text()).includes(`data-baby="${other}"`), "the server remembers too, for a browser that keeps no records");
    await p.click("[data-baby-pick] summary");
    await p.click("[data-baby-list] a:has-text('하율')");
    await p.waitForFunction(() => document.querySelector("[data-baby-row] h1 summary span")?.textContent === "하율");
    await p.goBack();
    await p.waitForFunction(() => document.querySelector("[data-baby-row] h1 summary span")?.textContent === "하준");
    check(true, "the browser's back leads to the baby before");
    await p.goForward();
    await p.waitForFunction(() => document.querySelector("[data-baby-row] h1 summary span")?.textContent === "하율");
    await p.request.get(`${BASE}/app?baby=${await p.getAttribute("[data-report]", "data-baby")}`);
    // On a wide screen the list opens the same way.
    await page.goto(`${BASE}/app?sync=1`);
    await page.click("[data-baby-pick] summary");
    await page.waitForSelector("[data-baby-list]");
    if (process.env.SHOTS) await page.waitForTimeout(1600);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/web-d-light-babies.png` });
    await page.keyboard.press("Enter");
  }
  await p.goto(`${BASE}/app/tokens`);
  check((await text(p)).includes("마지막 사용"), "the list shows its last use");
  await p.click("[data-token] summary");
  await shot("token-list");
  await p.click("button:has-text('토큰 폐기')");
  await p.waitForFunction(() => !document.querySelector("[data-token]"));
  check((await mcp(token)).status === 401, "a revoked token stops working at once");
  const anonymous = await fetch(`${BASE}/app/tokens`, { method: "POST", redirect: "manual", body: new URLSearchParams({ name: "x", days: "30" }) });
  check(anonymous.status === 303, "making a token needs a login");
  await phone.close();
}

await page.click("button:has-text('로그아웃')");
await page.waitForURL(`${BASE}/`);
check((await text(page)).includes("로그인"), "logged out");
await page.goto(`${ADMIN}/tools`);
await page.waitForSelector("#kc-form-login");
await loginShots("login");
await keycloakLogin(page, ADMIN);
check(page.url() === `${ADMIN}/tools`, "login returns to the admin portal page");

for (const path of ["/", "/tools", "/tools?range=30d", "/calls", "/calls?outcome=user_error", "/users"]) {
  const res = await page.goto(`${ADMIN}${path}`);
  body = await text(page);
  check(res?.status() === 200, `${path} renders`);
  const html = await page.content();
  check(!/하율|양 많음|목욕하고 로션|example\.com|스모크|테스트/.test(html), `${path} shows no user data`);
}
await page.goto(`${ADMIN}/calls?outcome=user_error`);
check((await text(page)).includes("FUTURE_TIME"), "call history shows the error code");
await page.goto(`${ADMIN}/tools`);
check((await text(page)).includes("log_feeding"), "tool stats list the tools");
await page.goto(`${ADMIN}/accounts?q=${encodeURIComponent(email)}`);
body = await text(page);
check(body.includes(email) && body.includes("운영자"), "account management finds the account and shows the admin role");
check(!/하율|양 많음/.test(await page.content()), "account management shows no records");
check((await page.locator(`form[action^='/accounts/${kcUser.id}/']`).count()) === 0, "no actions on one's own account");

// programs that may register themselves: added and removed in the portal, applied by Keycloak at once
{
  const host = `app-${Date.now()}.example.com`;
  const register = async () =>
    (
      await fetch(`${KC}/realms/baby-log/clients-registrations/openid-connect`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_name: "smoke", redirect_uris: [`https://${host}/oauth/callback`], token_endpoint_auth_method: "none" }),
      })
    ).status;
  const add = async (value: string) => {
    await page.goto(`${ADMIN}/programs`);
    await page.fill("input[name=host]:not([type=hidden])", value);
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await page.waitForURL(/done=/);
    return new URL(page.url()).searchParams.get("done");
  };
  check((await register()) === 403, "a program that is not on the list cannot register");
  check((await add(`https://${host}/oauth/callback?x=1`)) === "added", "portal adds a program from its callback address");
  check((await text(page)).includes(host), "added program is listed");
  check((await register()) === 201, "the program can register right away");
  check((await add(host.toUpperCase())) === "exists", "the same program is not added twice");
  for (const bad of ["*.example.com", "http://example.com/cb", "10.0.0.1", "example.com:8443", "intranet"]) check((await add(bad)) === "invalid", `portal refuses ${bad}`);
  check((await page.locator("form[action='/programs/remove'] input[value='claude.ai']").count()) === 0, "built-in programs have no remove button");
  const forged = await page.request.post(`${ADMIN}/programs/add`, { form: { host: "evil.example.com" }, headers: { origin: "https://evil.example.com" } });
  check(forged.status() === 403, "a form posted from another site is refused");
  await page.locator(`form[action='/programs/remove']:has(input[value='${host}']) button`).click();
  await page.waitForURL(/done=removed/);
  check((await register()) === 403, "a removed program cannot register");
  const left = (await (await kc("/clients?max=10000")).json()).filter((c: { redirectUris?: string[] }) => c.redirectUris?.some((u) => u.includes(host)));
  for (const c of left) await kc(`/clients/${c.id}`, { method: "DELETE" });
}

// the community's reports: the operator reads what was reported, and nothing else of the community, and hides it
{
  const { url, id, words, onlooker } = reported!;
  await page.goto(`${ADMIN}/community`);
  const html = await page.content();
  check(html.includes(words) && html.includes("개인정보 노출"), "the portal lists the reported post with why it was reported");
  check(!/하율|example\.com|밤에 다섯 시간을/.test(html), "and no post that was not reported, no baby's name, no account");
  const forged = await page.request.post(`${ADMIN}/community/post/${id}/hide`, { headers: { origin: "https://evil.example.com" } });
  check(forged.status() === 403, "hiding from another site is refused");
  await page.locator(`[data-reported='${id}'] button:has-text('가리기')`).click();
  await page.waitForURL(/done=hidden/);
  check((await onlooker.request.get(url)).status() === 404, "a hidden post is gone for the other members");
  await page.goto(url); // back into the web app by the login that is still open
  await page.waitForURL(url);
  check((await text(page)).includes(words) && (await page.locator("[data-post] [data-byline]").innerText()).includes("가려짐"), "its writer still reads it, marked as hidden");
  await page.goto(`${ADMIN}/community`);
  await page.locator(`[data-reported='${id}'] button:has-text('다시 보이기')`).click();
  await page.waitForURL(/done=shown/);
  check((await onlooker.request.get(url)).status() === 200, "and it shows again once the operator lets it");
}

await page.setViewportSize({ width: 390, height: 844 });
const pages = [...["/", "/connect", "/privacy", "/app", ...["records", "doses", "given", "baby", "weight", "temperature", "diary", "vaccines", "more"].map((v) => `/app?view=${v}`), "/app/family", "/app/tokens", "/app/community", "/app/community/new", "/static/app/offline"].map((p) => BASE + p), reported!.url, ...["/", "/tools", "/calls", "/users", "/accounts", "/programs", "/community"].map((p) => ADMIN + p)];
for (const path of pages) {
  await page.goto(path);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(over <= 0, `${path} has no horizontal overflow at 390px`);
  await tappable(page, path);
  if ((path.startsWith(ADMIN) && path !== `${ADMIN}/` && path !== `${ADMIN}/programs` && path !== `${ADMIN}/community`) || path === `${BASE}/app?view=doses` || path === `${BASE}/app?view=given`) {
    const shown = await page.evaluate(() => ({
      tables: [...document.querySelectorAll("[data-slot=table-container]")].filter((e) => (e as HTMLElement).offsetParent !== null).length,
      lists: [...document.querySelectorAll("[data-slot=stack-list]")].filter((e) => (e as HTMLElement).offsetParent !== null).length,
    }));
    check(shown.tables === 0 && shown.lists > 0, `${path} shows lists instead of tables at 390px`);
  }
}

// between phone and desktop: a table shows only where it fits, a list below that
for (const path of ["/tools", "/calls", "/calls?outcome=user_error", "/users", "/accounts"]) {
  await page.goto(`${ADMIN}${path}`);
  const wide: string[] = [];
  for (const width of [640, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const [over, shown] = await page.evaluate(() => {
      const tables = [...document.querySelectorAll("[data-slot=table-container]")];
      const visible = document.querySelectorAll("[data-slot=table-container], [data-slot=stack-list]");
      return [tables.some((e) => e.scrollWidth > e.clientWidth), [...visible].some((e) => (e as HTMLElement).offsetParent !== null)] as const;
    });
    if (over || !shown) wide.push(`${width}px`);
  }
  check(wide.length === 0, `${path} never scrolls a table sideways${wide.length ? `: ${wide.join(", ")}` : ""}`);
}

// a tablet or a PC: the app is drawn larger, by one factor, and the home fills the screen (DESIGN.md: 반응형)
for (const [w, h, root, cols, what] of [
  [390, 844, 16, 1, "a phone"],
  [844, 390, 16, 2, "a phone on its side"],
  [667, 375, 16, 1, "a small phone on its side"],
  [820, 1180, 20, 1, "a tablet"],
  [1180, 820, 20, 2, "a tablet on its side"],
  [1280, 720, 20, 2, "a small PC"],
  [1920, 1080, 24, 2, "a PC"],
] as const) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`${BASE}/app`);
  // (No helper functions in there: the script runner's naming of them does not exist in the page.)
  const seen = await page.evaluate(() => {
    const [now, summary, tabs, ring, line] = ["[data-home] > section", "[data-summary]", "[data-tabbar]", "[data-since] > span", "[data-today-line]"].map((q) => document.querySelector(q)!.getBoundingClientRect());
    const [root, small] = [document.documentElement, document.querySelector("[data-sync]")!].map((e) => parseFloat(getComputedStyle(e).fontSize));
    return {
      root: root!,
      small: small!,
      ring: ring!.width,
      cols: now!.top === summary!.top || line!.left > now!.right ? 2 : 1,
      // Today's feedings beside the two cards, down all of their height.
      line: line!.height > 0 && Math.abs(line!.top - now!.top) < 1 && Math.abs(line!.bottom - summary!.bottom) < 1,
      marks: [...document.querySelectorAll("[data-today-line] [data-fed] circle")].length,
      over: document.documentElement.scrollWidth - innerWidth,
      scroll: document.documentElement.scrollHeight - innerHeight,
      under: tabs!.top - summary!.bottom,
    };
  });
  check(seen.root === root && Math.abs(seen.small - (root * 13) / 16) < 0.01, `on ${what} (${w}×${h}) the app is drawn at ${root / 16}: the sizes written in px too`);
  check(seen.cols === cols && seen.over <= 0, `on ${what} the home has ${cols} column${cols > 1 ? "s" : ""} and nothing runs off the side`);
  if (root > 16) check(seen.scroll <= 0 && seen.under < 3 * root, `on ${what} the home fills the screen down to the tabs and does not scroll (${Math.round(seen.scroll)}px over, ${Math.round(seen.under)}px above the tabs)`);
  check(Math.abs(seen.ring - 4 * root) < 0.01, `on ${what} the rings are as on a phone, by that factor`);
  // Side by side with height to spare, today's feedings stand beside the summary; elsewhere the home is the summary alone.
  const roomy = cols === 2 && h >= 800;
  check(seen.line === roomy && (!roomy || seen.marks > 3), `on ${what} the home ${roomy ? "has today's feedings down the line of the day, beside the two cards" : "is the summary alone"}`);
}
for (const [w, h] of [[820, 1180], [1180, 820], [844, 390], [740, 360]] as const) {
  // Two columns: a wide screen, or a phone on its side (site.css: `side:`).
  const side = w >= 1024 || (w > h && w >= 720 && h < 640);
  await page.setViewportSize({ width: w, height: h });
  for (const path of pages.filter((p) => p.startsWith(`${BASE}/app`))) {
    await page.goto(path);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} has no horizontal overflow at ${w}px`);
  }
  await page.goto(`${BASE}/app?view=records`);
  const [cal, day] = await page.evaluate(() => ["#calendar", "[data-cal-day]"].map((q) => Math.round(document.querySelector(q)!.getBoundingClientRect().left)));
  const [calTop, dayTop, weekTop] = await page.evaluate(() => ["#calendar", "[data-cal-day]", "[data-week-card]"].map((q) => Math.round(document.querySelector(q)!.getBoundingClientRect().top)));
  check(!side ? cal === day && calTop! < dayTop! && dayTop! < weekTop! : cal! < day! && calTop === dayTop, `at ${w}×${h} the calendar leads: ${!side ? "the day under it, the week last" : "the day beside it"}`);
  // Every tab stands in two columns there, as on a tablet: the baby beside its facts, a measurement beside the baby.
  // In one column the baby leads both.
  for (const [view, a, b] of [["baby", "[data-baby-figure]", "[data-baby-facts]"], ["weight", "[data-baby-figure]", "[data-measure=weight]"], ["doses", "[data-doses-today]", "[data-doses-vaccines]"], ["more", "[data-report] [data-slot=card]", "[data-report] [data-slot=card] ~ [data-slot=card]"]] as const) {
    await page.goto(`${BASE}/app?view=${view}`);
    const [l, r] = await page.evaluate(([a, b]) => [a, b].map((q) => { const e = document.querySelector(q!); const box = e?.getBoundingClientRect(); return box && box.width > 0 ? Math.round(box.left) : null; }), [a, b]);
    check(side ? l != null && r != null && l < r : l != null && (l === r || r! < l + 100), `at ${w}×${h} ${view} ${side ? "stands in two columns" : "is one column"}`);
  }
  if (side) {
    await page.goto(`${BASE}/app?view=temperature`);
    check(await page.evaluate(() => document.querySelector("[data-fig-chip=temperature]")?.getAttribute("aria-current") === "page" && document.querySelector("[data-fig-tool=height]")?.getAttribute("opacity") === "0.3" && !document.querySelector("[data-fig-tool=temperature]")?.hasAttribute("opacity")), `at ${w}×${h} the figure beside a measurement has that one's chip and tool standing out`);
  }
}
// Wide and high enough, the two halves part: the calendar with the week under it fits the height and does not scroll, the day scrolls on its own.
// The row of the baby is in the same place on every tab, and what is under it as far from it: no gap opens between two.
for (const [w, h] of [[390, 844], [844, 390], [820, 1180], [1024, 768], [1180, 820], [1440, 900]] as const) {
  await page.setViewportSize({ width: w, height: h });
  const gaps: string[] = [];
  for (const view of ["today", "baby", "records", "doses", "diary"]) {
    await page.goto(`${BASE}/app?view=${view}`);
    gaps.push(
      await page.evaluate(() => {
        const row = document.querySelector("[data-baby-row]")!;
        const box = row.getBoundingClientRect();
        return [box.top - document.querySelector("body > header")!.getBoundingClientRect().bottom, row.nextElementSibling!.getBoundingClientRect().top - box.bottom].map(Math.round).join("/");
      }),
    );
  }
  check(new Set(gaps).size === 1, `the row of the baby is in the same place on every tab at ${w}×${h} (${gaps.join(" ")})`);
}
for (const [w, h, what] of [[1180, 820, "a tablet on its side"], [1024, 800, "the lowest such screen"], [1920, 1080, "a PC"]] as const) {
  await page.setViewportSize({ width: w, height: h });
  for (const month of ["", "&month=2026-11"]) {
    await page.goto(`${BASE}/app?view=records${month}`);
    const seen = await page.evaluate(() => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const [left, right] = ["calendar", "day"].map((p) => document.querySelector<HTMLElement>(`[data-cal-pane=${p}]`)!);
      const [cal, week, tabs, cell] = ["#calendar", "[data-week-card]", "[data-tabbar]", "[data-cal-cell]"].map((q) => document.querySelector(q)!.getBoundingClientRect());
      return {
        weeks: document.querySelectorAll("#calendar tbody tr").length,
        page: document.documentElement.scrollHeight - innerHeight,
        left: left!.scrollHeight - left!.clientHeight,
        right: right!.scrollHeight - right!.clientHeight,
        under: week!.left === cal!.left && week!.top > cal!.bottom,
        gap: (tabs!.top - week!.bottom) / rem,
        cell: cell!.height / rem,
        bars: document.querySelector("[data-week-bars]")!.getBoundingClientRect().height / rem,
      };
    });
    check(seen.page <= 0 && seen.left <= 0 && seen.under, `on ${what} (${w}×${h}) a month of ${seen.weeks} weeks and the last seven days under it fit the height: neither the page nor that half scrolls`);
    check(seen.gap > 0 && seen.gap < 1 && seen.cell >= 2.125 && seen.cell <= 3.5 && seen.bars >= 2.49, `and they fill it down to the tabs (a day ${seen.cell.toFixed(2)}rem high, the bars ${seen.bars.toFixed(2)}rem)`);
    if (!month) check(seen.right > 0, `on ${what} the day beside them scrolls on its own`);
  }
}
// The baby beside what is read of it: the figure fits the height and stays, and only the other half scrolls.
for (const [w, h, what] of [[1180, 820, "a tablet on its side"], [1024, 690, "a small tablet with the browser's bars"], [1280, 720, "a small PC"], [1920, 1080, "a PC"]] as const) {
  await page.setViewportSize({ width: w, height: h });
  for (const view of ["baby", "weight"]) {
    await page.goto(`${BASE}/app?view=${view}`);
    const at = () =>
      page.evaluate(() => {
        const [fig, tabs, row] = ["[data-baby-figure]", "[data-tabbar]", "[data-baby-root]"].map((q) => document.querySelector(q)!.getBoundingClientRect());
        const read = document.querySelector("[data-baby-read]")!;
        return { top: fig!.top, fits: fig!.top >= row!.top - 1 && fig!.bottom <= tabs!.top, page: document.documentElement.scrollHeight - innerHeight, y: read.scrollTop, more: read.scrollHeight - read.clientHeight };
      });
    const before = await at();
    await page.mouse.move(w * 0.75, h * 0.5);
    await page.mouse.wheel(0, 300);
    if (before.more > 0) await page.waitForFunction(() => document.querySelector("[data-baby-read]")!.scrollTop > 0);
    const after = await at();
    check(before.fits && before.page <= 0 && after.top === before.top && (view === "baby" || after.y > 0), `on ${what} (${w}×${h}) the baby fits the first half and stays, and only what is beside it scrolls (${view})`);
  }
  await page.click("[data-fig-chip=temperature]");
  await page.waitForFunction(() => document.querySelector("[data-measure=temperature]") && document.querySelector("[data-baby-read]")!.scrollTop === 0);
  check(true, "and another measurement starts at its top");
  await page.waitForSelector("html.pull-on");
  await turn(page, "[data-tab=baby]", "baby");
  await page.evaluate(() => (document.querySelector("[data-baby-read]")!.scrollTop = 100));
  await page.click("[data-tab=baby]");
  await page.waitForFunction(() => document.querySelector("[data-baby-read]")!.scrollTop === 0);
  check(true, "the tab it is on, tapped again, leads back to its top");
  // Going back to it, from another tab and from another measurement, it is where it was read to.
  await page.waitForSelector("html.pull-on");
  await turn(page, "[data-fig-chip=weight]", "weight");
  const left = await page.evaluate(() => { const e = document.querySelector("[data-baby-read]")!; e.scrollTop = 150; return e.scrollTop; });
  for (const [to, view] of [["[data-tab=doses]", "doses"], ["[data-fig-chip=temperature]", "temperature"]] as const) {
    await turn(page, to, view);
    await page.goBack();
    await page.waitForFunction(() => document.querySelector<HTMLElement>("[data-report]")?.dataset.view === "weight" && !document.documentElement.dataset.pageNav);
    const y = await page.evaluate(() => [document.querySelector("[data-baby-read]")!.scrollTop, scrollY].join());
    check(left > 0 && y === `${left},0`, `and the way back from ${view} leads to where it was read to (${y})`);
  }
}
// By a finger: pulling the scrolled half down scrolls it back, and does not read the records again.
{
  const tablet = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, locale: "ko-KR", storageState: await page.context().storageState() });
  const p = await tablet.newPage();
  await p.goto(`${BASE}/app?view=weight`);
  await p.waitForSelector("html.pull-on");
  const y = await p.evaluate(() => { const e = document.querySelector("[data-baby-read]")!; e.scrollTop = 200; return e.scrollTop; });
  const touch = await tablet.newCDPSession(p);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 880, y: 300 }] });
  for (let to = 310; to <= 400; to += 10) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 880, y: to }] });
  const pulled = await p.evaluate(() => document.querySelector("[data-pull]")!.hasAttribute("data-dragging"));
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await p.waitForFunction((y) => document.querySelector("[data-baby-read]")!.scrollTop < y, y);
  check(y > 0 && !pulled, "on a tablet a finger scrolls that half back up: it is not taken for a pull to refresh");
  await tablet.close();
}
await page.setViewportSize({ width: 390, height: 844 });

// dark mode toggle: chosen on the site, remembered in a cookie, rendered by the server
await page.goto(`${BASE}/connect`);
await page.click("a[aria-label='다크 모드']");
await page.waitForURL(`${BASE}/connect`);
check((await page.getAttribute("html", "data-theme")) === "dark", "dark mode toggle switches the page to dark and returns to it");
check(await page.locator("a[aria-label='라이트 모드']").isVisible(), "dark page offers the light mode toggle");
await page.goto(`${BASE}/app`);
check((await page.getAttribute("html", "data-theme")) === "dark", "chosen theme applies across the site");
await page.click("a[aria-label='라이트 모드']");
check((await page.getAttribute("html", "data-theme")) === "light", "light mode toggle switches back");
await page.context().clearCookies({ name: "theme" });
await page.setViewportSize({ width: 1280, height: 720 });

const screens = [
  ["landing", `${BASE}/`],
  ["connect", `${BASE}/connect`],
  ["privacy", `${BASE}/privacy`],
  ["report", `${BASE}/app`],
  ["records", `${BASE}/app?view=records`],
  ["doses", `${BASE}/app?view=doses`],
  ["given", `${BASE}/app?view=given`],
  ["baby", `${BASE}/app?view=baby`],
  ["temperature", `${BASE}/app?view=temperature`],
  ["diary", `${BASE}/app?view=diary`],
  ["vaccines", `${BASE}/app?view=vaccines`],
  ["more", `${BASE}/app?view=more`],
  ["family", `${BASE}/app/family`],
  ["tokens", `${BASE}/app/tokens`],
  ["community", `${BASE}/app/community`],
  ["community-post", reported!.url],
  ["community-new", `${BASE}/app/community/new`],
  ["offline", `${BASE}/static/app/offline`],
  ["admin", `${ADMIN}/`],
  ["tools", `${ADMIN}/tools`],
  ["calls", `${ADMIN}/calls`],
  ["users", `${ADMIN}/users`],
  ["accounts", `${ADMIN}/accounts`],
  ["programs", `${ADMIN}/programs`],
  ["reports", `${ADMIN}/community`],
] as const;
for (const [name, path] of screens) {
  if (!process.env.SHOTS) break;
  for (const scheme of ["light", "dark"] as const) {
    // Without motion: a full-page shot would catch the report before its marks have played in.
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    // The app is drawn larger on a tablet (upright "t", on its side "l"), and a phone on its side ("s") has two columns: those in light only.
    const app = path.startsWith(`${BASE}/app`) && scheme === "light";
    for (const [w, h, tag] of [[390, 844, "m"], [1280, 900, "d"], ...(app ? ([[820, 1180, "t"], [1180, 820, "l"], [844, 390, "s"]] as const) : [])] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(path);
      await page.screenshot({ path: `${process.env.SHOTS}/web-${tag}-${scheme}-${name}.png`, fullPage: true });
      // Scrolled on a phone: the header has left, and the page shows through the tabs.
      if (name === "records" && tag === "m") {
        await page.evaluate(() => scrollTo(0, 420));
        await page.waitForFunction(() => document.documentElement.dataset.bar === "away");
        await page.screenshot({ path: `${process.env.SHOTS}/web-${tag}-${scheme}-${name}-scrolled.png` });
      }
    }
  }
}

await browser.close();
console.log("\nweb smoke passed");
