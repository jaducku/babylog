import { createHash, randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from "jose";

/**
 * Web login for a server-rendered app (backend-for-frontend): authorization code + PKCE with the
 * app's own confidential Keycloak client, then a signed, httpOnly session cookie. Tokens never
 * reach the browser. Each app has its own client, session secret and cookie, so a session of one
 * app is nothing to another.
 */

export interface WebAuthOptions {
  /** Public base URL of the app. */
  publicUrl: string;
  /** Keycloak realm issuer URL. */
  issuer: string;
  jwksUrl?: string;
  clientId: string;
  /** Web login is off without it. */
  clientSecret?: string;
  /** Signs the session cookie: 32+ characters, the app's own. */
  sessionSecret?: string;
  /** Prefix of the cookie names, e.g. "bl" or "bla". */
  cookiePrefix: string;
  /** Where to go after login when the request named no page. */
  home: string;
  /** The page to open right after a login that asked for `next`; `next` itself without it. */
  landing?: (next: string) => string;
  /** Called with the verified id token claims on each login, e.g. to create the local user. */
  onLogin?: (id: JWTPayload) => Promise<void>;
}

export interface Session {
  /** Keycloak user id. */
  sub: string;
  email: string | null;
  name: string | null;
  /** Realm role admin at login. */
  admin: boolean;
}

declare module "express-serve-static-core" {
  interface Request {
    session?: Session;
  }
}

const SESSION_HOURS = 12;

function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function createWebAuth(opts: WebAuthOptions) {
  if (opts.clientSecret && (opts.sessionSecret ?? "").length < 32) {
    throw new Error("SESSION_SECRET (32+ characters) is required when the login client secret is set");
  }
  const SESSION = `${opts.cookiePrefix}_session`;
  const LOGIN = `${opts.cookiePrefix}_login`;
  const enabled = Boolean(opts.clientSecret);
  const secure = opts.publicUrl.startsWith("https://");
  const secret = new TextEncoder().encode(opts.sessionSecret ?? "");
  const jwks = createRemoteJWKSet(new URL(opts.jwksUrl ?? `${opts.issuer}/protocol/openid-connect/certs`));
  const redirectUri = `${opts.publicUrl}/auth/callback`;
  const oidc = `${opts.issuer}/protocol/openid-connect`;

  function setCookie(res: Response, name: string, value: string, maxAgeSec: number) {
    res.cookie(name, value, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: maxAgeSec * 1000 });
  }

  const sign = (claims: JWTPayload, ttl: string) =>
    new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(ttl).sign(secret);

  async function unsign(token: string | undefined): Promise<JWTPayload | null> {
    if (!token || !enabled) return null;
    try {
      return (await jwtVerify(token, secret, { algorithms: ["HS256"] })).payload;
    } catch {
      return null;
    }
  }

  /** Only same-site paths, so the login flow can't be turned into an open redirect. */
  function safeNext(next: unknown): string {
    return typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : opts.home;
  }

  /** Attach req.session when the session cookie is valid. */
  async function loadSession(req: Request, _res: Response, next: NextFunction) {
    const claims = await unsign(cookies(req)[SESSION]);
    if (typeof claims?.sub === "string") {
      req.session = {
        sub: claims.sub,
        email: typeof claims.eml === "string" ? claims.eml : null,
        name: typeof claims.nam === "string" ? claims.nam : null,
        admin: claims.adm === true,
      };
    }
    next();
  }

  /** GET /login and /signup: start the authorization code flow. */
  async function startLogin(req: Request, res: Response, mode: "login" | "signup" | "password") {
    if (!enabled) return void res.status(503).send("Web login is not configured.");
    const state = randomBytes(16).toString("base64url");
    const nonce = randomBytes(16).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    setCookie(res, LOGIN, await sign({ state, nonce, verifier, next: safeNext(req.query.next) }, "10m"), 600);
    const url = new URL(`${oidc}/${mode === "signup" ? "registrations" : "auth"}`);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: opts.clientId,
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
  async function finishLogin(req: Request, res: Response) {
    const pending = await unsign(cookies(req)[LOGIN]);
    res.clearCookie(LOGIN, { path: "/" });
    const { code, state } = req.query;
    if (!pending || typeof code !== "string" || state !== pending.state) return void res.redirect("/");

    const tokenRes = await fetch(`${oidc}/token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${Buffer.from(`${encodeURIComponent(opts.clientId)}:${encodeURIComponent(opts.clientSecret!)}`).toString("base64")}`,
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

    const { payload: id } = await jwtVerify(tokens.id_token, jwks, { issuer: opts.issuer, audience: opts.clientId });
    if (id.nonce !== pending.nonce || !id.sub) throw new Error("id token nonce mismatch");
    // Realm roles come in the access token issued to this client.
    const { payload: access } = await jwtVerify(tokens.access_token, jwks, { issuer: opts.issuer });
    if (access.azp !== opts.clientId || access.sub !== id.sub) throw new Error("access token mismatch");
    const roles = (access.realm_access as { roles?: unknown } | undefined)?.roles;
    const admin = Array.isArray(roles) && roles.includes("admin");

    await opts.onLogin?.(id);
    // The id token goes back to Keycloak as id_token_hint on logout, so it ends the session without asking again.
    const claims = {
      sub: id.sub,
      eml: typeof id.email === "string" ? id.email : undefined,
      nam: typeof id.name === "string" ? id.name : undefined,
      adm: admin,
      idt: tokens.id_token,
    };
    setCookie(res, SESSION, await sign(claims, `${SESSION_HOURS}h`), SESSION_HOURS * 3600);
    const next = String(pending.next);
    res.redirect(opts.landing?.(next) ?? next);
  }

  /** POST /logout: drop the cookie and end the Keycloak session too. */
  async function logout(req: Request, res: Response) {
    const claims = await unsign(cookies(req)[SESSION]);
    res.clearCookie(SESSION, { path: "/" });
    const url = new URL(`${oidc}/logout`);
    url.search = new URLSearchParams({
      client_id: opts.clientId,
      post_logout_redirect_uri: `${opts.publicUrl}/`,
      ...(typeof claims?.idt === "string" ? { id_token_hint: claims.idt } : {}),
    }).toString();
    res.redirect(303, url.toString());
  }

  return { enabled, accountUrl: `${opts.issuer}/account`, loadSession, startLogin, finishLogin, logout };
}

export type WebAuth = ReturnType<typeof createWebAuth>;
