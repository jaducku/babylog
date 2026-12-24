import { ChevronLeft, ChevronRight, Droplets, Flame, Milk, Pill, Weight } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Separator } from "@babylog/ui/components/separator";
import { Tabs, TabsList, TabsTrigger } from "@babylog/ui/components/tabs";
import { cn } from "@babylog/ui/utils";
import { COLORS, fmtDate, gramsDelta, kg, recordText, shiftDate } from "./labels";
import { AnimatedNumber, SegmentPill, SPRING, listItem, useGroupId } from "./motion";
import type { DayNutrition, RecordRow, RecordType, RecordsView } from "./types";

export type ReportArgs = { type?: RecordType; days: number; date?: string; baby?: string };

// ------------------------------------------------------------------ daily numbers

interface Day {
  date: string;
  feedings: number;
  ml: number;
  breastMin: number;
  diapers: number;
  wet: number; // pee only
  dirty: number; // poop only
  both: number;
  /** The day's last weighing (grams). */
  weight: number | null;
  weightAt: string | null;
  /** Supplements given, by name, with how many times. */
  supplements: Map<string, number>;
}

function daily(v: RecordsView): Day[] {
  const days: Day[] = Array.from({ length: v.days }, (_, i) => ({
    date: shiftDate(v.from, i),
    feedings: 0,
    ml: 0,
    breastMin: 0,
    diapers: 0,
    wet: 0,
    dirty: 0,
    both: 0,
    weight: null,
    weightAt: null,
    supplements: new Map(),
  }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const r of v.records) {
    const d = byDate.get(r.local_date);
    if (!d) continue;
    if (r.type === "feeding") {
      d.feedings++;
      if (r.feed_kind === "breast") d.breastMin += r.duration_min ?? 0;
      else d.ml += r.amount_ml ?? 0;
    } else if (r.type === "weight") {
      if (r.weight_g != null && (d.weightAt == null || r.at >= d.weightAt)) {
        d.weight = r.weight_g;
        d.weightAt = r.at;
      }
    } else if (r.type === "supplement") {
      const name = r.supplement_name ?? TYPE_NAME.supplement;
      d.supplements.set(name, (d.supplements.get(name) ?? 0) + 1);
    } else {
      d.diapers++;
      d[r.diaper_kind ?? "wet"]++;
    }
  }
  return days;
}

const sum = (days: Day[], f: (d: Day) => number) => days.reduce((a, d) => a + f(d), 0);
/** Per-day average: one decimal for counts, whole numbers for ml and minutes. */
const avg = (n: number, days: number, decimals = 1) => (Math.round((n / days) * 10 ** decimals) / 10 ** decimals).toLocaleString("ko-KR");
const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
function dayName(date: string, today: string): string {
  if (date === today) return "오늘";
  if (date === shiftDate(today, -1)) return "어제";
  return `${short(date)} (${"일월화수목금토"[new Date(`${date}T12:00:00Z`).getUTCDay()]})`;
}

// ------------------------------------------------------------------ chart

interface Series {
  label: string;
  fill: string; // Tailwind fill class
  value: (d: Day) => number;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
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

/** Day columns, stacked when there is more than one series. Tap or hover a day to read it. */
function DayChart({ days, series, unit, today }: { days: Day[]; series: Series[]; unit: string; today: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const H = 168;
  const pad = { top: 18, right: 4, bottom: 22, left: 38 };
  const totals = days.map((d) => series.reduce((a, s) => a + s.value(d), 0));
  const max = niceMax(Math.max(...totals));
  const ticks = [0, max / 2, max].filter((t) => Number.isInteger(t));
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = H - pad.top - pad.bottom;
  const slot = plotW / days.length;
  const barW = Math.max(2, Math.min(28, slot - 2));
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const every = Math.ceil(days.length / 7);
  const peak = totals.indexOf(Math.max(...totals));
  const fmt = (i: number) =>
    `${fmtDate(days[i]!.date, today)} · ` +
    (series.length > 1
      ? `${totals[i]}${unit} (${series.map((s) => `${s.label} ${s.value(days[i]!)}`).join(", ")})`
      : `${totals[i]!.toLocaleString("ko-KR")}${unit}`);

  return (
    <div className="grid gap-2">
      <p className="text-muted-foreground relative grid min-h-5 overflow-hidden text-sm tabular-nums" aria-live="polite">
        <AnimatePresence mode="popLayout" initial={false}>
          <m.span
            key={active ?? "hint"}
            className={cn("col-start-1 row-start-1", active != null && "text-foreground font-medium")}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.1 } }}
            transition={{ duration: 0.16 }}
          >
            {active != null ? fmt(active) : "막대를 누르면 그날 값을 볼 수 있어요"}
          </m.span>
        </AnimatePresence>
      </p>
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {series.map((s) => (
            <li key={s.label} className="flex items-center gap-1.5">
              <svg className="size-2.5" aria-hidden="true">
                <rect width="10" height="10" rx="2" className={s.fill} />
              </svg>
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div ref={ref} className="w-full">
        {width > 0 && (
          <svg width={width} height={H} role="img" aria-label={`일별 ${series.map((s) => s.label).join("·")} 차트`} onPointerLeave={() => setActive(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} className={t === 0 ? "stroke-border" : "stroke-border/70"} strokeDasharray={t === 0 ? undefined : "2 3"} />
                <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
                  {t.toLocaleString("ko-KR")}
                </text>
              </g>
            ))}
            <AnimatePresence>
              {active != null && (
                <m.rect
                  key="hl"
                  y={pad.top}
                  width={slot}
                  height={plotH}
                  rx={4}
                  className="fill-muted"
                  initial={{ opacity: 0, x: pad.left + slot * active }}
                  animate={{ opacity: 1, x: pad.left + slot * active }}
                  exit={{ opacity: 0 }}
                  transition={SPRING}
                />
              )}
            </AnimatePresence>
            {days.map((d, i) => {
              const cx = pad.left + slot * i + slot / 2;
              let base = 0;
              const segs = series
                .map((s) => ({ s, v: s.value(d) }))
                .filter((x) => x.v > 0)
                .map((x) => {
                  const seg = { ...x, y0: base, y1: base + x.v };
                  base += x.v;
                  return seg;
                });
              return (
                <g key={d.date}>
                  {segs.map((g, j) => {
                    const top = y(g.y1);
                    // 2px surface gap between stacked segments
                    const h = Math.max(0, y(g.y0) - top - (j > 0 ? 2 : 0));
                    const last = j === segs.length - 1;
                    const r = last ? Math.min(4, barW / 2, h) : 0;
                    const x0 = cx - barW / 2;
                    const yb = top + h;
                    return (
                      <m.path
                        key={g.s.label}
                        // bars grow from the axis, left to right, whenever the chart opens or its data changes
                        initial={{ scaleY: 0 }}
                        animate={{ scaleY: 1, opacity: active == null || active === i ? 1 : 0.55 }}
                        transition={{ scaleY: { ...SPRING, delay: 0.05 + i * Math.min(0.03, 0.5 / days.length) }, opacity: { duration: 0.15 } }}
                        style={{ originY: 1 }}
                        className={g.s.fill}
                        d={`M${x0},${yb} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + barW - r} Q${x0 + barW},${top} ${x0 + barW},${top + r} V${yb} Z`}
                      />
                    );
                  })}
                  {i === peak && totals[i]! > 0 && (
                    <m.text
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0, transition: { delay: 0.35 + i * Math.min(0.03, 0.5 / days.length) } }}
                      x={cx}
                      y={y(totals[i]!) - 5}
                      textAnchor="middle"
                      className="fill-foreground text-[11px] font-medium tabular-nums"
                    >
                      {totals[i]!.toLocaleString("ko-KR")}
                    </m.text>
                  )}
                  {(days.length - 1 - i) % every === 0 && (
                    <text x={cx} y={H - 6} textAnchor="middle" className="fill-muted-foreground text-[11px] tabular-nums">
                      {i === 0 || d.date.endsWith("-01") || days.length <= 7 ? short(d.date) : Number(d.date.slice(8))}
                    </text>
                  )}
                  <rect
                    x={cx - slot / 2}
                    y={0}
                    width={slot}
                    height={H}
                    fill="transparent"
                    onPointerEnter={() => setActive(i)}
                    onClick={() => setActive(i)}
                  >
                    <title>{fmt(i)}</title>
                  </rect>
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ pieces

function Tile({ label, value, unit, hint, swatch }: { label: string; value: number; unit: string; hint?: string; swatch?: string }) {
  return (
    <m.div whileTap={{ scale: 0.97 }} className="bg-muted/50 grid content-start gap-0.5 rounded-lg px-3 py-2.5">
      <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
        {swatch && (
          <svg className="size-2.5" aria-hidden="true">
            <rect width="10" height="10" rx="2" className={swatch} />
          </svg>
        )}
        {label}
      </span>
      <span className="text-xl font-semibold tracking-tight tabular-nums">
        <AnimatedNumber value={value} />
        {unit}
      </span>
      {hint && <span className="text-muted-foreground text-xs leading-snug">{hint}</span>}
    </m.div>
  );
}

type FeedMetric = "ml" | "count" | "min";

function FeedingSection({ v, days }: { v: RecordsView; days: Day[] }) {
  const ml = sum(days, (d) => d.ml);
  const count = sum(days, (d) => d.feedings);
  const min = sum(days, (d) => d.breastMin);
  const metrics: Record<FeedMetric, { tab: string; unit: string; value: (d: Day) => number }> = {
    ml: { tab: "양", unit: "ml", value: (d) => d.ml },
    count: { tab: "횟수", unit: "회", value: (d) => d.feedings },
    min: { tab: "직수", unit: "분", value: (d) => d.breastMin },
  };
  const available = (["ml", "count", "min"] as FeedMetric[]).filter((k) => k === "count" || (k === "ml" ? ml : min) > 0);
  const [metric, setMetric] = useState<FeedMetric>(ml > 0 ? "ml" : "count");
  const pick = metrics[available.includes(metric) ? metric : "count"];
  const many = v.days > 1;
  const per = (n: number, unit: string, decimals = 0) => (many ? `하루 ${avg(n, v.days, decimals)}${unit}` : undefined);

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg [&_svg]:size-4">
          <Milk />
          수유
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid grid-cols-3 gap-2">
          <Tile label="횟수" value={count} unit="회" hint={per(count, "회", 1)} />
          <Tile label="분유·유축" value={ml} unit="ml" hint={per(ml, "ml")} />
          <Tile label="직수" value={min} unit="분" hint={per(min, "분")} />
        </div>
        {many && count > 0 && (
          <>
            {available.length > 1 && (
              <Tabs value={metric} onValueChange={(x) => setMetric(x as FeedMetric)}>
                <TabsList className="h-12 w-full">
                  {available.map((k) => (
                    <TabsTrigger key={k} value={k} className="text-[15px]">
                      {metrics[k].tab}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            )}
            <DayChart key={pick.tab} days={days} unit={pick.unit} today={v.today} series={[{ label: pick.tab, fill: "fill-chart-1", value: pick.value }]} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

const SHARES = [
  { key: "carb", name: "탄수화물", fill: "fill-chart-1" },
  { key: "protein", name: "단백질", fill: "fill-chart-2" },
  { key: "fat", name: "지방", fill: "fill-chart-3" },
] as const;

/** Formula nutrition: one day against the reference intakes, or energy per day over a period. */
function NutritionSection({ v, days, list }: { v: RecordsView; days: Day[]; list: DayNutrition[] }) {
  // Days with supplements only have no energy to average.
  const fed = list.filter((n) => n.kcal != null);
  const kcal = new Map(fed.map((n) => [n.date, n.kcal!]));
  const n = v.days === 1 ? list[0]! : null;
  const total = fed.reduce((a, x) => a + x.kcal!, 0);
  if (!n && fed.length === 0) return null;
  return (
    <Card className="nutrition gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg [&_svg]:size-4">
          <Flame />
          영양 섭취
        </CardTitle>
        <CardDescription className="break-keep">분유와 영양제의 제품 표시값으로 계산했어요. 모유와 이유식은 빠져 있어요.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {fed.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <Tile label={n ? "열량" : "하루 평균 열량"} value={Math.round(total / fed.length)} unit="kcal" hint={n ? undefined : `분유 먹은 ${fed.length}일`} />
            {n?.kcal_per_kg != null && <Tile label="몸무게 1kg당" value={n.kcal_per_kg} unit="kcal" />}
          </div>
        )}
        {!n && <DayChart days={days} unit="kcal" today={v.today} series={[{ label: "열량", fill: "fill-chart-1", value: (d) => kcal.get(d.date) ?? 0 }]} />}
        {n?.energy && (
          <div className="grid gap-1.5">
            <svg role="img" aria-label={`열량 비율: ${SHARES.map((s) => `${s.name} ${n.energy![s.key]}%`).join(", ")}`} className="block h-2.5 w-full">
              {SHARES.map((s, i) => (
                <rect
                  key={s.key}
                  x={`${SHARES.slice(0, i).reduce((x, p) => x + n.energy![p.key], 0)}%`}
                  width={`${n.energy![s.key]}%`}
                  height="100%"
                  className={cn(s.fill, "stroke-background stroke-1")}
                />
              ))}
            </svg>
            <div className="text-muted-foreground flex flex-wrap gap-x-3 text-xs tabular-nums">
              {SHARES.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1">
                  <svg className="size-2" aria-hidden="true">
                    <rect width="100%" height="100%" rx="2" className={s.fill} />
                  </svg>
                  {s.name} {n.energy![s.key]}%
                </span>
              ))}
            </div>
          </div>
        )}
        {n && n.checks.length > 0 && (
          <ul className="grid gap-2.5">
            {n.checks.map((c) => (
              <li key={c.key} className="grid gap-1">
                <div className="flex items-baseline gap-2 text-sm tabular-nums">
                  <span>{c.name}</span>
                  <span className="text-muted-foreground text-xs">
                    {c.amount} / {c.reference}
                  </span>
                  <span className={cn("ml-auto font-medium", c.over && "text-destructive")}>
                    {c.over ? `상한 ${c.over} 넘음` : `${c.percent.toLocaleString("ko-KR")}%`}
                  </span>
                </div>
                <svg aria-hidden="true" className="block h-1.5 w-full">
                  <rect width="100%" height="100%" rx="3" className="fill-muted" />
                  <rect width={`${Math.min(100, c.percent)}%`} height="100%" rx="3" className={c.over ? "fill-destructive" : "fill-foreground/60"} />
                </svg>
                {c.source && <p className="text-muted-foreground text-xs tabular-nums">{c.source}</p>}
              </li>
            ))}
          </ul>
        )}
        {/* Nutrients without a reference: only what supplements gave (the web report lists the rest). */}
        {n && n.others.some((o) => o.source) && (
          <dl className="grid gap-1.5 text-sm tabular-nums">
            {n.others.filter((o) => o.source).map((o) => (
              <div key={o.key} className="flex flex-wrap items-baseline justify-between gap-x-2">
                <dt>{o.name}</dt>
                <dd className="font-medium">{o.amount}</dd>
                <dd className="text-muted-foreground w-full text-xs">{o.source}</dd>
              </div>
            ))}
          </dl>
        )}
        {n && (n.reference || n.left_out.length > 0) && (
          <p className="text-muted-foreground text-xs leading-relaxed break-keep">
            {n.left_out.length > 0 && `계산에서 빠짐: ${n.left_out.join(", ")}. `}
            {n.reference && `비교 기준은 2025 한국인 영양소 섭취기준 ${n.reference}이에요. 분유는 철을 보강해 기준보다 높게 나올 수 있어요.`}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function DiaperSection({ v, days }: { v: RecordsView; days: Day[] }) {
  const total = sum(days, (d) => d.diapers);
  const wet = sum(days, (d) => d.wet);
  const dirty = sum(days, (d) => d.dirty);
  const both = sum(days, (d) => d.both);
  const many = v.days > 1;
  const colors = new Map<string, number>();
  for (const r of v.records) if (r.type === "diaper" && r.stool_color) colors.set(r.stool_color, (colors.get(r.stool_color) ?? 0) + 1);

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg [&_svg]:size-4">
          <Droplets />
          기저귀
        </CardTitle>
        <CardDescription>둘 다 본 기저귀는 소변·대변에 함께 셉니다.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid grid-cols-3 gap-2">
          <Tile label="교체" value={total} unit="회" hint={many ? `하루 ${avg(total, v.days)}회` : undefined} />
          <Tile label="소변" value={wet + both} unit="회" hint={both ? `둘 다 ${both}회` : undefined} />
          <Tile label="대변" value={dirty + both} unit="회" hint={both ? `둘 다 ${both}회` : undefined} />
        </div>
        {colors.size > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground mr-1 text-xs">대변 색</span>
            {[...colors].map(([c, n]) => {
              const [label, hex] = COLORS[c as keyof typeof COLORS] ?? [c, "#999"];
              return (
                <Badge key={c} variant="outline" className="gap-1.5 font-normal">
                  <svg className="size-2.5" aria-hidden="true">
                    <circle cx="5" cy="5" r="5" fill={hex} />
                  </svg>
                  {label} {n}
                </Badge>
              );
            })}
          </div>
        )}
        {many && total > 0 && (
          <DayChart
            days={days}
            unit="회"
            today={v.today}
            series={[
              { label: "소변만", fill: "fill-chart-1", value: (d) => d.wet },
              { label: "대변만", fill: "fill-chart-2", value: (d) => d.dirty },
              { label: "둘 다", fill: "fill-chart-3", value: (d) => d.both },
            ]}
          />
        )}
      </CardContent>
    </Card>
  );
}

const TYPE_NAME: Record<RecordType, string> = { feeding: "수유", diaper: "기저귀", weight: "몸무게", supplement: "영양제" };

/** Each supplement of the period: on how many of the days it was given. */
function SupplementSection({ days, today }: { days: Day[]; today: string }) {
  const names = [...new Set(days.flatMap((d) => [...d.supplements.keys()]))].sort((a, b) => a.localeCompare(b, "ko"));
  return (
    <Card className="supplement-report gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg [&_svg]:size-4">
          <Pill />
          영양제
        </CardTitle>
        {names.length === 0 && <CardDescription>이 기간에 먹인 기록이 없어요.</CardDescription>}
      </CardHeader>
      {names.length > 0 && (
        <CardContent>
          <ul className="grid gap-4">
            {names.map((name) => {
              const on = days.filter((d) => d.supplements.has(name)).length;
              return (
                <li key={name} className="grid gap-2">
                  <div className="flex items-baseline justify-between gap-2 text-[15px]">
                    <span className="min-w-0 break-keep">{name}</span>
                    <span className="text-muted-foreground shrink-0 text-sm tabular-nums">
                      {days.length === 1 ? `${days[0]!.supplements.get(name)}회` : `${days.length}일 중 ${on}일`}
                    </span>
                  </div>
                  {days.length > 1 && (
                    <div className="flex gap-0.5" role="img" aria-label={`${name}: ${days.length}일 중 ${on}일 먹임`}>
                      {days.map((d) => (
                        <span
                          key={d.date}
                          title={`${fmtDate(d.date, today)} ${d.supplements.has(name) ? "먹임" : "기록 없음"}`}
                          className={cn("h-5 min-w-0 flex-1 rounded-sm", d.supplements.has(name) ? "bg-chart-3" : "bg-muted")}
                        />
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}

/** Weighings in the period: the latest, the change across it, and a line over the days. */
function WeightSection({ v, weights }: { v: RecordsView; weights: RecordRow[] }) {
  const sorted = [...weights].sort((a, b) => (a.at < b.at ? -1 : 1));
  const first = sorted[0];
  const latest = sorted[sorted.length - 1];
  const change = first && latest && sorted.length > 1 ? latest.weight_g! - first.weight_g! : null;
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg [&_svg]:size-4">
          <Weight />
          몸무게
        </CardTitle>
        {!latest && <CardDescription>이 기간에 잰 몸무게가 없어요. 몸무게 기록 버튼이나 대화로 남길 수 있어요.</CardDescription>}
      </CardHeader>
      {latest && (
        <CardContent className="grid gap-4">
          <div className="grid grid-cols-2 gap-2">
            <TextTile label="최근" value={kg(latest.weight_g!)} hint={`${short(latest.local_date)} ${latest.local_time}`} />
            <TextTile
              label="기간 중 변화"
              value={change != null ? gramsDelta(change) : "-"}
              hint={change != null ? `${sorted.length}번 잼 · ${short(first!.local_date)}부터` : "두 번 이상 재면 보여요"}
            />
          </div>
          {sorted.length > 1 && v.days > 1 && <WeightChart v={v} points={sorted} />}
        </CardContent>
      )}
    </Card>
  );
}

function TextTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <m.div whileTap={{ scale: 0.97 }} className="bg-muted/50 grid content-start gap-0.5 rounded-lg px-3 py-2.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="text-xl font-semibold tracking-tight tabular-nums">{value}</span>
      {hint && <span className="text-muted-foreground text-xs leading-snug tabular-nums">{hint}</span>}
    </m.div>
  );
}

/** A line through the weighings, placed by date and time across the period. Tap or hover a point to read it. */
function WeightChart({ v, points }: { v: RecordsView; points: RecordRow[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const H = 150;
  const pad = { top: 16, right: 12, bottom: 22, left: 42 };
  const grams = points.map((p) => p.weight_g!);
  const lo = Math.min(...grams);
  const hi = Math.max(...grams);
  // at least 200 g of range, so day-to-day noise does not look like a cliff
  const span = Math.max(200, hi - lo);
  const yMin = Math.floor((lo - span * 0.15) / 50) * 50;
  const yMax = Math.ceil((hi + span * 0.15) / 50) * 50;
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = H - pad.top - pad.bottom;
  const start = Date.parse(`${v.from}T00:00:00Z`);
  const dayPos = (r: RecordRow) => (Date.parse(`${r.local_date}T${r.local_time}:00Z`) - start) / 86_400_000;
  const x = (r: RecordRow) => pad.left + (dayPos(r) / v.days) * plotW;
  const y = (g: number) => pad.top + plotH - ((g - yMin) / (yMax - yMin)) * plotH;
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(p).toFixed(1)},${y(p.weight_g!).toFixed(1)}`).join(" ");
  const to = shiftDate(v.from, v.days - 1);
  const fmt = (i: number) => {
    const p = points[i]!;
    const prev = points[i - 1];
    return `${fmtDate(p.local_date, v.today)} ${p.local_time} · ${kg(p.weight_g!)}${prev ? ` (${gramsDelta(p.weight_g! - prev.weight_g!)})` : ""}`;
  };
  return (
    <div className="grid gap-2">
      <p className="text-muted-foreground relative grid min-h-5 overflow-hidden text-sm tabular-nums" aria-live="polite">
        <AnimatePresence mode="popLayout" initial={false}>
          <m.span
            key={active ?? "hint"}
            className={cn("col-start-1 row-start-1", active != null && "text-foreground font-medium")}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.1 } }}
            transition={{ duration: 0.16 }}
          >
            {active != null ? fmt(active) : "점을 누르면 그날 몸무게를 볼 수 있어요"}
          </m.span>
        </AnimatePresence>
      </p>
      <div ref={ref} className="w-full">
        {width > 0 && (
          <svg width={width} height={H} role="img" aria-label="몸무게 변화 그래프" onPointerLeave={() => setActive(null)}>
            {[yMin, yMax].map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} className="stroke-border/70" strokeDasharray="2 3" />
                <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
                  {(t / 1000).toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
                </text>
              </g>
            ))}
            <m.path
              d={path}
              fill="none"
              className="stroke-chart-1"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.7, ease: "easeOut" }}
            />
            {points.map((p, i) => (
              <g key={p.id}>
                <m.circle
                  cx={x(p)}
                  cy={y(p.weight_g!)}
                  className={active === i ? "fill-chart-1 stroke-card" : "fill-card stroke-chart-1"}
                  strokeWidth={2}
                  initial={{ r: 0 }}
                  animate={{ r: active === i ? 6 : 4 }}
                  transition={{ ...SPRING, delay: active == null ? 0.1 + (i / points.length) * 0.6 : 0 }}
                />
                <circle cx={x(p)} cy={y(p.weight_g!)} r={16} fill="transparent" onPointerEnter={() => setActive(i)} onClick={() => setActive(i)}>
                  <title>{fmt(i)}</title>
                </circle>
              </g>
            ))}
            <text x={pad.left} y={H - 6} className="fill-muted-foreground text-[11px] tabular-nums">
              {short(v.from)}
            </text>
            <text x={width - pad.right} y={H - 6} textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
              {short(to)}
            </text>
          </svg>
        )}
      </div>
    </div>
  );
}

function RecordList({ records, shared }: { records: RecordRow[]; shared: boolean }) {
  if (records.length === 0) return <p className="text-muted-foreground py-8 text-center text-sm">기록이 없어요</p>;
  return (
    <ul className="divide-y">
      {records.map((r, i) => (
        <m.li key={r.id} {...listItem(i)} className="flex min-h-12 items-center gap-3 px-4 py-3">
          <time className="text-muted-foreground w-11 shrink-0 text-sm tabular-nums">{r.local_time}</time>
          <span className="text-muted-foreground shrink-0 [&_svg]:size-4">{r.type === "feeding" ? <Milk /> : r.type === "weight" ? <Weight /> : r.type === "supplement" ? <Pill /> : <Droplets />}</span>
          <span className="min-w-0 flex-1 text-[15px]">
            {recordText(r)}
            {r.memo && <span className="text-muted-foreground"> · {r.memo}</span>}
          </span>
          {shared && r.created_by_name && <span className="text-muted-foreground shrink-0 text-xs">{r.created_by_name}</span>}
        </m.li>
      ))}
    </ul>
  );
}

function dayLine(d: Day, type: RecordsView["type"]): string {
  if (type === "weight") return d.weight != null ? kg(d.weight) : "기록 없음";
  const supplements = [...d.supplements].map(([name, n]) => (n > 1 ? `${name} ${n}회` : name)).join(", ");
  if (type === "supplement") return supplements;
  const p: string[] = [];
  if (type !== "diaper") {
    p.push(`수유 ${d.feedings}회`);
    if (d.ml) p.push(`${d.ml}ml`);
    if (d.breastMin) p.push(`직수 ${d.breastMin}분`);
  }
  if (type !== "feeding") {
    p.push(`${type ? "" : "기저귀 "}${d.diapers}회`.trim());
    if (d.wet + d.both) p.push(`소변 ${d.wet + d.both}`);
    if (d.dirty + d.both) p.push(`대변 ${d.dirty + d.both}`);
  }
  if (!type && supplements) p.push(supplements);
  if (!type && d.weight != null) p.push(`몸무게 ${kg(d.weight)}`);
  return p.join(" · ");
}

// ------------------------------------------------------------------ screen

const RANGES = [
  { days: 1, label: "오늘" },
  { days: 7, label: "7일" },
  { days: 14, label: "14일" },
  { days: 30, label: "30일" },
];

export function Report({
  v,
  shared,
  open,
  onBack,
}: {
  v: RecordsView;
  shared: boolean;
  open: (a: ReportArgs) => void;
  onBack: () => void;
}) {
  const days = daily(v);
  const to = shiftDate(v.from, v.days - 1);
  const rangeKey = to === v.today ? String(v.days) : "";
  const base = { ...(v.type ? { type: v.type } : {}), ...(v.baby ? { baby: v.baby.id } : {}) };
  const title = v.type ? `${TYPE_NAME[v.type]} 기록` : "기록";
  const empty = (d: Day) => (v.type === "weight" ? d.weight == null : v.type === "supplement" ? d.supplements.size === 0 : d.feedings + d.diapers + d.supplements.size === 0 && d.weight == null);
  const weights = v.records.filter((r) => r.type === "weight" && r.weight_g != null);
  const sorted = [...v.records].sort((a, b) => (a.at < b.at ? 1 : -1));
  const rangeGroup = useGroupId();

  let body: ReactNode;
  if (v.days === 1) {
    body = <RecordList records={sorted} shared={shared} />;
  } else if (v.type === "weight" && weights.length === 0) {
    body = <p className="text-muted-foreground py-8 text-center text-sm">기록이 없어요</p>;
  } else {
    body = (
      <ul className="divide-y">
        {[...days].reverse().filter((d) => v.type !== "weight" || d.weight != null).map((d, i) => (
          <m.li key={d.date} {...listItem(i)}>
            <button
              type="button"
              className="day hover:bg-muted/50 focus-visible:bg-muted/50 flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left outline-none"
              onClick={() => open({ ...base, days: 1, date: d.date })}
              aria-label={`${fmtDate(d.date, v.today)} 기록 보기`}
            >
              <span className="w-20 shrink-0 text-sm tabular-nums">{dayName(d.date, v.today)}</span>
              <span className={cn("min-w-0 flex-1 text-sm tabular-nums", empty(d) && "text-muted-foreground")}>
                {empty(d) ? "기록 없음" : dayLine(d, v.type)}
              </span>
              <ChevronRight className="text-muted-foreground size-4 shrink-0" />
            </button>
          </m.li>
        ))}
      </ul>
    );
  }

  return (
    <>
      <header className="flex min-h-11 items-center gap-1">
        <Button variant="ghost" size="icon-lg" className="-ml-3" onClick={onBack} aria-label="기록 화면으로">
          <ChevronLeft className="size-5" />
        </Button>
        <div className="grid min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight">
            {title}
            {v.baby && v.babies.length > 1 && <span className="text-muted-foreground font-normal"> · {v.baby.name}</span>}
          </h1>
          <p className="text-muted-foreground text-xs tabular-nums">
            {v.days === 1 ? fmtDate(v.from, v.today) : `${short(v.from)} ~ ${short(to)} · ${v.days}일`}
          </p>
        </div>
      </header>

      <Tabs value={v.type ?? "all"} onValueChange={(t) => open({ ...base, type: t === "all" ? undefined : (t as RecordType), days: v.days, ...(rangeKey ? {} : { date: v.from }) })}>
        <TabsList className="h-12 w-full">
          <TabsTrigger value="feeding" className="text-[15px]">수유</TabsTrigger>
          <TabsTrigger value="diaper" className="text-[15px]">기저귀</TabsTrigger>
          <TabsTrigger value="weight" className="text-[15px]">몸무게</TabsTrigger>
          <TabsTrigger value="supplement" className="text-[15px]">영양제</TabsTrigger>
          <TabsTrigger value="all" className="text-[15px]">전체</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="기간">
        {RANGES.map((r) => {
          const on = rangeKey === String(r.days);
          return (
            <Button
              key={r.days}
              variant="ghost"
              className={cn("relative h-11 hover:bg-transparent", on && "font-semibold")}
              aria-pressed={on}
              onClick={() => open({ ...base, days: r.days })}
            >
              {on && <SegmentPill group={rangeGroup} className="bg-secondary dark:bg-secondary shadow-none" />}
              <span className="relative">{r.label}</span>
            </Button>
          );
        })}
      </div>

      {(!v.type || v.type === "feeding") && <FeedingSection key={`f-${v.from}-${v.days}`} v={v} days={days} />}
      {(v.type === "supplement" || days.some((d) => d.supplements.size > 0)) && <SupplementSection days={days} today={v.today} />}
      {!!v.nutrition?.length && (v.type !== "supplement" || v.days === 1) && <NutritionSection key={`n-${v.from}-${v.days}`} v={v} days={days} list={v.nutrition} />}
      {(!v.type || v.type === "diaper") && <DiaperSection v={v} days={days} />}
      {(v.type === "weight" || weights.length > 0) && <WeightSection key={`w-${v.from}-${v.days}`} v={v} weights={weights} />}

      <Card className="gap-0 py-0">
        <div className="px-4 py-3">
          <h2 className="font-semibold">{v.days === 1 ? `기록 ${v.records.length}건` : "날짜별"}</h2>
        </div>
        <Separator />
        <div key={`${v.type}-${v.from}-${v.days}`}>{body}</div>
      </Card>
    </>
  );
}
