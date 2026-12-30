import { sql } from "./db.js";
import type { User } from "./auth.js";
import { DIARY_MAX, type DiaryEntry } from "./diary-day.js";
import { type Baby, type FamilyContext, resolveBaby, resolveTime, today, UserError } from "./repo.js";

export * from "./diary-day.js";

/**
 * The diary: what a member writes about a baby's day. An entry belongs to no record, is about a day
 * (with a time of day when it is about a moment), and keeps who wrote it. The whole family reads and
 * corrects it, as it does the records.
 */

const SELECT = sql`
  select d.id, d.baby_id, b.name as baby_name, to_char(d.day, 'YYYY-MM-DD') as day, to_char(d.at_time, 'HH24:MI') as time,
         d.body, d.author_id, u.name as author_name
  from diary_entries d join babies b on b.id = d.baby_id left join users u on u.id = d.author_id`;

/** Whole-day entries first, then the moments in order of time; equal ones as they were written. */
const ORDER = sql`order by d.day, d.at_time nulls first, d.created_at`;

/** When an entry is about: a day, and a time of day or none. */
export interface DiaryWhen {
  day: string;
  time: string | null;
}

const isClock = (s: string) => /^\d{1,2}:\d{2}$/.test(s);

/**
 * Where an entry goes. `at` alone is a moment ('HH:MM': the latest such time, or ISO 8601); `date` alone is
 * the day as a whole; both together are that time on that day; neither is now. Nothing is written ahead of time.
 */
export async function resolveWhen(ctx: FamilyContext, w: { date?: string; at?: string }): Promise<DiaryWhen> {
  if (w.date && !w.at) {
    if (w.date > (await today(ctx.timezone))) throw new UserError("FUTURE_DATE", "앞으로 올 날의 일기는 쓸 수 없습니다.");
    return { day: w.date, time: null };
  }
  const at = w.date && w.at && isClock(w.at.trim()) ? `${w.date}T${w.at.trim()}` : w.at;
  const t = await resolveTime(at, ctx.timezone);
  const [row] = await sql<DiaryWhen[]>`
    select to_char(${t}::timestamptz at time zone ${ctx.timezone}, 'YYYY-MM-DD') as day,
           to_char(${t}::timestamptz at time zone ${ctx.timezone}, 'HH24:MI') as time`;
  return row!;
}

function bodyOf(text: string | undefined): string {
  const body = text?.trim() ?? "";
  if (!body) throw new UserError("MISSING_ARG", "text(일기에 쓸 글)가 필요합니다.");
  if (body.length > DIARY_MAX) throw new UserError("TOO_LONG", `일기 한 편은 ${DIARY_MAX}자까지입니다. 나눠서 써 주세요.`);
  return body;
}

export interface NewEntry {
  text: string;
  date?: string;
  at?: string;
}

/** Writes entries (several when a notebook is copied): all of them, or none when one is wrong. */
export async function addEntries(ctx: FamilyContext, user: User, baby: Baby, items: NewEntry[]): Promise<DiaryEntry[]> {
  const rows: { body: string; when: DiaryWhen }[] = [];
  for (const [i, item] of items.entries()) {
    try {
      rows.push({ body: bodyOf(item.text), when: await resolveWhen(ctx, item) });
    } catch (err) {
      if (err instanceof UserError && items.length > 1) throw new UserError(err.code, `${i + 1}번째 항목: ${err.message}`);
      throw err;
    }
  }
  const ids = await sql.begin(async (tx) => {
    const out: string[] = [];
    for (const { body, when } of rows) {
      const [row] = await tx<{ id: string }[]>`
        insert into diary_entries (family_id, baby_id, day, at_time, body, author_id)
        values (${ctx.familyId}, ${baby.id}, ${when.day}, ${when.time}, ${body}, ${user.id}) returning id`;
      out.push(row!.id);
    }
    return out;
  });
  const written = await sql<DiaryEntry[]>`${SELECT} where d.family_id = ${ctx.familyId} and d.id in ${sql(ids)}`;
  return ids.map((id) => written.find((e) => e.id === id)!);
}

export async function getEntry(ctx: FamilyContext, id: string): Promise<DiaryEntry> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new UserError("BAD_DIARY_ID", "일기 id 형식이 올바르지 않습니다.");
  const [row] = await sql<DiaryEntry[]>`${SELECT} where d.id = ${id} and d.family_id = ${ctx.familyId}`;
  if (!row) throw new UserError("DIARY_NOT_FOUND", "해당 일기를 찾을 수 없습니다.");
  return row;
}

/** The entries of some days, or all of them; a day's in the order its page shows them. */
export async function listEntries(ctx: FamilyContext, opts: { babyId?: string; from?: string; days?: number } = {}): Promise<DiaryEntry[]> {
  return sql<DiaryEntry[]>`
    ${SELECT}
    where d.family_id = ${ctx.familyId}
      ${opts.babyId ? sql`and d.baby_id = ${opts.babyId}` : sql``}
      ${opts.from ? sql`and d.day >= ${opts.from}::date` : sql``}
      ${opts.from && opts.days ? sql`and d.day < ${opts.from}::date + ${opts.days}::int` : sql``}
    ${ORDER}`;
}

export interface EntryPatch {
  text?: string;
  /** Another day; the time of day stays. */
  date?: string;
  /** Another time ('HH:MM' on the entry's day, or ISO 8601 for the day too); null makes it about the whole day. */
  at?: string | null;
  baby?: string;
}

export async function updateEntry(ctx: FamilyContext, id: string, patch: EntryPatch): Promise<DiaryEntry> {
  const current = await getEntry(ctx, id);
  const set: Record<string, unknown> = {};
  if (patch.text !== undefined) set.body = bodyOf(patch.text);
  if (patch.baby !== undefined) set.baby_id = resolveBaby(ctx, patch.baby).id;
  if (patch.at === null) {
    set.at_time = null;
    if (patch.date) set.day = (await resolveWhen(ctx, { date: patch.date })).day;
  } else if (patch.at !== undefined) {
    // A bare time is a time on the entry's own day, not the latest such time.
    const when = await resolveWhen(ctx, { date: patch.date ?? (isClock(patch.at.trim()) ? current.day : undefined), at: patch.at });
    set.day = when.day;
    set.at_time = when.time;
  } else if (patch.date) {
    const when = await resolveWhen(ctx, current.time ? { date: patch.date, at: current.time } : { date: patch.date });
    set.day = when.day;
  }
  if (Object.keys(set).length === 0) return current;
  set.updated_at = new Date();
  await sql`update diary_entries set ${sql(set)} where id = ${id} and family_id = ${ctx.familyId}`;
  return getEntry(ctx, id);
}

export async function removeEntry(ctx: FamilyContext, id: string): Promise<DiaryEntry> {
  const row = await getEntry(ctx, id);
  await sql`delete from diary_entries where id = ${id} and family_id = ${ctx.familyId}`;
  return row;
}
