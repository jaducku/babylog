import { App, applyDocumentTheme, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import { MEASURE_TYPES } from "@babylog/core/records";
import { recordDetail, TYPE_NAME } from "./labels";
import type { Dashboard, RecordRow } from "./types";

/** The connection to the host (Claude): tool calls, theme, and telling Claude what was done here. */
export const app = new App({ name: "Baby Log", version: "0.5.0" }, {}, { autoResize: false });

/**
 * Asks for a frame that fits the screen, rather than one as tall as the content: the page scrolls inside it
 * and the tabs stay at its bottom. The chat's own bars take about a quarter of a phone's screen.
 * A host with a fixed height, or in fullscreen, has already decided.
 */
export function fitScreen() {
  const ctx = app.getHostContext();
  const size = ctx?.containerDimensions;
  if ((ctx?.displayMode ?? "inline") !== "inline" || (size && "height" in size)) return;
  const height = Math.min(Math.max(480, Math.min(720, Math.round(screen.height * 0.75))), size?.maxHeight ?? Infinity);
  void app.sendSizeChanged({ height }).catch(() => {});
}

/** How the host shows the view now, and whether it can be switched between the chat and the whole screen. */
export function display(): { mode: "inline" | "fullscreen" | "pip"; canSwitch: boolean } {
  const ctx = app.getHostContext();
  const modes = ctx?.availableDisplayModes ?? [];
  return { mode: ctx?.displayMode ?? "inline", canSwitch: modes.includes("inline") && modes.includes("fullscreen") };
}

/** Asks for the whole screen, or to go back into the chat; the host answers with a context change. */
export async function switchDisplay() {
  const { mode, canSwitch } = display();
  if (!canSwitch) return;
  await app.requestDisplayMode({ mode: mode === "fullscreen" ? "inline" : "fullscreen" }).catch(() => {});
}

export function applyContext(ctx: McpUiHostContext) {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  // Keep clear of notches and home indicators when the host reports them (mobile, fullscreen).
  const inset = ctx.safeAreaInsets;
  if (inset) {
    const root = document.documentElement.style;
    for (const side of ["top", "right", "bottom", "left"] as const) root.setProperty(`--safe-${side}`, `${inset[side]}px`);
  }
}

class ToolError extends Error {}

const READS: Record<string, string[] | true> = {
  get_dashboard: true,
  get_records: true,
  manage_formula: ["list", "catalog"],
  manage_supplements: ["list"],
  manage_vaccines: ["schedule"],
};

export async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await app.callServerTool({ name, arguments: args });
  const text = res.content?.find((c) => c.type === "text")?.text ?? "";
  if (res.isError) throw new ToolError(text || "요청에 실패했습니다.");
  const reads = READS[name];
  if (reads !== true && !reads?.includes(String(args.action ?? reads[0])) && text) noteAction(text);
  return (res.structuredContent ?? {}) as Record<string, unknown>;
}

/**
 * What the person did in this screen, so Claude knows about it on the next turn
 * ("기저귀 방금 갈았어" right after logging one here shouldn't make a duplicate).
 * The host keeps only the latest update, so each update carries the recent actions.
 */
const actions: string[] = [];
function noteAction(text: string) {
  actions.push(text.split("\n")[0]!);
  if (actions.length > 8) actions.shift();
}

export function syncModelContext(d: Dashboard | null) {
  if (!app.getHostCapabilities()?.updateModelContext || actions.length === 0) return;
  const lines = ["사용자가 베이비로그 기록 화면에서 직접 한 일 (이미 저장됨, 다시 기록하지 말 것):", ...actions.map((a) => `- ${a}`)];
  if (d?.family && d.baby) {
    const last = (r: RecordRow | null | undefined) => (r ? `${r.local_date} ${r.local_time} ${recordDetail(r)}` : "없음");
    const measured = MEASURE_TYPES.flatMap((t) => (d.last?.[t] ? [`최근 ${TYPE_NAME[t]} ${last(d.last[t])}`] : []));
    lines.push("", `현재 ${d.baby.name}: ${[`마지막 수유 ${last(d.last?.feeding)}`, `마지막 기저귀 ${last(d.last?.diaper)}`, ...measured].join(", ")}`);
  }
  app.updateModelContext({ content: [{ type: "text", text: lines.join("\n") }] }).catch(() => {});
}
