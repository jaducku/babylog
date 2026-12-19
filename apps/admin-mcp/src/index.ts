import { logError } from "@babylog/core/audit";
import { isAdmin } from "@babylog/core/auth";
import { sql } from "@babylog/core/db";
import { Forbidden, mcpRouter } from "@babylog/mcp-kit";
import express from "express";
import { config } from "./config.js";
import { createOperatorServer } from "./mcp.js";

/**
 * Operator MCP server. A separate service (own URL, own token audience) from the
 * user-facing server, so operator tools never appear in families' connectors.
 * Every request needs a token with the realm role admin.
 */
const app = express();
app.set("trust proxy", true);
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

app.get("/health", async (_req, res) => {
  try {
    await sql`select 1`;
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use(
  mcpRouter({
    publicUrl: config.publicUrl,
    issuer: config.issuer,
    resourceName: "베이비로그 운영",
    scopes: ["baby-log", "profile", "email"],
    authorize: (payload) => {
      if (!isAdmin(payload)) throw new Forbidden("운영자(admin 역할) 계정만 쓸 수 있습니다.");
    },
    createServer: createOperatorServer,
  }),
);
app.use((err: unknown, _req: express.Request, res: express.Response, _next: () => void) => {
  logError("request", err);
  if (!res.headersSent) res.status(500).json({ error: "internal" });
});

// The user-facing server owns the schema too; migrations are idempotent and serialized by a lock.
// The schema belongs to the service MCP server (apps/mcp): this one runs no migrations.
const httpServer = app.listen(config.port, () => {
  console.log(`baby-log admin MCP server on :${config.port} (resource ${config.publicUrl}/mcp, issuer ${config.issuer})`);
});
const shutdown = () => httpServer.close(() => sql.end().then(() => process.exit(0)));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
