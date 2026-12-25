import { Flame } from "lucide-react";
import type { DayNutrition } from "@babylog/core/nutrition";
import { cn } from "@babylog/ui/utils";

/** The day's intake from formula and supplements, in numbers: energy, the three macronutrients, and the few nutrients to watch. */
export function NutritionPanel({ n, soFar, average }: { n: DayNutrition; soFar: boolean; average: number | null }) {
  return (
    <section aria-label="영양" className="bg-muted/50 grid grid-cols-1 gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 className="text-muted-foreground flex w-full items-center gap-1.5 text-xs font-medium">
          <Flame className="text-brand size-4" />
          영양 섭취{soFar && " · 오늘 지금까지"}
        </h3>
        {n.kcal != null && <span className="text-xl font-semibold tracking-tight tabular-nums">{n.kcal.toLocaleString("ko-KR")}kcal</span>}
        {average != null && <span className="text-muted-foreground text-xs tabular-nums">지난 6일 평균 {average.toLocaleString("ko-KR")}kcal</span>}
      </div>
      {n.macros.length > 0 && (
        <dl className="grid grid-cols-3 gap-2 tabular-nums">
          {n.macros.map((x) => (
            <div key={x.key}>
              <dt className="text-muted-foreground text-xs">{x.name}</dt>
              <dd className="font-semibold">{x.amount}</dd>
            </div>
          ))}
        </dl>
      )}
      {n.main.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 border-t pt-3 text-sm tabular-nums">
          {n.main.map((x) => (
            <div key={x.key} className="flex flex-wrap justify-between gap-x-2">
              <dt className="text-muted-foreground">{x.name}</dt>
              <dd className={cn("font-medium", x.over && "text-destructive")}>{x.amount}</dd>
              {x.over && <dd className="text-destructive w-full text-right text-xs">하루 상한 {x.over} 넘음</dd>}
            </div>
          ))}
        </dl>
      )}
      {n.left_out.length > 0 && <p className="text-muted-foreground text-xs leading-relaxed break-keep">계산에서 빠짐: {n.left_out.join(", ")}</p>}
    </section>
  );
}
