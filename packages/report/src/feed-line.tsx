import { cn } from "@babylog/ui/utils";
import { SIDE, recordDetail, span } from "@babylog/core/format";
import type { RecordRow } from "@babylog/core/records";

/**
 * A day's feedings as moments on a line: the line is the day from midnight to midnight, read from the top
 * down, and each feeding is a dot at its own time. The distance between two dots is the time the baby went
 * without a feeding; beside the dot stand the time, what it was and how much, and at the far end that time
 * in words.
 *
 * All of it is one SVG (the site's CSP allows no inline styles, so nothing else can stand at a share of a
 * height): places down the line are in %, places across it in em of the line's own text, so it grows with
 * the page (DESIGN.md: 넓은 화면의 웹 앱). A filled dot is from a bottle, a hollow one from the breast.
 * A day without a feeding keeps its line, with the hours and nothing on it, and says that none was recorded.
 *
 * The web draws it on the server and keeps "now" moving with its page script (data-now-mark); the MCP App
 * draws it again as time passes.
 */

/** Short names beside the time: what the amount is of. */
const KIND: Record<string, string> = { formula: "분유", pumped: "유축", breast: "직수" };

/** What the line of a day without a feeding says. */
const NONE = "수유 기록 없음";

/** The hours written beside the line. */
const HOURS = [0, 6, 12, 18, 24];

/** Across the line, in em: the hours end, their ticks begin, the line itself, where a leader ends and the words begin. */
const X = { hour: "1.9em", tick: "2.2em", line: "2.6em", lead: "3.2em", text: "3.4em" };

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const share = (v: number) => `${Math.round(v * 100) / 100}%`;

/**
 * How much of the line a row of words is given, and how tall the line is for that: sixteen rows fit the
 * line at its usual height, a day of more feedings gets a longer one.
 */
function room(rows: number): { step: number; height: string } {
  if (rows <= 16) return { step: 100 / 16, height: "h-96" };
  if (rows <= 24) return { step: 100 / 24, height: "h-[36rem]" };
  return { step: 100 / Math.max(32, rows), height: "h-[48rem]" };
}

/** Where the words stand: each at its dot, or just clear of the row above; from the bottom up where the day ends crowded. */
function spread(at: number[], step: number): number[] {
  const y = [...at];
  for (let i = 1; i < y.length; i++) y[i] = Math.max(y[i]!, y[i - 1]! + step);
  const last = y.length - 1;
  if (last >= 0 && y[last]! > 100) {
    y[last] = 100;
    for (let i = last - 1; i >= 0; i--) y[i] = Math.min(y[i]!, y[i + 1]! - step);
  }
  return y;
}

