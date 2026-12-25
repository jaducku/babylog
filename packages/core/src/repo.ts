import { randomBytes } from "node:crypto";
import { sql } from "./db.js";
import type { User } from "./auth.js";
import { RECORD_TYPES, TYPE_NAME, type Baby, type RecordRow, type RecordType } from "./records.js";

export * from "./records.js";

/** An error the caller can fix. `code` is what gets logged; `message` (which may contain user data) never is. */
export class UserError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface FamilyContext {
  familyId: string;
  familyName: string;
  timezone: string;
  role: "owner" | "member";
  babies: Baby[];
}

export const FEED_KINDS = ["breast", "formula", "pumped"] as const;
export const SIDES = ["left", "right", "both"] as const;
export const DIAPER_KINDS = ["wet", "dirty", "both"] as const;
export const STOOL_COLORS = ["yellow", "green", "brown", "black", "red", "white", "other"] as const;
export const STOOL_TEXTURES = ["watery", "loose", "soft", "formed", "hard"] as const;

// ---------------------------------------------------------------- family

export async function getFamilyContext(user: User): Promise<FamilyContext | null> {
  const [fam] = await sql<{ id: string; name: string; timezone: string; role: "owner" | "member" }[]>`
    select f.id, f.name, f.timezone, m.role
    from family_members m join families f on f.id = m.family_id
    where m.user_id = ${user.id}`;
  if (!fam) return null;
  const babies = await sql<Baby[]>`
    select id, name, to_char(birth_date, 'YYYY-MM-DD') as birth_date
    from babies where family_id = ${fam.id} order by created_at`;
  return { familyId: fam.id, familyName: fam.name, timezone: fam.timezone, role: fam.role, babies };
}

export async function requireFamily(user: User): Promise<FamilyContext> {
  const ctx = await getFamilyContext(user);
  if (!ctx) {
    throw new UserError("NO_FAMILY", 
      "아직 가족이 없습니다. manage_family 의 create(새로 시작) 또는 join(초대 코드로 참여)을 먼저 하세요.",
    );
  }
  return ctx;
}

function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function createFamily(
  user: User,
  input: { familyName?: string; babyName: string; birthDate?: string; timezone?: string },
): Promise<FamilyContext> {
  if (await getFamilyContext(user)) throw new UserError("ALREADY_IN_FAMILY", "이미 가족에 속해 있습니다.");
  const tz = input.timezone ?? "Asia/Seoul";
  if (!validTimezone(tz)) throw new UserError("BAD_TIMEZONE", `알 수 없는 시간대입니다: ${tz}`);
  const familyName = input.familyName?.trim() || `${input.babyName.trim()}네`;
  await sql.begin(async (tx) => {
    const [fam] = await tx<{ id: string }[]>`
      insert into families (name, timezone) values (${familyName}, ${tz}) returning id`;
    await tx`insert into family_members (family_id, user_id, role) values (${fam!.id}, ${user.id}, 'owner')`;
    await tx`insert into babies (family_id, name, birth_date)
             values (${fam!.id}, ${input.babyName.trim()}, ${input.birthDate ?? null})`;
  });
  return (await getFamilyContext(user))!;
}

export async function addBaby(ctx: FamilyContext, name: string, birthDate?: string): Promise<Baby> {
  const [baby] = await sql<Baby[]>`
    insert into babies (family_id, name, birth_date) values (${ctx.familyId}, ${name.trim()}, ${birthDate ?? null})
    returning id, name, to_char(birth_date, 'YYYY-MM-DD') as birth_date`;
  return baby!;
}

export async function updateBaby(
  ctx: FamilyContext,
  baby: Baby,
  input: { name?: string; birthDate?: string },
): Promise<Baby> {
  const [row] = await sql<Baby[]>`
    update babies set
      name = coalesce(${input.name?.trim() ?? null}, name),
      birth_date = coalesce(${input.birthDate ?? null}::date, birth_date)
    where id = ${baby.id} and family_id = ${ctx.familyId}
    returning id, name, to_char(birth_date, 'YYYY-MM-DD') as birth_date`;
  return row!;
}

