import type { DayNutrition } from "@babylog/core/nutrition";
import { shiftDate, type DaySummary, type RecordRow } from "@babylog/core/records";
import { DayTotals } from "./calendar.js";
import { NutritionPanel } from "./nutrition.js";
import { FeedLine } from "./feed-line.js";

/** "12월 25일 (금) · 오늘" */
export function dayLabel(date: string, todayStr: string): string {
  const [, m, d] = date.split("-").map(Number);
  const wd = "일월화수목금토"[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const rel = date === todayStr ? " · 오늘" : date === shiftDate(todayStr, -1) ? " · 어제" : "";
  return `${m}월 ${d}일 (${wd})${rel}`;
}

/**
 * A day of feedings and diapers in figures: the totals (how often a diaper was changed is what matters of the
 * diapers, not when), the intake, and the feedings as moments down the line of the day. A day with nothing
 * recorded keeps the line: it stands empty and says so.
 */
export function DayFigures({
  records,
  sum,
  nutrition,
  isToday,
  nowMin,
  gaps,
  averageKcal,
}: {
  records: RecordRow[];
  sum: DaySummary;
  nutrition: DayNutrition | null;
  isToday: boolean;
  /** Minutes into the family's day right now (FeedLine). */
  nowMin?: number;
  /** Minutes since the feeding before, by the id of a feeding (feedingGaps). */
  gaps: Map<string, number>;
  /** Beside an unfinished today: what the days before it came to. */
  averageKcal: number | null;
}) {
  return (
    <div className="grid grid-cols-1 gap-3">
      {records.length > 0 && <DayTotals sum={sum} />}
      {nutrition && <NutritionPanel fold n={nutrition} soFar={isToday} average={averageKcal} />}
      <FeedLine records={records} gaps={gaps} isToday={isToday} nowMin={nowMin} />
    </div>
  );
}