export function FeedLine({
  records,
  gaps,
  isToday,
  nowMin: clock,
  fill = false,
  className,
}: {
  /** The day's records, earliest first: its feedings are drawn. */
  records: RecordRow[];
  /** Minutes since the feeding before, by the id of a feeding (feedingGaps): the first of the day counts from the day before. */
  gaps: Map<string, number>;
  /** Today's line is drawn up to now, and says how long it has been since the last feeding. */
  isToday: boolean;
  /** Minutes into the family's day right now: where "now" stands on a today without a feeding yet (after one, the clock since it says so). */
  nowMin?: number;
  /** Takes the height its place has (a column of a flex box) rather than its own. */
  fill?: boolean;
  className?: string;
}) {
  const fed = records.filter((r) => r.type === "feeding");
  const last = fed.at(-1);
  const at = fed.map((r) => (minutes(r.local_time) / 1440) * 100);
  // Now, in the minutes of the family's day: as long after the last feeding as the clock says.
  const nowMin = !isToday ? null : last ? Math.min(1440, minutes(last.local_time) + Math.max(0, (Date.now() - new Date(last.at).getTime()) / 60_000)) : (clock ?? null);
  const { step, height } = room(fed.length + (isToday ? 1 : 0));
  const rows = spread(nowMin != null ? [...at, (nowMin / 1440) * 100] : at, step);
  const nowAt = nowMin != null ? (nowMin / 1440) * 100 : 100;
  const nowRow = rows[fed.length] ?? 100;
  const soFar = nowMin != null && last ? Math.round(nowMin - minutes(last.local_time)) : 0;
  return (
    <div className={cn("@container py-3", fill && "flex min-h-72 flex-1 flex-col", className)}>
      <svg data-feed-line data-empty={fed.length === 0 ? "" : undefined} role="group" aria-label="수유 타임라인" className={cn("block w-full overflow-visible text-[15px]", fill && height === "h-96" ? "min-h-0 flex-1" : height)}>
        {/* The day so far, and what is left of it. */}
        <line data-line="past" x1={X.line} x2={X.line} y1="0%" y2={share(nowAt)} strokeWidth="2" className="stroke-muted-foreground/40" />
        {nowMin != null && <line data-line="ahead" x1={X.line} x2={X.line} y1={share(nowAt)} y2="100%" strokeWidth="2" strokeDasharray="2 6" className="stroke-muted-foreground/40" />}
        {HOURS.map((h) => (
          <g key={h}>
            <line x1={X.tick} x2={X.line} y1={share((h / 24) * 100)} y2={share((h / 24) * 100)} strokeWidth="1" className="stroke-muted-foreground/40" />
            <text x={X.hour} y={share((h / 24) * 100)} dy="0.35em" textAnchor="end" className="fill-muted-foreground tabular-nums">
              <tspan className="text-[13px]">{h}시</tspan>
            </text>
          </g>
        ))}
        {fed.map((r, i) => {
          const gap = gaps.get(r.id);
          const breast = r.feed_kind === "breast";
          const figure = breast ? (r.duration_min != null ? `${r.duration_min}분` : null) : r.amount_ml != null ? `${r.amount_ml}ml` : null;
          const [dot, row] = [share(at[i]!), share(rows[i]!)];
          return (
            <g key={r.id} data-fed>
              <title>{`${r.local_time} ${recordDetail(r)}`}</title>
              {row !== dot && <line x1={X.line} y1={dot} x2={X.lead} y2={row} strokeWidth="1" className="stroke-muted-foreground/40" />}
              <circle cx={X.line} cy={dot} r="0.4em" strokeWidth="2" className={cn("stroke-chart-1", breast ? "fill-card" : "fill-chart-1")} />
              <text x={X.text} y={row} dy="0.35em" className="fill-foreground font-semibold tabular-nums">
                <tspan data-time>{r.local_time}</tspan>
                {/* Where the line is narrow a breast with its side goes unnamed: the hollow dot and the minutes say it. */}
                <tspan dx="0.5em" className={cn("fill-muted-foreground text-[13px] font-normal", breast && r.side && "@max-xs:hidden")}>
                  {KIND[r.feed_kind ?? ""] ?? "수유"}
                </tspan>
                {(figure || (breast && r.side)) && (
                  <tspan data-amount dx="0.4em">
                    {[breast && r.side ? SIDE[r.side] : null, figure].filter(Boolean).join(" ")}
                  </tspan>
                )}
              </text>
              {gap != null && (
                <text data-gap x="100%" y={row} dy="0.35em" textAnchor="end" className="fill-muted-foreground tabular-nums">
                  <tspan className="text-[13px]">
                    {/* Narrower still, the time alone: it stands where the gap always stands. */}
                    <tspan className="@max-2xs:hidden">텀 </tspan>
                    {span(gap)}
                  </tspan>
                </text>
              )}
            </g>
          );
        })}
        {/* A day without a feeding: the line of the day stands as on any other, and says so. On today the words go with "now". */}
        {!last && nowMin == null && (
          <text data-none x={X.text} y="50%" dy="0.35em" className="fill-muted-foreground">
            <tspan className="text-[13px]">{NONE}</tspan>
          </text>
        )}
        {nowMin != null && (
          // The page script carries this on as the clock does (report.ts: tick).
          <g data-now-mark data-now={Math.round(nowMin * 100) / 100} data-least={share(last ? rows[fed.length - 1]! + step : 0)}>
            <line data-now-lead x1={X.line} y1={share(nowAt)} x2={X.lead} y2={share(nowRow)} strokeWidth="1" className="stroke-muted-foreground/40" />
            <circle data-now-dot cx={X.line} cy={share(nowAt)} r="0.25em" strokeWidth="2" className="fill-card stroke-foreground" />
            <text data-now-row x={X.text} y={share(nowRow)} dy="0.35em" className="fill-muted-foreground">
              <tspan className="text-[13px] font-medium">지금</tspan>
            </text>
            <text data-now-row x="100%" y={share(nowRow)} dy="0.35em" textAnchor="end" className="fill-muted-foreground tabular-nums">
              {last ? (
                <tspan data-so-far={new Date(last.at).toISOString()} className="text-[13px]">
                  {soFar < 1 ? "방금" : `${span(soFar)}째`}
                </tspan>
              ) : (
                <tspan data-none className="text-[13px]">
                  {NONE}
                </tspan>
              )}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
