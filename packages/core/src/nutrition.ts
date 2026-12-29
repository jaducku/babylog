import { type RecordRow, shiftDate } from "./records.js";

/**
 * Nutrition from formula milk and supplements: which nutrients are kept, what a day adds up to,
 * and how that compares with the reference intakes for the baby's age.
 * No database here: the web app's service worker computes it on the device too.
 *
 * Only products with label values count. Breast milk has no measured values, so it is reported as
 * left out rather than estimated.
 */

type Group = "macro" | "mineral" | "vitamin";

interface NutrientDef {
  key: string;
  name: string;
  unit: "g" | "mg" | "µg";
  group: Group;
  /** Most that 100ml of any formula could hold: catches a wrong unit when values are typed in. */
  max: number;
}

/** Values are per 100ml of milk made as the label says. Vitamin A is µg RE, vitamin E mg α-TE. */
export const NUTRIENTS = [
  { key: "protein_g", name: "단백질", unit: "g", group: "macro", max: 10 },
  { key: "fat_g", name: "지방", unit: "g", group: "macro", max: 20 },
  { key: "carb_g", name: "탄수화물", unit: "g", group: "macro", max: 30 },
  { key: "fiber_g", name: "식이섬유", unit: "g", group: "macro", max: 5 },
  { key: "dha_mg", name: "DHA", unit: "mg", group: "macro", max: 100 },
  { key: "calcium_mg", name: "칼슘", unit: "mg", group: "mineral", max: 400 },
  { key: "phosphorus_mg", name: "인", unit: "mg", group: "mineral", max: 300 },
  { key: "iron_mg", name: "철", unit: "mg", group: "mineral", max: 5 },
  { key: "zinc_mg", name: "아연", unit: "mg", group: "mineral", max: 4 },
  { key: "sodium_mg", name: "나트륨", unit: "mg", group: "mineral", max: 200 },
  { key: "potassium_mg", name: "칼륨", unit: "mg", group: "mineral", max: 400 },
  { key: "chloride_mg", name: "염소", unit: "mg", group: "mineral", max: 300 },
  { key: "magnesium_mg", name: "마그네슘", unit: "mg", group: "mineral", max: 50 },
  { key: "copper_mg", name: "구리", unit: "mg", group: "mineral", max: 0.5 },
  { key: "iodine_ug", name: "요오드", unit: "µg", group: "mineral", max: 100 },
  { key: "selenium_ug", name: "셀레늄", unit: "µg", group: "mineral", max: 20 },
  { key: "vitamin_a_ug", name: "비타민 A", unit: "µg", group: "vitamin", max: 400 },
  { key: "vitamin_d_ug", name: "비타민 D", unit: "µg", group: "vitamin", max: 15 },
  { key: "vitamin_e_mg", name: "비타민 E", unit: "mg", group: "vitamin", max: 10 },
  { key: "vitamin_k_ug", name: "비타민 K", unit: "µg", group: "vitamin", max: 50 },
  { key: "vitamin_c_mg", name: "비타민 C", unit: "mg", group: "vitamin", max: 80 },
  { key: "vitamin_b1_mg", name: "비타민 B1", unit: "mg", group: "vitamin", max: 1 },
  { key: "vitamin_b2_mg", name: "비타민 B2", unit: "mg", group: "vitamin", max: 2 },
  { key: "niacin_mg", name: "나이아신", unit: "mg", group: "vitamin", max: 8 },
  { key: "vitamin_b6_mg", name: "비타민 B6", unit: "mg", group: "vitamin", max: 1 },
  { key: "folate_ug", name: "엽산", unit: "µg", group: "vitamin", max: 150 },
  { key: "vitamin_b12_ug", name: "비타민 B12", unit: "µg", group: "vitamin", max: 3 },
  { key: "biotin_ug", name: "비오틴", unit: "µg", group: "vitamin", max: 30 },
  { key: "pantothenic_mg", name: "판토텐산", unit: "mg", group: "vitamin", max: 5 },
  { key: "choline_mg", name: "콜린", unit: "mg", group: "vitamin", max: 100 },
] as const satisfies readonly NutrientDef[];

