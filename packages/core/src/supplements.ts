import { sql } from "./db.js";
import { SUPPLEMENT_NUTRIENTS, supplementProblems, type SupplementFood, type SupplementNutrients } from "./nutrition.js";
import type { User } from "./auth.js";
import { GIVEN_NAME, type GivenKind } from "./records.js";
import { UserError, type FamilyContext } from "./repo.js";

/**
 * Supplements a family gives (vitamin D drops, probiotics, a multivitamin): the product with what
 * its label says one serving holds. Each time given is a record of type 'supplement'.
 * Medicines (a fever reducer, a prescription) are kept the same way with kind 'medicine': a name, a
 * unit and the usual dose, no label values, and no part in the nutrition.
 */
export interface Supplement extends SupplementFood {
  id: string;
  name: string;
  kind: GivenKind;
  /** What a dose is counted in: 방울, 포, 정, ml. */
  unit: string;
  memo: string | null;
}

export interface SupplementInput {
  name?: string;
  kind?: GivenKind;
  unit?: string;
  serving?: number;
  /** Replaces the values kept before; null clears them. */
  nutrients?: SupplementNutrients | null;
  memo?: string | null;
}

const COLUMNS = sql`id, name, kind, unit, serving::float8 as serving, nutrients, memo`;

/** The family's supplements in use, in the order they were added. */
export async function listSupplements(ctx: FamilyContext): Promise<Supplement[]> {
  return sql<Supplement[]>`
    select ${COLUMNS} from supplements where family_id = ${ctx.familyId} and not archived order by created_at, id`;
}

/** What a serving of each supplement holds, by id; removed ones included, for their past records. */
export async function supplementFoods(ctx: FamilyContext): Promise<Record<string, SupplementFood>> {
  const rows = await sql<Supplement[]>`select ${COLUMNS} from supplements where family_id = ${ctx.familyId}`;
  return Object.fromEntries(rows.map((r) => [r.id, { serving: r.serving, nutrients: r.nutrients }]));
}

/** The supplement meant: by id or name, or the only one registered when `ref` is left out. */
export async function findSupplement(ctx: FamilyContext, ref: string | undefined): Promise<Supplement> {
  const all = await listSupplements(ctx);
  if (all.length === 0) throw new UserError("NO_SUPPLEMENT", "등록된 영양제·약이 없습니다. manage_supplements add 로 먼저 등록하세요(약은 kind=medicine).");
  const names = all.map((s) => s.name).join(", ");
  const needle = ref?.trim().toLowerCase();
  if (!needle) {
    if (all.length === 1) return all[0]!;
    throw new UserError("MISSING_ARG", `등록된 것이 여러 개입니다. supplement 를 지정하세요: ${names}`);
  }
  const exact = all.find((s) => s.id === needle) ?? all.find((s) => s.name.toLowerCase() === needle);
  if (exact) return exact;
  const partial = all.filter((s) => s.name.toLowerCase().includes(needle) || needle.includes(s.name.toLowerCase()));
  if (partial.length === 1) return partial[0]!;
  if (partial.length > 1) {
    throw new UserError("SUPPLEMENT_AMBIGUOUS", `'${ref}'에 해당하는 것이 여럿입니다: ${partial.map((s) => s.name).join(", ")}`);
  }
  throw new UserError("SUPPLEMENT_NOT_FOUND", `'${ref}'을(를) 찾을 수 없습니다. 등록된 영양제·약: ${names}. 처음이면 manage_supplements add 로 등록하세요(약은 kind=medicine).`);
}

function columns(input: SupplementInput, kind: GivenKind): Record<string, unknown> {
  if (kind === "medicine" && Object.keys(input.nutrients ?? {}).length) {
    throw new UserError("BAD_NUTRIENTS", "약에는 성분(nutrients)을 넣지 않습니다. 이름·단위·1회 양만 등록하세요.");
  }
  const problems = supplementProblems(input.nutrients ?? null);
  if (problems.length) throw new UserError("BAD_NUTRIENTS", `저장하지 않았습니다. 고칠 점:\n${problems.map((p) => `- ${p}`).join("\n")}`);
  const set: Record<string, unknown> = {};
  if (input.name?.trim()) set.name = input.name.trim();
  if (input.kind) set.kind = input.kind;
  // What was a supplement keeps no label values as a medicine.
  if (input.kind === "medicine") set.nutrients = sql.json({});
  if (input.unit?.trim()) set.unit = input.unit.trim();
  if (input.serving !== undefined) set.serving = input.serving;
  if (input.nutrients !== undefined) set.nutrients = sql.json(input.nutrients ?? {});
  if (input.memo !== undefined) set.memo = input.memo?.trim() || null;
  return set;
}

/** Turn the unique-name violation into something the caller can act on. */
async function named<T>(name: string | undefined, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new UserError("SUPPLEMENT_EXISTS", `'${name?.trim()}'은(는) 이미 등록되어 있습니다.`);
    throw err;
  }
}

export async function addSupplement(ctx: FamilyContext, user: User, input: SupplementInput & { name: string }): Promise<Supplement> {
  const set = { ...columns(input, input.kind ?? "supplement"), family_id: ctx.familyId, created_by: user.id };
  const [row] = await named(input.name, () => sql<Supplement[]>`insert into supplements ${sql(set)} returning ${COLUMNS}`);
  return row!;
}

export async function updateSupplement(ctx: FamilyContext, current: Supplement, input: SupplementInput): Promise<Supplement> {
  const { id } = current;
  const set = columns(input, input.kind ?? current.kind);
  if (Object.keys(set).length === 0) throw new UserError("MISSING_ARG", "바꿀 항목(name, kind, unit, serving, nutrients, memo)을 주세요.");
  const [row] = await named(input.name, () => sql<Supplement[]>`
    update supplements set ${sql(set)} where id = ${id} and family_id = ${ctx.familyId} returning ${COLUMNS}`);
  return row!;
}

/** Hide a supplement from lists. Past records keep its name and values. */
export async function archiveSupplement(ctx: FamilyContext, id: string) {
  await sql`update supplements set archived = true where id = ${id} and family_id = ${ctx.familyId}`;
}

/** One supplement as the model reads it. */
export function describeSupplement(s: Supplement): string {
  const holds = SUPPLEMENT_NUTRIENTS.flatMap((n) => (s.nutrients[n.key] != null ? [`${n.name} ${s.nutrients[n.key]}${n.unit}`] : []));
  const what = s.kind === "medicine" ? "" : `: ${holds.length ? holds.join(", ") : "성분 미등록"}`;
  return `[${GIVEN_NAME[s.kind]}] ${s.name} (id: ${s.id}) · 1회 ${s.serving}${s.unit}${what}` + (s.memo ? ` "${s.memo}"` : "");
}
