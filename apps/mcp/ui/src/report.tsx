import { ChevronLeft, ChevronRight, Droplets, Milk } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Separator } from "@babylog/ui/components/separator";
import { Tabs, TabsList, TabsTrigger } from "@babylog/ui/components/tabs";
import { cn } from "@babylog/ui/utils";
import { COLORS, fmtDate, recordText, shiftDate } from "./labels";
import { AnimatedNumber, SegmentPill, SPRING, listItem, useGroupId } from "./motion";
import type { RecordRow, RecordsView } from "./types";

export type ReportArgs = { type?: "feeding" | "diaper"; days: number; date?: string; baby?: string };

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
  }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const r of v.records) {
    const d = byDate.get(r.local_date);
    if (!d) continue;
    if (r.type === "feeding") {
      d.feedings++;
      if (r.feed_kind === "breast") d.breastMin += r.duration_min ?? 0;
      else d.ml += r.amount_ml ?? 0;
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

function RecordList({ records, shared }: { records: RecordRow[]; shared: boolean }) {
  if (records.length === 0) return <p className="text-muted-foreground py-8 text-center text-sm">기록이 없어요</p>;
  return (
    <ul className="divide-y">
      {records.map((r, i) => (
        <m.li key={r.id} {...listItem(i)} className="flex min-h-12 items-center gap-3 px-4 py-3">
          <time className="text-muted-foreground w-11 shrink-0 text-sm tabular-nums">{r.local_time}</time>
          <span className="text-muted-foreground shrink-0 [&_svg]:size-4">{r.type === "feeding" ? <Milk /> : <Droplets />}</span>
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
  const title = v.type === "feeding" ? "수유 기록" : v.type === "diaper" ? "기저귀 기록" : "기록";
  const sorted = [...v.records].sort((a, b) => (a.at < b.at ? 1 : -1));
  const rangeGroup = useGroupId();

  let body: ReactNode;
  if (v.days === 1) {
    body = <RecordList records={sorted} shared={shared} />;
  } else {
    body = (
      <ul className="divide-y">
        {[...days].reverse().map((d, i) => (
          <m.li key={d.date} {...listItem(i)}>
            <button
              type="button"
              className="day hover:bg-muted/50 focus-visible:bg-muted/50 flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left outline-none"
              onClick={() => open({ ...base, days: 1, date: d.date })}
              aria-label={`${fmtDate(d.date, v.today)} 기록 보기`}
            >
              <span className="w-20 shrink-0 text-sm tabular-nums">{dayName(d.date, v.today)}</span>
              <span className={cn("min-w-0 flex-1 text-sm tabular-nums", d.feedings + d.diapers === 0 && "text-muted-foreground")}>
                {d.feedings + d.diapers === 0 ? "기록 없음" : dayLine(d, v.type)}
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

      <Tabs value={v.type ?? "all"} onValueChange={(t) => open({ ...base, type: t === "all" ? undefined : (t as "feeding" | "diaper"), days: v.days, ...(rangeKey ? {} : { date: v.from }) })}>
        <TabsList className="h-12 w-full">
          <TabsTrigger value="feeding" className="text-[15px]">수유</TabsTrigger>
          <TabsTrigger value="diaper" className="text-[15px]">기저귀</TabsTrigger>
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

      {v.type !== "diaper" && <FeedingSection key={`f-${v.from}-${v.days}`} v={v} days={days} />}
      {v.type !== "feeding" && <DiaperSection v={v} days={days} />}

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
