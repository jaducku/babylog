import { coreConfig, required } from "@babylog/core/config";

const publicUrl = required("PUBLIC_URL").replace(/\/+$/, "");

export const config = {
  ...coreConfig,
  port: Number(process.env.PORT ?? 3000),
  /** Public base URL of this server, e.g. https://baby-log.up.railway.app */
  publicUrl,
  /** The MCP endpoint; also the OAuth resource / token audience. */
  resourceUrl: `${publicUrl}/mcp`,
  /** Optional: the user web app (intro, sign-up, reports). Tools point people there, and browsers that open this server are sent there. */
  webUrl: process.env.WEB_URL?.replace(/\/+$/, ""),
  /**
   * This service's Keycloak client, to check that the account of a personal access token is still
   * active. Personal access tokens are refused without its secret.
   */
  accountClient: { id: "baby-log-mcp", secret: process.env.MCP_CLIENT_SECRET },
};
