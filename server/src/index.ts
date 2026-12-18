import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Request, type Response } from "express";
import { CallAudit, clientName, logError, startRetention } from "./audit.js";
import { AuthError, userFromToken, verifyToken } from "./auth.js";
import { config } from "./config.js";
import { migrate, sql } from "./db.js";
import { createMcpServer } from "./mcp.js";
import { admin } from "./web/admin.js";
import { SITE_JS, siteCss } from "./web/layout.js";
import { portal } from "./web/portal.js";
import { finishLogin, loadSession, logout, startLogin } from "./web/session.js";

const app = express();
app.set("trust proxy", true);
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

// Let browser-based MCP clients read the auth challenge.
app.use(["/mcp", "/.well-known"], (req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version");
  res.setHeader("Access-Control-Expose-Headers", "WWW-Authenticate, Mcp-Session-Id");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  if (req.method === "OPTIONS") return void res.sendStatus(204);
  next();
});

const SCOPES = ["baby-log", "profile", "email"];
const resourceMetadataUrl = `${config.publicUrl}/.well-known/oauth-protected-resource/mcp`;
const protectedResource = {
  resource: config.resourceUrl,
  authorization_servers: [config.issuer],
  // Claude registers its client with exactly these scopes. Keycloak's DCR policy
  // rejects "openid" (not a client scope); profile/email put name and email in the token.
  scopes_supported: SCOPES,
  bearer_methods_supported: ["header"],
  resource_name: "베이비로그",
};
// RFC 9728: path-inserted form for /mcp, plus the root form some clients try.
app.get(["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"], (_req, res) => {
  res.json(protectedResource);
});

app.get("/health", async (_req, res) => {
  try {
    await sql`select 1`;
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});


function challenge(res: Response, error?: "invalid_token") {
  // RFC 6750 §3.1: no error code when the request simply carried no token.
  const params = [
    ...(error ? [`error="${error}"`, `error_description="The access token is invalid or expired"`] : []),
    `resource_metadata="${resourceMetadataUrl}"`,
    `scope="${SCOPES.join(" ")}"`,
  ];
  res
    .status(401)
    .set("WWW-Authenticate", `Bearer ${params.join(", ")}`)
    .json({ error: error ?? "unauthorized", error_description: error ? "The access token is invalid or expired" : "Authorization required" });
}

async function handleMcp(req: Request, res: Response) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return challenge(res);

  let user;
  try {
    user = await userFromToken(await verifyToken(header.slice(7)));
  } catch (err) {
    if (err instanceof AuthError) return challenge(res, "invalid_token");
    throw err;
  }

  // Audit tool calls (metadata only). Calls the SDK rejects before our handler runs
  // (bad arguments, unknown tool) are recorded as "rejected" once the response is sent.
  const message = Array.isArray(req.body) ? req.body[0] : req.body;
  const audit =
    message?.method === "tools/call" && typeof message.params?.name === "string"
      ? new CallAudit(user.id, message.params.name, clientName(req.headers["user-agent"]))
      : null;
  res.on("finish", () => audit?.record("rejected", "INVALID_REQUEST"));

  // Stateless: a fresh server bound to this user for every request.
  const server = createMcpServer(user, audit);
  const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}

app.post("/mcp", (req, res) => {
  handleMcp(req, res).catch((err) => {
    logError("mcp request", err);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  });
});
// Stateless server: no SSE stream or session to resume or delete.
app.all("/mcp", (_req, res) => {
  res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
});

// ---------------------------------------------------------------- web: portal and admin console

const issuerOrigin = new URL(config.issuer).origin;
const webHeaders = (_req: Request, res: Response, next: () => void) => {
  res.set({
    "Content-Security-Policy": `default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self' ${issuerOrigin}; frame-ancestors 'none'; base-uri 'none'`,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
  });
  next();
};
const web = express.Router();
web.use(webHeaders);
web.get("/static/site.css", (_req, res) => void res.type("text/css").set("Cache-Control", "public, max-age=3600").send(siteCss()));
// Brand images (brand/make-assets.py). <server>/public works from dist/ and from src/ (tsx).
const BRAND_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "brand");
web.use("/static/brand", express.static(BRAND_DIR, { maxAge: "1d" }));
web.get("/favicon.ico", (_req, res) => res.set("Cache-Control", "public, max-age=86400").sendFile(path.join(BRAND_DIR, "favicon.ico")));
web.get("/apple-touch-icon.png", (_req, res) => res.set("Cache-Control", "public, max-age=86400").sendFile(path.join(BRAND_DIR, "apple-touch-icon.png")));
web.get("/static/site.js", (_req, res) => void res.type("text/javascript").set("Cache-Control", "public, max-age=3600").send(SITE_JS));
web.use(loadSession);
web.get("/login", (req, res) => startLogin(req, res, "login"));
web.get("/signup", (req, res) => startLogin(req, res, "signup"));
web.get("/account/password", (req, res) => {
  if (!req.session) return void res.redirect("/login?next=/app");
  return startLogin(req, res, "password");
});
web.get("/auth/callback", finishLogin);
web.post("/logout", logout);
web.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-cache");
  next();
});
web.use(portal);
web.use("/admin", admin);
app.use(web);
app.use((err: unknown, _req: Request, res: Response, _next: () => void) => {
  logError("web request", err);
  if (!res.headersSent) res.status(500).type("text/plain").send("일시적인 오류가 발생했습니다. 잠시 뒤 다시 시도하세요.");
});

await migrate();
startRetention();
const httpServer = app.listen(config.port, () => {
  console.log(`baby-log MCP server on :${config.port} (resource ${config.resourceUrl}, issuer ${config.issuer})`);
});
const shutdown = () => httpServer.close(() => sql.end().then(() => process.exit(0)));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
