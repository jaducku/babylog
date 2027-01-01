import express, { type Request, type Response } from "express";
import { logError } from "@babylog/core/audit";
import { userFromToken, type User } from "@babylog/core/auth";
import { sql } from "@babylog/core/db";
import { createWebAuth } from "@babylog/web-kit/auth";
import { authRoutes, siteRoutes } from "@babylog/web-kit/routes";
import { CSS_FILE } from "./build.js";
import { config } from "./config.js";
import { community } from "./community.js";
import { family } from "./family.js";
import { portal } from "./portal.js";
import { pwa } from "./pwa.js";
import { quick } from "./quick.js";
import { syncUrl } from "./snapshot.js";
import { tokens } from "./tokens.js";

declare module "express-serve-static-core" {
  interface Request {
    /** The signed-in person's row in our database. */
    user?: User;
  }
}

const auth = createWebAuth({
  publicUrl: config.publicUrl,
  issuer: config.issuer,
  jwksUrl: config.jwksUrl,
  clientId: config.login.clientId,
  clientSecret: config.login.clientSecret,
  sessionSecret: config.login.sessionSecret,
  cookiePrefix: "bl",
  home: "/app",
  // The device may still hold what an earlier login (maybe someone else's) synced: sync again.
  landing: (next) => (/^\/app(\?|$)/.test(next) ? syncUrl(next) : next),
  // Create or refresh the local user on every login.
  onLogin: async (id) => void (await userFromToken(id)),
});

const app = express();
app.set("trust proxy", true);
app.disable("x-powered-by");

app.get("/health", async (_req, res) => {
  try {
    await sql`select 1`;
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use(siteRoutes({ publicUrl: config.publicUrl, issuer: config.issuer, cssFile: CSS_FILE }));
app.use(pwa);
app.use(authRoutes(auth, { signup: true }));
app.use(async (req, _res, next) => {
  if (req.session) {
    const [user] = await sql<User[]>`select id, sub, email, name from users where sub = ${req.session.sub}`;
    if (user) req.user = user;
    else req.session = undefined;
  }
  next();
});
app.use(family);
app.use(tokens);
app.use(quick);
app.use(community);
app.use(portal);
app.use((err: unknown, _req: Request, res: Response, _next: () => void) => {
  logError("web request", err);
  if (!res.headersSent) res.status(500).type("text/plain").send("일시적인 오류가 발생했습니다. 잠시 뒤 다시 시도하세요.");
});

const httpServer = app.listen(config.port, () => {
  console.log(`baby-log web on :${config.port} (${config.publicUrl}, issuer ${config.issuer})`);
});
const shutdown = () => httpServer.close(() => sql.end().then(() => process.exit(0)));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
