import { CircleDashed, Ruler, Thermometer, Weight, type LucideIcon } from "lucide-react";
import { measureDelta, measureText } from "@babylog/core/format";
import { HIGH_TEMP_C, MEASURE_TYPES, MEASURES, TYPE_NAME, type Measurement, type Measurements, type MeasureType } from "@babylog/core/records";
import { cn } from "@babylog/ui/utils";
import { NavRow, type Go } from "./nav.js";

/**
 * What is measured over time (weight, temperature, height, head size): the latest of each as a
 * table, and one of them on its own with a line through every measurement and the last few listed.
 *
 * Positions are SVG attributes in percent (the site's CSP allows no inline
 * styles), so the line is drawn as segments rather than one path.
 */

export const MEASURE_ICON: Record<MeasureType, LucideIcon> = { weight: Weight, temperature: Thermometer, height: Ruler, head: CircleDashed };

export const isHigh = (type: MeasureType, value: number) => type === "temperature" && value >= HIGH_TEMP_C;

/** A value, in the warning colour with words beside it when it is a high temperature. */
export function MeasureValue({ type, value, className }: { type: MeasureType; value: number; className?: string }) {
  const high = isHigh(type, value);
  return (
    <span className={cn("font-semibold whitespace-nowrap tabular-nums", high && "text-destructive", className)}>
      {measureText(type, value)}
      {high && <span className="text-[13px] font-medium"> {HIGH_TEMP_C}℃ 이상</span>}
    </span>
  );
}

const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
const time = (r: Measurement) => Date.parse(`${r.local_date}T${r.local_time}:00Z`);
const pct = (v: number) => `${Math.round(v * 10000) / 100}%`;
const when = (r: Measurement, todayStr: string) => `${r.local_date === todayStr ? "오늘" : short(r.local_date)} ${r.local_time}`;

/** "5일 만에 +140g" / "같은 날 +0.4℃" */
function change(type: MeasureType, prev: Measurement, r: Measurement): string {
  const days = Math.round((Date.parse(r.local_date) - Date.parse(prev.local_date)) / 86_400_000);
  return `${days === 0 ? "같은 날" : `${days}일 만에`} ${measureDelta(type, r.value - prev.value)}`;
}

/** The latest of each kind, a line each that opens its page. */
export function MeasureTable({ measures, todayStr, to }: { measures: Measurements; todayStr: string; to: (type: MeasureType) => Go }) {
  return (
    <div data-measures className="divide-y">
      {MEASURE_TYPES.map((type) => {
        const last = measures[type].at(-1);
        const Icon = MEASURE_ICON[type];
        return (
          <NavRow
            key={type}
            page={type}
            go={to(type)}
            icon={<Icon className="text-chart-3" />}
            title={TYPE_NAME[type]}
            summary={
              last ? (
                <span className="grid justify-items-end gap-1">
                  <MeasureValue type={type} value={last.value} className={cn("text-[15px]", !isHigh(type, last.value) && "text-foreground")} />
                  <span>{when(last, todayStr)}</span>
                </span>
              ) : (
                "기록 없음"
              )
            }
          />
        );
      })}
    </div>
  );
}

const LISTED = 10;

/** One kind of measurement, oldest first: the latest and its change, the line, and the last ones in order of time. */
export function MeasureBody({ type, points, todayStr }: { type: MeasureType; points: Measurement[]; todayStr: string }) {
  const latest = points.at(-1);
  const prev = points.at(-2);
  if (!latest) return null;
  const listed = points.slice(-LISTED);
  return (
    <div className="grid grid-cols-1 gap-4">
      <div data-rise className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <MeasureValue type={type} value={latest.value} className="text-base" />
        <span className="text-muted-foreground text-[13px] tabular-nums">
          {when(latest, todayStr)}
          {prev && ` · 지난번 ${measureText(type, prev.value)}보다 ${change(type, prev, latest)}`}
        </span>
      </div>
      {points.length > 1 && <MeasureLine type={type} points={points} />}
      {points.length > 1 && (
        <div className="grid grid-cols-1 gap-2">
          <h3 className="text-muted-foreground text-[13px] font-medium">{points.length > LISTED ? `최근 기록 ${LISTED}개` : `기록 ${points.length}개`}</h3>
          <ul className="divide-y rounded-lg border text-[15px]">
            {listed.map((r) => {
              const before = points[points.indexOf(r) - 1];
              return (
                <li key={r.id} className="flex min-h-11 items-center gap-3 px-3 py-2 tabular-nums">
                  <span className="text-muted-foreground w-24 shrink-0">
                    {short(r.local_date)} {r.local_time}
                  </span>
                  <MeasureValue type={type} value={r.value} />
                  {before && <span className="text-muted-foreground ml-auto text-right text-[13px] break-keep">{change(type, before, r)}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The smallest range drawn, so small differences do not look like cliffs, and what the axis ends round to (stored units). */
const AXIS: Record<MeasureType, { span: number; round: number }> = {
  weight: { span: 200, round: 50 },
  temperature: { span: 2, round: 0.5 },
  height: { span: 20, round: 5 },
  head: { span: 20, round: 5 },
};

function MeasureLine({ type, points }: { type: MeasureType; points: Measurement[] }) {
  const values = points.map((p) => p.value);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const { round } = AXIS[type];
  const span = Math.max(AXIS[type].span, hi - lo);
  const yMin = Math.floor((lo - span * 0.15) / round) * round;
  const yMax = Math.ceil((hi + span * 0.15) / round) * round;
  const t0 = time(points[0]!);
  const t1 = time(points[points.length - 1]!);
  // 4% inset on both ends so the end points are not cut by the edge
  const x = (r: Measurement) => 0.04 + (t1 > t0 ? (time(r) - t0) / (t1 - t0) : 0.5) * 0.92;
  const y = (v: number) => 1 - (v - yMin) / (yMax - yMin);
  const label = (v: number) => (v / MEASURES[type].scale).toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  const name = TYPE_NAME[type];
  return (
    <div data-rise data-line={type} className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
      <div aria-hidden="true" className="text-muted-foreground flex h-32 flex-col justify-between text-[13px] tabular-nums sm:h-40">
        <span>{label(yMax)}</span>
        <span>{label(yMin)}</span>
      </div>
      <svg role="img" aria-label={`${name} 변화: ${measureText(type, values[0]!)}에서 ${measureText(type, values.at(-1)!)}`} className="bg-muted/40 block h-32 w-full rounded-lg sm:h-40">
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2="100%" y1={pct(f)} y2={pct(f)} className="stroke-border" strokeDasharray="2 3" />
        ))}
        {points.slice(1).map((p, i) => {
          const a = points[i]!;
          return <line key={p.id} x1={pct(x(a))} y1={pct(y(a.value))} x2={pct(x(p))} y2={pct(y(p.value))} className="stroke-chart-3" strokeWidth="2.5" strokeLinecap="round" />;
        })}
        {points.map((p) => (
          <circle key={p.id} data-pop cx={pct(x(p))} cy={pct(y(p.value))} r="4" strokeWidth="2" className={cn("fill-card", isHigh(type, p.value) ? "stroke-destructive" : "stroke-chart-3")}>
            <title>{`${p.local_date} ${p.local_time} ${measureText(type, p.value)}`}</title>
          </circle>
        ))}
      </svg>
      <div aria-hidden="true" className="text-muted-foreground col-start-2 flex justify-between text-[13px] tabular-nums">
        <span>{short(points[0]!.local_date)}</span>
        <span>{short(points.at(-1)!.local_date)}</span>
      </div>
    </div>
  );
}
