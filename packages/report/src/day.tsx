import type { DayNutrition } from "@babylog/core/nutrition";
import { shiftDate, type DaySummary, type RecordRow } from "@babylog/core/records";
import { DayTotals } from "./calendar.js";
import { NutritionPanel } from "./nutrition.js";
import { DayTrack, HourAxis } from "./rhythm.js";

/** "12월 25일 (금) · 오늘" */
export function dayLabel(date: string, todayStr: string): string {
  const [, m, d] = date.split("-").map(Number);
  const wd = "일월화수목금토"[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const rel = date === todayStr ? " · 오늘" : date === shiftDate(todayStr, -1) ? " · 어제" : "";
  return `${m}월 ${d}일 (${wd})${rel}`;
}

/** A day in figures, above its records: the 24-hour track, the totals and the intake. */
export function DayFigures({
  records,
  sum,
  nutrition,
  isToday,
  nowMin,
  averageKcal,
}: {
  records: RecordRow[];
  sum: DaySummary;
  nutrition: DayNutrition | null;
  isToday: boolean;
  /** Minutes into the family's day right now. */
  nowMin: number;
  /** Beside an unfinished today: what the days before it came to. */
  averageKcal: number | null;
}) {
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="grid grid-cols-1 gap-1">
        <DayTrack records={records} size="lg" nowMin={isToday ? nowMin : undefined} />
        <HourAxis />
      </div>
      <DayTotals sum={sum} />
      {nutrition && <NutritionPanel n={nutrition} soFar={isToday} average={averageKcal} />}
    </div>
  );
}
