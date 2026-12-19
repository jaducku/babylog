import { coreConfig, required } from "@babylog/core/config";

export const config = {
  ...coreConfig,
  port: Number(process.env.PORT ?? 3002),
  /** Public base URL of this web app. */
  publicUrl: required("PUBLIC_URL").replace(/\/+$/, ""),
  /** The service MCP endpoint people add to Claude as a connector, e.g. https://mcp.example.com/mcp */
  mcpUrl: required("MCP_URL").replace(/\/+$/, ""),
  /** Web login (Keycloak confidential client). Login is off without a secret. */
  login: {
    clientId: process.env.PORTAL_CLIENT_ID ?? "baby-log-portal",
    clientSecret: process.env.PORTAL_CLIENT_SECRET,
    /** Signs the session cookie. Required when login is enabled. */
    sessionSecret: process.env.SESSION_SECRET,
  },
  /** Optional contact address shown on the privacy page. */
  contactEmail: process.env.CONTACT_EMAIL,
};
