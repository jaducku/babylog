import type { DiaryEntry } from "@babylog/core/diary-day";
import type { DayNutrition } from "@babylog/core/nutrition";
import type { Baby, DaySummary, Measurements, MeasureType, RecordRow, RecordType } from "@babylog/core/records";
import type { PlanItem, VaccinationRow, VaccinePlan } from "@babylog/core/vaccine-plan";
import type { PageId } from "@babylog/report/nav";

export type { Baby, DayNutrition, DaySummary, DiaryEntry, MeasureType, PageId, PlanItem, RecordRow, RecordType, VaccinationRow };
export type FeedKind = NonNullable<RecordRow["feed_kind"]>;
export type Side = NonNullable<RecordRow["side"]>;
export type DiaperKind = NonNullable<RecordRow["diaper_kind"]>;

/** Last record of each type. */
export type LastRecords = Record<Exclude<RecordType, "supplement">, RecordRow | null>;

/** Run a change, then load the screen again (for a baby and day). False when it failed; the error is shown above. */
export type Run = (fn: () => Promise<unknown>, after?: { baby?: string; date?: string }) => Promise<boolean>;

/** What every page gets: the data, and ways to change it, to look at another baby or day, and to open a page. */
export interface PageProps {
  data: Ready;
  run: Run;
  load: (o: { baby?: string; date?: string }) => void;
  open: (page: PageId) => void;
}

export interface Member { name: string | null; email: string | null; role: string }

export type Dashboard =
  | { now: string; me: { name: string | null }; family: null }
  | {
      now: string;
      me: { name: string | null };
      family: { name: string; timezone: string; role: string; members: Member[] };
      babies: Baby[];
      baby: Baby | null;
      today: string;
      date: string;
      /** Null when there is no baby yet. */
      last: LastRecords | null;
      today_summary: DaySummary;
      /** Minutes usually between two feedings / diapers. */
      usual: { feeding: number | null; diaper: number | null };
      /** Totals of the days around the chosen one: its month, and the weeks at its ends. */
      days: DaySummary[];
      /** The chosen day. */
      summary: DaySummary;
      records: RecordRow[];
      /** Minutes since the feeding before, by the id of a feeding of the chosen day. */
      gaps?: Record<string, number>;
      /** What was written in the diary about the chosen day. The memos of its records are read with it. */
      diary: DiaryEntry[];
      nutrition: DayNutrition | null;
      average_kcal: number | null;
      measures: Measurements;
      formula: { products: FormulaProduct[]; alerts: FormulaAlert[] };
      supplements: Supplement[];
      /** Medicines given in the last 7 days, oldest first. */
      doses: RecordRow[];
      /** National doses to see to now (past their window or in it). */
      vaccines: PlanItem[];
      vaccine_counts: VaccinePlan["counts"] | null;
      web_url: string | null;
    };

export type Ready = Extract<Dashboard, { family: object }>;

/** A supplement or a medicine the family gives; a usual dose is `serving` of its unit. */
export interface Supplement {
  id: string;
  name: string;
  kind: "supplement" | "medicine";
  unit: string;
  serving: number;
}

/** get_records result. */
export interface RecordsView {
  view: "records";
  type: RecordType | null;
  from: string;
  days: number;
  today: string;
  timezone: string;
  baby: Baby | null;
  babies: { id: string; name: string }[];
  summary: DaySummary[];
  /** Days with formula or supplements that have label values. */
  nutrition: DayNutrition[];
  records: RecordRow[];
  last: LastRecords | null;
}

export interface FormulaCan {
  id: string;
  product_id: string;
  status: "unopened" | "opened";
  expires_on: string | null;
  opened_on: string | null;
  use_by: string | null;
  days_left: number | null;
  price_won: number | null;
}

export interface FormulaProduct {
  id: string;
  name: string;
  catalog_code: string | null;
  kcal_per_100ml: number | null;
  use_within_days: number;
  memo: string | null;
  price_won: number | null;
  can_grams: number | null;
  serving_g: number | null;
  serving_ml: number | null;
  serving_basis: "water" | "finished" | null;
  current_price: number | null;
  cost_per_100ml: number | null;
  last_used_at: string | null;
  stock: number;
  opened: FormulaCan | null;
  cans: FormulaCan[];
}

export interface FormulaAlert {
  product_id: string;
  product: string;
  kind: "expired" | "use_soon" | "expiring" | "out_of_stock";
  text: string;
}

/** manage_formula result: the formula inventory screen. */
export interface FormulaView {
  view: "formula";
  message: string | null;
  today: string;
  products: FormulaProduct[];
  alerts: FormulaAlert[];
  /** manage_formula(catalog) search results, when the screen was opened by a search. */
  catalog?: CatalogItem[];
}

/** An entry of the global formula catalog (products sold in Korea). */
export interface CatalogItem {
  id: string;
  code: string;
  market: "kr" | "import";
  maker: string;
  brand: string;
  name: string;
  stage: string | null;
  age_from_months: number | null;
  age_to_months: number | null;
  form: "powder" | "stick" | "liquid";
  can_grams: number | null;
  serving_g: number | null;
  serving_ml: number | null;
  serving_basis: "water" | "finished" | null;
  use_within_days: number | null;
  origin_country: string | null;
  tags: string[];
  discontinued: boolean;
}

/** manage_vaccines result: the vaccination schedule. */
export interface VaccinesView extends VaccinePlan {
  view: "vaccines";
  message: string | null;
  baby: Baby;
  babies: { id: string; name: string }[];
  records: VaccinationRow[];
  optional: { code: string; name: string; disease: string; note: string | null }[];
}
