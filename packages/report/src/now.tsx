import { Droplets, Milk } from "lucide-react";
import type { ReactNode } from "react";
import { ago, recordDetail, won } from "@babylog/core/format";
import type { DaySummary, RecordRow } from "@babylog/core/records";
import { cn } from "@babylog/ui/utils";
import { ElapsedRing, gapText } from "./rhythm.js";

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
 * The time since a record, with a ring filling toward the usual gap. The last feeding is the one large
 * figure of the card (DESIGN.md); the diaper beside it keeps the size of text.
 */
function Since({ label, tone, icon, rec, usual, main = false }: { label: string; tone: "feeding" | "diaper"; icon: ReactNode; rec: RecordRow | null; usual: number | null; main?: boolean }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-3 px-4", main ? "py-4" : "py-3")}>
      <ElapsedRing at={rec?.at ?? null} usual={usual} tone={tone} size={main ? "lg" : "sm"}>
        {icon}
      </ElapsedRing>
      <div data-rise className="grid min-w-0 flex-1 grid-cols-1 gap-1 break-keep">
        <div className={cn(!main && "flex flex-wrap items-baseline gap-x-2")}>
          <div className="text-muted-foreground text-[13px] font-medium">{label}</div>
          <div className={cn("font-semibold tabular-nums", main ? "text-3xl tracking-tight" : "text-base")}>{rec ? <Ago at={rec.at} /> : "기록 없음"}</div>
        </div>
        {(rec || usual) && (
          <div className="text-muted-foreground text-[13px] leading-snug">
            {rec && `${rec.local_time} ${recordDetail(rec)}`}
            {usual && <span className="block">보통 {gapText(usual)} 간격</span>}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A row of the home: how long since the last one, when that was, and what today has come to. Nothing else:
 * what the record held and the usual gap are on the tabs, and the ring says how near the usual gap is.
 * The two rows are alike in every size (DESIGN.md). Only the web's home has them: `roomy:` is the web app's
 * variant for a wide screen with height to spare (apps/web/src/site.css), where the ring grows into the row.
 */
function Brief({ label, tone, icon, rec, usual, today, children }: { label: string; tone: "feeding" | "diaper"; icon: ReactNode; rec: RecordRow | null; usual: number | null; today: string; children: ReactNode }) {
  return (
    <div data-since={tone} className="roomy:gap-6 roomy:p-6 roomy:[&_[data-ring-icon]_svg]:size-10 flex min-w-0 items-center gap-3 p-4">
      <ElapsedRing at={rec?.at ?? null} usual={usual} tone={tone} className="roomy:size-28">
        {icon}
      </ElapsedRing>
      <div data-rise className="grid min-w-0 flex-1 grid-cols-1 gap-1 break-keep">
        <div className="text-muted-foreground text-[13px] font-medium tabular-nums">
          {label}
          {/* The time of day says when only for today: of an earlier day, the figure below does. */}
          {rec?.local_date === today && ` · ${rec.local_time}`}
        </div>
        <div data-elapsed className="text-3xl font-semibold tracking-tight tabular-nums">{rec ? <Ago at={rec.at} /> : "기록 없음"}</div>
        <div data-today className="text-muted-foreground text-[15px] tabular-nums [&_b]:text-foreground [&_b]:font-semibold">{children}</div>
      </div>
    </div>
  );
}

function feedAmounts(s: DaySummary): string {
  const p: string[] = [];
  if (s.formula_ml) p.push(`분유 ${s.formula_ml}ml${s.formula_cost ? ` (${won(s.formula_cost)})` : ""}`);
  if (s.pumped_ml) p.push(`유축 ${s.pumped_ml}ml`);
  if (s.breast_min) p.push(`직수 ${s.breast_min}분`);
  return p.join(" · ");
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

const CELL = "flex flex-wrap content-start items-baseline gap-x-2 px-4 py-3 break-keep";

/**
 * The top of the report: since the last feeding and diaper, and what today has come to. The MCP App's card
 * has today's totals under the two rows; the web's home (`brief`) has them in the rows, which are alike.
 */
export function NowPanel({
  last,
  usual,
  today,
  brief = false,
  className,
}: {
  last: { feeding: RecordRow | null; diaper: RecordRow | null };
  /** Minutes usually between two of them (usualGap). */
  usual: { feeding: number | null; diaper: number | null };
  today: DaySummary;
  /** The web's home: two rows of the same size, each with its own total of today and nothing more. */
  brief?: boolean;
  /** Where the panel is part of a card, the card's frame is enough. */
  className?: string;
}) {
  return (
    <section aria-label="지금" className={cn("bg-card text-card-foreground @container grid grid-cols-1 overflow-hidden rounded-xl border shadow-sm", className)}>
      {/* By the panel's own width: the MCP App stays narrow in a wide window. */}
      {brief ? (
        <div className="grid auto-rows-fr grid-cols-1 divide-y @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0">
          <Brief label="마지막 수유" tone="feeding" icon={<Milk />} rec={last.feeding} usual={usual.feeding} today={today.date}>
            {fedToday(today)}
          </Brief>
          <Brief label="마지막 기저귀" tone="diaper" icon={<Droplets />} rec={last.diaper} usual={usual.diaper} today={today.date}>
            오늘 소변 <b>{today.wet}회</b> · 대변 <b>{today.dirty}회</b>
          </Brief>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 divide-y @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0">
            <Since main label="마지막 수유" tone="feeding" icon={<Milk />} rec={last.feeding} usual={usual.feeding} />
            <Since label="마지막 기저귀" tone="diaper" icon={<Droplets />} rec={last.diaper} usual={usual.diaper} />
          </div>
          <dl data-rise className="bg-muted/40 grid grid-cols-2 divide-x border-t text-[15px]">
            <div className={CELL}>
              <dt className="text-muted-foreground">오늘 수유</dt>
              <dd className="font-semibold tabular-nums">{today.feedings}회</dd>
              {feedAmounts(today) && <dd className="text-muted-foreground w-full text-[13px] tabular-nums">{feedAmounts(today)}</dd>}
            </div>
            <div className={CELL}>
              <dt className="text-muted-foreground">오늘 기저귀</dt>
              <dd className="font-semibold tabular-nums">{today.diapers}회</dd>
              <dd className="text-muted-foreground w-full text-[13px] tabular-nums">
                소변 {today.wet}, 대변 {today.dirty}
              </dd>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}
