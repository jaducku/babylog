import { Fragment, type ReactNode } from "react";
import { cn } from "@babylog/ui/utils";
import { SIDE, recordDetail, span } from "@babylog/core/format";
import type { RecordRow } from "@babylog/core/records";
import { Ago } from "./now.js";

/**
 * A day's feedings as a chart read from the top down: a line for the day, on it a bar for each feeding, as
 * long as how much there was, with the time before it and the amount after it; between two feedings, how
 * long the baby went without one. The space between two bars grows with that time, in steps.
 *
 * The bars are SVG (the site's CSP allows no inline styles): a filled one from a bottle, a hollow one from
 * the breast, as on the 24-hour track of the MCP App's day card (rhythm.tsx).
 */

/** Short names beside the time: what the amount after the bar is of. */
const KIND: Record<string, string> = { formula: "분유", pumped: "유축", breast: "직수" };

/** The columns of every line: time · kind · the bar · the amount. All of a fixed width but the bar, so the bars share a scale. */
const COLUMNS = "grid grid-cols-[2.75rem_2rem_1fr_5.5rem] items-center gap-x-2";

/** The height of the stretch between two feedings, by the hours between them. */
function stretch(min: number): string {
  if (min < 120) return "h-6";
  if (min < 180) return "h-8";
  if (min < 240) return "h-10";
  return "h-12";
}

const share = (v: number) => `${Math.round(v * 100) / 100}%`;

function Bar({ r, mostMl, mostMin }: { r: RecordRow; mostMl: number; mostMin: number }) {
  const breast = r.feed_kind === "breast";
  const amount = breast ? r.duration_min : r.amount_ml;
  // A feeding with no amount is a mark on the line.
  const width = amount != null ? Math.max(6, Math.min(1, amount / (breast ? mostMin : mostMl)) * 100) : 6;
  return (
    <svg aria-hidden="true" className="block h-6 w-full">
      {breast ? (
        <rect x="1" y="37.5%" height="25%" width={share(width)} rx="8" strokeWidth="2" className="fill-card stroke-chart-1" />
      ) : (
        <rect x="0" y="33.3%" height="33.3%" width={share(width)} rx="8" className="fill-chart-1" />
      )}
    </svg>
  );
}

/** A stretch of the line between two bars, with what is said of it. */
function Stretch({ kind, className, children }: { kind?: "gap" | "since"; className: string; children?: ReactNode }) {
  return (
    <li data-gap={kind === "gap" ? "" : undefined} data-since={kind === "since" ? "" : undefined} className={COLUMNS}>
      <span className="col-span-2" />
      <span className={cn("text-muted-foreground col-span-2 flex items-center border-l pl-2 text-[13px] tabular-nums", className)}>{children}</span>
    </li>
  );
}

export function FeedLine({
  records,
  gaps,
  isToday,
  className,
}: {
  /** The day's records, earliest first: its feedings are drawn. */
  records: RecordRow[];
  /** Minutes since the feeding before, by the id of a feeding (feedingGaps): the first of the day counts from the day before. */
  gaps: Map<string, number>;
  /** Today's line goes on to now: how long ago the last feeding was. */
  isToday: boolean;
  className?: string;
}) {
  const fed = records.filter((r) => r.type === "feeding");
  if (fed.length === 0) return null;
  // Bars of one day are measured against the same amount: a full bottle, or the day's largest.
  const mostMl = Math.max(200, ...fed.map((r) => r.amount_ml ?? 0));
  const mostMin = Math.max(30, ...fed.map((r) => (r.feed_kind === "breast" ? (r.duration_min ?? 0) : 0)));
  const last = fed[fed.length - 1]!;
  return (
    <ol data-feed-line aria-label="수유 타임라인" className={cn("grid grid-cols-1", className)}>
      {fed.map((r, i) => {
        const gap = gaps.get(r.id);
        const breast = r.feed_kind === "breast";
        const figure = breast ? (r.duration_min != null ? `${r.duration_min}분` : null) : r.amount_ml != null ? `${r.amount_ml}ml` : null;
        return (
          <Fragment key={r.id}>
            {gap != null ? (
              <Stretch kind="gap" className={stretch(gap)}>
                {i === 0 && "전날부터 "}
                {span(gap)}
              </Stretch>
            ) : (
              i > 0 && <Stretch className="h-2" />
            )}
            <li data-fed title={`${r.local_time} ${recordDetail(r)}`} className={COLUMNS}>
              <time className="text-[15px] font-semibold tabular-nums">{r.local_time}</time>
              <span className="text-muted-foreground text-[13px]">{KIND[r.feed_kind ?? ""] ?? "수유"}</span>
              <span className="border-l">
                <Bar r={r} mostMl={mostMl} mostMin={mostMin} />
              </span>
              <span className="text-right text-base font-semibold tabular-nums">
                {breast && r.side && <span className="text-muted-foreground mr-1 text-[13px] font-normal">{SIDE[r.side]}</span>}
                {figure}
              </span>
            </li>
          </Fragment>
        );
      })}
      {isToday && (
        <Stretch kind="since" className="h-8">
          마지막 수유&nbsp;
          <Ago at={last.at} />
        </Stretch>
      )}
    </ol>
  );
}
