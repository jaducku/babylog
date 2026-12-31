import { m } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { dayLabel } from "@babylog/report/day";
import { shortDate } from "@babylog/core/format";
import { emptySummary, shiftDate } from "@babylog/core/records";
import { cn } from "@babylog/ui/utils";
import { Segmented } from "./controls";
import { SPRING } from "./motion";
import type { DayNutrition, DaySummary, RecordsView } from "./types";

const num = (n: number, decimals = 0) => n.toLocaleString("ko-KR", { maximumFractionDigits: decimals });
const RANGES = { "7": "7일", "14": "14일", "30": "30일" } as const;

/** Several days at once: for each subject its daily average and a bar per day. */
export function PeriodSection({ v, onDays }: { v: RecordsView; onDays: (days: number) => void }) {
  const byDate = new Map(v.summary.map((s) => [s.date, s]));
  const days = Array.from({ length: v.days }, (_, i) => {
    const date = shiftDate(v.from, i);
    return byDate.get(date) ?? emptySummary(date);
  });
  const to = shiftDate(v.from, v.days - 1);
  // An average is of the days that were recorded, and not of today, which is not over: an empty day or an
  // unfinished one would pull it down. The same as the week's chart of the web report (WeekChart).
  const full = (of: (d: DaySummary) => number) => days.filter((d) => d.date !== v.today && of(d) > 0);
  const mean = (over: DaySummary[], f: (d: DaySummary) => number, decimals = 0) => num(over.reduce((a, d) => a + f(d), 0) / over.length, decimals);
  const has = (f: (d: DaySummary) => number) => days.some((d) => f(d) > 0);
  const ml = (d: DaySummary) => d.formula_ml + d.pumped_ml;
  const fed = full((d) => d.feedings);
  const changed = full((d) => d.diapers);
  // Feedings are told by amount when the days the average is of have any, else by how often: the bars and the figure alike.
  const byAmount = (fed.length ? fed : days).some((d) => ml(d) > 0);
  const namesOf = (given: "supplements" | "medicines") => [...new Set(days.flatMap((d) => Object.keys(d[given] ?? {})))].sort((a, b) => a.localeCompare(b, "ko"));
  const given = ([["supplements", "영양제"], ["medicines", "약"]] as const).map(([key, title]) => ({ key, title, names: namesOf(key) }));
  const shows = (t: RecordsView["type"]) => !v.type || v.type === t;

  return (
    <div className="period grid grid-cols-1 divide-y *:py-3 *:first:pt-0 *:last:pb-0">
      <div className="grid gap-2">
        <Segmented label="기간" value={to === v.today && String(v.days) in RANGES ? (String(v.days) as keyof typeof RANGES) : null} options={RANGES} onChange={(d) => d && onDays(Number(d))} />
        <p className="text-muted-foreground text-[13px] tabular-nums">
          {shortDate(v.from, v.today)} ~ {shortDate(to, v.today)} · 기록한 날의 하루 평균{to === v.today && "(오늘 제외)"}
        </p>
      </div>
      {shows("feeding") && (
        <Block
          title="수유"
          // The figure is what the bars are of: the amount when there is any, else how often.
          value={fed.length ? (byAmount ? `${mean(fed, ml)}ml` : `${mean(fed, (d) => d.feedings, 1)}회`) : null}
          facts={fed.length ? [byAmount && `${mean(fed, (d) => d.feedings, 1)}회`, fed.some((d) => d.breast_min > 0) && `직수 ${mean(fed, (d) => d.breast_min)}분`, ...nutritionFacts(v.nutrition, v.today)] : []}
        >
          {has((d) => d.feedings) && (
            <Bars
              days={days}
              today={v.today}
              label="일별 수유"
              fill="fill-chart-1"
              value={byAmount ? ml : (d) => d.feedings}
              read={(d) => (byAmount ? [ml(d) && `${num(ml(d))}ml`, `${d.feedings}회`, d.breast_min && `직수 ${d.breast_min}분`] : [`${d.feedings}회`, ml(d) && `${num(ml(d))}ml`, d.breast_min && `직수 ${d.breast_min}분`])}
            />
          )}
        </Block>
      )}
      {shows("diaper") && (
        <Block title="기저귀" value={changed.length ? `${mean(changed, (d) => d.diapers, 1)}회` : null} facts={changed.length ? [`소변 ${mean(changed, (d) => d.wet, 1)}`, `대변 ${mean(changed, (d) => d.dirty, 1)}`] : []}>
          {has((d) => d.diapers) && (
            <Bars days={days} today={v.today} label="일별 기저귀" fill="fill-chart-2" value={(d) => d.diapers} read={(d) => [`${d.diapers}회`, `소변 ${d.wet}`, `대변 ${d.dirty}`]} />
          )}
        </Block>
      )}
      {v.type === "supplement" && given.every((g) => g.names.length === 0) && <p className="text-muted-foreground text-[13px]">이 기간에 먹인 기록이 없어요.</p>}
      {given.map(({ key, title, names }) => (shows("supplement") && names.length > 0) && (
        <div key={key} className={`${key === "supplements" ? "supplement-days" : "medicine-days"} grid gap-2`}>
          <h3 className="text-[15px] font-semibold">{title}</h3>
          {names.map((name) => {
            const on = days.filter((d) => d[key]?.[name]).length;
            return (
              <div key={name} className="grid gap-1">
                <div className="flex items-baseline justify-between gap-2 text-[15px]">
                  <span className="min-w-0 break-keep">{name}</span>
                  <span className="text-muted-foreground shrink-0 tabular-nums">
                    {v.days}일 중 {on}일
                  </span>
                </div>
                <div className="flex gap-1" aria-hidden="true">
                  {days.map((d) => (
                    <span key={d.date} className={cn("h-4 min-w-0 flex-1 rounded-none first:rounded-l-lg last:rounded-r-lg", d[key]?.[name] ? "bg-chart-3" : "bg-muted")} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Daily average of energy and macronutrients, over the days before today that have formula with label values. */
function nutritionFacts(list: DayNutrition[], today: string): string[] {
  const fed = list.filter((x) => x.kcal != null && x.date !== today);
  if (fed.length === 0) return [];
  const mean = (f: (x: DayNutrition) => number) => num(fed.reduce((a, x) => a + f(x), 0) / fed.length);
  return [
    `${mean((x) => x.kcal!)}kcal`,
    ...fed[0]!.macros.map((x) => `${x.name} ${mean((d) => d.macros.find((y) => y.key === x.key)?.grams ?? 0)}g`),
  ];
}

/** `value`: the daily average, or null when no full day was recorded to take one of. */
function Block({ title, value, facts, children }: { title: string; value: string | null; facts: (string | false)[]; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        {value ? <span className="text-base font-semibold tabular-nums">{value}</span> : <span className="text-muted-foreground text-[13px]">지난 기록 없음</span>}
        <span className="text-muted-foreground text-[13px] tabular-nums">{facts.filter(Boolean).join(" · ")}</span>
      </div>
      {children}
    </div>
  );
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A bar per day; the line under it reads the tapped day (the last one to begin with). */
function Bars({
  days,
  today,
  label,
  fill,
  value,
  read,
}: {
  days: DaySummary[];
  today: string;
  label: string;
  fill: string;
  value: (d: DaySummary) => number;
  read: (d: DaySummary) => (string | 0)[];
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [picked, setPicked] = useState<number | null>(null);
  const active = picked != null && picked < days.length ? picked : days.length - 1;
  const H = 96;
  const axis = 20;
  const max = Math.max(1, ...days.map(value));
  const slot = width / days.length;
  const barW = Math.max(2, Math.min(28, slot - 3));
  const every = Math.ceil(days.length / 7);
  return (
    <div className="grid gap-1">
      <div ref={ref} className="w-full">
        {width > 0 && (
          <svg width={width} height={H + axis} role="img" aria-label={label}>
            <line x1={0} x2={width} y1={H} y2={H} className="stroke-border" />
            {days.map((d, i) => {
              const h = (value(d) / max) * (H - 4);
              const cx = slot * i + slot / 2;
              return (
                <g key={d.date}>
                  {h > 0 && (
                    <m.rect
                      x={cx - barW / 2}
                      y={H - h}
                      width={barW}
                      height={h}
                      rx={Math.min(3, barW / 2)}
                      className={fill}
                      style={{ originY: 1 }}
                      initial={{ scaleY: 0 }}
                      animate={{ scaleY: 1, opacity: active === i ? 1 : 0.45 }}
                      transition={{ scaleY: SPRING, opacity: { duration: 0.15 } }}
                    />
                  )}
                  {(days.length - 1 - i) % every === 0 && (
                    <text x={cx} y={H + 15} textAnchor="middle" className="fill-muted-foreground text-[13px] tabular-nums">
                      {days.length <= 7 ? shortDate(d.date, today) : Number(d.date.slice(8))}
                    </text>
                  )}
                  <rect x={slot * i} width={slot} height={H + axis} fill="transparent" onPointerEnter={() => setPicked(i)} onClick={() => setPicked(i)} />
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <p className="text-[15px] tabular-nums" aria-live="polite">
        <span className="text-muted-foreground">{dayLabel(days[active]!.date, today)}</span> {read(days[active]!).filter(Boolean).join(" · ")}
      </p>
    </div>
  );
}
