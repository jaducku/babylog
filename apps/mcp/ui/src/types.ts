export type FeedKind = "breast" | "formula" | "pumped";
export type Side = "left" | "right" | "both";
export type DiaperKind = "wet" | "dirty" | "both";
export type RecordType = "feeding" | "diaper" | "weight" | "supplement";

/** Last record of each type. */
export interface LastRecords {
  feeding: RecordRow | null;
  diaper: RecordRow | null;
  weight: RecordRow | null;
}

export interface Baby { id: string; name: string; birth_date: string | null }

export interface RecordRow {
  id: string;
  baby_id: string;
  baby_name: string;
  type: RecordType;
  at: string;
  local_time: string;
  local_date: string;
  feed_kind: FeedKind | null;
  side: Side | null;
  amount_ml: number | null;
  duration_min: number | null;
  diaper_kind: DiaperKind | null;
  stool_color: string | null;
  stool_texture: string | null;
  memo: string | null;
  formula_product_id: string | null;
  formula_name: string | null;
  formula_cost_won: number | null;
  weight_g: number | null;
  supplement_id: string | null;
  supplement_name: string | null;
  supplement_unit: string | null;
  dose: number | null;
  created_by_name: string | null;
}

export interface Summary {
  date: string;
  feedings: number;
  formula_ml: number;
  formula_cost: number;
  pumped_ml: number;
  breast_min: number;
  diapers: number;
  wet: number;
  dirty: number;
  weight_g: number | null;
}

/** A day's intake from formula and supplements (packages/core/src/nutrition.ts). */
export interface DayNutrition {
  date: string;
  ml: number;
  kcal: number | null;
  supplements: string[];
  kcal_per_kg: number | null;
  macros: { key: string; name: string; amount: string; grams: number }[];
  main: { key: string; name: string; amount: string; over: string | null }[];
  energy: { carb: number; protein: number; fat: number } | null;
  reference: string | null;
  checks: { key: string; name: string; amount: string; source: string | null; reference: string; percent: number; over: string | null }[];
  others: { key: string; name: string; amount: string; source: string | null }[];
  left_out: string[];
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
      last: LastRecords;
      summary: Summary;
      records: RecordRow[];
      nutrition?: DayNutrition | null;
      formula: { products: FormulaProduct[]; alerts: FormulaAlert[] };
      supplements?: Supplement[];
      /** National doses to see to now (past their window or in it). */
      vaccines?: PlanItem[];
    };

export type Ready = Extract<Dashboard, { family: object }>;

/** A supplement the family gives; a usual dose is `serving` of its unit. */
export interface Supplement {
  id: string;
  name: string;
  unit: string;
  serving: number;
}

/** get_records result: the feeding / diaper / weight / supplement report screen. */
export interface RecordsView {
  view: "records";
  type: RecordType | null;
  from: string;
  days: number;
  today: string;
  timezone: string;
  baby: { id: string; name: string } | null;
  babies: { id: string; name: string }[];
  summary: Summary[];
  /** Days with formula or supplements that have label values. */
  nutrition?: DayNutrition[];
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

// ------------------------------------------------------------------ vaccines

export type DoseStatus = "done" | "overdue" | "due" | "soon" | "later";

export interface VaccinationRow {
  id: string;
  baby_id: string;
  vaccine: string;
  dose: number | null;
  name: string | null;
  given_on: string;
  product: string | null;
  place: string | null;
  memo: string | null;
  created_by_name: string | null;
}

export interface PlanItem {
  key: string;
  vaccine: string;
  name: string;
  disease: string;
  dose: number;
  doses: number;
  when: string;
  status: DoseStatus;
  from: string | null;
  until: string | null;
  given: VaccinationRow | null;
  choice: string | null;
  note: string | null;
}

/** manage_vaccines result: the vaccination screen. */
export interface VaccinesView {
  view: "vaccines";
  message: string | null;
  baby: { id: string; name: string; birth_date: string | null };
  babies: { id: string; name: string }[];
  birth_date: string | null;
  today: string;
  items: PlanItem[];
  flu: { season: string; needed: number; given: VaccinationRow[]; status: "done" | "due" | "later" | "none"; from: string | null } | null;
  others: VaccinationRow[];
  counts: { done: number; overdue: number; due: number; soon: number; total_to_date: number; done_to_date: number };
  records: VaccinationRow[];
  optional: { code: string; name: string; disease: string; note: string | null }[];
}