export type NutrientKey = (typeof NUTRIENTS)[number]["key"];
export type Nutrients = Partial<Record<NutrientKey, number>>;

/** What 100ml of a formula holds, from its catalog entry. */
export interface Food {
  kcal: number;
  nutrients: Nutrients;
}

const DEF = new Map<string, NutrientDef>(NUTRIENTS.map((n) => [n.key, n]));

/** Energy-giving nutrients are read from formula only: a supplement holds next to none. */
const ENERGY_KEYS = ["protein_g", "fat_g", "carb_g", "fiber_g"] as const;
type EnergyKey = (typeof ENERGY_KEYS)[number];

export type SupplementKey = Exclude<NutrientKey, EnergyKey> | "probiotics_cfu";
export type SupplementNutrients = Partial<Record<SupplementKey, number>>;

/**
 * What a supplement's label may state per serving. `max` catches a wrong unit (400 IU of vitamin D
 * typed as 400µg), not an overdose: that is what the upper intakes are for.
 */
export const SUPPLEMENT_NUTRIENTS: readonly { key: SupplementKey; name: string; unit: string; max: number }[] = [
  ...NUTRIENTS.filter((n): n is Extract<(typeof NUTRIENTS)[number], { key: Exclude<NutrientKey, EnergyKey> }> => !(ENERGY_KEYS as readonly string[]).includes(n.key)).map(
    (n) => ({ key: n.key, name: n.name, unit: n.unit, max: n.key === "vitamin_d_ug" ? 100 : n.max * 20 }),
  ),
  { key: "probiotics_cfu", name: "유산균", unit: "억 CFU", max: 5000 },
];

/** What one serving of a supplement holds; a serving is so many of the product's unit. */
export interface SupplementFood {
  serving: number;
  nutrients: SupplementNutrients;
}

/** What is wrong with a supplement's label values, if anything. */
export function supplementProblems(n: Record<string, unknown> | null): string[] {
  return Object.entries(n ?? {}).flatMap(([k, v]) => {
    const def = SUPPLEMENT_NUTRIENTS.find((x) => x.key === k);
    if (!def) return [`'${k}'은(는) 쓸 수 없는 성분입니다. 가능한 이름: ${SUPPLEMENT_NUTRIENTS.map((x) => x.key).join(", ")}`];
    if (typeof v !== "number" || !(v >= 0 && v <= def.max)) return [`${def.name} ${v}${def.unit}: 1회분은 0~${def.max}${def.unit} 사이여야 합니다. 단위를 확인하세요.`];
    return [];
  });
}

/** Energy from protein, fat, carbohydrate and fibre (4 / 9 / 4 / 2 kcal per g), or null when one of the first three is unknown. */
function energyOf(n: Nutrients): number | null {
  if (n.protein_g == null || n.fat_g == null || n.carb_g == null) return null;
  return 4 * n.protein_g + 9 * n.fat_g + 4 * n.carb_g + 2 * (n.fiber_g ?? 0);
}

/** What is wrong with a formula's label values, if anything. */
export function nutrientProblems(kcal: number | null, n: Nutrients | null): string[] {
  if (!n || Object.keys(n).length === 0) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(n)) {
    const def = DEF.get(k);
    if (!def) out.push(`nutrient '${k}' must be one of ${NUTRIENTS.map((x) => x.key).join("/")}`);
    else if (typeof v !== "number" || !(v >= 0 && v <= def.max)) out.push(`${k} ${v} is not in 0..${def.max} (per 100ml of prepared milk)`);
  }
  if (kcal == null) out.push("nutrients need kcal_per_100ml");
  const energy = energyOf(n);
  if (kcal != null && energy != null && Math.abs(energy - kcal) > kcal * 0.15) {
    out.push(`kcal_per_100ml ${kcal} does not match protein, fat and carbohydrate (about ${Math.round(energy)}kcal); check that all are per 100ml of prepared milk`);
  }
  return out;
}

// ---------------------------------------------------------------- reference intakes

interface Reference {
  /** Recommended or adequate intake a day. */
  amount: number;
  /** Tolerable upper intake a day, when one is set and confirmed. */
  upper?: number;
}

export const REFERENCE_NAME = "2025 한국인 영양소 섭취기준";

