import { sql } from "./db.js";
import type { User } from "./auth.js";
import { type Baby, type FamilyContext, UserError } from "./repo.js";
import { COMBOS, VACCINES, vaccineDef, type VaccinationRow, type VaccineDef } from "./vaccine-plan.js";

export * from "./vaccine-plan.js";

/**
 * Vaccinations: the Korean national immunization schedule for children (국가예방접종,
 * KDCA 표준예방접종일정표) worked out against a baby's birth date, and every shot given,
 * national or optional, as a record of the family.
 *
 * The schedule is static data here. Recommended ages are the standard ones; the
 * clinic and 예방접종도우미 (nip.kdca.go.kr) remain the authority, which the screens say.
 */

const norm = (s: string) => s.toLowerCase().replace(/[\s()·_]/g, "");

/** Find a vaccine or a combination by code, name, disease or product name. */
export function resolveVaccine(ref: string): { combo: (typeof COMBOS)[number] } | { vaccine: VaccineDef } {
  const q = norm(ref);
  for (const c of COMBOS) if (norm(c.code) === q || c.aliases.some((a) => norm(a) === q)) return { combo: c };
  const names = (v: VaccineDef) => [v.code, v.name, ...v.aliases, ...(v.products ?? [])];
  const exact = VACCINES.find((v) => names(v).some((a) => norm(a) === q));
  if (exact) return { vaccine: exact };
  const hits = VACCINES.filter((v) => v.code !== "other" && [...names(v), v.disease].some((a) => (q.length >= 2 && norm(a).includes(q)) || (norm(a).length >= 3 && q.includes(norm(a)))));
  // "일본뇌염" or "로타" alone: the first of the group, which the caller may switch by product
  const groups = new Set(hits.map((h) => h.group?.key ?? h.code));
  if (hits.length === 1 || (hits.length > 1 && groups.size === 1)) return { vaccine: hits[0]! };
  if (hits.length > 1) throw new UserError("VACCINE_AMBIGUOUS", `'${ref}'에 해당하는 접종이 여럿입니다: ${hits.map((h) => h.name).join(", ")}`);
  throw new UserError(
    "VACCINE_NOT_FOUND",
    `'${ref}' 접종을 찾지 못했습니다. 목록에 없는 선택 접종이면 vaccine 을 '기타'로, name 에 이름을 주세요. 예: ${VACCINES.filter((v) => v.code !== "other").map((v) => v.name).slice(0, 8).join(", ")}`,
  );
}

// ---------------------------------------------------------------- records

const SELECT = sql`
  select v.id, v.baby_id, v.vaccine, v.dose, v.name, to_char(v.given_on, 'YYYY-MM-DD') as given_on,
         v.product, v.place, v.memo, u.name as created_by_name
  from vaccinations v left join users u on u.id = v.created_by`;

export async function listVaccinations(ctx: FamilyContext, babyId: string): Promise<VaccinationRow[]> {
  return sql<VaccinationRow[]>`${SELECT} where v.family_id = ${ctx.familyId} and v.baby_id = ${babyId} order by v.given_on, v.created_at`;
}

async function getVaccination(ctx: FamilyContext, id: string): Promise<VaccinationRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new UserError("BAD_VACCINATION_ID", "접종 기록 id 형식이 올바르지 않습니다.");
  const [row] = await sql<VaccinationRow[]>`${SELECT} where v.id = ${id} and v.family_id = ${ctx.familyId}`;
  if (!row) throw new UserError("VACCINATION_NOT_FOUND", "해당 접종 기록을 찾을 수 없습니다.");
  return row;
}

export interface VaccinationInput {
  vaccine: string;
  dose?: number;
  name?: string;
  givenOn: string;
  product?: string;
  place?: string;
  memo?: string;
}

/**
 * Record a shot. A national vaccine takes the given dose, else its next one not yet recorded;
 * a combination records the next dose of each part. Returns the rows written.
 */
