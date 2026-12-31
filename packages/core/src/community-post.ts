/**
 * The community as data: a post, what was shared with it, and its comments. No database here, so the
 * pieces that draw them (the web app, the MCP App) can use it in the browser too. community.ts reads and writes.
 */
import { ago, FEED } from "./format.js";
import { emptySummary, summarize, type DaySummary, type RecordRow } from "./records.js";

/** The longest a post, a comment and a nickname may be (the same as the checks in db.ts). */
export const POST_MAX = 2000;
export const COMMENT_MAX = 1000;
export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 12;

/** How many posts a page of the list holds. */
export const POSTS_PER_PAGE = 20;

export const REPORT_REASONS = ["spam", "abuse", "privacy", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REASON_NAME: Record<ReportReason, string> = { spam: "광고·도배", abuse: "욕설·비방", privacy: "개인정보 노출", other: "기타" };

/** A feeding of a shared day: when it was, what it was and how much. Nothing that names the baby or the family. */
export interface SharedFeeding {
  /** "HH:MM" in the family's time zone. */
  time: string;
  kind: "breast" | "formula" | "pumped" | null;
  side: "left" | "right" | "both" | null;
  ml: number | null;
  min: number | null;
}

/**
 * What a post shows of the writer's own records: a day's feedings and diapers, or one diary entry. Copied when
 * the post was written (correcting the record later does not change the post), with the baby's age on that
 * day in place of the name and the birthday.
 */
export type Shared =
  | { kind: "day"; age: string | null; feedings: SharedFeeding[]; wet: number; dirty: number; diapers: number }
  | { kind: "diary"; age: string | null; body: string };

export interface Post {
  id: string;
  nickname: string;
  /** Written by the one reading it: it can be deleted, and not reported. */
  mine: boolean;
  body: string;
  shared: Shared | null;
  /** ISO 8601, UTC. */
  created_at: string;
  /** Hidden by an operator after reports: only its writer still reads it. */
  hidden: boolean;
  likes: number;
  liked: boolean;
  comments: number;
}

export interface Comment {
  id: string;
  post_id: string;
  /** The top-level comment a reply hangs under; null for a top-level comment. */
  parent_id: string | null;
  nickname: string;
  mine: boolean;
  body: string;
  created_at: string;
  hidden: boolean;
  likes: number;
  liked: boolean;
  /** The nickname a reply answers, when it answers another reply of its thread. */
  mention: string | null;
}

/** A top-level comment with the replies under it, the earliest first. */
export interface CommentThread extends Comment {
  replies: Comment[];
}

/** The feedings of a shared day as records, for the pieces that draw a day (FeedLine, summarize). */
export function sharedRecords(shared: Extract<Shared, { kind: "day" }>): RecordRow[] {
  return shared.feedings.map((f, i) => ({
    id: `shared-${i}`,
    baby_id: "",
    baby_name: "",
    type: "feeding",
    at: `1970-01-01T${f.time}:00Z`,
    local_time: f.time,
    local_date: "1970-01-01",
    feed_kind: f.kind,
    side: f.side,
    amount_ml: f.ml,
    duration_min: f.min,
    diaper_kind: null,
    stool_color: null,
    stool_texture: null,
    memo: null,
    formula_product_id: null,
    formula_name: null,
    formula_cost_won: null,
    weight_g: null,
    temp_c: null,
    height_mm: null,
    head_mm: null,
    supplement_id: null,
    supplement_kind: null,
    supplement_name: null,
    supplement_unit: null,
    dose: null,
    created_by_name: null,
  }));
}

/** The totals of a shared day. */
export function sharedSummary(shared: Extract<Shared, { kind: "day" }>): DaySummary {
  const sum = summarize(sharedRecords(shared))[0] ?? emptySummary("1970-01-01");
  return { ...sum, wet: shared.wet, dirty: shared.dirty, diapers: shared.diapers };
}

/** A shared day's totals in a line: "수유 8회 · 분유 720ml · 기저귀 6회". */
export function sharedFigures(shared: Extract<Shared, { kind: "day" }>): string[] {
  const s = sharedSummary(shared);
  return [
    `수유 ${s.feedings}회`,
    s.formula_ml ? `분유 ${s.formula_ml}ml` : null,
    s.pumped_ml ? `유축 ${s.pumped_ml}ml` : null,
    s.breast_min ? `직수 ${s.breast_min}분` : null,
    `기저귀 ${s.diapers}회`,
  ].filter((x): x is string => x != null);
}

/** What stands over the shared part of a post: "생후 49일째 · 1개월 18일의 하루", "아기의 하루". */
export function sharedTitle(shared: Shared): string {
  const what = shared.kind === "day" ? "하루" : "일기";
  return shared.age ? `${shared.age}의 ${what}` : `아기의 ${what}`;
}

/** What was shared, in words (for a tool's answer). */
export function describeShared(shared: Shared): string {
  if (shared.kind === "diary") return `[${sharedTitle(shared)}] ${shared.body}`;
  const feedings = shared.feedings.map((f) => `${f.time} ${f.kind ? FEED[f.kind] : "수유"}${f.ml ? ` ${f.ml}ml` : ""}${f.min ? ` ${f.min}분` : ""}`);
  return `[${sharedTitle(shared)}] ${sharedFigures(shared).join(" · ")}${feedings.length ? `\n  ${feedings.join(", ")}` : ""}`;
}

/** What a tool hands over for the community card: the reader's nickname (none yet: nothing can be written) and a page of posts. */
export interface CommunityView {
  nickname: string | null;
  posts: Post[];
  more: boolean;
}

/** A post with its comments, as its own page shows it. */
export interface PostView {
  nickname: string | null;
  post: Post;
  threads: CommentThread[];
}

/** A post in words (for a tool's answer): its id, who and when, how it was received, and what it says. */
export function describePost(p: Post, now = new Date()): string {
  const head = `[글 ${p.id}] ${p.nickname}${p.mine ? "(나)" : ""} · ${ago(p.created_at, now)} · 공감 ${p.likes} · 댓글 ${p.comments}${p.hidden ? " · 운영자가 가림" : ""}`;
  return [head, p.body, ...(p.shared ? [describeShared(p.shared)] : [])].join("\n");
}

/** A comment in words; a reply is set in under its thread. */
export function describeComment(c: Comment, now = new Date()): string {
  return `${c.parent_id ? "  ↳ " : "- "}[댓글 ${c.id}] ${c.nickname}${c.mine ? "(나)" : ""} · ${ago(c.created_at, now)}${c.likes ? ` · 공감 ${c.likes}` : ""}: ${c.mention ? `@${c.mention} ` : ""}${c.body}`;
}
