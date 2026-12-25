import { config } from "./config.js";

/**
 * Whether an account may still log in, asked of Keycloak with this service's own client
 * (kc-sync gives its service account view-users, nothing else). Only for personal access tokens:
 * access tokens come from Keycloak itself and expire within the hour.
 */
const FRESH_MS = 60_000;
/** With Keycloak unreachable, an account seen active this recently goes on: as long as an access token would. */
const STALE_MS = 60 * 60_000;

const realm = /\/realms\/([^/]+)$/.exec(config.issuer)?.[1] ?? "baby-log";
const adminBase = `${config.issuer.replace(/\/realms\/[^/]+$/, "")}/admin/realms/${realm}`;

let token: { value: string; expiresAt: number } | null = null;

async function serviceToken(): Promise<string> {
  if (token && token.expiresAt > Date.now() + 10_000) return token.value;
  const res = await fetch(`${config.issuer}/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: config.accountClient.id, client_secret: config.accountClient.secret ?? "" }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`keycloak service account login failed (${res.status})`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return token.value;
}

async function ask(sub: string): Promise<boolean> {
  const res = await fetch(`${adminBase}/users/${encodeURIComponent(sub)}`, {
    headers: { authorization: `Bearer ${await serviceToken()}` },
    signal: AbortSignal.timeout(5000),
  });
  if (res.status === 404) return false;
  if (!res.ok) {
    token = null; // Keycloak may have restarted with new keys
    throw new Error(`keycloak account lookup failed (${res.status})`);
  }
  return ((await res.json()) as { enabled?: boolean }).enabled === true;
}

/** When each account was last seen active. A refusal is not remembered, so lifting a suspension works at once. */
const seen = new Map<string, number>();

export async function accountActive(sub: string): Promise<boolean> {
  const age = Date.now() - (seen.get(sub) ?? 0);
  if (age < FRESH_MS) return true;
  let active: boolean;
  try {
    active = await ask(sub);
  } catch (err) {
    if (age < STALE_MS) return true;
    throw err;
  }
  if (active) seen.set(sub, Date.now());
  else seen.delete(sub);
  return active;
}
