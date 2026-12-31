import { sql } from "./db.js";
import type { User } from "./auth.js";
import {
  COMMENT_MAX,
  NICKNAME_MAX,
  NICKNAME_MIN,
  POST_MAX,
  POSTS_PER_PAGE,
  REPORT_REASONS,
  type Comment,
  type CommentThread,
  type Post,
  type ReportReason,
  type Shared,
} from "./community-post.js";
import { getEntry } from "./diary.js";
import { babyAge } from "./format.js";
import { type Baby, type FamilyContext, listRecords, today, UserError } from "./repo.js";

export * from "./community-post.js";

/**
 * The community: posts every member of the service reads, with comments one level deep, likes and reports.
 * A writer is shown by a nickname of their own choosing and by nothing else of the account. A post may carry
 * a copy of a day's feedings or of a diary entry of the writer's family, with the baby's age in place of the name.
 * What an operator has hidden is read only by its writer; what someone reported is no longer shown to them.
 */

const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** What is acted on: a post or a comment, by its id. */
export interface Target {
  kind: "post" | "comment";
  id: string;
}

const STAMP = `YYYY-MM-DD"T"HH24:MI:SS.US"Z"`;

// ---------------------------------------------------------------- nickname

export async function getNickname(user: User): Promise<string | null> {
  const [row] = await sql<{ nickname: string }[]>`select nickname from community_profiles where user_id = ${user.id}`;
  return row?.nickname ?? null;
}

/** Sets or changes the nickname everything the member wrote is shown under. No two members share one. */
export async function setNickname(user: User, raw: string | undefined): Promise<string> {
  const nickname = (raw ?? "").normalize("NFC").trim();
  if (!new RegExp(`^[\\p{L}\\p{N}_]{${NICKNAME_MIN},${NICKNAME_MAX}}$`, "u").test(nickname)) {
    throw new UserError("BAD_NICKNAME", `닉네임은 ${NICKNAME_MIN}~${NICKNAME_MAX}자의 한글·영문·숫자로 정해 주세요(띄어쓰기 없이).`);
  }
  try {
    await sql`
      insert into community_profiles (user_id, nickname) values (${user.id}, ${nickname})
      on conflict (user_id) do update set nickname = excluded.nickname, updated_at = now()`;
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new UserError("NICKNAME_TAKEN", `'${nickname}'은(는) 이미 쓰는 사람이 있습니다. 다른 닉네임을 정해 주세요.`);
    throw err;
  }
  return nickname;
}

async function requireNickname(user: User): Promise<string> {
  const nickname = await getNickname(user);
  if (!nickname) throw new UserError("NO_NICKNAME", "커뮤니티에서 쓸 닉네임을 먼저 정해 주세요. 글과 댓글에는 계정 이름 대신 닉네임이 보입니다.");
  return nickname;
}

// ---------------------------------------------------------------- reading

/** Not hidden (or the reader's own), and not something the reader reported. */
const readable = (me: string, t: "p" | "c") =>
  t === "p"
    ? sql`(p.hidden_at is null or p.author_id = ${me}) and not exists (select from community_reports r where r.post_id = p.id and r.reporter_id = ${me})`
    : sql`(c.hidden_at is null or c.author_id = ${me}) and not exists (select from community_reports r where r.comment_id = c.id and r.reporter_id = ${me})`;

const postSelect = (me: string) => sql`
  select p.id, coalesce(pr.nickname, '탈퇴한 회원') as nickname, (p.author_id = ${me}) as mine, p.body, p.shared,
         to_char(p.created_at at time zone 'UTC', ${STAMP}) as created_at, (p.hidden_at is not null) as hidden,
         (select count(*)::int from community_likes l where l.post_id = p.id) as likes,
         exists (select from community_likes l where l.post_id = p.id and l.user_id = ${me}) as liked,
         (select count(*)::int from community_comments c left join community_comments t on t.id = c.parent_id
          where c.post_id = p.id and c.hidden_at is null and t.hidden_at is null) as comments
  from community_posts p left join community_profiles pr on pr.user_id = p.author_id`;

/**
 * The latest posts first, a page at a time: `before` is the created_at of the last post of the page before.
 * `more` says whether an older page follows.
 */
export async function listPosts(user: User, opts: { before?: string; mine?: boolean; limit?: number } = {}): Promise<{ posts: Post[]; more: boolean }> {
  const limit = Math.min(Math.max(opts.limit ?? POSTS_PER_PAGE, 1), 50);
  const before = opts.before && !Number.isNaN(Date.parse(opts.before)) ? opts.before : null;
  const rows = await sql<Post[]>`
    ${postSelect(user.id)}
    where ${readable(user.id, "p")}
      ${before ? sql`and p.created_at < ${before}::timestamptz` : sql``}
      ${opts.mine ? sql`and p.author_id = ${user.id}` : sql``}
    order by p.created_at desc
    limit ${limit + 1}`;
  return { posts: rows.slice(0, limit), more: rows.length > limit };
}

