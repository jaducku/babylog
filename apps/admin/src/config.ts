import { coreConfig, required } from "@babylog/core/config";

export const config = {
  ...coreConfig,
  port: Number(process.env.PORT ?? 3003),
  /** Public base URL of the admin portal. */
  publicUrl: required("PUBLIC_URL").replace(/\/+$/, ""),
  /**
   * The portal's own Keycloak client (confidential): people log in through it, and its service
   * account manages accounts through Keycloak's admin API. Login is off without a secret.
   */
  login: {
    clientId: process.env.ADMIN_CLIENT_ID ?? "baby-log-admin",
    clientSecret: process.env.ADMIN_CLIENT_SECRET,
    /** Signs the session cookie. Required when login is enabled. */
    sessionSecret: process.env.SESSION_SECRET,
  },
  /** Optional link to the hosting logs (e.g. the Railway project). */
  logsUrl: process.env.ADMIN_LOGS_URL,
};
