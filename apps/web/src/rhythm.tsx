import { Droplets, Milk } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@babylog/ui/utils";
import { recordDetail } from "@babylog/core/format";
import type { DaySummary, RecordRow } from "@babylog/core/repo";

/**
 * The report's pictures of a day: a 24-hour track with a mark per record
 * (feedings on the upper lane, sized by amount; diapers on the lower lane,
 * filled when there was stool), and the elapsed-time rings.
 *
 * Positions are SVG attributes in percent: the site's CSP allows no inline
 * styles, and percent keeps the marks round at any width. Elements carrying
 * data-pop / data-ring / data-now are animated and kept live by client/report.ts.
 */

const minutesOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const pct = (min: number) => `${Math.round((min / 1440) * 10000) / 100}%`;

/** Hours shaded as night on every track. */
const NIGHT: [number, number][] = [
  [0, 6],
  [20, 24],
];

export function DayTrack({
  records,
  size = "md",
  nowMin,
  className,
}: {
  records: RecordRow[];
  size?: "sm" | "md" | "lg";
  /** Minutes into the day right now, for today's track. */
  nowMin?: number;
  className?: string;
}) {
  const k = size === "lg" ? 1.5 : size === "sm" ? 0.7 : 1;
  const lanes = size === "sm" ? (["50%", "50%"] as const) : (["34%", "70%"] as const);
  // Earliest first, so later marks draw over earlier ones and pop in left to right.
  const sorted = [...records].sort((a, b) => a.local_time.localeCompare(b.local_time));
  return (
    <svg
      aria-hidden="true"
      className={cn("bg-muted/40 block w-full rounded-md", size === "lg" ? "h-14" : size === "sm" ? "h-3.5" : "h-8", className)}
    >
      {NIGHT.map(([a, b]) => (
        <rect key={a} x={pct(a * 60)} width={pct((b - a) * 60)} height="100%" className="fill-foreground/[0.06]" />
      ))}
      {[6, 12, 18].map((h) => (
        <line key={h} x1={pct(h * 60)} x2={pct(h * 60)} y1="0" y2="100%" className="stroke-border" strokeDasharray="2 3" />
      ))}
      {sorted.map((r) => {
        const x = pct(minutesOf(r.local_time));
        const title = <title>{`${r.local_time} ${recordDetail(r)}`}</title>;
        if (r.type === "feeding") {
          const amount = r.amount_ml != null ? Math.min(1, r.amount_ml / 200) : 0.5;
          return (
            <circle key={r.id} data-pop data-x={minutesOf(r.local_time)} cx={x} cy={lanes[0]} r={(2.5 + amount * 3) * k} className="fill-chart-1">
              {title}
            </circle>
          );
        }
        const stool = r.diaper_kind !== "wet";
        return (
          <circle
            key={r.id}
            data-pop
            data-x={minutesOf(r.local_time)}
            cx={x}
            cy={lanes[1]}
            r={(stool ? 3.2 : 2.6) * k}
            strokeWidth={1.5 * k}
            className={cn("stroke-chart-2", stool ? "fill-chart-2" : "fill-card")}
          >
            {title}
          </circle>
        );
      })}
      {nowMin != null && (
        <line data-now={nowMin} x1={pct(nowMin)} x2={pct(nowMin)} y1="0" y2="100%" className="stroke-foreground" strokeWidth="1.5" />
      )}
    </svg>
  );
}

/** Hour labels under a track: the ends sit on the track's edges. */
export function HourAxis({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("text-muted-foreground flex justify-between text-[11px] tabular-nums", className)}>
      {["0시", "6", "12", "18", "24"].map((h) => (
        <span key={h}>{h}</span>
      ))}
    </div>
  );
}

export function RhythmLegend() {
  const dot = "inline-block size-2.5 rounded-full";
  return (
    <ul className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      <li className="flex items-center gap-1.5">
        <span className={cn(dot, "bg-chart-1")} />
        수유 (클수록 많이)
      </li>
      <li className="flex items-center gap-1.5">
        <span className={cn(dot, "border-chart-2 border-[1.5px]")} />
        소변
      </li>
      <li className="flex items-center gap-1.5">
        <span className={cn(dot, "bg-chart-2")} />
        대변
      </li>
      <li className="flex items-center gap-1.5">
        <span className="bg-foreground/[0.08] inline-block h-2.5 w-4 rounded-sm" />
        밤 (20–6시)
      </li>
    </ul>
  );
}

export interface RhythmDay {
  date: string;
  /** "오늘", "어제", "12/17 수" */
  label: string;
  sum: DaySummary;
  records: RecordRow[];
  href: string;
}

/**
 * One track per day, newest on top: when the baby fed and was changed, day after
 * day, so the pattern across nights shows. With few days each row links to that
 * day; with many the rows are thin and only read.
 */