export async function getPost(user: User, id: string): Promise<Post> {
  const [row] = isId(id) ? await sql<Post[]>`${postSelect(user.id)} where p.id = ${id} and ${readable(user.id, "p")}` : [];
  if (!row) throw new UserError("POST_NOT_FOUND", "해당 글을 찾을 수 없습니다. 지워졌거나 가려진 글일 수 있습니다.");
  return row;
}

const commentSelect = (me: string) => sql`
  select c.id, c.post_id, c.parent_id, coalesce(pr.nickname, '탈퇴한 회원') as nickname, (c.author_id = ${me}) as mine, c.body,
         to_char(c.created_at at time zone 'UTC', ${STAMP}) as created_at, (c.hidden_at is not null) as hidden,
         (select count(*)::int from community_likes l where l.comment_id = c.id) as likes,
         exists (select from community_likes l where l.comment_id = c.id and l.user_id = ${me}) as liked,
         (select tp.nickname from community_comments t join community_profiles tp on tp.user_id = t.author_id
          where t.id = c.reply_to and t.parent_id is not null) as mention
  from community_comments c left join community_profiles pr on pr.user_id = c.author_id`;

/** A post's comments as threads: the top-level ones in the order they were written, each with its replies. */
export async function listComments(user: User, postId: string): Promise<CommentThread[]> {
  const rows = await sql<Comment[]>`${commentSelect(user.id)} where c.post_id = ${postId} and ${readable(user.id, "c")} order by c.created_at, c.id`;
  const threads = new Map<string, CommentThread>();
  for (const c of rows) if (!c.parent_id) threads.set(c.id, { ...c, replies: [] });
  // A reply under a comment the reader does not see goes with it.
  for (const c of rows) if (c.parent_id) threads.get(c.parent_id)?.replies.push(c);
  return [...threads.values()];
}

async function getComment(user: User, id: string): Promise<Comment> {
  const [row] = isId(id) ? await sql<Comment[]>`${commentSelect(user.id)} where c.id = ${id} and ${readable(user.id, "c")}` : [];
  if (!row) throw new UserError("COMMENT_NOT_FOUND", "해당 댓글을 찾을 수 없습니다. 지워졌거나 가려진 댓글일 수 있습니다.");
  return row;
}

// ---------------------------------------------------------------- sharing

/** A day's feedings and diapers of a baby, as a post carries them. */
export async function shareDay(ctx: FamilyContext, baby: Baby, date: string | undefined): Promise<Shared> {
  const todayStr = await today(ctx.timezone);
  const day = date ?? todayStr;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new UserError("BAD_DATE", "날짜는 YYYY-MM-DD 로 적어 주세요.");
  if (day > todayStr) throw new UserError("FUTURE_DATE", "앞으로 올 날의 기록은 나눌 수 없습니다.");
  const records = await listRecords(ctx, { babyId: baby.id, from: day, days: 1 });
  const feedings = records.filter((r) => r.type === "feeding");
  const diapers = records.filter((r) => r.type === "diaper");
  if (feedings.length + diapers.length === 0) throw new UserError("NOTHING_TO_SHARE", "그날은 나눌 수유·기저귀 기록이 없습니다.");
  return {
    kind: "day",
    age: baby.birth_date ? babyAge(baby.birth_date, day) : null,
    feedings: feedings.map((r) => ({ time: r.local_time, kind: r.feed_kind, side: r.side, ml: r.amount_ml, min: r.duration_min })),
    wet: diapers.filter((r) => r.diaper_kind === "wet" || r.diaper_kind === "both").length,
    dirty: diapers.filter((r) => r.diaper_kind === "dirty" || r.diaper_kind === "both").length,
    diapers: diapers.length,
  };
}

/** One diary entry of the family, as a post carries it. */
export async function shareDiary(ctx: FamilyContext, entryId: string): Promise<Shared> {
  const entry = await getEntry(ctx, entryId);
  const birth = ctx.babies.find((b) => b.id === entry.baby_id)?.birth_date;
  return { kind: "diary", age: birth ? babyAge(birth, entry.day) : null, body: entry.body };
}

// ---------------------------------------------------------------- writing

function textOf(raw: string | undefined, max: number, what: string): string {
  const body = raw?.replace(/\r\n/g, "\n").trim() ?? "";
  if (!body) throw new UserError("MISSING_ARG", `${what}에 쓸 글이 필요합니다.`);
  if (body.length > max) throw new UserError("TOO_LONG", `${what}은 ${max}자까지입니다.`);
  return body;
}

/** Not more in a day than a person writes: keeps a runaway program from flooding everyone's list. */
const DAILY = { post: 20, comment: 200 };

