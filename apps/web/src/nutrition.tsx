import { ChevronDown, Flame } from "lucide-react";
import { REFERENCE_NAME, type DayNutrition } from "@babylog/core/nutrition";
import { cn } from "@babylog/ui/utils";

/** Energy shares: carbohydrate, protein, fat. */
const SHARES = [
  { key: "carb", name: "탄수화물", fill: "fill-chart-1" },
  { key: "protein", name: "단백질", fill: "fill-chart-2" },
  { key: "fat", name: "지방", fill: "fill-chart-3" },
] as const;

/** One bar filled to `percent` of the reference intake; full from 100 on. */
function Meter({ percent, over }: { percent: number; over: boolean }) {
  return (
    <svg aria-hidden="true" className="block h-1.5 w-full">
      <rect width="100%" height="100%" rx="3" className="fill-muted" />
      {percent > 0 && <rect width={`${Math.min(100, percent)}%`} height="100%" rx="3" className={over ? "fill-destructive" : "fill-foreground/60"} />}
    </svg>
  );
}

/** The day's intake from formula and supplements: energy, where it comes from, and nutrients against the reference intakes. */
export function NutritionPanel({ n, soFar, average }: { n: DayNutrition; soFar: boolean; average: number | null }) {
  return (
    <section aria-label="영양" className="bg-muted/50 grid grid-cols-1 gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 className="text-muted-foreground flex w-full items-center gap-1.5 text-xs font-medium">
          <Flame className="text-brand size-4" />
          영양 섭취{soFar && " · 오늘 지금까지"}
        </h3>
        {n.kcal != null && <span className="text-xl font-semibold tracking-tight tabular-nums">{n.kcal.toLocaleString("ko-KR")}kcal</span>}
        <span className="text-muted-foreground text-xs tabular-nums">
          {[n.kcal_per_kg != null && `몸무게 1kg당 ${n.kcal_per_kg}kcal`, average != null && `지난 6일 하루 평균 ${average.toLocaleString("ko-KR")}kcal`]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>

      {n.energy && (
        <div className="grid grid-cols-1 gap-1.5">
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
          <ul className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums">
            {SHARES.map((s) => (
              <li key={s.key} className="inline-flex items-center gap-1">
                <svg aria-hidden="true" className="size-2">
                  <rect width="100%" height="100%" rx="2" className={s.fill} />
                </svg>
                {s.name} {n.energy![s.key]}%
              </li>
            ))}
          </ul>
        </div>
      )}

      {n.checks.length > 0 && (
        <ul className="grid grid-cols-1 gap-2.5">
          {n.checks.map((c) => (
            <li key={c.key} className="grid grid-cols-1 gap-1">
              <div className="flex items-baseline gap-2 text-sm tabular-nums">
                <span>{c.name}</span>
                <span className="text-muted-foreground text-xs">
                  {c.amount} / {c.reference}
                </span>
                <span className={cn("ml-auto font-medium", c.over && "text-destructive")}>{c.over ? `상한 ${c.over} 넘음` : `${c.percent.toLocaleString("ko-KR")}%`}</span>
              </div>
              <Meter percent={c.percent} over={c.over != null} />
              {c.source && <p className="text-muted-foreground text-xs tabular-nums">{c.source}</p>}
            </li>
          ))}
        </ul>
      )}

      {n.others.length > 0 && (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            다른 영양소 {n.others.length}가지
            <ChevronDown className="text-muted-foreground size-4 transition-transform group-open:rotate-180" />
          </summary>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm tabular-nums">
            {n.others.map((o) => (
              <div key={o.key} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{o.name}</dt>
                <dd>{o.amount}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      <p className="text-muted-foreground text-xs leading-relaxed break-keep">
        {n.left_out.length > 0 && `계산에서 빠짐: ${n.left_out.join(", ")}. `}
        분유와 영양제의 제품 표시값으로 계산했습니다.
        {n.reference && ` 비교 기준은 ${REFERENCE_NAME} ${n.reference}이며, 이유식은 들어 있지 않습니다. 분유는 철을 보강해 기준보다 높게 나올 수 있습니다.`}
      </p>
    </section>
  );
}
