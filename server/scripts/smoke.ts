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

const call = async (name: string, args: Record<string, unknown>) => {
  const r = await mcp.callTool({ name, arguments: args });
  const text = (r.content as { type: string; text?: string }[]).map((c) => c.text).join("\n");
  console.log(`\n> ${name} ${JSON.stringify(args)}${r.isError ? "  [ERROR]" : ""}\n${text}`);
  return r;
};
await call("manage_family", { action: "status" });
await call("manage_family", { action: "create", baby_name: "하율", birth_date: "2026-11-02" });
await call("log_feeding", { kind: "formula", amount_ml: 120, at: "00:30" });
await call("log_feeding", { kind: "breast", side: "left", duration_min: 15 });
await call("log_diaper", { kind: "both", stool_color: "yellow", stool_texture: "soft", memo: "양 많음" });
const recs = await call("get_records", {});
const first = (recs.structuredContent as { records: { id: string }[] }).records.at(-1)!;
await call("edit_record", { id: first.id, amount_ml: 140 });
await call("log_diaper", { kind: "wet", at: "2099-01-01T00:00:00Z" });
await call("manage_family", { action: "invite" });
await call("show_baby_log", {});
await mcp.close();
