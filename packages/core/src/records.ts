/**
 * Records as data: their shape and the day totals. No database here, so the web app's
 * service worker can use it in the browser too. repo.ts reads and writes them.
 */

/** A baby's basic facts, the ones that do not change. What is measured over time are records (MEASURES). */
export interface Baby {
  id: string;
  name: string;
  birth_date: string | null;
  sex: Sex | null;
  birth_weight_g: number | null;
  birth_height_mm: number | null;
}

export const SEXES = ["female", "male"] as const;
export type Sex = (typeof SEXES)[number];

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
  /** Measurements: each kind of record fills its own column (MEASURES). */
  weight_g: number | null;
  temp_c: number | null;
  height_mm: number | null;
  head_mm: number | null;
  /** Supplement records: the product, and how much was given in its unit (방울, 포, ml). */
  supplement_id: string | null;
  /** What the product is: a supplement, or a medicine (same record type, named and counted apart). */
  supplement_kind: GivenKind | null;
  supplement_name: string | null;
  supplement_unit: string | null;
  dose: number | null;
  created_by_name: string | null;
}

/** What is given by the dose: a supplement with label values, or a medicine. */
export const GIVEN_KINDS = ["supplement", "medicine"] as const;
export type GivenKind = (typeof GIVEN_KINDS)[number];
export const GIVEN_NAME: Record<GivenKind, string> = { supplement: "영양제", medicine: "약" };
export const isMedicine = (r: Pick<RecordRow, "type" | "supplement_kind">) => r.type === "supplement" && r.supplement_kind === "medicine";

export const MEASURE_TYPES = ["weight", "temperature", "height", "head"] as const;
export type MeasureType = (typeof MEASURE_TYPES)[number];
export const RECORD_TYPES = ["feeding", "diaper", ...MEASURE_TYPES, "supplement"] as const;
export type RecordType = (typeof RECORD_TYPES)[number];
export const TYPE_NAME: Record<RecordType, string> = {
  feeding: "수유", diaper: "기저귀", weight: "몸무게", temperature: "체온", height: "키", head: "머리둘레", supplement: "영양제",
};

/**
 * What can be measured. A measurement is a record of its own type with the value in `column`,
 * stored in the column's unit; people and tools use `unit`, which is `scale` times larger.
 * `arg` is its name in the MCP tools; `min`/`max` are in `unit` and match the checks in db.ts.
 */
export const MEASURES = {
  weight: { column: "weight_g", arg: "weight_kg", unit: "kg", scale: 1000, min: 0.3, max: 30 },
  temperature: { column: "temp_c", arg: "temperature_c", unit: "℃", scale: 1, min: 30, max: 43 },
  height: { column: "height_mm", arg: "height_cm", unit: "cm", scale: 10, min: 20, max: 130 },
  head: { column: "head_mm", arg: "head_cm", unit: "cm", scale: 10, min: 20, max: 60 },
} as const satisfies Record<MeasureType, { column: keyof RecordRow; arg: string; unit: string; scale: number; min: number; max: number }>;

/** What a record is called: its type, or "약" for a medicine. */
export const recordName = (r: Pick<RecordRow, "type" | "supplement_kind">) => (isMedicine(r) ? GIVEN_NAME.medicine : TYPE_NAME[r.type]);

export const isMeasure = (type: unknown): type is MeasureType => (MEASURE_TYPES as readonly unknown[]).includes(type);

/** A value as people give it (6.24 kg, 36.8 ℃) in the unit it is stored in. */
export const toStored = (type: MeasureType, value: number): number =>
  type === "temperature" ? Math.round(value * 10) / 10 : Math.round(value * MEASURES[type].scale);

/** One measurement: when, the stored value, and what was noted with it. */
export interface Measurement {
  id: string;
  at: string;
  local_date: string;
  local_time: string;
  value: number;
  memo: string | null;
}

/** A baby's measurements by type, oldest first. */
export type Measurements = Record<MeasureType, Measurement[]>;

