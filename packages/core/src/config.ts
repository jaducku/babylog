/** Settings every service needs: the database and the token issuer. Each app adds its own. */
export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const coreConfig = {
  databaseUrl: required("DATABASE_URL"),
  /**
   * Optional database role every connection of this service runs as (set at connect time), e.g.
   * babylog_operator for the admin portal: the database then refuses what that role may not read.
   */
  databaseRole: process.env.DATABASE_ROLE,
  /** Keycloak realm issuer, e.g. https://auth.example.com/realms/baby-log */
  issuer: required("OIDC_ISSUER").replace(/\/+$/, ""),
  /** Optional JWKS URL (e.g. Railway private network); defaults to the issuer's. */
  jwksUrl: process.env.OIDC_JWKS_URL,
};
