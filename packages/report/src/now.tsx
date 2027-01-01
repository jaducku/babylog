import { Droplets, Milk } from "lucide-react";
import type { ReactNode } from "react";
import { ago } from "@babylog/core/format";
import type { DaySummary, RecordRow } from "@babylog/core/records";
import { cn } from "@babylog/ui/utils";
import { ElapsedRing } from "./rhythm.js";

/** Time since a record. On the web the report script keeps it counting; the MCP App draws it again. */
export function Ago({ at }: { at: string | Date }) {
  const iso = new Date(at).toISOString();
  return (
    <time data-ago dateTime={iso}>
      {ago(iso)}
    </time>
  );
}

/**
 * A row of now: how long since the last one, when that was, and what today has come to. Nothing else:
 * what the record held is on the day's line of feedings, and the ring says how near the usual gap is.
 * The two rows are alike in every size (DESIGN.md). `roomy:` is the web app's variant for a wide screen with
 * today's feedings beside this card (apps/web/src/site.css), where the rows give up their margins, and
 * `snug:` its variant for a phone too low for the home; the MCP App has neither.
 * `action`: what records the next one (the web's home): a column at the end of the row, as high as its three lines.
 * A phone is narrow for it, so the margins and the time give up a little there: "2시간 45분 전" stays on one line at 360px. They are the same on both sides, so the button does not seem to lean to the right.
 */
function Brief({ label, tone, icon, rec, usual, today, action, children }: { label: string; tone: "feeding" | "diaper"; icon: ReactNode; rec: RecordRow | null; usual: number | null; today: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div data-since={tone} className={cn("roomy:py-1 snug:py-2 flex min-w-0 items-center gap-3 p-4", action && "snug:py-1 gap-2 px-2 py-2 min-[390px]:px-4")}>
      <ElapsedRing at={rec?.at ?? null} usual={usual} tone={tone}>
        {icon}
      </ElapsedRing>
      <div data-rise className="roomy:gap-0 snug:gap-0 grid min-w-0 flex-1 grid-cols-1 gap-1 break-keep">
        <div className="text-muted-foreground text-[13px] font-medium tabular-nums">
          {label}
          {/* The time of day says when only for today: of an earlier day, the figure below does. */}
          {rec?.local_date === today && ` · ${rec.local_time}`}
        </div>
        <div data-elapsed className={cn("text-3xl font-semibold tracking-tight tabular-nums", action && "text-[28px] leading-9 sm:text-3xl")}>{rec ? <Ago at={rec.at} /> : "기록 없음"}</div>
        <div data-today className="text-muted-foreground text-[15px] tabular-nums [&_b]:text-foreground [&_b]:font-semibold">{children}</div>
      </div>
      {action}
    </div>
  );
}

/** What the day's feedings came to, in one line: what was drunk (formula and pumped milk together) and the time at the breast. */
function fedToday(s: DaySummary): ReactNode {
  const drunk = s.formula_ml + s.pumped_ml;
  if (!drunk && !s.breast_min) return "오늘 수유 없음";
  return (
    <>
      오늘 {drunk > 0 && <b>{drunk}ml</b>}
      {drunk > 0 && s.breast_min > 0 && " · "}
      {s.breast_min > 0 && (
        <>
          직수 <b>{s.breast_min}분</b>
        </>
      )}
    </>
  );
}

/**
 * Now: since the last feeding and the last diaper, each with what today has come to. Two rows of the same
 * size and nothing more, on the web's home and in the MCP App's card alike.
 */
export function NowPanel({
  last,
  usual,
  today,
  actions,
  className,
}: {
  last: { feeding: RecordRow | null; diaper: RecordRow | null };
  /** Minutes usually between two of them (usualGap). */
  usual: { feeding: number | null; diaper: number | null };
  today: DaySummary;
  /** What records the next feeding and the next diaper in one tap. The web's home has it. */
  actions?: { feeding: ReactNode; diaper: ReactNode };
  /** Where the panel is part of a card, the card's frame is enough. */
  className?: string;
}) {
  return (
    <section aria-label="지금" className={cn("bg-card text-card-foreground @container grid grid-cols-1 overflow-hidden rounded-xl border shadow-sm", className)}>
      {/* By the panel's own width: the MCP App stays narrow in a wide window. */}
      <div className="grid auto-rows-fr grid-cols-1 divide-y @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0">
        <Brief label="마지막 수유" tone="feeding" icon={<Milk />} rec={last.feeding} usual={usual.feeding} today={today.date} action={actions?.feeding}>
          {fedToday(today)}
        </Brief>
        <Brief label="마지막 기저귀" tone="diaper" icon={<Droplets />} rec={last.diaper} usual={usual.diaper} today={today.date} action={actions?.diaper}>
          오늘 소변 <b>{today.wet}회</b> · 대변 <b>{today.dirty}회</b>
        </Brief>
      </div>
    </section>
  );
}
