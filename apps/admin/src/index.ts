import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Request, type Response } from "express";
import { logError } from "@babylog/core/audit";
import { sql } from "@babylog/core/db";
import { createWebAuth } from "@babylog/web-kit/auth";
import { authRoutes, siteRoutes } from "@babylog/web-kit/routes";
import { accounts } from "./accounts.js";
import { community } from "./community.js";
import { config } from "./config.js";
import { admin } from "./console.js";
import { programs } from "./programs.js";

/** Tailwind build of site.css (npm run build:css): <app>/dist/site.css, from dist/ and from src/ (tsx). */
const cssFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "site.css");

// The portal's own login: its own Keycloak client, session secret and cookie. It keeps no user row.
const auth = createWebAuth({
  publicUrl: config.publicUrl,
  issuer: config.issuer,
  jwksUrl: config.jwksUrl,
  clientId: config.login.clientId,
  clientSecret: config.login.clientSecret,
  sessionSecret: config.login.sessionSecret,
  cookiePrefix: "bla",
  home: "/",
});

const app = express();
app.set("trust proxy", true);
app.disable("x-powered-by");
app.use(express.urlencoded({ extended: false, limit: "10kb" }));

app.get("/health", async (_req, res) => {
  try {
    await sql`select 1`;
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use(siteRoutes({ publicUrl: config.publicUrl, issuer: config.issuer, cssFile }));
app.use(authRoutes(auth));
// `admin` starts with the gate (login + realm role admin); `accounts`, `programs` and `community` come after it on purpose.
app.use(admin);
app.use(accounts);
app.use(programs);
app.use(community);
app.use((err: unknown, _req: Request, res: Response, _next: () => void) => {
  logError("admin request", err);
  if (!res.headersSent) res.status(500).type("text/plain").send("일시적인 오류가 발생했습니다. 잠시 뒤 다시 시도하세요.");
});

const httpServer = app.listen(config.port, () => {
  console.log(`baby-log admin portal on :${config.port} (${config.publicUrl}, issuer ${config.issuer})`);
});
const shutdown = () => httpServer.close(() => sql.end().then(() => process.exit(0)));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
