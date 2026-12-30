import { ChevronDown, CircleDashed, MessageSquareText, Ruler, Tablets, Thermometer, Weight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { gramsDelta, measureDelta, measureText } from "@babylog/core/format";
import { HIGH_TEMP_C, MEASURE_TYPES, MEASURES, TYPE_NAME, type Measurement, type Measurements, type MeasureType, type RecordRow } from "@babylog/core/records";
import { cn } from "@babylog/ui/utils";
import { NavRow, type Go } from "./nav.js";

/**
 * What is measured over time (weight, temperature, height, head size): the latest of each as a
 * table with a small line of how it has gone, and one of them on its own.
 *
 * Growth (weight, height, head size) is read over months: the line starts at birth when the size at
 * birth is known, and the figures say how much was gained. A temperature is read over hours: the line
 * covers the last days on a scale that does not move, with 38℃ drawn in and the medicines given.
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

/** A moment of the family's day, as a number to place it by (the local time read as UTC). */
type Timed = Pick<Measurement, "local_date" | "local_time">;
const DAY = 86_400_000;
const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
const time = (r: Timed) => Date.parse(`${r.local_date}T${r.local_time}:00Z`);
const pct = (v: number) => `${Math.round(v * 10000) / 100}%`;
const when = (r: Timed, todayStr: string) => `${r.local_date === todayStr ? "오늘" : short(r.local_date)} ${r.local_time}`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** "5일 만에 +140g" / "같은 날 +0.4℃" */
function change(type: MeasureType, prev: Measurement, r: Measurement): string {
  const days = daysBetween(prev.local_date, r.local_date);
  return `${days === 0 ? "같은 날" : `${days}일 만에`} ${measureDelta(type, r.value - prev.value)}`;
}

/** A temperature is followed over these days; older readings stay in the list. */
const FEVER_DAYS = 3;

/** The readings a line is drawn through: all of them, or for a temperature the last days when there are enough. */
function charted(type: MeasureType, points: Measurement[]): { shown: Measurement[]; recent: boolean } {
  const last = points.at(-1);
  if (type !== "temperature" || !last) return { shown: points, recent: false };
  const recent = points.filter((p) => time(p) > time(last) - FEVER_DAYS * DAY);
  return recent.length > 1 ? { shown: recent, recent: true } : { shown: points.slice(-10), recent: false };
}

/** The scale of a line: fixed for a temperature, so two days can be compared; around the values otherwise. */
function scale(type: MeasureType, values: number[]): { yMin: number; yMax: number } {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  if (type === "temperature") return { yMin: Math.min(36, Math.floor((lo - 0.2) * 2) / 2), yMax: Math.max(38.5, Math.ceil((hi + 0.2) * 2) / 2) };
  const { round } = AXIS[type];
  const span = Math.max(AXIS[type].span, hi - lo);
  return { yMin: Math.floor((lo - span * 0.15) / round) * round, yMax: Math.ceil((hi + span * 0.15) / round) * round };
}

/** The smallest range drawn, so small differences do not look like cliffs, and what the axis ends round to (stored units). */
const AXIS: Record<Exclude<MeasureType, "temperature">, { span: number; round: number }> = {
  weight: { span: 200, round: 50 },
  height: { span: 20, round: 5 },
  head: { span: 20, round: 5 },
};

/** How a measurement has gone, small enough for a line of a table. */
export function Spark({ type, points }: { type: MeasureType; points: Measurement[] }) {
  const { shown } = charted(type, points.slice(-12));
  if (shown.length < 2) return null;
  const { yMin, yMax } = scale(type, shown.map((p) => p.value));
  const [t0, t1] = [time(shown[0]!), time(shown.at(-1)!)];
  const at = (p: Measurement) => [3 + (t1 > t0 ? (time(p) - t0) / (t1 - t0) : 0.5) * 58, 21 - ((p.value - yMin) / (yMax - yMin)) * 18] as const;
  const end = at(shown.at(-1)!);
  const high = isHigh(type, shown.at(-1)!.value);
  return (
    <svg data-spark data-glance viewBox="0 0 64 24" aria-hidden="true" className="h-6 w-16 shrink-0">
      <polyline
        data-draw
        pathLength="100"
        strokeDasharray="100"
        points={shown.map((p) => at(p).map((v) => Math.round(v * 10) / 10).join(",")).join(" ")}
        fill="none"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-chart-3"
      />
      <circle cx={Math.round(end[0] * 10) / 10} cy={Math.round(end[1] * 10) / 10} r="2.5" data-pop className={high ? "fill-destructive" : "fill-chart-3"} />
    </svg>
  );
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
                <>
                  <Spark type={type} points={measures[type]} />
                  <span className="grid justify-items-end gap-1">
                    <MeasureValue type={type} value={last.value} className={cn("text-[15px]", !isHigh(type, last.value) && "text-foreground")} />
                    <span>{when(last, todayStr)}</span>
                  </span>
                </>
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

/** What the baby was at birth, for the kinds that have it (weight, height). */
export interface Birth {
  date: string | null;
  value: number;
}

/** The size at birth of a kind of measurement, from the baby's basic facts. */
export function birthOf(type: MeasureType, baby: { birth_date: string | null; birth_weight_g: number | null; birth_height_mm: number | null }): Birth | null {
  const value = type === "weight" ? baby.birth_weight_g : type === "height" ? baby.birth_height_mm : null;
  return value != null ? { date: baby.birth_date, value } : null;
}

/** A figure beside the line: what it is, the number, and what the number is over. */
function Stat({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return (
    <div className="grid min-w-0 flex-1 content-start gap-1 px-3 py-2">
      <dt className="text-muted-foreground text-[13px]">{label}</dt>
      <dd className="text-[15px] font-semibold break-keep tabular-nums">{children}</dd>
      {note && <dd className="text-muted-foreground text-[13px] break-keep tabular-nums">{note}</dd>}
    </div>
  );
}

/**
 * One kind of measurement, oldest first: the latest, the figures that matter for it, the line, and the last
 * ones in order of time (`listed` of them). `birth` starts a growth line; `doses` are the medicines given, shown with a temperature.
 * A measurement with a memo says so and unfolds it when tapped.
 */
export function MeasureBody({
  type,
  points,
  todayStr,
  birth,
  doses = [],
  listed: most = LISTED,
}: {
  type: MeasureType;
  points: Measurement[];
  todayStr: string;
  birth?: Birth | null;
  doses?: RecordRow[];
  listed?: number;
}) {
  const latest = points.at(-1);
  const prev = points.at(-2);
  if (!latest) return null;
  const fever = type === "temperature";
  const { shown, recent } = charted(type, points);
  // The line of a growth starts at birth, when that is known and earlier than the first measurement.
  const born: Measurement | null =
    !fever && birth?.date && birth.date < points[0]!.local_date ? { id: "birth", at: birth.date, local_date: birth.date, local_time: "00:00", value: birth.value, memo: null } : null;
  const line = born ? [born, ...shown] : shown;
  const from = time(line[0]!);
  const given = fever ? doses.filter((d) => time(d) >= from - DAY / 4 && time(d) <= time(latest) + DAY / 4) : [];
  const listed = [...points.slice(-most).map((r) => ({ r, dose: null })), ...given.map((dose) => ({ r: null, dose }))].sort(
    (a, b) => time(a.r ?? a.dose!) - time(b.r ?? b.dose!),
  );
  const values = shown.map((p) => p.value);
  const gap = prev ? daysBetween(prev.local_date, latest.local_date) : 0;
  return (
    <div className="grid grid-cols-1 gap-4">
      <div data-rise className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <MeasureValue type={type} value={latest.value} className="text-base" />
        <span className="text-muted-foreground text-[13px] tabular-nums">{when(latest, todayStr)}</span>
      </div>
      {(prev || birth) && (
        <dl data-stats className="flex divide-x rounded-lg border">
          {fever ? (
            <>
              <Stat label={recent ? `최근 ${FEVER_DAYS}일 최고` : "최고"} note={`${shown.length}번 잼`}>
                <MeasureValue type={type} value={Math.max(...values)} />
              </Stat>
              <Stat label="최저">{measureText(type, Math.min(...values))}</Stat>
            </>
          ) : (
            <>
              {prev && (
                <Stat label="지난번보다" note={gap === 0 ? "같은 날" : `${gap}일 만`}>
                  {measureDelta(type, latest.value - prev.value)}
                </Stat>
              )}
              {prev && type === "weight" && gap > 0 && (
                <Stat label="하루 평균" note="지난번 이후">
                  {gramsDelta(Math.round((latest.value - prev.value) / gap))}
                </Stat>
              )}
              {birth && (
                <Stat label="출생 때보다" note={birth.date ? `${daysBetween(birth.date, latest.local_date)}일 동안` : measureText(type, birth.value)}>
                  {measureDelta(type, latest.value - birth.value)}
                </Stat>
              )}
            </>
          )}
        </dl>
      )}
      {line.length > 1 && <MeasureLine type={type} points={line} doses={given} />}
      {/* One measurement alone is already the figure above, unless it has a memo: that is shown only here. */}
      {(listed.length > 1 || listed.some((x) => x.r?.memo)) && (
        <div className="grid grid-cols-1 gap-2">
          <h3 className="text-muted-foreground text-[13px] font-medium">{points.length > most ? `최근 기록 ${most}개` : `기록 ${points.length}개`}</h3>
          <ul className="divide-y rounded-lg border text-[15px]">
            {listed.map(({ r, dose }) => {
              if (dose) {
                return (
                  <li key={dose.id} data-dose className="text-muted-foreground flex min-h-11 items-center gap-3 px-3 py-2 tabular-nums">
                    <span className="w-24 shrink-0">
                      {short(dose.local_date)} {dose.local_time}
                    </span>
                    <Tablets aria-hidden="true" className="size-4 shrink-0" />
                    <span className="min-w-0 break-keep">
                      {dose.supplement_name}
                      {dose.dose != null && ` ${dose.dose}${dose.supplement_unit ?? ""}`}
                    </span>
                  </li>
                );
              }
              const before = points[points.indexOf(r) - 1];
              const row = "flex min-h-11 items-center gap-3 px-3 py-2 tabular-nums";
              const line = (
                <>
                  <span className="text-muted-foreground w-24 shrink-0">
                    {short(r.local_date)} {r.local_time}
                  </span>
                  <MeasureValue type={type} value={r.value} />
                  {r.memo && (
                    <span className="text-muted-foreground inline-flex shrink-0 items-center gap-1 text-[13px] whitespace-nowrap">
                      <MessageSquareText aria-hidden="true" className="size-3" />
                      메모
                    </span>
                  )}
                  <span className="text-muted-foreground ml-auto text-right text-[13px] break-keep">{before && change(type, before, r)}</span>
                </>
              );
              return r.memo ? (
                <li key={r.id} data-memo>
                  <details data-fold className="group">
                    <summary className={cn(row, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
                      {line}
                      <ChevronDown aria-hidden="true" className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180" />
                    </summary>
                    <p className="text-foreground/80 px-3 pb-3 text-[15px] break-words whitespace-pre-wrap">{r.memo}</p>
                  </details>
                </li>
              ) : (
                <li key={r.id} className={row}>
                  {line}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function MeasureLine({ type, points, doses }: { type: MeasureType; points: Measurement[]; doses: RecordRow[] }) {
  const fever = type === "temperature";
  const values = points.map((p) => p.value);
  const { yMin, yMax } = scale(type, values);
  // The line runs from the first to the last of what is on it: a medicine given before the first reading
  // or after the last one widens it, so each mark stands at its own time.
  const shown: (Timed & { id: string })[] = [...points, ...doses].sort((a, b) => time(a) - time(b));
  const first = shown[0]!;
  const last = shown.at(-1)!;
  const [t0, t1] = [time(first), time(last)];
  // 4% inset on both ends so the end points are not cut by the edge
  const xAt = (t: number) => 0.04 + (t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0.5) * 0.92;
  const x = (r: Timed) => xAt(time(r));
  const y = (v: number) => 1 - (v - yMin) / (yMax - yMin);
  const label = (v: number) => (v / MEASURES[type].scale).toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  const name = TYPE_NAME[type];
  // A temperature's days are told apart by a line at each midnight.
  const nights = fever ? Array.from({ length: Math.floor(t1 / DAY) - Math.floor(t0 / DAY) }, (_, i) => (Math.floor(t0 / DAY) + i + 1) * DAY) : [];
  const edge = (r: Timed & { id: string }) => (r.id === "birth" ? `출생 ${short(r.local_date)}` : fever ? `${short(r.local_date)} ${r.local_time}` : short(r.local_date));
  return (
    <div data-rise data-line={type} className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
      <svg aria-hidden="true" className="h-32 w-8 overflow-visible text-[13px] tabular-nums sm:h-40">
        <text x="100%" y="0" dy="1em" textAnchor="end" className="fill-muted-foreground">
          {label(yMax)}
        </text>
        {fever && (
          <text x="100%" y={pct(y(HIGH_TEMP_C))} dy="0.35em" textAnchor="end" className="fill-destructive">
            {HIGH_TEMP_C}
          </text>
        )}
        <text x="100%" y="100%" textAnchor="end" className="fill-muted-foreground">
          {label(yMin)}
        </text>
      </svg>
      <svg role="img" aria-label={`${name} 변화: ${measureText(type, values[0]!)}에서 ${measureText(type, values.at(-1)!)}`} className="bg-muted/40 block h-32 w-full rounded-lg sm:h-40">
        {fever
          ? nights.map((t) => <line key={t} x1={pct(xAt(t))} x2={pct(xAt(t))} y1="0" y2="100%" className="stroke-border" />)
          : [0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2="100%" y1={pct(f)} y2={pct(f)} className="stroke-border" strokeDasharray="2 3" />)}
        {fever && (
          <line data-high-line x1="0" x2="100%" y1={pct(y(HIGH_TEMP_C))} y2={pct(y(HIGH_TEMP_C))} className="stroke-destructive/60" strokeDasharray="4 3" />
        )}
        {doses.map((d) => (
          <g key={d.id} data-dose-mark>
            <line x1={pct(x(d))} x2={pct(x(d))} y1="12%" y2="100%" className="stroke-foreground/50" strokeDasharray="1 3" strokeLinecap="round" strokeWidth="1.5" />
            <circle cx={pct(x(d))} cy="8%" r="3" className="fill-foreground/60" />
            <title>{`${d.local_date} ${d.local_time} ${d.supplement_name ?? "약"}${d.dose != null ? ` ${d.dose}${d.supplement_unit ?? ""}` : ""}`}</title>
          </g>
        ))}
        {points.slice(1).map((p, i) => {
          const a = points[i]!;
          return <line key={p.id} x1={pct(x(a))} y1={pct(y(a.value))} x2={pct(x(p))} y2={pct(y(p.value))} className="stroke-chart-3" strokeWidth="2.5" strokeLinecap="round" />;
        })}
        {points.map((p) => (
          <circle key={p.id} data-pop cx={pct(x(p))} cy={pct(y(p.value))} r="4" strokeWidth="2" className={cn("fill-card", isHigh(type, p.value) ? "stroke-destructive" : "stroke-chart-3")}>
            <title>{`${p.id === "birth" ? "출생 " : ""}${p.local_date}${p.id === "birth" ? "" : ` ${p.local_time}`} ${measureText(type, p.value)}`}</title>
          </circle>
        ))}
      </svg>
      <div aria-hidden="true" className="text-muted-foreground col-start-2 flex justify-between gap-2 text-[13px] tabular-nums">
        <span>{edge(first)}</span>
        <span>{edge(last)}</span>
      </div>
      {doses.length > 0 && (
        <p className="text-muted-foreground col-start-2 flex items-center gap-1 text-[13px]">
          <Tablets aria-hidden="true" className="size-4 shrink-0" />
          점선은 약을 먹인 시각이에요.
        </p>
      )}
    </div>
  );
}