export async function recordVaccination(ctx: FamilyContext, user: User, baby: Baby, input: VaccinationInput, today: string): Promise<VaccinationRow[]> {
  if (input.givenOn > today) throw new UserError("FUTURE_DATE", "앞으로 맞을 접종은 기록하지 않습니다. 맞은 뒤에 기록하세요.");
  if (baby.birth_date && input.givenOn < baby.birth_date) throw new UserError("BEFORE_BIRTH", "생일보다 이른 날짜입니다.");
  const found = resolveVaccine(input.vaccine);
  const existing = await listVaccinations(ctx, baby.id);
  let parts: VaccineDef[];
  let product = input.product?.trim() || null;
  if ("combo" in found) {
    parts = found.combo.parts.map((p) => vaccineDef(p)!);
    // "펜탁심" stays as said; "DTaP-IPV" becomes the combination's name
    product ??= /[가-힣]/.test(input.vaccine) ? input.vaccine.trim() : found.combo.name;
  } else {
    let v = found.vaccine;
    const q = norm(input.vaccine);
    const named = [v.code, ...(v.products ?? [])].some((a) => norm(a) === q);
    // "로타" or "일본뇌염" alone: the alternative this baby already started, if any
    if (v.group && !named) {
      const started = existing.map((r) => vaccineDef(r.vaccine)).find((d) => d?.group?.key === v.group!.key);
      if (started) v = started;
    }
    parts = [v];
    // a product name given as the vaccine ("프리베나") is kept as the product
    product ??= v.products?.find((pn) => norm(pn) === q) ?? null;
  }
  if (parts.some((p) => p.code === "flu") && input.dose) throw new UserError("BAD_DOSE", "인플루엔자는 차수 없이 기록합니다.");
  if (parts[0]!.code === "other" && !input.name?.trim()) throw new UserError("MISSING_ARG", "기타 접종은 name(접종 이름)이 필요합니다.");

  const rows: { vaccine: string; dose: number | null }[] = [];
  for (const v of parts) {
    const taken = new Set(existing.filter((r) => r.vaccine === v.code).map((r) => r.dose));
    let dose: number | null;
    if (v.doses.length) {
      dose = parts.length === 1 && input.dose ? input.dose : (v.doses.find((d) => !taken.has(d.n))?.n ?? null);
      if (dose == null) throw new UserError("ALL_DOSES_DONE", `${v.name}은(는) ${v.doses.length}회를 모두 기록했습니다.`);
      if (!v.doses.some((d) => d.n === dose)) throw new UserError("BAD_DOSE", `${v.name}은(는) ${v.doses.length}차까지 있습니다.`);
      if (taken.has(dose)) throw new UserError("DOSE_RECORDED", `${v.name} ${dose}차는 이미 기록되어 있습니다. 고치려면 update 를 쓰세요.`);
    } else if (v.code === "flu" || v.code === "other") {
      dose = null;
    } else {
      // optional vaccines: count the doses
      dose = input.dose ?? Math.max(0, ...existing.filter((r) => r.vaccine === v.code).map((r) => r.dose ?? 0)) + 1;
    }
    rows.push({ vaccine: v.code, dose });
  }
  const ids = await sql.begin(async (tx) => {
    const out: string[] = [];
    for (const r of rows) {
      const [row] = await tx<{ id: string }[]>`
        insert into vaccinations (family_id, baby_id, vaccine, dose, name, given_on, product, place, memo, created_by)
        values (${ctx.familyId}, ${baby.id}, ${r.vaccine}, ${r.dose}, ${input.name?.trim() || null}, ${input.givenOn},
                ${product}, ${input.place?.trim() || null}, ${input.memo?.trim() || null}, ${user.id})
        returning id`;
      out.push(row!.id);
    }
    return out;
  });
  return Promise.all(ids.map((id) => getVaccination(ctx, id)));
}

export async function updateVaccination(
  ctx: FamilyContext,
  id: string,
  patch: { givenOn?: string; dose?: number; product?: string | null; place?: string | null; memo?: string | null },
  today: string,
): Promise<VaccinationRow> {
  const cur = await getVaccination(ctx, id);
  if (patch.givenOn && patch.givenOn > today) throw new UserError("FUTURE_DATE", "앞으로의 날짜는 쓸 수 없습니다.");
  const set: Record<string, unknown> = {};
  if (patch.givenOn) set.given_on = patch.givenOn;
  if (patch.dose !== undefined) {
    const def = vaccineDef(cur.vaccine);
    if (def?.doses.length && !def.doses.some((d) => d.n === patch.dose)) throw new UserError("BAD_DOSE", `${def.name}은(는) ${def.doses.length}차까지 있습니다.`);
    set.dose = patch.dose;
  }
  for (const k of ["product", "place", "memo"] as const) if (patch[k] !== undefined) set[k] = patch[k]?.trim() || null;
  if (Object.keys(set).length === 0) return cur;
  try {
    await sql`update vaccinations set ${sql(set)} where id = ${id} and family_id = ${ctx.familyId}`;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new UserError("DOSE_RECORDED", "그 차수는 이미 기록되어 있습니다.");
    throw e;
  }
  return getVaccination(ctx, id);
}

export async function removeVaccination(ctx: FamilyContext, id: string): Promise<VaccinationRow> {
  const row = await getVaccination(ctx, id);
  await sql`delete from vaccinations where id = ${id} and family_id = ${ctx.familyId}`;
  return row;
}
