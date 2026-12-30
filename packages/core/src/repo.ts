import { randomBytes } from "node:crypto";
import type postgres from "postgres";
import { sql } from "./db.js";
import type { User } from "./auth.js";
import { MEASURE_TYPES, MEASURES, RECORD_TYPES, TYPE_NAME, type Baby, type MeasureType, type RecordRow, type RecordType, type Sex } from "./records.js";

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

const babyColumns = sql`id, name, to_char(birth_date, 'YYYY-MM-DD') as birth_date, sex, birth_weight_g, birth_height_mm`;

/** A baby's basic facts to write. Undefined leaves a fact as it is; null clears it. */
export interface BabyInput {
  name?: string;
  birthDate?: string | null;
  sex?: Sex | null;
  birthWeightG?: number | null;
  birthHeightMm?: number | null;
}

/** The columns a BabyInput sets. */
function babyValues(input: BabyInput): Record<string, unknown> {
  const all = {
    name: input.name?.trim(),
    birth_date: input.birthDate,
    sex: input.sex,
    birth_weight_g: input.birthWeightG,
    birth_height_mm: input.birthHeightMm,
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined));
}

export async function getFamilyContext(user: User): Promise<FamilyContext | null> {
  const [fam] = await sql<{ id: string; name: string; timezone: string; role: "owner" | "member" }[]>`
    select f.id, f.name, f.timezone, m.role
    from family_members m join families f on f.id = m.family_id
    where m.user_id = ${user.id}`;
  if (!fam) return null;
  const babies = await sql<Baby[]>`
    select ${babyColumns} from babies where family_id = ${fam.id} order by created_at`;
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
  input: { familyName?: string; timezone?: string; baby: BabyInput & { name: string } },
): Promise<FamilyContext> {
  if (await getFamilyContext(user)) throw new UserError("ALREADY_IN_FAMILY", "이미 가족에 속해 있습니다.");
  const tz = input.timezone ?? "Asia/Seoul";
  if (!validTimezone(tz)) throw new UserError("BAD_TIMEZONE", `알 수 없는 시간대입니다: ${tz}`);
  const familyName = input.familyName?.trim() || `${input.baby.name.trim()}네`;
  await sql.begin(async (tx) => {
    const [fam] = await tx<{ id: string }[]>`
      insert into families (name, timezone) values (${familyName}, ${tz}) returning id`;
    await tx`insert into family_members (family_id, user_id, role) values (${fam!.id}, ${user.id}, 'owner')`;
    await tx`insert into babies ${tx({ family_id: fam!.id, ...babyValues(input.baby) })}`;
  });
  return (await getFamilyContext(user))!;
}

export async function addBaby(ctx: FamilyContext, input: BabyInput & { name: string }): Promise<Baby> {
  const [baby] = await sql<Baby[]>`
    insert into babies ${sql({ family_id: ctx.familyId, ...babyValues(input) })} returning ${babyColumns}`;
  return baby!;
}

