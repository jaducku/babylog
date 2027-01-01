/**
 * End-to-end smoke test of the connector flow, the way Claude does it:
 * protected-resource discovery → Keycloak dynamic client registration →
 * sign-up + consent in a real browser → PKCE token exchange → MCP tool calls.
 *
 *   MCP_URL=http://localhost:3000/mcp npx tsx scripts/smoke.ts [email] [password]
 *
 * Needs Playwright with Chromium available (require("playwright")).
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { chromium } from "playwright";

const MCP_URL = process.env.MCP_URL ?? "http://localhost:3000/mcp";
const REDIRECT = "http://localhost:8765/callback";
const email = process.argv[2] ?? `smoke-${Date.now()}@example.com`;
const password = process.argv[3] ?? "Smoke-test-123!";

const b64url = (b: Buffer) => b.toString("base64url");

async function getToken(): Promise<string> {
  const unauth = await fetch(MCP_URL, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const www = unauth.headers.get("www-authenticate") ?? "";
  const prmUrl = /resource_metadata="([^"]+)"/.exec(www)?.[1];
  if (unauth.status !== 401 || !prmUrl) throw new Error(`expected 401 challenge, got ${unauth.status} ${www}`);
  const prm = await (await fetch(prmUrl)).json();
  const issuer: string = prm.authorization_servers[0];
  const as = await (await fetch(`${issuer}/.well-known/openid-configuration`)).json();
  console.log("AS:", as.issuer);

  const reg = await fetch(as.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Smoke test",
      redirect_uris: [REDIRECT],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      // Claude sends the scopes the resource advertises; Keycloak's DCR policy checks them.
      scope: prm.scopes_supported.join(" "),
    }),
  });
  if (!reg.ok) throw new Error(`DCR failed: ${reg.status} ${await reg.text()}`);
  const client = await reg.json();
  console.log("DCR client:", client.client_id);

  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const auth = new URL(as.authorization_endpoint);
  auth.search = new URLSearchParams({
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: REDIRECT,
    scope: prm.scopes_supported.join(" "),
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "xyz",
    resource: prm.resource,
  }).toString();

  const browser = await chromium.launch();
  const page = await browser.newPage({ locale: "ko-KR" });
  let code: string | null = null;
  const callback = createServer((req, res) => {
    code = new URL(req.url!, REDIRECT).searchParams.get("code");
    res.end("ok");
  }).listen(8765);
  if (process.env.DEBUG) page.on("framenavigated", (f) => f === page.mainFrame() && console.log("nav", f.url().slice(0, 120)));
  await page.goto(auth.toString());
  await page.waitForSelector("#kc-form-login, #kc-register-form, a[href*='registration']");
  if (process.env.LOGIN) {
    await page.fill("#username", email);
    await page.fill("#password", password);
    await page.click("[type=submit]");
  } else if (await page.locator("a[href*='registration']").count()) {
    await page.click("a[href*='registration']");
    await page.waitForSelector("#email");
    await page.fill("#email", email);
    await page.fill("#password", password);
    await page.fill("#password-confirm", password);
    if (await page.locator("#firstName").count()) await page.fill("#firstName", "스모크");
    if (await page.locator("#lastName").count()) await page.fill("#lastName", "테스트");
    await page.click("[type=submit]");
  }
  // Consent screen (anonymous DCR clients require it).
  await page.waitForLoadState();
  if (!code && (await page.locator("#kc-login, [name=accept]").count())) {
    await page.screenshot({ path: process.env.CONSENT_SHOT ?? "/tmp/consent.png" });
    await page.click("#kc-login, [name=accept]");
  }
  for (let i = 0; i < 50 && !code; i++) await page.waitForTimeout(100);
  if (!code) {
    await page.screenshot({ path: "/tmp/smoke-fail.png" });
    console.log(page.url());
    throw new Error("no authorization code");
  }
  await browser.close();
  callback.close();

  const tok = await fetch(as.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      client_id: client.client_id,
      code_verifier: verifier,
      resource: prm.resource,
    }),
  });
  const t = await tok.json();
  if (!t.access_token) throw new Error(`token exchange failed: ${JSON.stringify(t)}`);
  const claims = JSON.parse(Buffer.from(t.access_token.split(".")[1], "base64url").toString());
  console.log("token aud:", claims.aud, "scope:", claims.scope, "refresh:", Boolean(t.refresh_token));
  return t.access_token;
}

const token = process.env.TOKEN ?? (await getToken());
if (process.env.PRINT_TOKEN) {
  console.log(`TOKEN=${token}`);
  process.exit(0);
}
const mcp = new Client({ name: "smoke", version: "0" });
await mcp.connect(
  new StreamableHTTPClientTransport(new URL(MCP_URL), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
);
const tools = await mcp.listTools();
console.log("tools:", tools.tools.map((t) => t.name).join(", "));
// One tool opens a screen; the others answer in words (the two kept from the model are the screen's own).
const screens = tools.tools.filter((t) => {
  const ui = (t._meta as { ui?: { resourceUri?: string; visibility?: string[] } } | undefined)?.ui;
  return ui?.resourceUri && (ui.visibility?.includes("model") ?? true);
});
if (screens.map((t) => t.name).join() !== "show_baby_log") throw new Error(`FAIL: only show_baby_log opens a screen, not ${screens.map((t) => t.name).join()}`);
console.log("ok - only show_baby_log opens a screen");

const call = async (name: string, args: Record<string, unknown>) => {
  const r = await mcp.callTool({ name, arguments: args });
  const text = (r.content as { type: string; text?: string }[]).map((c) => c.text).join("\n");
  console.log(`\n> ${name} ${JSON.stringify(args)}${r.isError ? "  [ERROR]" : ""}\n${text}`);
  return r;
};
const text = (r: Awaited<ReturnType<typeof call>>) => (r.content as { text?: string }[]).map((c) => c.text ?? "").join("\n");
await call("manage_family", { action: "status" });
await call("manage_family", { action: "create", baby_name: "하율", birth_date: "2026-11-02" });
await call("log_feeding", { kind: "formula", amount_ml: 120, at: "00:30" });
await call("log_feeding", { kind: "breast", side: "left", duration_min: 15 });
await call("log_diaper", { kind: "both", stool_color: "yellow", stool_texture: "soft", memo: "양 많음" });
const recs = await call("get_records", {});
const first = (recs.structuredContent as { records: { id: string }[] }).records[0]!;
await call("edit_record", { id: first.id, amount_ml: 140 });
await call("log_diaper", { kind: "wet", at: "2099-01-01T00:00:00Z" });
await call("manage_family", { action: "invite" });

const assert = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`smoke: ${msg}`);
};

// measurements: given in kg, ℃ and cm, stored in their column's unit, told against the one before
// Days are the family's (Asia/Seoul): the UTC date is another day for nine hours of each.
const seoul = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date(t));
const yesterday = seoul(Date.now() - 86_400_000);
await call("log_weight", { weight_kg: 4.1, at: `${yesterday}T10:00` });
const w2 = await call("log_measurement", { weight_kg: 4.24 });
assert(!w2.isError && text(w2).includes("4.24kg") && text(w2).includes("+140g"), "a weighing reports the change since the last one, also one logged by the old tool name");
const wId = (w2.structuredContent as { record: { id: string } }).record.id;
const wEdit = await call("edit_record", { id: wId, weight_kg: 4.25 });
assert((wEdit.structuredContent as { record: { weight_g: number } }).record.weight_g === 4250, "edit_record changes a weight");
assert((await call("edit_record", { id: wId, kind: "wet" })).isError, "a weight record has no kind");
assert((await call("log_measurement", { weight_kg: 0.1 })).isError, "an impossible weight is refused");
assert((await call("log_measurement", {})).isError, "a measurement needs a value");
const temp1 = await call("log_measurement", { temperature_c: 38.2, at: `${yesterday}T09:00` });
const temp2 = await call("log_measurement", { temperature_c: 36.8, height_cm: 55.5, head_cm: 38.1, at: `${yesterday}T20:30` });
assert(!temp1.isError && text(temp2).includes("36.8℃") && text(temp2).includes("-1.4℃, 같은 날") && text(temp2).includes("55.5cm") && text(temp2).includes("38.1cm"), "temperature, height and head size are logged together");
const tId = (temp2.structuredContent as { record: { id: string } }).record.id;
const tEdit = await call("edit_record", { id: tId, temperature_c: 36.9 });
assert((tEdit.structuredContent as { record: { temp_c: number } }).record.temp_c === 36.9, "edit_record changes a temperature");
assert((await call("edit_record", { id: tId, weight_kg: 4 })).isError, "a temperature record takes no weight");
assert((await call("log_measurement", { temperature_c: 98.6 })).isError, "a temperature in ℉ is refused");
const temps = (await call("get_records", { type: "temperature", days: 2 })).structuredContent as { records: { type: string }[]; summary: { measures: { temperature: { value: number; times: number } } }[] };
assert(temps.records.length === 2 && temps.summary[0]!.measures.temperature.value === 38.2 && temps.summary[0]!.measures.temperature.times === 2, "a day's temperature is its highest");
// several at once (a page of a notebook): all or none, likely doubles pointed out, and the words are in the data too
const daysAgo = (n: number) => seoul(Date.now() - n * 86_400_000);
const page1 = await call("log_measurement", { entries: [{ temperature_c: 37.1, at: `${daysAgo(4)}T14:00` }, { temperature_c: 37.6, at: `${daysAgo(4)}T18:00`, memo: "접종 후" }, { temperature_c: 37.3, weight_kg: 4.0, at: `${daysAgo(4)}T22:00` }] });
const page1Data = page1.structuredContent as { text: string; records: { id: string; type: string; memo: string | null }[]; repeats: unknown[] };
assert(!page1.isError && page1Data.records.length === 4 && page1Data.repeats.length === 0 && text(page1).includes("4건 기록했습니다"), "several measurements are written in one call");
assert(page1Data.text === text(page1) && page1Data.records[1]!.memo === "접종 후", "what is said is in the structured result too, and an entry keeps its own note");
const twice = await call("log_measurement", { temperature_c: 37.1, at: `${daysAgo(4)}T14:00` });
assert((twice.structuredContent as { repeats: unknown[] }).repeats.length === 1 && text(twice).includes("중복이면"), "the same kind in the same minute is pointed out as a likely double");
await call("edit_record", { id: (twice.structuredContent as { record: { id: string } }).record.id, delete: true });
const before = ((await call("get_records", { date: daysAgo(5), days: 2 })).structuredContent as { records: unknown[] }).records.length;
const half = await call("log_diaper", { kind: "wet", entries: [{ at: `${daysAgo(5)}T08:00` }, { at: "2099-01-01T00:00:00Z" }] });
assert(half.isError && text(half).includes("2번째 항목"), "one wrong entry is named");
assert(((await call("get_records", { date: daysAgo(5), days: 2 })).structuredContent as { records: unknown[] }).records.length === before, "and nothing of that call is written");
const feeds = await call("log_feeding", { kind: "breast", entries: [{ at: `${daysAgo(5)}T08:00`, side: "left", duration_min: 10 }, { at: `${daysAgo(5)}T11:00`, kind: "pumped", amount_ml: 60 }] });
assert(text(feeds).includes("직수") && text(feeds).includes("유축") && (feeds.structuredContent as { records: unknown[] }).records.length === 2, "an entry changes what differs and keeps the rest");
// what a tool does to what is there: adding tools say they destroy nothing
const marks = Object.fromEntries(tools.tools.map((t) => [t.name, t.annotations ?? {}]));
assert(["log_feeding", "log_diaper", "log_measurement"].every((t) => marks[t]!.destructiveHint === false) && marks.edit_record!.destructiveHint === true, "tools that only add are marked so");
assert(tools.tools.every((t) => t.annotations?.openWorldHint === false), "no tool reaches outside the service");
assert(/진단하지 말고/.test(mcp.getInstructions() ?? "") && /용량/.test(mcp.getInstructions() ?? ""), "the instructions say a temperature is only recorded");
const inOrder = (await call("get_records", { days: 2 })).structuredContent as { records: { at: string }[] };
assert(inOrder.records.length > 5 && inOrder.records.every((r, i, all) => i === 0 || Date.parse(all[i - 1]!.at) <= Date.parse(r.at)), "records are listed in the order of time");
// basic facts are the baby's own, apart from what is measured
const born = await call("manage_family", { action: "update_baby", baby: "하율", sex: "female", birth_weight_kg: 3.25, birth_height_cm: 50 });
assert(text(born).includes("여아 · 출생 3.25kg, 50cm"), "a baby's sex and size at birth are kept");
const kept = (await call("manage_family", { action: "update_baby", baby: "하율", birth_height_cm: null })).structuredContent as { baby: { birth_height_mm: number | null; birth_weight_g: number; sex: string } };
assert(kept.baby.birth_height_mm === null && kept.baby.birth_weight_g === 3250 && kept.baby.sex === "female", "one fact is cleared and the others stay");
const undated = (await call("manage_family", { action: "update_baby", baby: "하율", birth_date: null })).structuredContent as { baby: { birth_date: string | null; birth_weight_g: number } };
assert(undated.baby.birth_date === null && undated.baby.birth_weight_g === 3250, "a birth date can be cleared");
await call("manage_family", { action: "update_baby", baby: "하율", birth_date: "2026-11-02" });
// a measurement over months, against the size at birth; everything else stays within a month
const grown = await call("get_records", { type: "weight", date: "2026-11-02", days: 120 });
assert(!grown.isError && text(grown).includes("기간 중 몸무게: 4kg → 4.25kg") && text(grown).includes("출생 때 3.25kg보다 +1kg"), "a weight over months is told with its change and against birth");
assert((grown.structuredContent as { baby: { birth_weight_g: number } }).baby.birth_weight_g === 3250, "and the size at birth is in the data");
assert((await call("get_records", { days: 120 })).isError, "other records are listed a month at most");
const wRecs = await call("get_records", { type: "weight", days: 2 });
assert((wRecs.structuredContent as { records: { type: string }[] }).records.every((r) => r.type === "weight"), "get_records(type=weight) lists only weighings");
assert(text(await call("show_baby_log", {})).includes("최근 몸무게"), "the dashboard tells the latest weight");
const trendView = await call("show_baby_log", { view: "trend", days: 7, type: "feeding" });
const trendData = trendView.structuredContent as { screen: string; period: { view: string; days: number; type: string } };
assert(trendData.screen === "trend" && trendData.period.days === 7 && trendData.period.type === "feeding" && text(trendView).includes("추이 화면을 열었습니다"), "show_baby_log(view=trend) hands the screen its period and says what it opened");
assert(((await call("show_baby_log", { view: "temperature" })).structuredContent as { screen: string }).screen === "temperature", "a measurement is a view of its own");
assert((((await call("get_records", { days: 1 })).structuredContent as { text?: string }).text ?? "").includes("기간:"), "a tool without a screen says its answer in the data too");
assert(text(await call("show_baby_log", {})).includes("최근 체온"), "and the latest temperature");
assert(/생후 \d+일째/.test(text(await call("manage_family", { action: "status" }))), "status tells the baby's age from the birth date");

// vaccinations: the national schedule from the birth date, doses recorded by name, combos split, optional shots
type Vax = { view: string; items: { vaccine: string; dose: number; status: string; given: { id: string } | null }[]; others: { vaccine: string; name: string | null }[] };
const sched = (await call("manage_vaccines", {})).structuredContent as unknown as Vax;
assert(sched.view === "vaccines" && sched.items.some((i) => i.vaccine === "hepb" && i.dose === 1), "manage_vaccines shows the national schedule");
const hep = await call("manage_vaccines", { action: "record", vaccine: "B형간염", date: "2026-11-02" });
assert(!hep.isError && ((hep.structuredContent as unknown as Vax).items.find((i) => i.vaccine === "hepb" && i.dose === 1)?.given), "a dose is recorded by name");
assert((await call("manage_vaccines", { action: "record", vaccine: "hepb", dose: 1, date: "2026-11-03" })).isError, "the same dose twice is refused");
assert((await call("manage_vaccines", { action: "record", vaccine: "bcg", date: "2026-10-01" })).isError, "a shot before birth is refused");
const combo = (await call("manage_vaccines", { action: "record", vaccine: "펜탁심" })).structuredContent as unknown as Vax;
assert(["dtap", "ipv", "hib"].every((c) => combo.items.find((i) => i.vaccine === c && i.dose === 1)?.given), "a combination vaccine records each part");
const opt = (await call("manage_vaccines", { action: "record", vaccine: "other", name: "장티푸스" })).structuredContent as unknown as Vax;
assert(opt.others.some((r) => r.vaccine === "other" && r.name === "장티푸스"), "an optional shot is recorded outside the schedule");
const hepId = combo.items.find((i) => i.vaccine === "hepb" && i.dose === 1)!.given!.id;
assert(!(await call("manage_vaccines", { action: "update", id: hepId, date: "2026-11-03" })).isError, "a vaccination's date can be fixed");

// formula master data: products, cans with expiry, open / finish, feeding picks the product
type Inv = { products: { id: string; name: string; stock: number; opened: { id: string; expires_on: string } | null; cans: { id: string; expires_on: string }[] }[]; alerts: { kind: string }[] };
const soon = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
await call("manage_formula", { action: "add_product", name: "앱솔루트 명작 2단계", count: 2, expires_on: "2027-06-30" });
const firstNow = ((await call("get_records", { days: 2 })).structuredContent as { records: { id: string; formula_name: string | null }[] }).records.find((r) => r.id === first.id);
assert(firstNow?.formula_name === "앱솔루트 명작 2단계", "formula feedings logged before any product adopt the first product");
await call("manage_formula", { action: "add_cans", product: "앱솔", count: 1, expires_on: soon });
await call("manage_formula", { action: "add_product", name: "임페리얼 XO", use_within_days: 21 });
const dup = await call("manage_formula", { action: "add_product", name: "임페리얼 xo" });
assert(dup.isError, "duplicate product name is refused");
let inv = (await call("manage_formula", { action: "open_can", product: "앱솔" })).structuredContent as unknown as Inv;
let absolute = inv.products.find((p) => p.name.startsWith("앱솔"))!;
assert(absolute.stock === 2 && absolute.opened, "open_can opens one can");
assert(absolute.opened!.expires_on === soon, "the can expiring first was opened");
assert(inv.alerts.some((a) => a.kind === "out_of_stock"), "product without cans is flagged");
inv = (await call("manage_formula", { action: "open_can", product: "앱솔루트 명작 2단계" })).structuredContent as unknown as Inv;
absolute = inv.products.find((p) => p.name.startsWith("앱솔"))!;
assert(absolute.stock === 1 && absolute.opened, "opening another can finishes the previous one");
const fed = await call("log_feeding", { kind: "formula", amount_ml: 160, formula: "임페리얼" });
assert((fed.structuredContent as { record: { formula_name: string } }).record.formula_name === "임페리얼 XO", "feeding records the product");
const fed2 = await call("log_feeding", { kind: "formula", amount_ml: 150 });
assert((fed2.structuredContent as { record: { formula_name: string } }).record.formula_name === "임페리얼 XO", "feeding defaults to last used product");
const amb = await call("log_feeding", { kind: "formula", amount_ml: 100, formula: "없는분유" });
assert(amb.isError, "unknown product is refused");
type Rec = { record: { id: string; formula_cost_won: number | null } };
assert((fed.structuredContent as unknown as Rec).record.formula_cost_won === null, "no cost before the product has pricing");
// price 30,000원 for 800g; 4.3g powder per 30ml → 160ml = 860원, 100ml = 538원
const priced = await call("manage_formula", { action: "update_product", product: "임페리얼", price: 30000, can_grams: 800, serving_g: 4.3, serving_ml: 30 });
assert(text(priced).includes("지난 수유 2건"), "adding pricing costs the earlier feedings");
let rec = (await call("get_records", { days: 1 })).structuredContent as { records: { id: string; formula_cost_won: number | null }[] };
assert(rec.records.find((r) => r.id === (fed.structuredContent as unknown as Rec).record.id)?.formula_cost_won === 860, "earlier 160ml feeding costs 860원");
const fed3 = await call("log_feeding", { kind: "formula", amount_ml: 100 });
assert((fed3.structuredContent as unknown as Rec).record.formula_cost_won === 538, "100ml feeding costs 538원");
assert(text(fed3).includes("538원"), "feeding reply shows the cost");
await call("manage_formula", { action: "update_product", product: "임페리얼", price: 40000 });
const fed3e = await call("edit_record", { id: (fed3.structuredContent as unknown as Rec).record.id, amount_ml: 200 });
assert((fed3e.structuredContent as unknown as Rec).record.formula_cost_won === 1433, "editing the amount reprices at the current price");
rec = (await call("get_records", { days: 1 })).structuredContent as typeof rec;
assert(rec.records.find((r) => r.id === (fed.structuredContent as unknown as Rec).record.id)?.formula_cost_won === 860, "a price change keeps past costs");
assert(text(await call("manage_formula", { action: "list" })).includes("100ml당 약 717원"), "inventory shows the cost per 100ml");
// price per can: the open can cost 25,000원, then three cans bought for 78,900원 (26,300원 each)
await call("manage_formula", { action: "add_product", name: "압타밀 프로누트라 1단계", count: 1, can_grams: 800, serving_g: 4.3, serving_ml: 30 });
await call("manage_formula", { action: "open_can", product: "압타밀" });
const unpriced = await call("log_feeding", { kind: "formula", amount_ml: 100, formula: "압타밀" });
assert((unpriced.structuredContent as unknown as Rec).record.formula_cost_won === null, "no cost before the can has a price");
type CanInv = { products: { name: string; price_won: number | null; opened: { id: string; price_won: number | null } | null; cans: { price_won: number | null }[] }[] };
let aptamil = ((await call("manage_formula", { action: "list" })).structuredContent as unknown as CanInv).products.find((p) => p.name.startsWith("압타밀"))!;
const canPriced = await call("manage_formula", { action: "update_can", can_id: aptamil.opened!.id, price: 25000 });
assert(text(canPriced).includes("지난 수유 1건"), "pricing the open can costs the earlier feeding");
rec = (await call("get_records", { days: 1 })).structuredContent as typeof rec;
assert(rec.records.find((r) => r.id === (unpriced.structuredContent as unknown as Rec).record.id)?.formula_cost_won === 448, "feeding costs 448원 at the open can's 25,000원");
await call("manage_formula", { action: "add_cans", product: "압타밀", count: 3, price: 26300 });
aptamil = ((await call("manage_formula", { action: "list" })).structuredContent as unknown as CanInv).products.find((p) => p.name.startsWith("압타밀"))!;
assert(aptamil.cans.length === 3 && aptamil.cans.every((c) => c.price_won === 26300), "new cans keep their own price");
const stillOld = await call("log_feeding", { kind: "formula", amount_ml: 100, formula: "압타밀" });
assert((stillOld.structuredContent as unknown as Rec).record.formula_cost_won === 448, "feedings use the price of the can in use");
await call("manage_formula", { action: "open_can", product: "압타밀" });
const newCan = await call("log_feeding", { kind: "formula", amount_ml: 100, formula: "압타밀" });
assert((newCan.structuredContent as unknown as Rec).record.formula_cost_won === 471, "after opening a new can feedings use its 26,300원");
const edited = await call("edit_record", { id: (fed2.structuredContent as { record: { id: string } }).record.id, kind: "pumped" });
assert((edited.structuredContent as { record: { formula_name: string | null } }).record.formula_name === null, "non-formula feeding drops the product");
await call("manage_formula", { action: "finish_can", product: "앱솔" });
await call("manage_formula", { action: "update_can", can_id: absolute.cans[0]!.id, expires_on: "2027-07-01" });
inv = (await call("manage_formula", { action: "list" })).structuredContent as unknown as Inv;
assert(!inv.products.find((p) => p.name.startsWith("앱솔"))!.opened, "finish_can closes the opened can");

// nutrition: a product linked to the catalog counts, the others are named as left out
await call("manage_formula", { action: "add_product", name: "독일 압타밀 1", catalog: "aptamil-de-pronutra-1-powder-800" });
assert(text(await call("manage_formula", { action: "list" })).includes("영양정보: 100ml당 68kcal"), "a catalog product shows its energy");
await call("log_feeding", { kind: "formula", amount_ml: 200, formula: "독일 압타밀 1" });
type Nutrition = { ml: number; kcal: number; energy: { carb: number; protein: number; fat: number }; others: { key: string }[]; left_out: string[] };
const fedDay = await call("get_records", { type: "feeding" });
const n = (fedDay.structuredContent as { nutrition: Nutrition[] }).nutrition[0]!;
assert(n.ml === 200 && n.kcal === 136, "200ml of a 68kcal formula is 136kcal");
assert(n.energy.carb + n.energy.protein + n.energy.fat === 100 && n.others.some((o) => o.key === "iodine_ug"), "nutrients and energy shares come from the label");
assert(n.left_out.some((x) => x.startsWith("영양정보 없는 분유")), "formula without label values is named as left out");
assert(text(fedDay).includes("136kcal"), "get_records tells the model the energy");
const home = await call("show_baby_log", {});
assert((home.structuredContent as unknown as { nutrition: Nutrition }).nutrition.kcal === 136, "the home screen has the day's energy");

// supplements: registered with label values, logged by dose, added to the day's nutrition
assert((await call("manage_supplements", { action: "log" })).isError, "logging needs a registered supplement");
const iu = await call("manage_supplements", { action: "add", name: "비타민D", unit: "방울", serving: 2, nutrients: { vitamin_d_ug: 400 } });
assert(iu.isError && text(iu).includes("단위"), "vitamin D typed in IU is refused");
await call("manage_supplements", { action: "add", name: "비타민D", unit: "방울", serving: 2, nutrients: { vitamin_d_ug: 10 } });
assert(text(await call("manage_supplements", { action: "add", name: "비타민d" })).includes("이미 등록"), "the same name twice is refused");
const drop = await call("manage_supplements", { action: "log" });
type SupRec = { record: { id: string; dose: number; supplement_name: string }; times: number };
assert(text(drop).includes("비타민D · 2방울"), "the only supplement is logged at its usual dose");
await call("manage_supplements", { action: "add", name: "유산균", unit: "포", nutrients: { probiotics_cfu: 10, zinc_mg: 1 } });
assert((await call("manage_supplements", { action: "log" })).isError, "with two registered the name is needed");
await call("manage_supplements", { action: "log", supplement: "유산균" });
await call("manage_supplements", { action: "add", name: "이름만" });
await call("manage_supplements", { action: "log", supplement: "이름만" });
type SupDay = { kcal: number | null; supplements: string[]; left_out: string[]; checks: { key: string; amount: string; source: string | null }[]; others: { key: string; amount: string; source: string | null }[] };
const supDay = async () => (await call("get_records", { type: "supplement" })).structuredContent as unknown as { records: { type: string }[]; nutrition: SupDay[] };
let sd = await supDay();
const amountOf = (d: SupDay, key: string) => [...d.checks, ...d.others].find((x) => x.key === key);
assert(sd.records.length === 3 && sd.records.every((r) => r.type === "supplement"), "type=supplement lists supplements only");
assert(sd.nutrition[0]!.kcal === 136 && amountOf(sd.nutrition[0]!, "vitamin_d_ug")!.amount === "13µg", "vitamin D adds formula (3µg) and drops (10µg)");
assert(amountOf(sd.nutrition[0]!, "probiotics_cfu")!.amount === "10억 CFU", "probiotics are counted");
assert(sd.nutrition[0]!.left_out.some((x) => x.includes("이름만")), "a supplement without label values is named as left out");
const again = await call("manage_supplements", { action: "log", supplement: "비타민" });
assert((again.structuredContent as unknown as SupRec).times === 2 && text(again).includes("중복"), "a second dose the same day is pointed out");
const againId = (again.structuredContent as unknown as SupRec).record.id;
await call("edit_record", { id: againId, dose: 1 });
sd = await supDay();
assert(amountOf(sd.nutrition[0]!, "vitamin_d_ug")!.amount === "18µg", "half a serving counts half");
assert((await call("edit_record", { id: againId, kind: "wet" })).isError && (await call("edit_record", { id: againId, amount_ml: 10 })).isError, "a supplement record takes no other fields");
await call("edit_record", { id: againId, delete: true });
await call("manage_supplements", { action: "remove", supplement: "이름만" });
const homeSup = (await call("show_baby_log", {})).structuredContent as unknown as { supplements: { name: string }[]; summary: { supplements: Record<string, number> } };
assert(homeSup.supplements.map((s) => s.name).join() === "비타민D,유산균", "the home screen lists supplements in use");
assert(homeSup.summary.supplements["이름만"] === 1, "a removed supplement keeps its records");
// medicines: registered beside supplements, the fact of a dose only, no part in the nutrition
const badMed = await call("manage_supplements", { action: "add", name: "해열제", kind: "medicine", unit: "ml", serving: 2.5, nutrients: { iron_mg: 1 } });
assert(badMed.isError, "a medicine takes no label values");
const med = await call("manage_supplements", { action: "add", name: "해열제", kind: "medicine", unit: "ml", serving: 2.5, memo: "처방" });
assert(text(med).includes("약을 등록했습니다") && text(med).includes("[약] 해열제"), "a medicine is registered by name, unit and dose");
const dosed = await call("manage_supplements", { action: "log", supplement: "해열제", entries: [{ at: `${yesterday}T09:10` }, { at: `${yesterday}T21:40`, dose: 3 }] });
const dosedData = dosed.structuredContent as { text: string; records: { supplement_kind: string; dose: number }[] };
assert(dosedData.records.length === 2 && dosedData.records.every((r) => r.supplement_kind === "medicine") && dosedData.records[1]!.dose === 3 && text(dosed).includes("약 해열제 · 2.5ml"), "doses of a medicine are logged with their amount and time");
const medDay = (await call("get_records", { date: yesterday })).structuredContent as unknown as { summary: { medicines: Record<string, number>; supplements: Record<string, number> }[]; nutrition: SupDay[] };
assert(medDay.summary[0]!.medicines["해열제"] === 2 && !medDay.summary[0]!.supplements["해열제"], "the day counts medicines apart from supplements");
assert(!medDay.nutrition.some((d) => d.left_out.some((x) => x.includes("해열제")) || d.supplements.includes("해열제")), "a medicine is no part of the nutrition");
const medHome = await call("show_baby_log", {});
assert(text(medHome).includes("최근 먹인 약: ") && text(medHome).includes("해열제"), "the home screen tells the model the last medicine");
assert((medHome.structuredContent as unknown as { supplements: { name: string; kind: string }[] }).supplements.find((s) => s.name === "해열제")?.kind === "medicine", "and lists it with its kind");
// a day with supplements only
const past = await call("manage_supplements", { action: "log", supplement: "비타민D", at: "2026-01-15T09:00" });
assert(!past.isError, "an earlier dose can be logged");
const only = ((await call("get_records", { date: "2026-01-15" })).structuredContent as unknown as { nutrition: SupDay[] }).nutrition[0]!;
assert(only.kcal === null && amountOf(only, "vitamin_d_ug")!.source === "영양제만", "a day without formula still counts supplements");
await call("edit_record", { id: (past.structuredContent as unknown as SupRec).record.id, delete: true });
// the diary: what belongs to no record. A moment has a time, a day's page has none; the memos of the day's records are read with it
type Entry = { id: string; day: string; time: string | null; body: string; author_name: string | null };
const today0 = seoul(Date.now());
const note = await call("manage_diary", { action: "write", text: "목욕", at: "00:40" });
const noteData = note.structuredContent as unknown as { text: string; entry: Entry };
assert(!note.isError && noteData.entry.time === "00:40" && noteData.entry.day === today0 && noteData.text === text(note), "a short note is written at its time");
const pageOf = await call("manage_diary", { action: "write", text: "  처음으로 소리 내어 웃었다.\n할머니가 다녀가셨다.  ", date: yesterday });
const pageData = pageOf.structuredContent as unknown as { entry: Entry };
assert(pageData.entry.time === null && pageData.entry.day === yesterday && pageData.entry.body.startsWith("처음으로") && pageData.entry.author_name, "a day's page has no time, is trimmed and keeps its writer");
assert((await call("manage_diary", { action: "write", text: "내일 일기", date: seoul(Date.now() + 2 * 86_400_000) })).isError, "nothing is written about a day to come");
assert((await call("manage_diary", { action: "write", text: "   " })).isError, "an empty entry is refused");
const several = await call("manage_diary", { action: "write", entries: [{ text: "산책", at: `${daysAgo(3)}T15:00` }, { text: "병원", date: daysAgo(3), at: "10:30" }, { text: " " }] });
assert(several.isError && text(several).includes("3번째 항목"), "one wrong entry is named and none is written");
const two = await call("manage_diary", { action: "write", entries: [{ text: "산책", at: `${daysAgo(3)}T15:00` }, { text: "병원", date: daysAgo(3), at: "10:30" }] });
assert((two.structuredContent as unknown as { entries: Entry[] }).entries.map((e) => `${e.day} ${e.time}`).join() === `${daysAgo(3)} 15:00,${daysAgo(3)} 10:30`, "several entries are written in one call, a date and a time together too");
const read = await call("manage_diary", { days: 6 });
const readData = read.structuredContent as unknown as { view: string; entries: Entry[]; memos: { memo: string }[] };
assert(readData.view === "diary" && readData.entries.length === 4 && readData.entries.map((e) => e.body).join().startsWith("병원,산책,처음으로"), "the diary is read by days, a day's whole page before its moments");
assert(readData.memos.some((m) => m.memo === "양 많음") && readData.memos.some((m) => m.memo === "접종 후") && text(read).includes('기록의 메모 "양 많음"'), "the memos of the days' records are read with the diary");
const moved = await call("manage_diary", { action: "update", id: noteData.entry.id, text: "목욕하고 로션", at: null });
assert((moved.structuredContent as unknown as { entry: Entry }).entry.time === null && text(moved).includes("목욕하고 로션"), "an entry is corrected, and loses its time to become the day's");
const timed = await call("manage_diary", { action: "update", id: pageData.entry.id, at: "21:15" });
assert((timed.structuredContent as unknown as { entry: Entry }).entry.time === "21:15" && (timed.structuredContent as unknown as { entry: Entry }).entry.day === yesterday, "a bare time is a time on the entry's own day");
const dayCard = await call("show_baby_log", { view: "diary", date: yesterday });
const dayCardData = dayCard.structuredContent as unknown as { screen: string; date: string; diary: Entry[] };
assert(dayCardData.screen === "diary" && dayCardData.date === yesterday && dayCardData.diary.length === 1 && text(dayCard).includes("일기 화면을 열었습니다") && text(dayCard).includes("처음으로"), "the diary card opens on a day with what was written about it");
const walk = (two.structuredContent as unknown as { entries: Entry[] }).entries[0]!;
const gone = await call("manage_diary", { action: "remove", id: walk.id });
assert(!gone.isError && ((await call("manage_diary", { days: 6 })).structuredContent as unknown as { entries: Entry[] }).entries.length === 3, "an entry is removed");
assert((await call("manage_diary", { action: "update", id: walk.id, text: "x" })).isError, "and is then not found");
// a day of the month before can be written about long after
const monthEnd = new Date(`${today0.slice(0, 7)}-01T12:00:00Z`);
monthEnd.setUTCDate(0);
const lastMonth = await call("manage_diary", { action: "write", text: "지난달의 마지막 날", date: monthEnd.toISOString().slice(0, 10) });
assert((lastMonth.structuredContent as unknown as { entry: Entry }).entry.day === monthEnd.toISOString().slice(0, 10), "an earlier day is written about afterwards");
// the community: what every family reads. A writer is a nickname; a post may carry a day's records or a diary entry without the baby's name;
// comments are one level deep. (Reports and what an operator hides need a second member: the web smoke does those.)
type Post = { id: string; nickname: string; mine: boolean; body: string; likes: number; liked: boolean; comments: number; shared: { kind: string; age: string | null; body?: string; feedings?: { time: string }[]; diapers?: number } | null };
type Cmt = { id: string; parent_id: string | null; mention: string | null; body: string; mine: boolean };
type Thread = Cmt & { replies: Cmt[] };
const unnamed = await call("manage_community", { action: "post", text: "닉네임 없이" });
assert(unnamed.isError && text(unnamed).includes("닉네임"), "nothing is posted before there is a nickname");
assert((await call("manage_community", { action: "nickname", nickname: "두 낱말" })).isError, "a nickname has no spaces");
const nick = `스모크${String(Date.now()).slice(-6)}`;
assert(((await call("manage_community", { action: "nickname", nickname: nick })).structuredContent as unknown as { nickname: string }).nickname === nick, "a nickname is chosen");
const posted = await call("manage_community", { action: "post", text: "  밤에 다섯 시간을 내리 잤어요!\n다들 언제부터 통잠 잤나요?  ", share_day: today0 });
const post1 = (posted.structuredContent as unknown as { post: Post }).post;
assert(!posted.isError && post1.nickname === nick && post1.mine && post1.body.startsWith("밤에") && post1.shared?.kind === "day" && post1.shared.feedings!.length > 0, "a post shares the feedings of a day");
// (The post itself says when it was written: for fifteen hours of a day that is the same date.)
assert(/생후 \d+일째/.test(post1.shared!.age ?? "") && !JSON.stringify(post1).includes("하율") && !JSON.stringify(post1).includes(email) && !JSON.stringify(post1.shared).includes(today0), "with the baby's age, and without its name, the day's date or the account");
assert((await call("manage_community", { action: "post", text: "빈 날", share_day: "2026-01-15" })).isError, "a day without records is not shared");
const posted2 = await call("manage_community", { action: "post", text: "어제 일기예요", share_diary: pageData.entry.id });
const post2 = (posted2.structuredContent as unknown as { post: Post }).post;
assert(post2.shared?.kind === "diary" && post2.shared.body!.startsWith("처음으로"), "or a diary entry");
const c1 = ((await call("manage_community", { action: "comment", id: post1.id, text: "축하해요" })).structuredContent as unknown as { comment: Cmt }).comment;
const c2 = ((await call("manage_community", { action: "comment", id: post1.id, comment: c1.id, text: "고마워요" })).structuredContent as unknown as { comment: Cmt }).comment;
const c3 = ((await call("manage_community", { action: "comment", id: post1.id, comment: c2.id, text: "저도요" })).structuredContent as unknown as { comment: Cmt }).comment;
assert(c1.parent_id === null && c2.parent_id === c1.id && c2.mention === null, "a reply hangs under its comment");
assert(c3.parent_id === c1.id && c3.mention === nick, "and a reply to a reply stays in the same thread, naming whom it answers");
assert((await call("manage_community", { action: "comment", id: post2.id, comment: c1.id, text: "다른 글" })).isError, "a reply belongs to the post of its comment");
const liked = (await call("manage_community", { action: "like", id: post1.id })).structuredContent as unknown as { liked: boolean; likes: number };
const likedTwice = (await call("manage_community", { action: "like", id: post1.id })).structuredContent as unknown as { liked: boolean; likes: number };
assert(liked.liked && liked.likes === 1 && likedTwice.likes === 1, "a like counts once");
assert(((await call("manage_community", { action: "like", comment: c1.id, on: false })).structuredContent as unknown as { likes: number }).likes === 0, "and can be taken back, on a comment too");
const opened = await call("manage_community", { action: "read", id: post1.id });
const openedData = opened.structuredContent as unknown as { post: Post; threads: Thread[] };
assert(openedData.post.comments === 3 && openedData.post.liked && openedData.threads.length === 1 && openedData.threads[0]!.replies.map((r) => r.body).join() === "고마워요,저도요", "a post is read with its threads");
assert(text(opened).includes("인용") && text(opened).includes(`[댓글 ${c3.id}]`) && text(opened).includes(`@${nick} 저도요`), "in words too, marked as other people's words");
assert((await call("manage_community", { action: "report", id: post1.id })).isError, "one's own post is not reported");
const feed = (await call("manage_community", {})).structuredContent as unknown as { nickname: string; posts: Post[] };
assert(feed.nickname === nick && feed.posts.findIndex((p) => p.id === post2.id) < feed.posts.findIndex((p) => p.id === post1.id) && feed.posts.findIndex((p) => p.id === post2.id) >= 0, "the feed has the latest post first");
const board = await call("show_baby_log", { view: "community" });
const boardData = board.structuredContent as unknown as { screen: string; community: { nickname: string; posts: Post[] } };
assert(boardData.screen === "community" && boardData.community.nickname === nick && boardData.community.posts.some((p) => p.id === post1.id) && text(board).includes("커뮤니티 화면을 열었습니다"), "the community card opens with the feed");
assert(!(await call("manage_community", { action: "remove", comment: c2.id })).isError, "a reply is deleted by its writer");
assert(((await call("manage_community", { action: "read", id: post1.id })).structuredContent as unknown as { post: Post; threads: Thread[] }).threads[0]!.replies.length === 1, "and is gone from its thread");
assert(!(await call("manage_community", { action: "remove", id: post2.id })).isError && (await call("manage_community", { action: "read", id: post2.id })).isError, "a post is deleted by its writer");
await mcp.close();
