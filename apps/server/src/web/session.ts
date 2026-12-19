import { createHash, randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from "jose";
import { userFromToken, type User } from "@babylog/core/auth";
import { config } from "../config.js";
import { sql } from "@babylog/core/db";

/**
 * Web login for the portal and admin console (backend-for-frontend):
 * authorization code + PKCE with the confidential `baby-log-portal` client,
 * then a signed, httpOnly session cookie. Tokens never reach the browser.
 */

const SESSION = "bl_session";
const LOGIN = "bl_login";
const SESSION_HOURS = 12;
const secure = config.publicUrl.startsWith("https://");
const secret = new TextEncoder().encode(config.portal.sessionSecret ?? "");
const jwks = createRemoteJWKSet(new URL(config.jwksUrl ?? `${config.issuer}/protocol/openid-connect/certs`));
const redirectUri = `${config.publicUrl}/auth/callback`;
const oidc = `${config.issuer}/protocol/openid-connect`;

export const webLoginEnabled = Boolean(config.portal.clientSecret);
export const accountUrl = `${config.issuer}/account`;

export interface Session {
  user: User;
  admin: boolean;
}

declare module "express-serve-static-core" {
  interface Request {
    session?: Session;
  }
}

function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(res: Response, name: string, value: string, maxAgeSec: number) {
  res.cookie(name, value, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: maxAgeSec * 1000 });
}

const sign = (claims: JWTPayload, ttl: string) =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(ttl).sign(secret);

async function unsign(token: string | undefined): Promise<JWTPayload | null> {
  if (!token || !webLoginEnabled) return null;
  try {
    return (await jwtVerify(token, secret, { algorithms: ["HS256"] })).payload;
  } catch {
    return null;
  }
}

/** Only same-site paths, so the login flow can't be turned into an open redirect. */
export function safeNext(next: unknown): string {
  return typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/app";
}

/** Attach req.session when the session cookie is valid. */
export async function loadSession(req: Request, _res: Response, next: NextFunction) {
  const claims = await unsign(cookies(req)[SESSION]);
  if (claims?.uid) {
    const [user] = await sql<User[]>`select id, sub, email, name from users where id = ${String(claims.uid)}`;
    if (user) req.session = { user, admin: claims.adm === true };
  }
  next();
}

/** GET /login and /signup: start the authorization code flow. */
export async function startLogin(req: Request, res: Response, mode: "login" | "signup" | "password") {
  if (!webLoginEnabled) return void res.status(503).send("Web login is not configured.");
  const state = randomBytes(16).toString("base64url");
  const nonce = randomBytes(16).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  setCookie(res, LOGIN, await sign({ state, nonce, verifier, next: safeNext(req.query.next) }, "10m"), 600);
  const url = new URL(`${oidc}/${mode === "signup" ? "registrations" : "auth"}`);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: config.portal.clientId,
    redirect_uri: redirectUri,
    scope: "openid profile email",
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    ui_locales: "ko",
    // Application-initiated action: Keycloak asks for the new password in our login theme.
    ...(mode === "password" ? { kc_action: "UPDATE_PASSWORD" } : {}),
  }).toString();
  res.redirect(url.toString());
}

/** GET /auth/callback */
export async function finishLogin(req: Request, res: Response) {
  const pending = await unsign(cookies(req)[LOGIN]);
  res.clearCookie(LOGIN, { path: "/" });
  const { code, state } = req.query;
  if (!pending || typeof code !== "string" || state !== pending.state) return void res.redirect("/");

  const tokenRes = await fetch(`${oidc}/token`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${Buffer.from(`${encodeURIComponent(config.portal.clientId)}:${encodeURIComponent(config.portal.clientSecret!)}`).toString("base64")}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: String(pending.verifier),
    }),
  });
  if (!tokenRes.ok) throw new Error(`token exchange failed (${tokenRes.status})`);
  const tokens = (await tokenRes.json()) as { id_token: string; access_token: string };

  const { payload: id } = await jwtVerify(tokens.id_token, jwks, { issuer: config.issuer, audience: config.portal.clientId });
  if (id.nonce !== pending.nonce || !id.sub) throw new Error("id token nonce mismatch");
  // Realm roles come in the access token issued to this client.
  const { payload: access } = await jwtVerify(tokens.access_token, jwks, { issuer: config.issuer });
  if (access.azp !== config.portal.clientId || access.sub !== id.sub) throw new Error("access token mismatch");
  const roles = (access.realm_access as { roles?: unknown } | undefined)?.roles;
  const admin = Array.isArray(roles) && roles.includes("admin");

  const user = await userFromToken(id);
  // The id token goes back to Keycloak as id_token_hint on logout, so it ends the session without asking again.
  setCookie(res, SESSION, await sign({ uid: user.id, adm: admin, idt: tokens.id_token }, `${SESSION_HOURS}h`), SESSION_HOURS * 3600);
  res.redirect(String(pending.next));
}

/** POST /logout: drop the cookie and end the Keycloak session too. */
export async function logout(req: Request, res: Response) {
  const claims = await unsign(cookies(req)[SESSION]);
  res.clearCookie(SESSION, { path: "/" });
  const url = new URL(`${oidc}/logout`);
  url.search = new URLSearchParams({
    client_id: config.portal.clientId,
    post_logout_redirect_uri: `${config.publicUrl}/`,
    ...(typeof claims?.idt === "string" ? { id_token_hint: claims.idt } : {}),
  }).toString();
  res.redirect(303, url.toString());
}