/**
 * Reference intakes a day for infants, 2025 한국인 영양소 섭취기준 (보건복지부·한국영양학회): adequate
 * intake, or the recommended intake where there is one (protein, iron and zinc from 6 months).
 * Only values confirmed in more than one place are here; a nutrient left out is shown without a
 * comparison. Fill in the rest from the official table, never by estimate.
 */
const REFERENCES: { from: number; to: number; label: string; kcal: number; nutrients: Partial<Record<NutrientKey, Reference>> }[] = [
  {
    from: 0,
    to: 6,
    label: "0~5개월",
    kcal: 500,
    nutrients: {
      protein_g: { amount: 10 },
      calcium_mg: { amount: 200 },
      iron_mg: { amount: 0.3, upper: 40 },
      zinc_mg: { amount: 2 },
      vitamin_d_ug: { amount: 5, upper: 25 },
    },
  },
  {
    from: 6,
    to: 12,
    label: "6~11개월",
    kcal: 600,
    nutrients: {
      protein_g: { amount: 15 },
      calcium_mg: { amount: 300 },
      iron_mg: { amount: 6, upper: 40 },
      zinc_mg: { amount: 3 },
      vitamin_d_ug: { amount: 5, upper: 25 },
    },
  },
];

/** Whole calendar months from birth to a day (a 31st birthday counts from the last day of shorter months). */
function monthsOld(birth: string, on: string): number {
  const [by, bm, bd] = birth.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = on.split("-").map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return (ty - by) * 12 + (tm - bm) - (td < Math.min(bd, lastDay) ? 1 : 0);
}

// ---------------------------------------------------------------- a day

export interface NutrientAmount {
  key: string;
  name: string;
  /** "8.7g" */
  amount: string;
  /** Where it came from when supplements add to it: "분유 9µg + 영양제 10µg", "영양제만". */
  source: string | null;
}

export interface NutrientCheck extends NutrientAmount {
  /** The reference intake: "10g". */
  reference: string;
  /** Percent of the reference intake. */
  percent: number;
  /** The upper intake, when the day went over it. */
  over: string | null;
}

/** A day's intake from formula and supplements, worked out and worded for every screen. */
export interface DayNutrition {
  date: string;
  /** Formula counted (ml): feedings of products with label values. */
  ml: number;
  /** Energy from formula, or null on a day with supplements only. */
  kcal: number | null;
  /** Names of the supplements counted. */
  supplements: string[];
  /** kcal per kg of body weight, by the last weighing of the 30 days before. */
  kcal_per_kg: number | null;
  /** Carbohydrate, protein and fat of the day, as the screens show them. */
  macros: (NutrientAmount & { grams: number })[];
  /** The few nutrients the screens show (MAIN_KEYS), with the upper intake when the day went over it. */
  main: (NutrientAmount & { over: string | null })[];
  /** Share of energy from carbohydrate, protein and fat (percent, adds up to 100). */
  energy: { carb: number; protein: number; fat: number } | null;
  /** Age band of the reference intakes ("0~5개월"), or null when there is none for the age. */
  reference: string | null;
  /** Energy against its reference, then the nutrients that have one. */
  checks: NutrientCheck[];
  others: NutrientAmount[];
  /** Feedings the numbers leave out: "직수 2회(15분)", "유축 120ml", "영양정보 없는 분유 80ml". */
  left_out: string[];
}

/** Shown on the screens; the rest is for questions in the chat. */
const MACRO_KEYS = ["carb_g", "protein_g", "fat_g"];
const MAIN_KEYS = ["calcium_mg", "iron_mg", "zinc_mg", "vitamin_d_ug", "probiotics_cfu"];

const amountText = (v: number, unit: string) =>
  `${v.toLocaleString("ko-KR", { maximumFractionDigits: v < 1 ? 2 : v < 100 ? 1 : 0 })}${unit}`;

export interface NutritionInput {
  /** Records of one baby; other days' and other types' are ignored. */
  records: RecordRow[];
  /** By formula product id. */
  foods: Record<string, Food>;
  /** By supplement id. */
  supplements: Record<string, SupplementFood>;
  birthDate: string | null;
  /** Weighings, in any order. */
  weights: RecordRow[];
}