export function measurements(records: RecordRow[], last = Infinity): Measurements {
  const out: Measurements = { weight: [], temperature: [], height: [], head: [] };
  for (const r of records) {
    if (!isMeasure(r.type)) continue;
    const value = r[MEASURES[r.type].column];
    if (value != null) out[r.type].push({ id: r.id, at: r.at, local_date: r.local_date, local_time: r.local_time, value, memo: r.memo });
  }
  for (const type of MEASURE_TYPES) if (out[type].length > last) out[type] = out[type].slice(-last);
  return out;
}

/** From here on a temperature is pointed out on the screens. It is a mark, not a diagnosis. */
export const HIGH_TEMP_C = 38;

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
  /** What was measured: the day's last value, or the highest for the temperature, and how many times. */
  measures: Partial<Record<MeasureType, { value: number; times: number }>>;
  /** Supplements given, by name, with how many times. */
  supplements: Record<string, number>;
  /** Medicines given, by name, with how many times. */
  medicines: Record<string, number>;
}

export const emptySummary = (date: string): DaySummary => ({
  date, feedings: 0, formula_ml: 0, formula_cost: 0, pumped_ml: 0, breast_min: 0, diapers: 0, wet: 0, dirty: 0, measures: {}, supplements: {}, medicines: {},
});

/** The totals of each day with records, earliest day first. Records in order, oldest first. */
export function summarize(records: RecordRow[]): DaySummary[] {
  const byDate = new Map<string, DaySummary>();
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
    } else if (isMeasure(r.type)) {
      const value = r[MEASURES[r.type].column];
      const before = s.measures[r.type];
      if (value != null) {
        s.measures[r.type] = { value: before && r.type === "temperature" ? Math.max(before.value, value) : value, times: (before?.times ?? 0) + 1 };
      }
    } else if (r.type === "supplement") {
      const to = isMedicine(r) ? s.medicines : s.supplements;
      const name = r.supplement_name ?? recordName(r);
      to[name] = (to[name] ?? 0) + 1;
    } else {
      s.diapers++;
      if (r.diaper_kind === "wet" || r.diaper_kind === "both") s.wet++;
      if (r.diaper_kind === "dirty" || r.diaper_kind === "both") s.dirty++;
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** The latest record of a type, in records that are oldest first. */
export function latest(records: RecordRow[], type: RecordType): RecordRow | null {
  for (let i = records.length - 1; i >= 0; i--) if (records[i]!.type === type) return records[i]!;
  return null;
}

/** The amount a feeding starts from when there is none before it (ml). */
const FIRST_ML = 120;

/**
 * A feeding like the last one, which is what the next one usually is: the same kind and amount, the other breast.
 * The home's button records it in one tap (apps/web/src/quick.ts), and shows what it will be.
 */
export function nextFeeding(last: RecordRow | null): { feed_kind: "breast" | "formula" | "pumped"; side?: "left" | "right" | "both"; amount_ml?: number; duration_min?: number } {
  const kind = last?.feed_kind ?? "formula";
  if (kind !== "breast") return { feed_kind: kind, amount_ml: last?.amount_ml ?? FIRST_ML };
  const side = last?.side === "left" ? "right" : last?.side === "right" ? "left" : last?.side;
  // How long it took is not made up when the last one did not say.
  return { feed_kind: kind, side: side ?? undefined, duration_min: last?.duration_min ?? undefined };
}

/**
 * How long after the feeding before it each feeding began (minutes), by the feeding's id: from start to start,
 * also across midnight. The first of the records has none, and neither has a feeding a day or more after the
 * one before it (days that were not recorded lie between) or in the same minute as it.
 */
export function feedingGaps(records: RecordRow[]): Map<string, number> {
  const gaps = new Map<string, number>();
  const before = new Map<string, number>();
  const fed = records.filter((r) => r.type === "feeding").sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  for (const r of fed) {
    const at = new Date(r.at).getTime();
    const last = before.get(r.baby_id);
    const min = last == null ? 0 : Math.round((at - last) / 60_000);
    if (min >= 1 && min < 24 * 60) gaps.set(r.id, min);
    before.set(r.baby_id, at);
  }
  return gaps;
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