export async function updateBaby(ctx: FamilyContext, baby: Baby, input: BabyInput): Promise<Baby> {
  const set = babyValues(input);
  if (Object.keys(set).length === 0) return baby;
  const [row] = await sql<Baby[]>`
    update babies set ${sql(set)} where id = ${baby.id} and family_id = ${ctx.familyId} returning ${babyColumns}`;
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
  and not exists (select from supplements where family_id = ${familyId})
  and not exists (select from diary_entries where family_id = ${familyId})`;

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
export async function resolveTime(at: string | undefined, tz: string): Promise<Date> {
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
export interface MeasureInput {
  /** In the unit of the type's column (MEASURES): grams, ℃, mm. */
  value: number;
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
      r.formula_product_id, fp.name as formula_name, r.formula_cost_won,
      r.weight_g, r.temp_c::float8 as temp_c, r.height_mm, r.head_mm,
      r.supplement_id, sp.kind as supplement_kind, sp.name as supplement_name, sp.unit as supplement_unit, r.dose::float8 as dose,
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

export type RecordInput =
  | ({ type: "feeding" } & FeedingInput)
  | ({ type: "diaper" } & DiaperInput)
  | ({ type: MeasureType } & MeasureInput)
  | ({ type: "supplement" } & SupplementGiven);

/** A record to write: what, when (now when left out) and a note. */
export interface NewRecord {
  input: RecordInput;
  at?: string;
  memo?: string;
}

export async function addRecord(ctx: FamilyContext, user: User, baby: Baby, input: RecordInput, at?: string, memo?: string): Promise<RecordRow> {
  return (await addRecords(ctx, user, baby, [{ input, at, memo }])).records[0]!;
}

/**
 * Writes several records at once (a day copied from a notebook): all of them, or none when one is wrong.
 * `repeats` are records the baby already had of the same kind (the same way of feeding, the same product)
 * in the same minute, which are likely doubles.
 */
export async function addRecords(ctx: FamilyContext, user: User, baby: Baby, items: NewRecord[]): Promise<{ records: RecordRow[]; repeats: RecordRow[] }> {
  const times: Date[] = [];
  for (const [i, item] of items.entries()) {
    try {
      times.push(await resolveTime(item.at, ctx.timezone));
    } catch (err) {
      if (err instanceof UserError && items.length > 1) throw new UserError(err.code, `${i + 1}번째 항목: ${err.message}`);
      throw err;
    }
  }
  const minute = (t: Date | string) => Math.floor(new Date(t).getTime() / 60_000);
  const span = times.map((t) => t.getTime());
  const near = await sql<RecordRow[]>`
    ${recordSelect(ctx.timezone)}
    where r.family_id = ${ctx.familyId} and r.baby_id = ${baby.id}
      and r.at >= ${new Date(Math.min(...span) - 60_000)} and r.at <= ${new Date(Math.max(...span) + 60_000)}
    order by r.at, r.created_at`;
  const repeats = near.filter((r) =>
    items.some(
      ({ input }, i) =>
        input.type === r.type &&
        minute(times[i]!) === minute(r.at) &&
        (input.type !== "supplement" || input.supplement_id === r.supplement_id) &&
        // breast and then a bottle in the same minute are two feedings, not one written twice
        (input.type !== "feeding" || input.feed_kind === r.feed_kind),
    ),
  );
  const ids = await sql.begin(async (tx) => {
    const out: string[] = [];
    for (const [i, item] of items.entries()) out.push(await insertRecord(tx, ctx, user, baby, item, times[i]!));
    return out;
  });
  const rows = await sql<RecordRow[]>`${recordSelect(ctx.timezone)} where r.family_id = ${ctx.familyId} and r.id in ${sql(ids)}`;
  return { records: ids.map((id) => rows.find((r) => r.id === id)!), repeats };
}

async function insertRecord(tx: postgres.TransactionSql, ctx: FamilyContext, user: User, baby: Baby, { input, memo }: NewRecord, t: Date): Promise<string> {
  const f = input.type === "feeding" ? { ...input } : null;
  const d = input.type === "diaper" ? { ...input } : null;
  const measured = (type: MeasureType) => (input.type === type ? input.value : null);
  const s = input.type === "supplement" ? input : null;
  if (f && f.feed_kind !== "breast" && f.side) f.side = undefined;
  if (f && f.feed_kind !== "formula") f.formula_product_id = undefined;
  if (d && d.diaper_kind === "wet") {
    d.stool_color = undefined;
    d.stool_texture = undefined;
  }
  const [row] = await tx<{ id: string }[]>`
    insert into records (family_id, baby_id, type, at, feed_kind, side, amount_ml, duration_min, formula_product_id,
                         diaper_kind, stool_color, stool_texture, weight_g, temp_c, height_mm, head_mm, supplement_id, dose, memo, created_by)
    values (${ctx.familyId}, ${baby.id}, ${input.type}, ${t},
            ${f?.feed_kind ?? null}, ${f?.side ?? null}, ${f?.amount_ml ?? null}, ${f?.duration_min ?? null},
            ${f?.formula_product_id ?? null},
            ${d?.diaper_kind ?? null}, ${d?.stool_color ?? null}, ${d?.stool_texture ?? null},
            ${measured("weight")}, ${measured("temperature")}, ${measured("height")}, ${measured("head")},
            ${s?.supplement_id ?? null}, ${s?.dose ?? null}, ${memo?.trim() || null}, ${user.id})
    returning id`;
  await tx`update records r set formula_cost_won = ${FORMULA_COST} where r.id = ${row!.id}`;
  return row!.id;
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
  temp_c?: number;
  height_mm?: number;
  head_mm?: number;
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
    weight: [MEASURES.weight.column],
    temperature: [MEASURES.temperature.column],
    height: [MEASURES.height.column],
    head: [MEASURES.head.column],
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

/** Records of some days, oldest first (the latest `limit`). */
export async function listRecords(
  ctx: FamilyContext,
  opts: { babyId?: string; from: string; days: number; type?: RecordType; limit?: number },
): Promise<RecordRow[]> {
  const tz = ctx.timezone;
  const rows = await sql<RecordRow[]>`
    ${recordSelect(tz)}
    where r.family_id = ${ctx.familyId}
      and r.at >= (${opts.from}::date::timestamp at time zone ${tz})
      and r.at < ((${opts.from}::date + ${opts.days}::int)::timestamp at time zone ${tz})
      ${opts.babyId ? sql`and r.baby_id = ${opts.babyId}` : sql``}
      ${opts.type ? sql`and r.type = ${opts.type}` : sql``}
    order by r.at desc, r.created_at desc
    limit ${opts.limit ?? 1000}`;
  return rows.reverse();
}

/** Every record of the family, oldest first (what the web report keeps on the device). */
export async function exportRecords(ctx: FamilyContext, babyId?: string): Promise<RecordRow[]> {
  return sql<RecordRow[]>`
    ${recordSelect(ctx.timezone)}
    where r.family_id = ${ctx.familyId} ${babyId ? sql`and r.baby_id = ${babyId}` : sql``}
    order by r.at, r.created_at`;
}

export type LastRecords = Record<Exclude<RecordType, "supplement">, RecordRow | null>;

/** The baby's latest record of each type. */
export async function lastRecords(ctx: FamilyContext, babyId: string): Promise<LastRecords> {
  const types = RECORD_TYPES.filter((t) => t !== "supplement");
  const last = await Promise.all(
    types.map((t) => sql<RecordRow[]>`
      ${recordSelect(ctx.timezone)}
      where r.baby_id = ${babyId} and r.type = ${t} order by r.at desc, r.created_at desc limit 1`),
  );
  return Object.fromEntries(types.map((t, i) => [t, last[i]![0] ?? null])) as LastRecords;
}

/** A baby's measurements, oldest first (the latest `limit` of each type). */
export async function listMeasurements(ctx: FamilyContext, babyId: string, limit = 400): Promise<RecordRow[]> {
  return sql<RecordRow[]>`
    ${recordSelect(ctx.timezone)}
    where r.family_id = ${ctx.familyId} and r.id in (
      select id from (
        select id, row_number() over (partition by type order by at desc, created_at desc) as n
        from records where baby_id = ${babyId} and type in ${sql(MEASURE_TYPES)}
      ) x where n <= ${limit})
    order by r.at, r.created_at`;
}

/** The last medicine the baby was given, or null. */
export async function lastMedicine(ctx: FamilyContext, babyId: string): Promise<RecordRow | null> {
  const [row] = await sql<RecordRow[]>`
    ${recordSelect(ctx.timezone)}
    where r.family_id = ${ctx.familyId} and r.baby_id = ${babyId} and r.type = 'supplement' and sp.kind = 'medicine'
    order by r.at desc, r.created_at desc limit 1`;
  return row ?? null;
}

/** The measurement of the same type before this one (to say how it changed), or null. */
export async function previousMeasurement(ctx: FamilyContext, r: RecordRow): Promise<RecordRow | null> {
  const [row] = await sql<RecordRow[]>`
    ${recordSelect(ctx.timezone)}
    where r.family_id = ${ctx.familyId} and r.baby_id = ${r.baby_id} and r.type = ${r.type}
      and r.at < ${new Date(r.at)} and r.id <> ${r.id}
    order by r.at desc, r.created_at desc limit 1`;
  return row ?? null;
}
