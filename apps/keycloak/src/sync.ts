/**
 * kc-sync: bring the running Keycloak's baby-log realm in line with this file.
 *
 * The realm JSON is imported only on first boot, so every later change to the
 * realm lives here and is applied on each start. Idempotent: it creates what is
 * missing and overwrites only the settings named below.
 *
 * Runs inside the Keycloak container after the server is up (see start.ts),
 * compiled with it to a standalone binary with Bun. Auth: KC_SYNC_CLIENT_ID/SECRET
 * (a master-realm service account) or the bootstrap admin user.
 */

const env = (name: string) => process.env[name]?.trim() || undefined;
const base = `http://127.0.0.1:${env("KC_HTTP_PORT") ?? "8080"}`;
const REALM = "baby-log";

function log(msg: string) {
  console.log(`[kc-sync] ${msg}`);
}

async function waitForKeycloak() {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${base}/realms/master`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("Keycloak did not come up within 4 minutes");
}

async function adminToken(): Promise<string> {
  const clientId = env("KC_SYNC_CLIENT_ID");
  const body = clientId
    ? new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: env("KC_SYNC_CLIENT_SECRET") ?? "" })
    : new URLSearchParams({
        grant_type: "password",
        client_id: "admin-cli",
        username: env("KC_BOOTSTRAP_ADMIN_USERNAME") ?? "",
        password: env("KC_BOOTSTRAP_ADMIN_PASSWORD") ?? "",
      });
  const res = await fetch(`${base}/realms/master/protocol/openid-connect/token`, { method: "POST", body });
  if (!res.ok) throw new Error(`admin login failed (${res.status}); set KC_SYNC_CLIENT_ID/SECRET or the bootstrap admin`);
  return (await res.json()).access_token;
}

let token = "";
async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${base}/admin/realms/${REALM}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 404 && method === "GET") return null as T;
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${(await res.text()).slice(0, 300)}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

// ----------------------------------------------------------------- desired state

const REALM_SETTINGS = {
  displayName: "베이비로그",
  // keycloak/theme/baby-log: the shadcn zinc login pages. The account console keeps the stock theme.
  loginTheme: "baby-log",
  registrationAllowed: true,
  registrationEmailAsUsername: true,
  loginWithEmailAllowed: true,
  duplicateEmailsAllowed: false,
  // No mail server: no email verification, no "forgot password" link that could never deliver.
  verifyEmail: false,
  resetPasswordAllowed: false,
  rememberMe: true,
  internationalizationEnabled: true,
  supportedLocales: ["ko", "en"],
  defaultLocale: "ko",
  accessTokenLifespan: 3600,
  ssoSessionIdleTimeout: 2592000,
  ssoSessionMaxLifespan: 31536000,
  ssoSessionIdleTimeoutRememberMe: 2592000,
  ssoSessionMaxLifespanRememberMe: 31536000,
  bruteForceProtected: true,
};

async function syncRealm() {
  const realm = await api("GET", "");
  if (!realm) throw new Error(`realm ${REALM} does not exist (it is imported on first boot)`);
  await api("PUT", "", REALM_SETTINGS);
  log("realm settings");
}

// One name field: the "name" claim becomes the member name the family sees. Last name stays, but optional
// (the login theme leaves it off the sign-up form).
async function syncUserProfile() {
  const profile = await api<{ attributes: { name: string; required?: unknown }[] }>("GET", "/users/profile");
  const last = profile.attributes.find((a) => a.name === "lastName");
  if (!last?.required) return;
  delete last.required;
  await api("PUT", "/users/profile", profile);
  log("user profile (last name optional)");
}

async function syncMcpScope() {
  const resource = env("MCP_RESOURCE_URL");
  const scopes = await api<any[]>("GET", "/client-scopes");
  let scope = scopes.find((s) => s.name === "baby-log");
  const rep = {
    name: "baby-log",
    protocol: "openid-connect",
    description: "Baby Log MCP access",
    attributes: {
      "include.in.token.scope": "true",
      "display.on.consent.screen": "true",
      "consent.screen.text": "아기 수유·기저귀 기록 읽기/쓰기",
    },
  };
  if (!scope) {
    await api("POST", "/client-scopes", rep);
    scope = (await api<any[]>("GET", "/client-scopes")).find((s) => s.name === "baby-log");
  } else {
    await api("PUT", `/client-scopes/${scope.id}`, { ...scope, ...rep });
  }
  // Tokens carry the audience of each MCP server: the user-facing one and the operator one
  // (a separate service; it also requires the realm role admin).
  const audiences = [
    { name: "mcp-audience", resource },
    { name: "mcp-operator-audience", resource: env("OPERATOR_MCP_RESOURCE_URL") },
  ];
  const mappers = await api<any[]>("GET", `/client-scopes/${scope.id}/protocol-mappers/models`);
  for (const { name, resource: audience } of audiences) {
    if (!audience) continue;
    const mapper = {
      name,
      protocol: "openid-connect",
      protocolMapper: "oidc-audience-mapper",
      config: {
        "included.custom.audience": audience,
        "access.token.claim": "true",
        "id.token.claim": "false",
        "introspection.token.claim": "true",
      },
    };
    const existing = mappers.find((m) => m.name === mapper.name);
    if (existing) await api("PUT", `/client-scopes/${scope.id}/protocol-mappers/models/${existing.id}`, { ...existing, ...mapper });
    else await api("POST", `/client-scopes/${scope.id}/protocol-mappers/models`, mapper);
  }
  // Realm roles in the access token (realm_access.roles): the operator server admits only "admin".
  // MCP clients register with just this scope plus profile/email, so it cannot rely on the "roles" scope.
  const roles = {
    name: "realm-roles",
    protocol: "openid-connect",
    protocolMapper: "oidc-usermodel-realm-role-mapper",
    config: {
      "claim.name": "realm_access.roles",
      "jsonType.label": "String",
      multivalued: "true",
      "access.token.claim": "true",
      "id.token.claim": "false",
      "userinfo.token.claim": "false",
      "introspection.token.claim": "true",
    },
  };
  const existingRoles = mappers.find((m) => m.name === roles.name);
  if (existingRoles) await api("PUT", `/client-scopes/${scope.id}/protocol-mappers/models/${existingRoles.id}`, { ...existingRoles, ...roles });
  else await api("POST", `/client-scopes/${scope.id}/protocol-mappers/models`, roles);
  const defaults = await api<any[]>("GET", "/default-default-client-scopes");
  if (!defaults.some((d) => d.id === scope.id)) await api("PUT", `/default-default-client-scopes/${scope.id}`);
  log(`client scope baby-log (audiences ${audiences.map((a) => a.resource ?? "-").join(", ")})`);
}

/** Programs that may always register themselves, by the host of their redirect address: Claude and local ones. */
const BUILT_IN_HOSTS = ["claude.ai", "claude.com", "localhost", "127.0.0.1"];

async function syncRegistrationPolicies() {
  const type = "org.keycloak.services.clientregistration.policy.ClientRegistrationPolicy";
  const comps = await api<any[]>("GET", `/components?type=${type}`);
  const set = async (name: string, config: Record<string, string[]>) => {
    const c = comps.find((x) => x.name === name && x.subType === "anonymous");
    if (!c) return log(`policy '${name}' not found, skipped`);
    await api("PUT", `/components/${c.id}`, { ...c, config: { ...c.config, ...config } });
  };
  // Operators add more hosts in the admin portal (/programs), so keep what is there.
  const current = comps.find((x) => x.name === "Trusted Hosts" && x.subType === "anonymous")?.config?.["trusted-hosts"] ?? [];
  await set("Trusted Hosts", {
    "trusted-hosts": [...new Set<string>([...BUILT_IN_HOSTS, ...current])],
    "host-sending-registration-request-must-match": ["false"],
    "client-uris-must-match": ["true"],
  });
  await set("Max Clients Limit", { "max-clients": ["1000000"] });
  // "Full Scope Disabled" registers MCP clients with fullScopeAllowed=false, which keeps realm roles out of
  // their tokens; the operator MCP server needs realm_access.roles to see admin. Drop the policy, and give
  // clients it already created full scope (they are public PKCE clients with no roles of their own).
  const fullScope = comps.find((x) => x.name === "Full Scope Disabled" && x.subType === "anonymous");
  if (fullScope) await api("DELETE", `/components/${fullScope.id}`);
  for (const client of await api<any[]>("GET", "/clients?max=10000")) {
    // Anonymous registration names clients with a UUID; the built-in and portal clients have names.
    if (client.fullScopeAllowed || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(client.clientId)) continue;
    await api("PUT", `/clients/${client.id}`, { ...client, fullScopeAllowed: true });
  }
  log("client registration policies");
}

async function syncRoles() {
  if (!(await api("GET", "/roles/admin"))) {
    await api("POST", "/roles", { name: "admin", description: "Baby Log operator: admin console access" });
  }
  // Never map a role into the baby-log scope: Keycloak applies a client scope that has role scope mappings
  // only to users holding one of those roles, so everyone else would lose the scope (and its audiences).
  // MCP clients get roles through fullScopeAllowed instead (see syncRegistrationPolicies). Undo the
  // mapping an earlier version added.
  const role = await api<any>("GET", "/roles/admin");
  const scope = (await api<any[]>("GET", "/client-scopes")).find((s) => s.name === "baby-log");
  if (scope) {
    const mapped = await api<any[]>("GET", `/client-scopes/${scope.id}/scope-mappings/realm`);
    if (mapped.some((r) => r.name === "admin")) {
      await api("DELETE", `/client-scopes/${scope.id}/scope-mappings/realm`, [role]);
    }
  }
  log("realm role admin");
}

async function syncPortalClient() {
  const url = env("PORTAL_URL")?.replace(/\/+$/, "");
  const secret = env("PORTAL_CLIENT_SECRET");
  if (!url || !secret) return log("portal client skipped (PORTAL_URL / PORTAL_CLIENT_SECRET not set)");
  const rep = {
    clientId: "baby-log-portal",
    name: "베이비로그",
    enabled: true,
    protocol: "openid-connect",
    publicClient: false,
    clientAuthenticatorType: "client-secret",
    secret,
    standardFlowEnabled: true,
    directAccessGrantsEnabled: false,
    implicitFlowEnabled: false,
    serviceAccountsEnabled: false,
    consentRequired: false,
    rootUrl: url,
    baseUrl: "/app",
    redirectUris: [`${url}/auth/callback`],
    webOrigins: [url],
    attributes: { "post.logout.redirect.uris": `${url}/*`, "pkce.code.challenge.method": "S256" },
    defaultClientScopes: ["basic", "profile", "email", "roles", "web-origins", "acr"],
    optionalClientScopes: [],
  };
  const [existing] = await api<any[]>("GET", `/clients?clientId=${rep.clientId}`);
  if (existing) await api("PUT", `/clients/${existing.id}`, { ...existing, ...rep });
  else await api("POST", "/clients", rep);
  log(`portal client (${url})`);
}

/** Give a client's service account these realm-management roles. */
async function grantServiceAccount(clientId: string, names: string[]) {
  const [client] = await api<any[]>("GET", `/clients?clientId=${clientId}`);
  const account = await api<any>("GET", `/clients/${client.id}/service-account-user`);
  const [realmManagement] = await api<any[]>("GET", "/clients?clientId=realm-management");
  const roles = [];
  for (const name of names) roles.push(await api<any>("GET", `/clients/${realmManagement.id}/roles/${name}`));
  await api("POST", `/users/${account.id}/role-mappings/clients/${realmManagement.id}`, roles);
}

/**
 * The service MCP server's own client. Nobody logs in through it: its service account only looks up
 * whether the account behind a personal access token is still active.
 */
async function syncMcpClient() {
  const secret = env("MCP_CLIENT_SECRET");
  if (!secret) return log("mcp client skipped (MCP_CLIENT_SECRET not set)");
  const rep = {
    clientId: "baby-log-mcp",
    name: "베이비로그 MCP",
    enabled: true,
    protocol: "openid-connect",
    publicClient: false,
    clientAuthenticatorType: "client-secret",
    secret,
    standardFlowEnabled: false,
    directAccessGrantsEnabled: false,
    implicitFlowEnabled: false,
    serviceAccountsEnabled: true,
    fullScopeAllowed: true,
    redirectUris: [],
    webOrigins: [],
    defaultClientScopes: ["basic", "roles"],
    optionalClientScopes: [],
  };
  const [existing] = await api<any[]>("GET", `/clients?clientId=${rep.clientId}`);
  if (existing) await api("PUT", `/clients/${existing.id}`, { ...existing, ...rep });
  else await api("POST", "/clients", rep);
  await grantServiceAccount(rep.clientId, ["view-users"]);
  log("mcp client");
}

/**
 * The admin portal's own client: operators log in through it (the portal checks the realm role admin),
 * and its service account manages accounts (list, suspend, admin role) and the programs that may register
 * themselves through the admin API.
 */
async function syncAdminClient() {
  const url = env("ADMIN_URL")?.replace(/\/+$/, "");
  const secret = env("ADMIN_CLIENT_SECRET");
  if (!url || !secret) return log("admin portal client skipped (ADMIN_URL / ADMIN_CLIENT_SECRET not set)");
  const rep = {
    clientId: "baby-log-admin",
    name: "베이비로그 운영",
    enabled: true,
    protocol: "openid-connect",
    publicClient: false,
    clientAuthenticatorType: "client-secret",
    secret,
    standardFlowEnabled: true,
    directAccessGrantsEnabled: false,
    implicitFlowEnabled: false,
    serviceAccountsEnabled: true,
    fullScopeAllowed: true,
    consentRequired: false,
    rootUrl: url,
    baseUrl: "/",
    redirectUris: [`${url}/auth/callback`],
    webOrigins: [url],
    attributes: { "post.logout.redirect.uris": `${url}/*`, "pkce.code.challenge.method": "S256" },
    defaultClientScopes: ["basic", "profile", "email", "roles", "web-origins", "acr"],
    optionalClientScopes: [],
  };
  const [existing] = await api<any[]>("GET", `/clients?clientId=${rep.clientId}`);
  if (existing) await api("PUT", `/clients/${existing.id}`, { ...existing, ...rep });
  else await api("POST", "/clients", rep);
  // Account management, and manage-realm for the list of programs that may register themselves: Keycloak
  // guards registration policies with that role only. No client or identity provider administration.
  await grantServiceAccount(rep.clientId, ["view-users", "query-users", "manage-users", "manage-realm"]);
  log(`admin portal client (${url})`);
}

// ----------------------------------------------------------------- main

/** Apply the realm settings to the running Keycloak. Throws when it cannot. */
export async function sync(): Promise<void> {
  await waitForKeycloak();
  token = await adminToken();
  await syncRealm();
  await syncUserProfile();
  await syncMcpScope();
  await syncRegistrationPolicies();
  await syncRoles();
  await syncPortalClient();
  await syncAdminClient();
  await syncMcpClient();
  log("done");
}
