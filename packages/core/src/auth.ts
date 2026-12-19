import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { coreConfig as config } from "./config.js";
import { sql } from "./db.js";

const jwks = createRemoteJWKSet(
  new URL(config.jwksUrl ?? `${config.issuer}/protocol/openid-connect/certs`),
);

export interface User {
  id: string;
  sub: string;
  email: string | null;
  name: string | null;
}

export class AuthError extends Error {}

/** Verify an access token issued by our realm for this service (audience = its MCP resource URL). */
export async function verifyToken(token: string, audience: string): Promise<JWTPayload> {
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: config.issuer,
      audience,
    });
    if (!payload.sub) throw new AuthError("token has no subject");
    return payload;
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new AuthError((err as Error).message);
  }
}

/**
 * Operator (realm role `admin`, the same role as the admin console). Keycloak puts realm
 * roles in the access token; a revoked role lasts until the token expires.
 */
export function isAdmin(payload: JWTPayload): boolean {
  const roles = (payload.realm_access as { roles?: unknown } | undefined)?.roles;
  return Array.isArray(roles) && roles.includes("admin");
}

/** Find or create the local user for a verified token. */
export async function userFromToken(payload: JWTPayload): Promise<User> {
  const email = typeof payload.email === "string" ? payload.email : null;
  const name =
    typeof payload.name === "string"
      ? payload.name
      : typeof payload.preferred_username === "string"
        ? payload.preferred_username
        : email;
  const [user] = await sql<User[]>`
    insert into users (sub, email, name, last_seen_at) values (${payload.sub!}, ${email}, ${name}, now())
    on conflict (sub) do update set
      email = coalesce(excluded.email, users.email),
      name = coalesce(excluded.name, users.name),
      last_seen_at = now()
    returning id, sub, email, name`;
  return user!;
}