export async function listMembers(ctx: FamilyContext) {
  return sql<{ name: string | null; email: string | null; role: string }[]>`
    select u.name, u.email, m.role from family_members m join users u on u.id = m.user_id
    where m.family_id = ${ctx.familyId} order by m.joined_at`;
}

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export async function createInvite(ctx: FamilyContext, user: User): Promise<{ code: string; expires_at: string }> {
  const bytes = randomBytes(8);
  const code = Array.from(bytes, (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join("");
  const [row] = await sql<{ code: string; expires_at: string }[]>`
    insert into invites (code, family_id, created_by, expires_at)
    values (${code}, ${ctx.familyId}, ${user.id}, now() + interval '7 days')
    returning code, to_char(expires_at at time zone ${ctx.timezone}, 'YYYY-MM-DD HH24:MI') as expires_at`;
  return row!;
}

/** An invite code as typed or pasted: "abcd-2345" → "ABCD2345". */
export function normalizeInvite(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** The family's invites that can still be used, newest first. */
export async function listInvites(ctx: FamilyContext) {
  return sql<{ code: string; expires_at: string }[]>`
    select code, to_char(expires_at at time zone ${ctx.timezone}, 'YYYY-MM-DD HH24:MI') as expires_at
    from invites where family_id = ${ctx.familyId} and expires_at > now() order by created_at desc`;
}

export async function cancelInvite(ctx: FamilyContext, code: string) {
  await sql`delete from invites where code = ${normalizeInvite(code)} and family_id = ${ctx.familyId}`;
}

/** What an invite is for, to show the person before they join. Null when it is used, expired or unknown. */
export async function findInvite(code: string) {
  const [row] = await sql<{ family_id: string; family: string; invited_by: string | null; babies: string[] }[]>`
    select i.family_id, f.name as family, u.name as invited_by,
      array(select b.name from babies b where b.family_id = f.id order by b.created_at) as babies
    from invites i join families f on f.id = i.family_id join users u on u.id = i.created_by
    where i.code = ${normalizeInvite(code)} and i.expires_at > now()`;
  return row ?? null;
}

/** One member and nothing entered but babies: made while signing up, so nothing is lost when it goes. */
const unusedFamily = (familyId: string) => sql`
  (select count(*) from family_members where family_id = ${familyId}) = 1
  and not exists (select from records where family_id = ${familyId})
  and not exists (select from vaccinations where family_id = ${familyId})
  and not exists (select from formula_products where family_id = ${familyId})
  and not exists (select from supplements where family_id = ${familyId})`;

export async function isUnusedFamily(ctx: FamilyContext): Promise<boolean> {
  const [row] = await sql<{ unused: boolean }[]>`select (${unusedFamily(ctx.familyId)}) as unused`;
  return row!.unused;
}

/** Join by an invite. With `replaceUnused`, a family of one's own with nothing in it is deleted first. */
export async function joinFamily(user: User, rawCode: string, opts: { replaceUnused?: boolean } = {}): Promise<FamilyContext> {
  const own = await getFamilyContext(user);
  if (own && !(opts.replaceUnused && (await isUnusedFamily(own)))) {
    throw new UserError("ALREADY_IN_FAMILY", "이미 가족에 속해 있습니다. 다른 가족에 참여하려면 먼저 leave 하세요.");
  }
  const code = normalizeInvite(rawCode);
  await sql.begin(async (tx) => {
    const [invite] = await tx<{ family_id: string }[]>`
      delete from invites where code = ${code} and expires_at > now() returning family_id`;
    // Thrown inside the transaction, so a refused join leaves the invite usable.
    if (!invite) throw new UserError("INVITE_INVALID", "초대 코드가 없거나 만료되었습니다.");
    if (own?.familyId === invite.family_id) throw new UserError("ALREADY_IN_FAMILY", "이미 이 가족에 속해 있습니다.");
    if (own) {
      const gone = await tx`delete from families where id = ${own.familyId} and ${unusedFamily(own.familyId)}`;
      if (gone.count === 0) throw new UserError("ALREADY_IN_FAMILY", "이미 가족에 속해 있습니다.");
    }
    await tx`insert into family_members (family_id, user_id, role) values (${invite.family_id}, ${user.id}, 'member')`;
  });
  return (await getFamilyContext(user))!;
}

export async function leaveFamily(user: User, ctx: FamilyContext): Promise<{ familyDeleted: boolean }> {
  return sql.begin(async (tx) => {
    await tx`delete from family_members where user_id = ${user.id}`;
    const rest = await tx<{ user_id: string; role: string }[]>`
      select user_id, role from family_members where family_id = ${ctx.familyId} order by joined_at`;
    if (rest.length === 0) {
      await tx`delete from families where id = ${ctx.familyId}`;
      return { familyDeleted: true };
    }
    if (!rest.some((m) => m.role === "owner")) {
      await tx`update family_members set role = 'owner' where user_id = ${rest[0]!.user_id}`;
    }
    return { familyDeleted: false };
  });
}

export function resolveBaby(ctx: FamilyContext, ref?: string): Baby {
  if (ctx.babies.length === 0) throw new UserError("NO_BABY", "등록된 아기가 없습니다. manage_family add_baby 로 추가하세요.");
  if (!ref) {
    if (ctx.babies.length === 1) return ctx.babies[0]!;
    throw new UserError("BABY_AMBIGUOUS", `아기가 여러 명입니다. baby 를 지정하세요: ${ctx.babies.map((b) => b.name).join(", ")}`);
  }
  const needle = ref.trim();
  const names = ctx.babies.map((b) => b.name).join(", ");
  const exact = ctx.babies.find((b) => b.id === needle) ?? ctx.babies.find((b) => b.name === needle);
  if (exact) return exact;
  // "하율이" or "율" still find 하율, but only when exactly one baby matches.
  const partial = ctx.babies.filter((b) => b.name.includes(needle) || needle.includes(b.name));
  if (partial.length === 1) return partial[0]!;
  if (partial.length > 1) throw new UserError("BABY_AMBIGUOUS", `'${ref}'에 해당하는 아기가 여럿입니다: ${partial.map((b) => b.name).join(", ")}`);
  throw new UserError("BABY_NOT_FOUND", `'${ref}' 아기를 찾을 수 없습니다. 등록된 아기: ${names}`);
}

// ---------------------------------------------------------------- time

/**
 * Turn a user-supplied time into a timestamptz in SQL. Accepts an ISO 8601
 * timestamp (with or without offset; without one it is read in the family's
 * time zone) or a bare "HH:MM" meaning the most recent such time today/yesterday.
 */
async function resolveTime(at: string | undefined, tz: string): Promise<Date> {
  if (!at) return new Date();
  const s = at.trim();
  let rows: { t: Date }[];
  if (/^\d{1,2}:\d{2}$/.test(s)) {
    rows = await sql<{ t: Date }[]>`
      with c as (
        select ((now() at time zone ${tz})::date + ${s}::time) at time zone ${tz} as t
      )
      select case when t > now() + interval '5 minutes' then t - interval '1 day' else t end as t from c`;
  } else if (/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    rows = [{ t: new Date(s) }];
  } else if (/^\d{4}-\d{2}-\d{2}[T ]\d{1,2}:\d{2}(:\d{2})?$/.test(s)) {
    rows = await sql<{ t: Date }[]>`select (${s.replace(" ", "T")}::timestamp at time zone ${tz}) as t`;
  } else {
    throw new UserError("BAD_TIME", `시간 형식을 알 수 없습니다: '${at}'. 'HH:MM' 또는 ISO 8601 을 쓰세요.`);
  }
  const t = rows[0]!.t;
  if (Number.isNaN(t.getTime())) throw new UserError("BAD_TIME", `잘못된 시간입니다: '${at}'`);
  if (t.getTime() > Date.now() + 10 * 60_000) throw new UserError("FUTURE_TIME", "미래 시각은 기록할 수 없습니다.");
  return t;
}

/** Today's date (YYYY-MM-DD) in the family's time zone. */
export async function today(tz: string): Promise<string> {
  const [row] = await sql<{ d: string }[]>`select to_char(now() at time zone ${tz}, 'YYYY-MM-DD') as d`;
  return row!.d;
}

// ---------------------------------------------------------------- records

export interface FeedingInput {
  feed_kind: (typeof FEED_KINDS)[number];
  side?: (typeof SIDES)[number];
  amount_ml?: number;
  duration_min?: number;
  /** Formula product (formula feedings only). */
  formula_product_id?: string | null;
}
export interface DiaperInput {
  diaper_kind: (typeof DIAPER_KINDS)[number];
  stool_color?: (typeof STOOL_COLORS)[number];
  stool_texture?: (typeof STOOL_TEXTURES)[number];
}
export interface WeightInput {
  weight_g: number;
}
export interface SupplementGiven {
  supplement_id: string;
  /** In the supplement's unit. */
  dose: number;
}

function recordSelect(tz: string) {
  return sql`
    select r.id, r.baby_id, b.name as baby_name, r.type, r.at,
      to_char(r.at at time zone ${tz}, 'HH24:MI') as local_time,
      to_char(r.at at time zone ${tz}, 'YYYY-MM-DD') as local_date,
      r.feed_kind, r.side, r.amount_ml, r.duration_min,
      r.diaper_kind, r.stool_color, r.stool_texture, r.memo,
      r.formula_product_id, fp.name as formula_name, r.formula_cost_won, r.weight_g,
      r.supplement_id, sp.name as supplement_name, sp.unit as supplement_unit, r.dose::float8 as dose,
      u.name as created_by_name
    from records r
    join babies b on b.id = r.baby_id
    left join formula_products fp on fp.id = r.formula_product_id
    left join supplements sp on sp.id = r.supplement_id
    left join users u on u.id = r.created_by`;
}

export async function getRecord(ctx: FamilyContext, id: string): Promise<RecordRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new UserError("BAD_RECORD_ID", "기록 id 형식이 올바르지 않습니다.");
  const [row] = await sql<RecordRow[]>`${recordSelect(ctx.timezone)} where r.id = ${id} and r.family_id = ${ctx.familyId}`;
  if (!row) throw new UserError("RECORD_NOT_FOUND", "해당 기록을 찾을 수 없습니다.");
  return row;
}

export async function addRecord(
  ctx: FamilyContext,
  user: User,
  baby: Baby,
  input:
    | ({ type: "feeding" } & FeedingInput)
    | ({ type: "diaper" } & DiaperInput)
    | ({ type: "weight" } & WeightInput)
    | ({ type: "supplement" } & SupplementGiven),
  at?: string,
  memo?: string,
): Promise<RecordRow> {
  const t = await resolveTime(at, ctx.timezone);
  const f = input.type === "feeding" ? input : null;
  const d = input.type === "diaper" ? input : null;
  const w = input.type === "weight" ? input : null;
  const s = input.type === "supplement" ? input : null;
  if (f && f.feed_kind !== "breast" && f.side) f.side = undefined;
  if (f && f.feed_kind !== "formula") f.formula_product_id = undefined;
  if (d && d.diaper_kind === "wet") {
    d.stool_color = undefined;
    d.stool_texture = undefined;
  }
  const [row] = await sql<{ id: string }[]>`
    insert into records (family_id, baby_id, type, at, feed_kind, side, amount_ml, duration_min, formula_product_id,
                         diaper_kind, stool_color, stool_texture, weight_g, supplement_id, dose, memo, created_by)
    values (${ctx.familyId}, ${baby.id}, ${input.type}, ${t},
            ${f?.feed_kind ?? null}, ${f?.side ?? null}, ${f?.amount_ml ?? null}, ${f?.duration_min ?? null},
            ${f?.formula_product_id ?? null},
            ${d?.diaper_kind ?? null}, ${d?.stool_color ?? null}, ${d?.stool_texture ?? null},
            ${w?.weight_g ?? null}, ${s?.supplement_id ?? null}, ${s?.dose ?? null}, ${memo?.trim() || null}, ${user.id})
    returning id`;
  await priceRecord(row!.id);
  return getRecord(ctx, row!.id);
}

/**
 * Cost of a formula feeding in won: amount × (powder per ml) ÷ can size × can price.
 * The price is that of the can in use on the feeding's day (the latest opened by then and
 * not finished before), else the product's default price. Null unless the feeding has an
 * amount and the product has a can size, a mixing ratio and a price.
 */
export const FORMULA_COST = sql`(
  select round(r.amount_ml * p.serving_g * coalesce(c.price_won, p.price_won) / (p.serving_ml * p.can_grams))::int
  from formula_products p
  join families f on f.id = r.family_id
  left join lateral (
    select fc.price_won from formula_cans fc
    where fc.product_id = p.id and fc.opened_on is not null
      and fc.opened_on <= (r.at at time zone f.timezone)::date
      and (fc.finished_on is null or fc.finished_on >= (r.at at time zone f.timezone)::date)
    order by fc.opened_on desc, fc.created_at desc limit 1
  ) c on true
  where p.id = r.formula_product_id and r.feed_kind = 'formula')`;

/** Work out and store what a record cost from its product's current pricing. */
async function priceRecord(id: string) {
  await sql`update records r set formula_cost_won = ${FORMULA_COST} where r.id = ${id}`;
}

export interface RecordPatch {
  at?: string;
  baby?: string;
  feed_kind?: FeedingInput["feed_kind"];
  side?: FeedingInput["side"] | null;
  amount_ml?: number | null;
  duration_min?: number | null;
  formula_product_id?: string | null;
  diaper_kind?: DiaperInput["diaper_kind"];
  stool_color?: DiaperInput["stool_color"] | null;
  stool_texture?: DiaperInput["stool_texture"] | null;
  weight_g?: number;
  supplement_id?: string;
  dose?: number;
  memo?: string | null;
}

export async function updateRecord(ctx: FamilyContext, id: string, patch: RecordPatch): Promise<RecordRow> {
  const current = await getRecord(ctx, id);
  const set: Record<string, unknown> = {};
  if (patch.at !== undefined) set.at = await resolveTime(patch.at, ctx.timezone);
  if (patch.baby !== undefined) set.baby_id = resolveBaby(ctx, patch.baby).id;
  if (patch.memo !== undefined) set.memo = patch.memo?.trim() || null;
  const keys = {
    feeding: ["feed_kind", "side", "amount_ml", "duration_min", "formula_product_id"],
    diaper: ["diaper_kind", "stool_color", "stool_texture"],
    weight: ["weight_g"],
    supplement: ["supplement_id", "dose"],
  } as const;
  for (const k of keys[current.type]) {
    if (patch[k] !== undefined) set[k] = patch[k];
  }
  const other = RECORD_TYPES.filter((t) => t !== current.type).flatMap((t) => keys[t]);
  if (other.some((k) => patch[k] !== undefined && patch[k] !== null)) {
    throw new UserError("FIELD_MISMATCH", `${TYPE_NAME[current.type]} 기록에는 해당 항목을 쓸 수 없습니다.`);
  }
  if (current.type === "feeding" && (patch.feed_kind ?? current.feed_kind) !== "formula" && current.formula_product_id) {
    set.formula_product_id = null;
  }
  if (Object.keys(set).length === 0) return current;
  set.updated_at = new Date();
  await sql`update records set ${sql(set)} where id = ${id} and family_id = ${ctx.familyId}`;
  if ("amount_ml" in set || "formula_product_id" in set || "feed_kind" in set) await priceRecord(id);
  return getRecord(ctx, id);
}

export async function deleteRecord(ctx: FamilyContext, id: string): Promise<RecordRow> {
  const row = await getRecord(ctx, id);
  await sql`delete from records where id = ${id} and family_id = ${ctx.familyId}`;
  return row;
}

export async function listRecords(
  ctx: FamilyContext,
  opts: { babyId?: string; from: string; days: number; type?: RecordType; limit?: number },
): Promise<RecordRow[]> {
  const tz = ctx.timezone;
  return sql<RecordRow[]>`
    ${recordSelect(tz)}
    where r.family_id = ${ctx.familyId}
      and r.at >= (${opts.from}::date::timestamp at time zone ${tz})
      and r.at < ((${opts.from}::date + ${opts.days}::int)::timestamp at time zone ${tz})
      ${opts.babyId ? sql`and r.baby_id = ${opts.babyId}` : sql``}
      ${opts.type ? sql`and r.type = ${opts.type}` : sql``}
    order by r.at desc, r.created_at desc
    limit ${opts.limit ?? 1000}`;
}

/** Every record of the family, oldest first (CSV export). */
export async function exportRecords(ctx: FamilyContext, babyId?: string): Promise<RecordRow[]> {
  return sql<RecordRow[]>`
    ${recordSelect(ctx.timezone)}
    where r.family_id = ${ctx.familyId} ${babyId ? sql`and r.baby_id = ${babyId}` : sql``}
    order by r.at, r.created_at`;
}

export async function lastRecords(ctx: FamilyContext, babyId: string) {
  const rows = await sql<RecordRow[]>`
    select * from (
      (${recordSelect(ctx.timezone)} where r.baby_id = ${babyId} and r.type = 'feeding' order by r.at desc, r.created_at desc limit 1)
      union all
      (${recordSelect(ctx.timezone)} where r.baby_id = ${babyId} and r.type = 'diaper' order by r.at desc, r.created_at desc limit 1)
      union all
      (${recordSelect(ctx.timezone)} where r.baby_id = ${babyId} and r.type = 'weight' order by r.at desc, r.created_at desc limit 1)
    ) x`;
  return {
    feeding: rows.find((r) => r.type === "feeding") ?? null,
    diaper: rows.find((r) => r.type === "diaper") ?? null,
    weight: rows.find((r) => r.type === "weight") ?? null,
  };
}

/** A baby's weighings, oldest first (the latest `limit`). */
export async function listWeights(ctx: FamilyContext, babyId: string, limit = 400): Promise<RecordRow[]> {
  const rows = await sql<RecordRow[]>`
    ${recordSelect(ctx.timezone)}
    where r.family_id = ${ctx.familyId} and r.baby_id = ${babyId} and r.type = 'weight'
    order by r.at desc, r.created_at desc
    limit ${limit}`;
  return rows.reverse();
}

/** The weighing before `at` (to say how much was gained), or null. */
export async function previousWeight(ctx: FamilyContext, babyId: string, at: string | Date, exceptId?: string): Promise<RecordRow | null> {
  const [row] = await sql<RecordRow[]>`
    ${recordSelect(ctx.timezone)}
    where r.family_id = ${ctx.familyId} and r.baby_id = ${babyId} and r.type = 'weight' and r.at < ${new Date(at)}
      ${exceptId ? sql`and r.id <> ${exceptId}` : sql``}
    order by r.at desc, r.created_at desc limit 1`;
  return row ?? null;
}