async function underLimit(user: User, what: keyof typeof DAILY): Promise<void> {
  const table = what === "post" ? sql`community_posts` : sql`community_comments`;
  const [row] = await sql<{ n: number }[]>`select count(*)::int as n from ${table} where author_id = ${user.id} and created_at > now() - interval '1 day'`;
  if (row!.n >= DAILY[what]) throw new UserError("TOO_MANY", `하루에 쓸 수 있는 ${what === "post" ? "글" : "댓글"} 수를 넘었습니다. 내일 다시 써 주세요.`);
}

export async function addPost(user: User, input: { text: string | undefined; shared?: Shared | null }): Promise<Post> {
  await requireNickname(user);
  const body = textOf(input.text, POST_MAX, "글");
  await underLimit(user, "post");
  const [row] = await sql<{ id: string }[]>`
    insert into community_posts (author_id, body, shared) values (${user.id}, ${body}, ${input.shared ? sql.json(input.shared as never) : null}) returning id`;
  return getPost(user, row!.id);
}

/**
 * A comment on a post, or a reply (`replyTo`: the comment answered). Replies are one level deep: one that answers
 * a reply joins the same thread and names whom it answers.
 */
export async function addComment(user: User, postId: string, input: { text: string | undefined; replyTo?: string }): Promise<Comment> {
  await requireNickname(user);
  const post = await getPost(user, postId);
  const body = textOf(input.text, COMMENT_MAX, "댓글");
  let parent: string | null = null;
  let replyTo: string | null = null;
  if (input.replyTo) {
    const answered = await getComment(user, input.replyTo);
    if (answered.post_id !== post.id) throw new UserError("COMMENT_NOT_FOUND", "그 글의 댓글이 아닙니다.");
    parent = answered.parent_id ?? answered.id;
    replyTo = answered.id;
  }
  await underLimit(user, "comment");
  const [row] = await sql<{ id: string }[]>`
    insert into community_comments (post_id, parent_id, reply_to, author_id, body) values (${post.id}, ${parent}, ${replyTo}, ${user.id}, ${body}) returning id`;
  return getComment(user, row!.id);
}

/** Checks that the target is there for this reader, and says whether it is the reader's own. */
async function find(user: User, target: Target): Promise<{ mine: boolean; post_id: string }> {
  if (target.kind === "post") {
    const post = await getPost(user, target.id);
    return { mine: post.mine, post_id: post.id };
  }
  const comment = await getComment(user, target.id);
  return { mine: comment.mine, post_id: comment.post_id };
}

/** Likes a post or a comment, or takes the like back: `on` says which, and without it the like flips. */
export async function setLike(user: User, target: Target, on?: boolean): Promise<{ liked: boolean; likes: number; post_id: string }> {
  const { post_id } = await find(user, target);
  const column = target.kind === "post" ? sql`post_id` : sql`comment_id`;
  const [had] = await sql`select 1 from community_likes where ${column} = ${target.id} and user_id = ${user.id}`;
  const liked = on ?? !had;
  if (liked && !had) await sql`insert into community_likes (${column}, user_id) values (${target.id}, ${user.id}) on conflict do nothing`;
  if (!liked && had) await sql`delete from community_likes where ${column} = ${target.id} and user_id = ${user.id}`;
  const [row] = await sql<{ n: number }[]>`select count(*)::int as n from community_likes where ${column} = ${target.id}`;
  return { liked, likes: row!.n, post_id };
}

/** Deletes the member's own post (with its comments) or comment (with its replies). */
export async function remove(user: User, target: Target): Promise<{ post_id: string }> {
  const { mine, post_id } = await find(user, target);
  if (!mine) throw new UserError("NOT_YOURS", "내가 쓴 글과 댓글만 지울 수 있습니다. 문제가 있는 글은 신고해 주세요.");
  if (target.kind === "post") await sql`delete from community_posts where id = ${target.id} and author_id = ${user.id}`;
  else await sql`delete from community_comments where id = ${target.id} and author_id = ${user.id}`;
  return { post_id };
}

/** Reports someone else's post or comment to the operators. The one who reported it no longer sees it. */
export async function report(user: User, target: Target, reason: string | undefined): Promise<{ post_id: string }> {
  const why = (REPORT_REASONS as readonly string[]).includes(reason ?? "") ? (reason as ReportReason) : "other";
  const { mine, post_id } = await find(user, target);
  if (mine) throw new UserError("OWN_POST", "내가 쓴 것은 신고하지 않고 지울 수 있습니다.");
  const column = target.kind === "post" ? sql`post_id` : sql`comment_id`;
  await sql`insert into community_reports (${column}, reporter_id, reason) values (${target.id}, ${user.id}, ${why}) on conflict do nothing`;
  return { post_id };
}
