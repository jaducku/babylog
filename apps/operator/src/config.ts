import { coreConfig, required } from "@babylog/core/config";

const publicUrl = required("PUBLIC_URL").replace(/\/+$/, "");

export const config = {
  ...coreConfig,
  port: Number(process.env.PORT ?? 3001),
  /** Public base URL of this server; its MCP endpoint `${publicUrl}/mcp` is the token audience. */
  publicUrl,
};