/** A day's nutrition, or null when nothing with label values was given. */
export function dayNutrition(date: string, { records, foods, supplements, birthDate, weights }: NutritionInput): DayNutrition | null {
  const fed: { ml: number; food: Food }[] = [];
  const skipped = { breast: 0, breastMin: 0, pumped: 0, pumpedMl: 0, formula: 0, formulaMl: 0 };
  const given: { name: string; servings: number; nutrients: SupplementNutrients }[] = [];
  const unknown = new Map<string, number>(); // supplements without label values
  for (const r of records) {
    // A medicine is given by the dose like a supplement, but is no part of the nutrition.
    if (r.type === "supplement" && r.supplement_kind !== "medicine" && r.local_date === date) {
      const name = r.supplement_name ?? "영양제";
      const s = r.supplement_id ? supplements[r.supplement_id] : undefined;
      if (s && r.dose != null && Object.keys(s.nutrients).length) given.push({ name, servings: r.dose / s.serving, nutrients: s.nutrients });
      else unknown.set(name, (unknown.get(name) ?? 0) + 1);
    }
    if (r.type !== "feeding" || r.local_date !== date) continue;
    const food = r.formula_product_id ? foods[r.formula_product_id] : undefined;
    if (r.feed_kind === "breast") {
      skipped.breast++;
      skipped.breastMin += r.duration_min ?? 0;
    } else if (r.feed_kind === "pumped") {
      skipped.pumped++;
      skipped.pumpedMl += r.amount_ml ?? 0;
    } else if (food && r.amount_ml != null) fed.push({ ml: r.amount_ml, food });
    else {
      skipped.formula++;
      skipped.formulaMl += r.amount_ml ?? 0;
    }
  }
  if (fed.length === 0 && given.length === 0) return null;

  const sum = (of: (f: Food) => number) => fed.reduce((n, x) => n + (x.ml * of(x.food)) / 100, 0);
  const kcal = sum((f) => f.kcal);
  // A nutrient that one of the day's formulas does not state would come out too low: leave it out.
  const amounts = new Map<string, number>();
  if (fed.length) {
    for (const { key } of NUTRIENTS) if (fed.every((x) => x.food.nutrients[key] != null)) amounts.set(key, sum((f) => f.nutrients[key]!));
  }
  const added = new Map<string, number>();
  for (const g of given) for (const [k, v] of Object.entries(g.nutrients)) added.set(k, (added.get(k) ?? 0) + v * g.servings);

  const weighed = weights
    .filter((w) => w.weight_g && w.local_date <= date && w.local_date >= shiftDate(date, -30))
    .reduce<RecordRow | null>((a, b) => (a && new Date(a.at) >= new Date(b.at) ? a : b), null);
  const months = birthDate && birthDate <= date ? monthsOld(birthDate, date) : null;
  const ref = months == null ? undefined : REFERENCES.find((r) => months >= r.from && months < r.to);

  const checks: NutrientCheck[] = [];
  const others: NutrientAmount[] = [];
  const sourceOf = (key: string, unit: string) => {
    const [milk, extra] = [amounts.get(key), added.get(key)];
    if (extra == null) return null;
    return milk == null ? "영양제만" : `분유 ${amountText(milk, unit)} + 영양제 ${amountText(extra, unit)}`;
  };
  const check = (key: string, name: string, unit: string, v: number, r: Reference) =>
    checks.push({
      key,
      name,
      amount: amountText(v, unit),
      source: sourceOf(key, unit),
      reference: amountText(r.amount, unit),
      percent: Math.round((100 * v) / r.amount),
      over: r.upper != null && v > r.upper ? amountText(r.upper, unit) : null,
    });
  if (ref && fed.length) check("kcal", "열량", "kcal", kcal, { amount: ref.kcal });
  for (const n of [...NUTRIENTS, ...SUPPLEMENT_NUTRIENTS.filter((s) => !DEF.has(s.key))]) {
    if (!amounts.has(n.key) && !added.has(n.key)) continue;
    const v = (amounts.get(n.key) ?? 0) + (added.get(n.key) ?? 0);
    const r = ref?.nutrients[n.key as NutrientKey];
    if (r) check(n.key, n.name, n.unit, v, r);
    else others.push({ key: n.key, name: n.name, amount: amountText(v, n.unit), source: sourceOf(n.key, n.unit) });
  }

  const all: (NutrientAmount & { over: string | null })[] = [...checks, ...others.map((o) => ({ ...o, over: null }))];
  const pick = (keys: string[]) => keys.flatMap((k) => all.find((x) => x.key === k) ?? []);
  const plain = (x: (typeof all)[number]) => ({ key: x.key, name: x.name, amount: x.amount, source: x.source, over: x.over });
  // Anything over its upper intake shows too.
  const main = pick([...MAIN_KEYS, ...all.filter((x) => x.over && !MAIN_KEYS.includes(x.key)).map((x) => x.key)]).map(plain);

  const count = (n: number, amount: number, unit: string) => (amount ? `${amount}${unit}` : `${n}회`);
  const left_out: string[] = [];
  if (skipped.breast) left_out.push(`직수 ${skipped.breast}회${skipped.breastMin ? `(${skipped.breastMin}분)` : ""}`);
  if (skipped.pumped) left_out.push(`유축 ${count(skipped.pumped, skipped.pumpedMl, "ml")}`);
  if (skipped.formula) left_out.push(`영양정보 없는 분유 ${count(skipped.formula, skipped.formulaMl, "ml")}`);
  for (const [name, n] of unknown) left_out.push(`성분 모르는 영양제 ${name} ${n}회`);

  return {
    date,
    ml: fed.reduce((n, x) => n + x.ml, 0),
    kcal: fed.length ? Math.round(kcal) : null,
    supplements: [...new Set(given.map((g) => g.name))],
    kcal_per_kg: weighed && fed.length ? Math.round(kcal / (weighed.weight_g! / 1000)) : null,
    macros: pick(MACRO_KEYS).map(({ key, name, amount, source }) => ({ key, name, amount, source, grams: amounts.get(key)! })),
    main,
    energy: energyShare(amounts),
    reference: ref?.label ?? null,
    checks,
    others,
    left_out,
  };
}

