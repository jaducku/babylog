/**
 * A minimal MCP Apps host for tests: loads the Baby Log UI resource into an iframe,
 * bridges it to the MCP server, and exposes what the app tells the host on `window`.
 * Opened by scripts/ui-smoke.ts as  index.html#token=...&theme=light|dark[&tool=get_records&args={...}][&old=1]
 * `old=1` hands over the result as a conversation opened again an hour later would: with its old time, no records and no diary.
 */
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const params = new URLSearchParams(location.hash.slice(1));
const mcpUrl = params.get("mcp") ?? "http://localhost:3000/mcp";
const theme = (params.get("theme") ?? "light") as "light" | "dark";
const w = window as unknown as { ready?: boolean; modelContext?: string };

const client = new Client({ name: "ui-harness", version: "0" });
await client.connect(
  new StreamableHTTPClientTransport(new URL(mcpUrl), { requestInit: { headers: { Authorization: `Bearer ${params.get("token")}` } } }),
);
const html = (await client.readResource({ uri: "ui://baby-log/app.html" })).contents[0] as { text: string };
const iframe = document.getElementById("app") as HTMLIFrameElement;
const bridge = new AppBridge(
  client,
  { name: "ui-harness", version: "0" },
  { serverTools: {}, updateModelContext: { text: {} } },
  {
    hostContext: {
      theme,
      locale: "ko-KR",
      platform: "mobile",
      displayMode: "inline",
      availableDisplayModes: ["inline"],
      containerDimensions: { width: innerWidth, maxHeight: 6000 },
      safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    },
  },
);
bridge.onsizechange = async ({ height }) => {
  if (height) iframe.style.height = `${height}px`;
};
bridge.onupdatemodelcontext = async (p) => {
  w.modelContext = (p.content ?? []).map((c) => ("text" in c ? c.text : "")).join("\n");
  return {};
};
const initialized = new Promise<void>((r) => (bridge.oninitialized = () => r()));
iframe.srcdoc = html.text;
await new Promise((r) => (iframe.onload = r));
await bridge.connect(new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!));
await initialized;
// #tool=get_records&args={...} opens the screen the way that tool call would; default show_baby_log.
const tool = params.get("tool") ?? "show_baby_log";
const args = JSON.parse(params.get("args") ?? "{}") as Record<string, unknown>;
bridge.sendToolInput({ arguments: args });
const result = (await client.callTool({ name: tool, arguments: args })) as { structuredContent?: { now?: string; records?: unknown[]; diary?: unknown[] } };
if (params.get("old") && result.structuredContent?.now) {
  result.structuredContent.now = new Date(Date.now() - 3_600_000).toISOString();
  result.structuredContent.records = [];
  delete result.structuredContent.diary; // a result kept from before there was a diary
}
bridge.sendToolResult(result as never);
w.ready = true;
