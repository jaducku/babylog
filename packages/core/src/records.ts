/**
 * Records as data: their shape and the day totals. No database here, so the web app's
 * service worker can use it in the browser too. repo.ts reads and writes them.
 */

export interface Baby {
  id: string;
  name: string;
  birth_date: string | null;
}

export interface RecordRow {
  id: string;
  baby_id: string;
  baby_name: string;
  type: RecordType;
  at: string;
  local_time: string;
  local_date: string;
  feed_kind: "breast" | "formula" | "pumped" | null;
  side: "left" | "right" | "both" | null;
  amount_ml: number | null;
  duration_min: number | null;
  diaper_kind: "wet" | "dirty" | "both" | null;
  stool_color: string | null;
  stool_texture: string | null;
  memo: string | null;
  formula_product_id: string | null;
  formula_name: string | null;
  /** What this formula feeding cost (won), from the product's price, can size and mixing ratio when logged. */
  formula_cost_won: number | null;
  /** Weight in grams (weight records only). */
  weight_g: number | null;
  /** Supplement records: the product, and how much was given in its unit (방울, 포, ml). */
  supplement_id: string | null;
  supplement_name: string | null;
  supplement_unit: string | null;
  dose: number | null;
  created_by_name: string | null;
}

export const RECORD_TYPES = ["feeding", "diaper", "weight", "supplement"] as const;
export type RecordType = (typeof RECORD_TYPES)[number];
export const TYPE_NAME: Record<RecordType, string> = { feeding: "수유", diaper: "기저귀", weight: "몸무게", supplement: "영양제" };

/** "YYYY-MM-DD" moved by whole days. */
export function shiftDate(date: string, days: number): string {
  const t = new Date(`${date}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

export interface DaySummary {
  date: string;
  feedings: number;
  formula_ml: number;
  /** Cost of the day's formula feedings that have a cost (won). */
  formula_cost: number;
  pumped_ml: number;
  breast_min: number;
  diapers: number;
  wet: number;
  dirty: number;
  /** The day's last weighing (grams), if any. */
  weight_g: number | null;
  /** Supplements given, by name, with how many times. */
  supplements: Record<string, number>;
}

export const emptySummary = (date: string): DaySummary => ({
  date, feedings: 0, formula_ml: 0, formula_cost: 0, pumped_ml: 0, breast_min: 0, diapers: 0, wet: 0, dirty: 0, weight_g: null, supplements: {},
});

export function summarize(records: RecordRow[]): DaySummary[] {
  const byDate = new Map<string, DaySummary>();
  const weighedAt = new Map<string, number>();
  for (const r of records) {
    let s = byDate.get(r.local_date);
    if (!s) {
      s = emptySummary(r.local_date);
      byDate.set(r.local_date, s);
    }
    if (r.type === "feeding") {
      s.feedings++;
      if (r.feed_kind === "formula") {
        s.formula_ml += r.amount_ml ?? 0;
        s.formula_cost += r.formula_cost_won ?? 0;
      }
      if (r.feed_kind === "pumped") s.pumped_ml += r.amount_ml ?? 0;
      if (r.feed_kind === "breast") s.breast_min += r.duration_min ?? 0;
    } else if (r.type === "weight") {
      // the day's last weighing, whatever order the records come in
      const t = new Date(r.at).getTime();
      if (t >= (weighedAt.get(r.local_date) ?? -Infinity)) {
        weighedAt.set(r.local_date, t);
        s.weight_g = r.weight_g;
      }
    } else if (r.type === "supplement") {
      const name = r.supplement_name ?? TYPE_NAME.supplement;
      s.supplements[name] = (s.supplements[name] ?? 0) + 1;
    } else {
      s.diapers++;
      if (r.diaper_kind === "wet" || r.diaper_kind === "both") s.wet++;
      if (r.diaper_kind === "dirty" || r.diaper_kind === "both") s.dirty++;
    }
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** The usual gap between records of one type (median, minutes), or null when there are too few to say. */
export function usualGap(records: RecordRow[], type: RecordRow["type"]): number | null {
  const times = records
    .filter((r) => r.type === type)
    .map((r) => new Date(r.at).getTime())
    .sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const min = (times[i]! - times[i - 1]!) / 60_000;
    // Same-minute doubles and gaps across missing days say nothing about the rhythm.
    if (min >= 10 && min <= 12 * 60) gaps.push(min);
  }
  if (gaps.length < 4) return null;
  gaps.sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  return Math.round(gaps.length % 2 ? gaps[mid]! : (gaps[mid - 1]! + gaps[mid]!) / 2);
}