function energyShare(a: Map<string, number>): DayNutrition["energy"] {
  const [p, f, c] = [a.get("protein_g"), a.get("fat_g"), a.get("carb_g")];
  if (p == null || f == null || c == null) return null;
  const total = 4 * p + 9 * f + 4 * c;
  if (!total) return null;
  const protein = Math.round((400 * p) / total);
  const fat = Math.round((900 * f) / total);
  return { carb: 100 - protein - fat, protein, fat };
}

/** One or two lines for the model. */
export function describeNutrition(n: DayNutrition): string {
  const parts = n.kcal != null ? [`${n.kcal}kcal${n.kcal_per_kg != null ? ` (${n.kcal_per_kg}kcal/kg)` : ""}`] : [];
  if (n.macros.length) parts.push(n.macros.map((m) => `${m.name} ${m.amount}`).join(" "));
  if (n.energy) parts.push(`열량 비율 탄수화물 ${n.energy.carb}% 단백질 ${n.energy.protein}% 지방 ${n.energy.fat}%`);
  for (const c of n.checks) {
    if (c.key === "kcal") parts.push(`하루 기준 ${c.reference}의 ${c.percent}%`);
    else parts.push(`${c.name} ${c.amount}${c.source ? ` [${c.source}]` : ""} (기준 ${c.reference}의 ${c.percent}%${c.over ? `, 상한 ${c.over} 넘음` : ""})`);
  }
  // The rest is not listed, except what a supplement gave.
  for (const o of n.others) if (o.source) parts.push(`${o.name} ${o.amount} [${o.source}]`);
  const from = [...(n.kcal != null ? [`분유 ${n.ml}ml`] : []), ...n.supplements];
  const out = `${from.join(" + ")} 영양: ${parts.join(" · ")}`;
  const notes = [
    ...(n.reference ? [`기준은 ${REFERENCE_NAME} ${n.reference}`] : []),
    ...(n.left_out.length ? [`계산에서 빠짐: ${n.left_out.join(", ")}`] : []),
  ];
  return notes.length ? `${out}\n  (${notes.join(". ")})` : out;
}
