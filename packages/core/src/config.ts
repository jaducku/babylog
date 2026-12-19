/** Settings every service needs: the database and the token issuer. Each app adds its own. */
export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const coreConfig = {
  databaseUrl: required("DATABASE_URL"),
  /** Keycloak realm issuer, e.g. https://auth.example.com/realms/baby-log */
  issuer: required("OIDC_ISSUER").replace(/\/+$/, ""),
  /** Optional JWKS URL (e.g. Railway private network); defaults to the issuer's. */
  jwksUrl: process.env.OIDC_JWKS_URL,
};
