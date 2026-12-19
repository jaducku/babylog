import type { DaySummary, RecordRow } from "./repo.js";

export const FEED: Record<string, string> = { breast: "모유(직수)", formula: "분유", pumped: "유축 모유" };
export const SIDE: Record<string, string> = { left: "왼쪽", right: "오른쪽", both: "양쪽" };
export const DIAPER: Record<string, string> = { wet: "소변", dirty: "대변", both: "소변+대변" };
export const COLOR: Record<string, string> = {
  yellow: "노랑", green: "초록", brown: "갈색", black: "검정", red: "빨강", white: "흰색", other: "기타",
};
export const TEXTURE: Record<string, string> = { watery: "물변", loose: "묽음", soft: "보통", formed: "된변", hard: "딱딱함" };

/** "분유 · 140ml", "소변+대변 · 노랑 · 보통": what was recorded, without time or memo. */
export function recordDetail(r: RecordRow): string {
  const parts: string[] = [];
  if (r.type === "feeding") {
    parts.push(FEED[r.feed_kind ?? ""] ?? "수유");
    if (r.formula_name) parts.push(r.formula_name);
    if (r.side) parts.push(SIDE[r.side]!);
    if (r.amount_ml != null) parts.push(`${r.amount_ml}ml`);
    if (r.duration_min != null) parts.push(`${r.duration_min}분`);
    if (r.formula_cost_won != null) parts.push(won(r.formula_cost_won));
  } else {
    parts.push(DIAPER[r.diaper_kind ?? ""] ?? "기저귀");
    if (r.stool_color) parts.push(COLOR[r.stool_color] ?? r.stool_color);
    if (r.stool_texture) parts.push(TEXTURE[r.stool_texture] ?? r.stool_texture);
  }
  return parts.join(" · ");
}

/** One record as the model reads it, id included so it can edit the record. */
export function describeRecord(r: RecordRow): string {
  const detail = r.type === "diaper" ? `기저귀 ${recordDetail(r)}` : recordDetail(r);
  const memo = r.memo ? ` "${r.memo}"` : "";
  return `${r.local_date} ${r.local_time} [${r.baby_name}] ${detail}${memo} (id: ${r.id})`;
}

export function describeSummary(s: DaySummary): string {
  const feed: string[] = [`수유 ${s.feedings}회`];
  if (s.formula_ml) feed.push(`분유 ${s.formula_ml}ml${s.formula_cost ? ` (${won(s.formula_cost)})` : ""}`);
  if (s.pumped_ml) feed.push(`유축 ${s.pumped_ml}ml`);
  if (s.breast_min) feed.push(`직수 ${s.breast_min}분`);
  return `${s.date}: ${feed.join(", ")} / 기저귀 ${s.diapers}회 (소변 ${s.wet}, 대변 ${s.dirty})`;
}

/** 1234 → "1,234원". */
export function won(n: number): string {
  return `${Math.round(n).toLocaleString("ko-KR")}원`;
}

export function ago(iso: string | Date, now = new Date()): string {
  const min = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return m ? `${h}시간 ${m}분 전` : `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}
