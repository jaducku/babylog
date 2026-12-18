function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

const publicUrl = required("PUBLIC_URL").replace(/\/+$/, "");

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required("DATABASE_URL"),
  /** Public base URL of this server, e.g. https://baby-log.up.railway.app */
  publicUrl,
  /** The MCP endpoint; also the OAuth resource / token audience. */
  resourceUrl: `${publicUrl}/mcp`,
  /** Keycloak realm issuer, e.g. https://auth.example.com/realms/baby-log */
  issuer: required("OIDC_ISSUER").replace(/\/+$/, ""),
  /** Optional JWKS URL (e.g. Railway private network); defaults to the issuer's. */
  jwksUrl: process.env.OIDC_JWKS_URL,
};