export function Rhythm({ days, nowMin, today }: { days: RhythmDay[]; nowMin: number; today: string }) {
  const dense = days.length > 10;
  const cols = "grid grid-cols-[3.75rem_minmax(0,1fr)_1.25rem_1.25rem] items-center gap-x-2";
  return (
    <div data-rhythm className="grid grid-cols-1 gap-1">
      <div className={cn(cols, "text-muted-foreground pb-1")}>
        <span />
        <span />
        <Milk aria-label="수유 횟수" className="text-chart-1 size-3.5 justify-self-end" />
        <Droplets aria-label="기저귀 횟수" className="text-chart-2 size-3.5 justify-self-end" />
      </div>
      {days.map((d) => {
        const none = d.sum.feedings + d.sum.diapers === 0;
        const body: ReactNode = (
          <>
            <span className={cn("truncate tabular-nums", dense ? "text-[11px]" : "text-[13px]", d.date === today && "font-semibold")}>{d.label}</span>
            <DayTrack records={d.records} size={dense ? "sm" : "md"} nowMin={d.date === today ? nowMin : undefined} />
            <span className={cn("text-right tabular-nums", dense ? "text-[11px]" : "text-sm")}>{d.sum.feedings || "·"}</span>
            <span className={cn("text-right tabular-nums", dense ? "text-[11px]" : "text-sm")}>{d.sum.diapers || "·"}</span>
          </>
        );
        const label = `${d.label}: ${none ? "기록 없음" : `수유 ${d.sum.feedings}회, 기저귀 ${d.sum.diapers}회`}`;
        return dense ? (
          <div key={d.date} data-rhythm-row role="img" aria-label={label} className={cn(cols, none && "text-muted-foreground")}>
            {body}
          </div>
        ) : (
          <a
            key={d.date}
            href={d.href}
            data-rhythm-row
            data-cal-link="day"
            data-cal-date={d.date}
            aria-label={`${label}. 그날 기록 보기`}
            className={cn(
              cols,
              "hover:bg-muted/60 active:bg-muted -mx-2 min-h-11 rounded-lg px-2 transition-[background-color,scale] duration-150 active:scale-[0.99]",
              none && "text-muted-foreground",
            )}
          >
            {body}
          </a>
        );
      })}
      <div className={cols}>
        <span />
        <HourAxis />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- elapsed-time rings

/** The usual gap between records of one type (median, minutes), or null when there are too few to say. */
export function usualGap(records: RecordRow[], type: RecordRow["type"]): number | null {
  const times = records
    .filter((r) => r.type === type)
    .map((r) => new Date(r.at).getTime())
    .sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const min = (times[i]! - times[i - 1]!) / 60_000;
    // Same-minute doubles and gaps across missing days say nothing about the rhythm.
    if (min >= 10 && min <= 12 * 60) gaps.push(min);
  }
  if (gaps.length < 4) return null;
  gaps.sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  return Math.round(gaps.length % 2 ? gaps[mid]! : (gaps[mid - 1]! + gaps[mid]!) / 2);
}

export function gapText(min: number): string {
  const r = Math.max(10, Math.round(min / 10) * 10);
  const h = Math.floor(r / 60);
  const m = r % 60;
  return h ? (m ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`;
}

/**
 * A ring that fills as time passes since the last record, up to the usual gap.
 * Past the usual gap it stays full: it describes the rhythm, it does not raise an alarm.
 */
export function ElapsedRing({ at, usual, tone, children }: { at: string | Date | null; usual: number | null; tone: "feeding" | "diaper"; children: ReactNode }) {
  const iso = at ? new Date(at).toISOString() : undefined;
  const frac = iso && usual ? Math.min(1, Math.max(0, (Date.now() - new Date(iso).getTime()) / 60_000 / usual)) : 0;
  return (
    <span className="relative inline-flex size-16 shrink-0 items-center justify-center sm:size-20">
      <svg viewBox="0 0 72 72" aria-hidden="true" className="absolute inset-0 size-full">
        <circle cx="36" cy="36" r="31" fill="none" strokeWidth="6" className="stroke-muted" />
        {iso && usual && (
          <circle
            data-ring
            data-at={iso}
            data-usual={usual}
            cx="36"
            cy="36"
            r="31"
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
            pathLength="100"
            strokeDasharray="100"
            strokeDashoffset={100 - frac * 100}
            transform="rotate(-90 36 36)"
            className={tone === "feeding" ? "stroke-chart-1" : "stroke-chart-2"}
          />
        )}
      </svg>
      <span className={cn("relative [&_svg]:size-5 sm:[&_svg]:size-6", tone === "feeding" ? "text-chart-1" : "text-chart-2")}>{children}</span>
    </span>
  );
}
