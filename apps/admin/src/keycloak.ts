import { config } from "./config.js";

/**
 * Keycloak admin API for account management and the list of programs that may register themselves, called
 * as the portal client's service account. kc-sync gives it view-users / manage-users / query-users, and
 * manage-realm: Keycloak has no narrower role for registration policies. Use manage-realm for that list only.
 */

export interface Account {
  id: string;
  email: string | null;
  enabled: boolean;
  createdAt: number | null;
}

const realm = /\/realms\/([^/]+)$/.exec(config.issuer)?.[1] ?? "baby-log";
const adminBase = `${config.issuer.replace(/\/realms\/[^/]+$/, "")}/admin/realms/${realm}`;

export const accountsEnabled = Boolean(config.login.clientSecret);

let token: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.expiresAt > Date.now() + 10_000) return token.value;
  const res = await fetch(`${config.issuer}/protocol/openid-connect/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: config.login.clientId, client_secret: config.login.clientSecret ?? "" }),
  });
  if (!res.ok) throw new Error(`keycloak service account login failed (${res.status})`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return token.value;
}

async function api<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  const res = await fetch(`${adminBase}${path}`, {
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // A cached token keeps the roles it was issued with: after kc-sync grants a new one, ask again once.
  if ((res.status === 401 || res.status === 403) && retry) {
    token = null;
    return api(method, path, body, false);
  }
  // Never put the response text in the error: it can name a person.
  if (!res.ok) throw new Error(`keycloak admin ${method} ${path.split("?")[0]!.replace(/[0-9a-f-]{36}/g, ":id")} -> ${res.status}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

type KcUser = { id: string; email?: string; enabled?: boolean; createdTimestamp?: number };
const toAccount = (u: KcUser): Account => ({ id: u.id, email: u.email ?? null, enabled: u.enabled !== false, createdAt: u.createdTimestamp ?? null });

export async function listAccounts(opts: { search?: string; first: number; max: number }): Promise<{ accounts: Account[]; total: number }> {
  const q = new URLSearchParams({ first: String(opts.first), max: String(opts.max), briefRepresentation: "true" });
  const c = new URLSearchParams();
  if (opts.search) {
    q.set("search", opts.search);
    c.set("search", opts.search);
  }
  const [users, total] = await Promise.all([api<KcUser[]>("GET", `/users?${q}`), api<number>("GET", `/users/count?${c}`)]);
  return { accounts: users.map(toAccount), total };
}

export async function getAccount(id: string): Promise<Account | null> {
  try {
    return toAccount(await api<KcUser>("GET", `/users/${id}`));
  } catch {
    return null;
  }
}

/** Ids of the accounts holding the realm role admin. */
export async function adminIds(): Promise<Set<string>> {
  const users = await api<KcUser[]>("GET", "/roles/admin/users?max=1000");
  return new Set(users.map((u) => u.id));
}

/** Suspend or restore an account. A suspended account cannot log in; its sessions end. */
export async function setEnabled(id: string, enabled: boolean): Promise<void> {
  await api("PUT", `/users/${id}`, { enabled });
  if (!enabled) await api("POST", `/users/${id}/logout`);
}

export async function setAdmin(id: string, admin: boolean): Promise<void> {
  const role = await api<{ id: string; name: string }>("GET", "/roles/admin");
  await api(admin ? "POST" : "DELETE", `/users/${id}/role-mappings/realm`, [{ id: role.id, name: role.name }]);
}

type Component = { id: string; name: string; subType?: string; config: Record<string, string[]> };

/** The policy that decides which programs may register themselves (anonymous dynamic client registration). */
async function trustedHostsPolicy(): Promise<Component> {
  const type = "org.keycloak.services.clientregistration.policy.ClientRegistrationPolicy";
  const policy = (await api<Component[]>("GET", `/components?type=${type}`)).find((c) => c.name === "Trusted Hosts" && c.subType === "anonymous");
  if (!policy) throw new Error("keycloak has no Trusted Hosts registration policy");
  return policy;
}

export async function trustedHosts(): Promise<string[]> {
  return (await trustedHostsPolicy()).config["trusted-hosts"] ?? [];
}

export async function setTrustedHosts(hosts: string[]): Promise<void> {
  const policy = await trustedHostsPolicy();
  await api("PUT", `/components/${policy.id}`, { ...policy, config: { ...policy.config, "trusted-hosts": hosts } });
}
