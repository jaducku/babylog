import express, { type Request, type Response } from "express";
import { logError, startRetention } from "@babylog/core/audit";
import { seedCatalog } from "@babylog/core/catalog";
import { migrate, sql } from "@babylog/core/db";
import { userFromPersonalToken } from "@babylog/core/tokens";
import { mcpRouter } from "@babylog/mcp-kit";
import { BRAND_DIR } from "@babylog/web-kit/assets";
import { accountActive } from "./account.js";
import { config } from "./config.js";
import { createMcpServer } from "./mcp.js";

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

// MCP: /mcp and its OAuth protected resource metadata. Any signed-in user of the realm, or a personal access token.
app.use(
  mcpRouter({
    publicUrl: config.publicUrl,
    issuer: config.issuer,
    resourceName: "베이비로그",
    scopes: ["baby-log", "profile", "email"],
    personalToken: config.accountClient.secret ? (token) => userFromPersonalToken(token, accountActive) : undefined,
    createServer: createMcpServer,
  }),
);

// The connector's icons (serverInfo.icons).
app.use("/static/brand", express.static(BRAND_DIR, { maxAge: "1d" }));
// Someone opening this server in a browser wants the web app (it used to live here).
app.get(/.*/, (req, res) => {
  if (!config.webUrl) return void res.status(404).type("text/plain").send("Not found");
  res.redirect(302, config.webUrl + req.originalUrl);
});
app.use((err: unknown, _req: Request, res: Response, _next: () => void) => {
  logError("mcp request", err);
  if (!res.headersSent) res.status(500).type("text/plain").send("일시적인 오류가 발생했습니다. 잠시 뒤 다시 시도하세요.");
});

// This service owns the schema: it alone runs migrations, seeds the catalog and prunes old tool calls.
await migrate();
await seedCatalog();
startRetention();
const httpServer = app.listen(config.port, () => {
  console.log(`baby-log MCP server on :${config.port} (resource ${config.resourceUrl}, issuer ${config.issuer})`);
});
const shutdown = () => httpServer.close(() => sql.end().then(() => process.exit(0)));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
