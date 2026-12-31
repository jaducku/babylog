import type { ReactNode } from "react";
import { cn } from "@babylog/ui/utils";

/**
 * Small figures that say how a week went at a glance, beside a line of text or as a card's chart.
 * Drawn whole by the server; where the report script runs (client/report.ts) the parts marked
 * data-grow / data-pop / data-draw come in one after another.
 */

const r1 = (v: number) => Math.round(v * 10) / 10;
const WEEKDAY = "일월화수목금토";
const weekday = (date: string) => WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()]!;

const TONE = {
  feeding: { bar: "fill-chart-1", past: "fill-chart-1/35" },
  diaper: { bar: "fill-chart-2", past: "fill-chart-2/35" },
  plain: { bar: "fill-foreground/70", past: "fill-foreground/25" },
} as const;
export type Tone = keyof typeof TONE;

/** A week of counts as bars the size of a word; the last day (today) is the full colour. */
export function MiniBars({ values, tone = "plain" }: { values: number[]; tone?: Tone }) {
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? (64 - 6) / (values.length - 1) : 0;
  return (
    <svg data-glance viewBox="0 0 64 24" aria-hidden="true" className="h-6 w-16 shrink-0">
      {values.map((v, i) => {
        const h = v ? Math.max(4, (v / max) * 22) : 2;
        return <rect key={i} data-grow x={r1(i * step)} y={r1(23 - h)} width="6" height={r1(h)} rx="3" className={!v ? "fill-border" : i === values.length - 1 ? TONE[tone].bar : TONE[tone].past} />;
      })}
    </svg>
  );
}

/** A week of days on which something happened: a dot for a day it did, a speck for a day it did not. */
export function MiniDots({ values }: { values: number[] }) {
  const step = values.length > 1 ? (64 - 8) / (values.length - 1) : 0;
  return (
    <svg data-glance viewBox="0 0 64 24" aria-hidden="true" className="h-6 w-16 shrink-0">
      {values.map((v, i) => (
        <circle key={i} data-pop cx={r1(4 + i * step)} cy="12" r={v ? 3.5 : 1.5} className={v ? (i === values.length - 1 ? "fill-foreground/70" : "fill-foreground/35") : "fill-border"} />
      ))}
    </svg>
  );
}

/** How much of something is done, as a bar the size of a word. */
export function MiniProgress({ done, total, warn = false }: { done: number; total: number; warn?: boolean }) {
  const w = total > 0 ? Math.max(done > 0 ? 6 : 0, Math.min(1, done / total) * 64) : 0;
  return (
    <svg data-glance viewBox="0 0 64 24" aria-hidden="true" className="h-6 w-16 shrink-0">
      <rect x="0" y="9" width="64" height="6" rx="3" className="fill-muted" />
      {w > 0 && <rect data-grow="x" x="0" y="9" width={r1(w)} height="6" rx="3" className={warn ? "fill-destructive" : "fill-foreground/70"} />}
    </svg>
  );
}

export interface WeekDay {
  date: string;
  value: number;
}

/**
 * A week of counts as a chart: a bar a day with its count above and the weekday below. Today is the full colour.
 * The bars are placed by percent, so the chart is as wide as its column.
 */
export function WeekChart({ icon, title, unit, days, todayStr, tone, className }: { icon: ReactNode; title: string; unit: string; days: WeekDay[]; todayStr: string; tone: Tone; className?: string }) {
  const max = Math.max(1, ...days.map((d) => d.value));
  const col = 100 / days.length;
  // The days before today that have records: an unfinished today would pull the average down.
  const full = days.filter((d) => d.date !== todayStr && d.value > 0);
  const average = full.length ? Math.round((full.reduce((a, d) => a + d.value, 0) / full.length) * 10) / 10 : null;
  return (
    <figure data-glance data-week={tone} className={cn("grid min-w-0 grid-cols-1 gap-2", className)}>
      <figcaption className="grid grid-cols-1 gap-1">
        <span className="flex items-center gap-2 text-[13px] font-medium [&_svg]:size-4">
          {icon}
          {title}
        </span>
        <span className="text-muted-foreground text-[13px] break-keep tabular-nums">
          {average != null ? (
            <>
              하루 평균 <b className="text-foreground font-semibold">{average}{unit}</b>
            </>
          ) : (
            "지난 기록 없음"
          )}
        </span>
      </figcaption>
      <svg data-week-bars role="img" aria-label={`${title} 최근 ${days.length}일: ${days.map((d) => `${weekday(d.date)} ${d.value}${unit}`).join(", ")}`} className="h-20 w-full">
        {days.map((d, i) => {
          const h = (d.value / max) * 72;
          const today = d.date === todayStr;
          return (
            <g key={d.date}>
              {d.value > 0 ? (
                <rect data-grow x={`${r1(i * col + col * 0.22)}%`} y={`${r1(100 - h)}%`} width={`${r1(col * 0.56)}%`} height={`${r1(h)}%`} rx="4" className={today ? TONE[tone].bar : TONE[tone].past} />
              ) : (
                <rect x={`${r1(i * col + col * 0.22)}%`} y="100%" width={`${r1(col * 0.56)}%`} height="2" rx="1" transform="translate(0 -2)" className="fill-border" />
              )}
              <text data-rise x={`${r1(i * col + col / 2)}%`} y={`${r1(100 - h)}%`} dy="-4" textAnchor="middle" className={cn("text-[13px] tabular-nums", today ? "fill-foreground font-semibold" : "fill-muted-foreground")}>
                {d.value || ""}
              </text>
            </g>
          );
        })}
      </svg>
      <div aria-hidden="true" className="text-muted-foreground grid grid-flow-col auto-cols-fr text-center text-[13px]">
        {days.map((d) => (
          <span key={d.date} className={cn(d.date === todayStr && "text-foreground font-semibold")}>
            {weekday(d.date)}
          </span>
        ))}
      </div>
    </figure>
  );
}
