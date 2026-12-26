import { ChevronDown, Weight } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { gramsDelta, kg } from "@babylog/core/format";
import type { RecordRow } from "@babylog/core/records";

/**
 * The baby's weight over time: the latest weighing, the change since the one
 * before, a line through every weighing, and the last few as a list.
 *
 * Positions are SVG attributes in percent (the site's CSP allows no inline
 * styles), so the line is drawn as segments rather than one path.
 */

const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
const time = (r: Weighing) => Date.parse(`${r.local_date}T${r.local_time}:00Z`);
const pct = (v: number) => `${Math.round(v * 10000) / 100}%`;

function daysBetween(a: Weighing, b: Weighing): number {
  return Math.round((Date.parse(b.local_date) - Date.parse(a.local_date)) / 86_400_000);
}

/** "5일 만에 +140g" / "같은 날 -20g" */
function change(prev: Weighing, r: Weighing): string {
  const d = daysBetween(prev, r);
  return `${d === 0 ? "같은 날" : `${d}일 만에`} ${gramsDelta(r.weight_g! - prev.weight_g!)}`;
}

/** What WeightBody reads of a record. */
export type Weighing = Pick<RecordRow, "id" | "at" | "local_date" | "local_time" | "weight_g">;

/** Weighings oldest first. */
export function WeightCard({ weights, todayStr }: { weights: RecordRow[]; todayStr: string }) {
  const points = weights.filter((w) => w.weight_g != null);
  const latest = points[points.length - 1];
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Weight className="text-chart-3 size-4" /> 몸무게
        </CardTitle>
        <CardDescription>
          {latest
            ? `${latest.local_date === todayStr ? "오늘" : short(latest.local_date)} ${latest.local_time}에 잰 몸무게${points.length > 1 ? ` · 지금까지 ${points.length}번` : ""}`
            : "아직 몸무게 기록이 없습니다. Claude에서 “몸무게 6.2kg 기록해줘”처럼 남기면 여기에 변화가 그려집니다."}
        </CardDescription>
      </CardHeader>
      {latest && (
        <CardContent>
          <WeightBody weights={points} />
        </CardContent>
      )}
    </Card>
  );
}

/** The latest weighing and its change, the line, and the last few folded. */
export function WeightBody({ weights }: { weights: Weighing[] }) {
  const points = weights.filter((w) => w.weight_g != null);
  const latest = points[points.length - 1];
  const prev = points[points.length - 2];
  if (!latest) return null;
  return (
        <div className="grid grid-cols-1 gap-4">
          <div data-rise className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-base font-semibold tabular-nums">{kg(latest.weight_g!)}</span>
            {prev && <span className="text-muted-foreground text-[13px] tabular-nums">지난번 {kg(prev.weight_g!)}보다 {change(prev, latest)}</span>}
          </div>
          {points.length > 1 && <WeightLine points={points} />}
          {points.length > 1 && (
            <details className="group rounded-lg border">
              <summary className="hover:bg-muted/50 flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
                최근 기록 {Math.min(5, points.length)}개
                <ChevronDown aria-hidden="true" className="text-muted-foreground size-4 transition-transform group-open:rotate-180" />
              </summary>
              <ul className="divide-y border-t text-[15px]">
                {points
                  .slice(-5)
                  .reverse()
                  .map((r) => {
                    const i = points.indexOf(r);
                    const before = points[i - 1];
                    return (
                      <li key={r.id} className="flex min-h-11 items-center gap-3 px-3 py-2 tabular-nums">
                        <span className="text-muted-foreground w-24 shrink-0">
                          {short(r.local_date)} {r.local_time}
                        </span>
                        <span className="font-semibold">{kg(r.weight_g!)}</span>
                        {before && <span className="text-muted-foreground ml-auto text-[13px]">{change(before, r)}</span>}
                      </li>
                    );
                  })}
              </ul>
            </details>
          )}
        </div>
  );
}

function WeightLine({ points }: { points: Weighing[] }) {
  const grams = points.map((p) => p.weight_g!);
  const lo = Math.min(...grams);
  const hi = Math.max(...grams);
  // at least 200 g of range, so small day-to-day differences do not look like cliffs
  const span = Math.max(200, hi - lo);
  const yMin = Math.floor((lo - span * 0.15) / 50) * 50;
  const yMax = Math.ceil((hi + span * 0.15) / 50) * 50;
  const t0 = time(points[0]!);
  const t1 = time(points[points.length - 1]!);
  // 4% inset on both ends so the end points are not cut by the edge
  const x = (r: Weighing) => 0.04 + (t1 > t0 ? (time(r) - t0) / (t1 - t0) : 0.5) * 0.92;
  const y = (g: number) => 1 - (g - yMin) / (yMax - yMin);
  const label = (g: number) => (g / 1000).toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return (
    <div data-rise data-weight className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
      <div aria-hidden="true" className="text-muted-foreground flex h-32 flex-col sm:h-40 justify-between text-[13px] tabular-nums">
        <span>{label(yMax)}</span>
        <span>{label(yMin)}</span>
      </div>
      <svg role="img" aria-label={`몸무게 변화: ${kg(points[0]!.weight_g!)}에서 ${kg(points[points.length - 1]!.weight_g!)}`} className="bg-muted/40 block h-32 w-full rounded-lg sm:h-40">
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2="100%" y1={pct(f)} y2={pct(f)} className="stroke-border" strokeDasharray="2 3" />
        ))}
        {points.slice(1).map((p, i) => {
          const a = points[i]!;
          return (
            <line
              key={p.id}
              x1={pct(x(a))}
              y1={pct(y(a.weight_g!))}
              x2={pct(x(p))}
              y2={pct(y(p.weight_g!))}
              className="stroke-chart-3"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          );
        })}
        {points.map((p) => (
          <circle key={p.id} data-pop cx={pct(x(p))} cy={pct(y(p.weight_g!))} r="4" strokeWidth="2" className="fill-card stroke-chart-3">
            <title>{`${p.local_date} ${p.local_time} ${kg(p.weight_g!)}`}</title>
          </circle>
        ))}
      </svg>
      <div aria-hidden="true" className="text-muted-foreground col-start-2 flex justify-between text-[13px] tabular-nums">
        <span>{short(points[0]!.local_date)}</span>
        <span>{short(points[points.length - 1]!.local_date)}</span>
      </div>
    </div>
  );
}
