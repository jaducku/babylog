import { Droplets, Milk } from "lucide-react";
import type { ReactNode } from "react";
import { ago, recordDetail, won } from "@babylog/core/format";
import type { DaySummary, RecordRow } from "@babylog/core/records";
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

/** Half of the panel: a ring filling toward the usual gap, the time since the last record, and what it was. */
function Since({ label, tone, icon, rec, usual }: { label: string; tone: "feeding" | "diaper"; icon: ReactNode; rec: RecordRow | null; usual: number | null }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-3 px-3 py-5 text-center sm:flex-row sm:gap-5 sm:p-6 sm:text-left">
      <ElapsedRing at={rec?.at ?? null} usual={usual} tone={tone}>
        {icon}
      </ElapsedRing>
      <div data-rise className="grid min-w-0 grid-cols-1 justify-items-center gap-1 sm:justify-items-start sm:gap-0.5">
        <div className="text-muted-foreground text-xs font-medium sm:text-sm">{label}</div>
        <div className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{rec ? <Ago at={rec.at} /> : "기록 없음"}</div>
        {rec && (
          <div className="text-muted-foreground text-xs leading-snug break-keep text-balance sm:text-sm">
            {rec.local_time} {recordDetail(rec)}
          </div>
        )}
        {usual && (
          <div className="bg-muted text-muted-foreground mt-1 rounded-full px-2.5 py-0.5 text-[11px] sm:mt-0 sm:bg-transparent sm:p-0 sm:text-xs">
            보통 {gapText(usual)} 간격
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

const CELL = "flex flex-wrap items-baseline justify-center gap-x-2 px-3 py-3 text-center sm:justify-start sm:px-6 sm:text-left";

/** The top of the report: since the last feeding and diaper, and today's totals. */
export function NowPanel({
  last,
  usual,
  today,
}: {
  last: { feeding: RecordRow | null; diaper: RecordRow | null };
  /** Minutes usually between two of them (usualGap). */
  usual: { feeding: number | null; diaper: number | null };
  today: DaySummary;
}) {
  return (
    <section aria-label="지금" className="bg-card text-card-foreground grid grid-cols-1 overflow-hidden rounded-xl border shadow-sm">
      <div className="grid grid-cols-2 divide-x">
        <Since label="마지막 수유" tone="feeding" icon={<Milk />} rec={last.feeding} usual={usual.feeding} />
        <Since label="마지막 기저귀" tone="diaper" icon={<Droplets />} rec={last.diaper} usual={usual.diaper} />
      </div>
      <dl data-rise className="bg-muted/40 grid grid-cols-2 divide-x border-t text-sm">
        <div className={CELL}>
          <dt className="text-muted-foreground">오늘 수유</dt>
          <dd className="font-semibold tabular-nums">{today.feedings}회</dd>
          {feedAmounts(today) && <dd className="text-muted-foreground w-full text-xs tabular-nums">{feedAmounts(today)}</dd>}
        </div>
        <div className={CELL}>
          <dt className="text-muted-foreground">오늘 기저귀</dt>
          <dd className="font-semibold tabular-nums">{today.diapers}회</dd>
          <dd className="text-muted-foreground w-full text-xs tabular-nums">
            소변 {today.wet}, 대변 {today.dirty}
          </dd>
        </div>
      </dl>
    </section>
  );
}
