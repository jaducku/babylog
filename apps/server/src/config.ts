import { coreConfig, required } from "@babylog/core/config";

const publicUrl = required("PUBLIC_URL").replace(/\/+$/, "");

export const config = {
  ...coreConfig,
  port: Number(process.env.PORT ?? 3000),
  /** Public base URL of this server, e.g. https://baby-log.up.railway.app */
  publicUrl,
  /** The MCP endpoint; also the OAuth resource / token audience. */
  resourceUrl: `${publicUrl}/mcp`,
  /** Web portal / admin console login (Keycloak confidential client). Web login is off without a secret. */
  portal: {
    clientId: process.env.PORTAL_CLIENT_ID ?? "baby-log-portal",
    clientSecret: process.env.PORTAL_CLIENT_SECRET,
    /** Signs the session cookie. Required when the portal is enabled. */
    sessionSecret: process.env.SESSION_SECRET,
  },
  /** Optional contact address shown on the privacy page. */
  contactEmail: process.env.CONTACT_EMAIL,
  /** Optional link from the admin console to the hosting logs (e.g. the Railway service). */
  adminLogsUrl: process.env.ADMIN_LOGS_URL,
};

if (config.portal.clientSecret && (config.portal.sessionSecret ?? "").length < 32) {
  throw new Error("SESSION_SECRET (32+ characters) is required when PORTAL_CLIENT_SECRET is set");
}
