import path from "node:path";
import express, { type Request, type Response } from "express";
import { logError, startRetention } from "@babylog/core/audit";
import { mcpRouter } from "@babylog/mcp-kit";
import { config } from "./config.js";
import { migrate, sql } from "@babylog/core/db";
import { createMcpServer } from "./mcp.js";
import { admin } from "./web/admin.js";
import { SITE_JS, siteCss } from "./web/layout.js";
import { portal } from "./web/portal.js";
import { BRAND_DIR } from "./web/assets.js";
import { finishLogin, loadSession, logout, startLogin } from "./web/session.js";
import { seedCatalog } from "@babylog/core/catalog";

const app = express();
app.set("trust proxy", true);
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

app.get("/health", async (_req, res) => {
  try {
    await sql`select 1`;
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

// MCP: /mcp and its OAuth protected resource metadata. Any signed-in user of the realm.
app.use(
  mcpRouter({
    publicUrl: config.publicUrl,
    issuer: config.issuer,
    resourceName: "베이비로그",
    scopes: ["baby-log", "profile", "email"],
    createServer: createMcpServer,
  }),
);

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
await seedCatalog();
startRetention();
const httpServer = app.listen(config.port, () => {
  console.log(`baby-log MCP server on :${config.port} (resource ${config.resourceUrl}, issuer ${config.issuer})`);
});
const shutdown = () => httpServer.close(() => sql.end().then(() => process.exit(0)));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
