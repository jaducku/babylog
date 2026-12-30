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
 * figure of the screen (DESIGN.md); the diaper beside it keeps the size of text.
 */
function Since({ label, tone, icon, rec, usual, main = false, even = false }: { label: string; tone: "feeding" | "diaper"; icon: ReactNode; rec: RecordRow | null; usual: number | null; main?: boolean; /** The same row as the main one: only the figure stays smaller. */ even?: boolean }) {
  const tall = main || even;
  return (
    <div className={cn("flex min-w-0 items-center gap-3 px-4", tall ? "py-4" : "py-3")}>
      <ElapsedRing at={rec?.at ?? null} usual={usual} tone={tone} size={tall ? "lg" : "sm"}>
        {icon}
      </ElapsedRing>
      <div data-rise className="grid min-w-0 flex-1 grid-cols-1 gap-1 break-keep">
        <div className={cn(!tall && "flex flex-wrap items-baseline gap-x-2")}>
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

function feedAmounts(s: DaySummary): string {
  const p: string[] = [];
  if (s.formula_ml) p.push(`분유 ${s.formula_ml}ml${s.formula_cost ? ` (${won(s.formula_cost)})` : ""}`);
  if (s.pumped_ml) p.push(`유축 ${s.pumped_ml}ml`);
  if (s.breast_min) p.push(`직수 ${s.breast_min}분`);
  return p.join(" · ");
}

const CELL = "flex flex-wrap content-start items-baseline gap-x-2 px-4 py-3 break-keep";

/** The top of the report: since the last feeding and diaper, and today's totals (where `today` is given). */
export function NowPanel({
  last,
  usual,
  today,
  even = false,
  className,
}: {
  last: { feeding: RecordRow | null; diaper: RecordRow | null };
  /** Minutes usually between two of them (usualGap). */
  usual: { feeding: number | null; diaper: number | null };
  today?: DaySummary;
  /** The two rows take the same room (the web's home). The feeding keeps the one large figure. */
  even?: boolean;
  /** Where the panel is part of a card, the card's frame is enough. */
  className?: string;
}) {
  return (
    <section aria-label="지금" className={cn("bg-card text-card-foreground @container grid grid-cols-1 overflow-hidden rounded-xl border shadow-sm", className)}>
      {/* By the panel's own width: the MCP App stays narrow in a wide window. */}
      <div className={cn("grid grid-cols-1 divide-y @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0", even && "auto-rows-fr")}>
        <Since main label="마지막 수유" tone="feeding" icon={<Milk />} rec={last.feeding} usual={usual.feeding} />
        <Since even={even} label="마지막 기저귀" tone="diaper" icon={<Droplets />} rec={last.diaper} usual={usual.diaper} />
      </div>
      {today && (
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
      )}
    </section>
  );
}
