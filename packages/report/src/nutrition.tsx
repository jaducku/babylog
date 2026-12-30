import { ChevronDown, Flame } from "lucide-react";
import type { DayNutrition } from "@babylog/core/nutrition";
import { cn } from "@babylog/ui/utils";

/**
 * The day's intake from formula and supplements, in numbers: energy, the three macronutrients, and the few nutrients to watch.
 * `fold`: one line with the energy, which opens the rest when tapped (it works without a script).
 */
export function NutritionPanel({ n, soFar, average, fold = false }: { n: DayNutrition; soFar: boolean; average: number | null; fold?: boolean }) {
  const kcal = n.kcal != null && <span className="text-base font-semibold tabular-nums">{n.kcal.toLocaleString("ko-KR")}kcal</span>;
  const rest = <NutritionFacts n={n} />;
  if (fold) {
    return (
      <section aria-label="영양" className="bg-muted/50 rounded-lg border">
        <details data-fold className="group">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 [&::-webkit-details-marker]:hidden">
            <span className="text-muted-foreground flex items-center gap-2 text-[13px] font-medium">
              <Flame className="size-4" />
              영양 섭취{soFar && " · 지금까지"}
            </span>
            <span className="ml-auto">{kcal}</span>
            <ChevronDown aria-hidden="true" className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid grid-cols-1 gap-3 px-3 pb-3">
            {average != null && <p className="text-muted-foreground text-[13px] tabular-nums">지난 6일 평균 {average.toLocaleString("ko-KR")}kcal</p>}
            {rest}
          </div>
        </details>
      </section>
    );
  }
  return (
    <section aria-label="영양" className="bg-muted/50 grid grid-cols-1 gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 className="text-muted-foreground flex w-full items-center gap-2 text-[13px] font-medium">
          <Flame className="size-4" />
          영양 섭취{soFar && " · 오늘 지금까지"}
        </h3>
        {kcal}
        {average != null && <span className="text-muted-foreground text-[13px] tabular-nums">지난 6일 평균 {average.toLocaleString("ko-KR")}kcal</span>}
      </div>
      {rest}
    </section>
  );
}

function NutritionFacts({ n }: { n: DayNutrition }) {
  return (
    <>
      {n.macros.length > 0 && (
        <dl className="grid grid-cols-3 gap-2 tabular-nums">
          {n.macros.map((x) => (
            <div key={x.key}>
              <dt className="text-muted-foreground text-[13px]">{x.name}</dt>
              <dd className="font-semibold">{x.amount}</dd>
            </div>
          ))}
        </dl>
      )}
      {n.main.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 border-t pt-3 text-[15px] tabular-nums">
          {n.main.map((x) => (
            <div key={x.key} className="flex flex-wrap justify-between gap-x-2">
              <dt className="text-muted-foreground">{x.name}</dt>
              <dd className={cn("font-medium", x.over && "text-destructive")}>{x.amount}</dd>
              {x.over && <dd className="text-destructive w-full text-right text-[13px]">하루 상한 {x.over} 넘음</dd>}
            </div>
          ))}
        </dl>
      )}
      {n.left_out.length > 0 && <p className="text-muted-foreground text-[13px] leading-relaxed break-keep">계산에서 빠짐: {n.left_out.join(", ")}</p>}
    </>
  );
}
