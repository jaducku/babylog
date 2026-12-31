import express, { Router, type Request, type Response } from "express";
import { ChevronDown, CircleAlert, Ellipsis, Heart, MessageCircle, PenLine } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@babylog/ui/components/alert";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { Textarea } from "@babylog/ui/components/textarea";
import { cn } from "@babylog/ui/utils";
import type { User } from "@babylog/core/auth";
import {
  addComment,
  addPost,
  COMMENT_MAX,
  getNickname,
  getPost,
  listComments,
  listPosts,
  NICKNAME_MAX,
  NICKNAME_MIN,
  POST_MAX,
  REASON_NAME,
  remove,
  report,
  REPORT_REASONS,
  setLike,
  setNickname,
  shareDay,
  shareDiary,
  type Comment,
  type CommentThread,
  type Post,
  type Shared,
  type Target,
} from "@babylog/core/community";
import { listEntries } from "@babylog/core/diary";
import { shortDate, todayIn } from "@babylog/core/format";
import { getFamilyContext, listRecords, shiftDate, summarize, UserError, type FamilyContext } from "@babylog/core/repo";
import { Byline, SharedBlock } from "@babylog/report/community";
import { BackRow } from "@babylog/report/nav";
import { send } from "@babylog/web-kit/layout";
import { AppTabs, DiarySwitch } from "./app-tabs.js";
import { signedIn } from "./family.js";
import { Page } from "./page.js";

/**
 * The community on the web: posts every member reads, written and answered here as well as in Claude.
 * It sits in the diary tab, beside the member's own diary. Unlike the report it is not kept on the device:
 * these pages are always drawn by the server (the service worker leaves them alone), so they need a connection.
 * Besides invites and access tokens, the only thing the web app writes. The session cookie is SameSite=Lax, so no
 * other site can send these forms. No script: every control is a form or a link.
 */
export const community = Router();

const HOME = "/app/community";
const form = express.urlencoded({ extended: false, limit: "16kb" });

/** What other members wrote changes all the time: never kept by the browser. */
community.use(HOME, (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function Frame({ req, title = "커뮤니티", children }: { req: Request; title?: string; children: ReactNode }) {
  return (
    <Page title={title} session={req.session} area="app" tabs>
      <AppTabs active="diary" />
      <div data-community className="mx-auto grid w-full max-w-2xl grid-cols-1 gap-4 md:gap-6">
        {children}
      </div>
    </Page>
  );
}

const NOTICE: Record<string, string> = {
  reported: "신고했어요. 운영자가 확인합니다. 신고한 글은 더 보이지 않습니다.",
  removed: "지웠어요.",
  nickname: "닉네임을 정했어요.",
};

function Notice({ code }: { code: unknown }) {
  const text = typeof code === "string" ? NOTICE[code] : undefined;
  return text ? (
    <p data-notice role="status" className="bg-muted rounded-lg px-4 py-3 text-[15px] font-medium break-keep">
      {text}
    </p>
  ) : null;
}

/** A form's way back: an address inside the community and nowhere else. */
function backOf(raw: unknown, fallback: string): string {
  return typeof raw === "string" && /^\/app\/community[/?#]?[\w\-/?=&#.:%]*$/.test(raw) && !raw.includes("//") ? raw : fallback;
}

// ---------------------------------------------------------------- pieces

const FIELD = "border-input dark:bg-input/30 h-11 w-full min-w-0 rounded-lg border bg-transparent px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]";

function LikeButton({ target, likes, liked, back }: { target: Target; likes: number; liked: boolean; back: string }) {
  return (
    <form method="post" action={`${HOME}/like`}>
      <input type="hidden" name="kind" value={target.kind} />
      <input type="hidden" name="id" value={target.id} />
      <input type="hidden" name="back" value={back} />
      <Button type="submit" variant="ghost" data-like aria-pressed={liked} aria-label={liked ? "공감 취소" : "공감"} className={cn("min-w-11 gap-1 px-2 tabular-nums", !liked && "text-muted-foreground")}>
        <Heart className={cn(liked && "fill-current")} />
        {likes > 0 && likes}
      </Button>
    </form>
  );
}

/**
 * The "more" of a post or a comment: deleting one's own, reporting someone else's. It lies over the byline's row
 * and opens in place, pushing down what follows (no script and nothing floating).
 */
function Menu({ target, mine, className }: { target: Target; mine: boolean; className?: string }) {
  const what = target.kind === "post" ? "글" : "댓글";
  return (
    <details data-menu className={cn("col-span-2 col-start-1 row-start-1", className)}>
      <summary aria-label={mine ? `${what} 지우기` : `${what} 신고`} title="더 보기" className="text-muted-foreground hover:bg-muted hover:text-foreground ml-auto flex size-11 cursor-pointer list-none items-center justify-center rounded-lg [&::-webkit-details-marker]:hidden">
        <Ellipsis aria-hidden="true" className="size-4" />
      </summary>
      <form method="post" action={`${HOME}/${mine ? "delete" : "report"}`} className="bg-muted/50 mt-1 mb-2 grid grid-cols-1 gap-2 rounded-lg border p-3">
        <input type="hidden" name="kind" value={target.kind} />
        <input type="hidden" name="id" value={target.id} />
        {mine ? (
          <>
            <p className="text-[13px] leading-relaxed break-keep">
              {target.kind === "post" ? "이 글과 달린 댓글을 모두 지웁니다." : "이 댓글과 달린 답글을 지웁니다."} 되돌릴 수 없어요.
            </p>
            <Button type="submit" variant="destructive" data-delete>
              삭제
            </Button>
          </>
        ) : (
          <>
            <label className="grid grid-cols-1 gap-2 text-[13px] font-medium">
              신고하는 까닭
              <select name="reason" className={FIELD}>
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {REASON_NAME[r]}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" variant="outline" data-report>
              신고
            </Button>
          </>
        )}
      </form>
    </details>
  );
}

function PostCard({ post, full = false, back }: { post: Post; full?: boolean; back: string }) {
  const href = `${HOME}/${post.id}`;
  const text = <p className={cn("text-[15px] leading-relaxed break-words whitespace-pre-wrap", !full && "line-clamp-6")}>{post.body}</p>;
  return (
    <Card data-post={post.id} id={`p-${post.id}`} className="scroll-mt-20 gap-2 pb-2">
      <CardContent className="grid grid-cols-1 gap-3">
        {full ? (
          <>
            <div className="grid grid-cols-[1fr_auto] gap-x-2">
              <Byline nickname={post.nickname} at={post.created_at} hidden={post.hidden} className="col-start-1 row-start-1 min-h-11 items-center self-start" />
              <Menu target={{ kind: "post", id: post.id }} mine={post.mine} />
            </div>
            {text}
            {post.shared && <SharedBlock shared={post.shared} full />}
          </>
        ) : (
          <a href={href} data-open className="grid grid-cols-1 gap-3 rounded-lg outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]">
            <Byline nickname={post.nickname} at={post.created_at} hidden={post.hidden} />
            {text}
            {post.shared && <SharedBlock shared={post.shared} />}
          </a>
        )}
      </CardContent>
      <CardFooter className="gap-1 px-2">
        <LikeButton target={{ kind: "post", id: post.id }} likes={post.likes} liked={post.liked} back={full ? href : `${back}#p-${post.id}`} />
        {full ? (
          <span className="text-muted-foreground inline-flex h-11 items-center gap-1 px-2 text-[15px] font-medium tabular-nums">
            <MessageCircle aria-hidden="true" className="size-4" />
            {post.comments > 0 && post.comments}
          </span>
        ) : (
          <Button asChild variant="ghost" className="text-muted-foreground min-w-11 gap-1 px-2 tabular-nums">
            <a href={`${href}#comments`} aria-label={`댓글 ${post.comments}개`}>
              <MessageCircle />
              {post.comments > 0 && post.comments}
            </a>
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

function CommentForm({ postId, replyTo, label, focus = false }: { postId: string; replyTo?: Comment; label: string; focus?: boolean }) {
  return (
    <form method="post" action={`${HOME}/${postId}/comments`} data-comment-form={replyTo ? "reply" : "comment"} className="grid grid-cols-1 gap-2">
      {replyTo && <input type="hidden" name="reply_to" value={replyTo.id} />}
      <Textarea name="text" required maxLength={COMMENT_MAX} aria-label={label} placeholder={label} autoFocus={focus} className="min-h-20" />
      <div className="flex justify-end gap-2">
        {replyTo && (
          <Button asChild variant="ghost">
            <a href={`${HOME}/${postId}?open=${replyTo.parent_id ?? replyTo.id}#c-${replyTo.id}`}>취소</a>
          </Button>
        )}
        <Button type="submit">등록</Button>
      </div>
    </form>
  );
}

/** A comment or a reply: who and when, the words, and under them like and reply. */
function CommentItem({ c, postId, canWrite, replying }: { c: Comment; postId: string; canWrite: boolean; replying: string | null }) {
  const thread = c.parent_id ?? c.id;
  const here = `${HOME}/${postId}?open=${thread}#c-${c.id}`;
  return (
    <div id={`c-${c.id}`} data-comment={c.id} className="grid scroll-mt-20 grid-cols-[1fr_auto] gap-x-2 gap-y-1 py-2">
      <Byline nickname={c.nickname} at={c.created_at} hidden={c.hidden} className="col-start-1 row-start-1 min-h-11 items-center self-start" />
      <Menu target={{ kind: "comment", id: c.id }} mine={c.mine} />
      <p className="col-span-2 text-[15px] leading-relaxed break-words whitespace-pre-wrap">
        {c.mention && <span className="text-muted-foreground font-medium">@{c.mention} </span>}
        {c.body}
      </p>
      <div className="col-span-2 -ml-2 flex items-center gap-1">
        <LikeButton target={{ kind: "comment", id: c.id }} likes={c.likes} liked={c.liked} back={here} />
        {canWrite && (
          <Button asChild variant="ghost" size="sm" className="text-muted-foreground min-w-11">
            <a href={`${HOME}/${postId}?reply=${c.id}&open=${thread}#c-${c.id}`} data-reply>
              답글
            </a>
          </Button>
        )}
      </div>
      {replying === c.id && (
        <div className="col-span-2 pt-1 pb-2">
          <CommentForm postId={postId} replyTo={c} label={`${c.nickname}님에게 답글`} focus />
        </div>
      )}
    </div>
  );
}

/** A top-level comment with its replies folded under it (as on YouTube): "답글 3개" opens them. */
function Thread({ t, postId, canWrite, replying, open }: { t: CommentThread; postId: string; canWrite: boolean; replying: string | null; open: boolean }) {
  return (
    <li data-thread={t.id}>
      <CommentItem c={t} postId={postId} canWrite={canWrite} replying={replying} />
      {t.replies.length > 0 && (
        <details data-replies className="group pb-2" open={open}>
          <summary className="hover:bg-muted -ml-2 inline-flex h-11 cursor-pointer list-none items-center gap-1 rounded-lg px-2 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" />
            답글 {t.replies.length}개
          </summary>
          <div className="pl-8">
            {t.replies.map((r) => (
              <CommentItem key={r.id} c={r} postId={postId} canWrite={canWrite} replying={replying} />
            ))}
          </div>
        </details>
      )}
    </li>
  );
}

function NicknameCard({ current, back }: { current: string | null; back: string }) {
  return (
    <Card id="nickname" data-nickname-card className="scroll-mt-20">
      <CardHeader>
        <CardTitle>{current ? "닉네임 바꾸기" : "닉네임 정하기"}</CardTitle>
        <CardDescription className="leading-relaxed break-keep">
          글과 댓글에는 계정의 이름·이메일 대신 닉네임만 보입니다. {current ? "바꾸면 전에 쓴 글에도 새 닉네임이 보입니다." : "닉네임을 정하면 글을 쓰고 댓글을 달 수 있어요."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form method="post" action={`${HOME}/nickname`} className="flex gap-2">
          <input type="hidden" name="back" value={back} />
          <Input name="nickname" required minLength={NICKNAME_MIN} maxLength={NICKNAME_MAX} defaultValue={current ?? ""} autoComplete="off" aria-label="닉네임" placeholder={`${NICKNAME_MIN}~${NICKNAME_MAX}자, 한글·영문·숫자`} />
          <Button type="submit">{current ? "바꾸기" : "정하기"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- reading

community.get(HOME, async (req, res) => {
  if (!signedIn(req, res)) return;
  const user = req.user!;
  const mine = req.query.mine === "1";
  const before = typeof req.query.before === "string" ? req.query.before : undefined;
  const [nickname, { posts, more }] = await Promise.all([getNickname(user), listPosts(user, { before, mine })]);
  const here = `${HOME}${mine ? "?mine=1" : ""}`;
  send(
    res,
    <Frame req={req}>
      <div className="flex items-center justify-between gap-2">
        <DiarySwitch active="community" />
        {nickname && (
          <Button asChild>
            <a href={`${HOME}/new`} data-write>
              <PenLine />
              글쓰기
            </a>
          </Button>
        )}
      </div>
      <Notice code={req.query.notice} />
      {(!nickname || req.query.nick === "1") && <NicknameCard current={nickname} back={HOME} />}
      {nickname && (
        <div data-me className="text-muted-foreground -my-2 flex min-h-11 flex-wrap items-center gap-x-1 text-[13px]">
          <span className="text-foreground mr-1 font-medium">{nickname}</span>
          <a href={mine ? HOME : `${HOME}?mine=1`} data-mine aria-current={mine ? "true" : undefined} className="hover:bg-muted hover:text-foreground aria-[current]:text-foreground inline-flex h-11 items-center rounded-lg px-2 font-medium">
            {mine ? "모든 글 보기" : "내가 쓴 글"}
          </a>
          <a href={`${HOME}?nick=1#nickname`} className="hover:bg-muted hover:text-foreground inline-flex h-11 items-center rounded-lg px-2 font-medium">
            닉네임 바꾸기
          </a>
        </div>
      )}
      {posts.length === 0 ? (
        <p data-empty className="text-muted-foreground py-8 text-center text-[13px] leading-relaxed break-keep">
          {mine ? "아직 쓴 글이 없어요." : before ? "더 오래된 글이 없어요." : "아직 글이 없어요. 오늘 하루나 일기를 첫 글로 나눠 보세요."}
        </p>
      ) : (
        posts.map((p) => <PostCard key={p.id} post={p} back={here} />)
      )}
      {more && (
        <Button asChild variant="outline">
          <a href={`${HOME}?${mine ? "mine=1&" : ""}before=${encodeURIComponent(posts.at(-1)!.created_at)}`} data-more>
            이전 글 더 보기
          </a>
        </Button>
      )}
    </Frame>,
  );
});

/** What a post may share: the days of the last week with feedings or diapers, and the latest diary entries. */
async function shareOptions(ctx: FamilyContext): Promise<{ days: { value: string; label: string }[]; entries: { value: string; label: string }[] }> {
  const todayStr = todayIn(ctx.timezone);
  const [records, entries] = await Promise.all([listRecords(ctx, { from: shiftDate(todayStr, -6), days: 7 }), listEntries(ctx, { from: shiftDate(todayStr, -29), days: 30 })]);
  const many = ctx.babies.length > 1;
  const days = ctx.babies.flatMap((b) =>
    summarize(records.filter((r) => r.baby_id === b.id && (r.type === "feeding" || r.type === "diaper")))
      .reverse()
      .map((s) => ({
        value: `day:${b.id}:${s.date}`,
        label: `${many ? `${b.name} · ` : ""}${shortDate(s.date, todayStr)}${s.date === todayStr ? "(오늘)" : ""} · 수유 ${s.feedings}회 · 기저귀 ${s.diapers}회`,
      })),
  );
  const cut = (s: string) => (s.length > 24 ? `${s.slice(0, 24)}…` : s);
  return {
    days,
    entries: entries
      .reverse()
      .slice(0, 12)
      .map((e) => ({ value: `diary:${e.id}`, label: `${many ? `${e.baby_name} · ` : ""}${shortDate(e.day, todayStr)} · ${cut(e.body.replace(/\s+/g, " "))}` })),
  };
}

community.get(`${HOME}/new`, async (req, res) => {
  if (!signedIn(req, res)) return;
  const user = req.user!;
  if (!(await getNickname(user))) return void res.redirect(303, `${HOME}#nickname`);
  const ctx = await getFamilyContext(user);
  const share = ctx ? await shareOptions(ctx) : { days: [], entries: [] };
  send(
    res,
    <Frame req={req} title="글쓰기">
      <BackRow label="커뮤니티" go={HOME} />
      <Card>
        <CardHeader>
          <CardTitle>글쓰기</CardTitle>
          <CardDescription className="leading-relaxed break-keep">서비스를 쓰는 모든 가족이 읽습니다. 닉네임만 보이고, 아기 이름은 보이지 않아요.</CardDescription>
        </CardHeader>
        <CardContent>
          <form method="post" action={HOME} data-post-form className="grid grid-cols-1 gap-4">
            <Textarea name="text" required maxLength={POST_MAX} aria-label="글" placeholder="오늘 어땠나요? 나누고 싶은 이야기를 써 보세요." autoFocus />
            {share.days.length + share.entries.length > 0 && (
              <label className="grid grid-cols-1 gap-2 text-[15px] font-medium">
                함께 나눌 기록
                <select name="share" defaultValue="" className={FIELD}>
                  <option value="">나누지 않음</option>
                  {share.days.length > 0 && (
                    <optgroup label="하루 기록(수유·기저귀)">
                      {share.days.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {share.entries.length > 0 && (
                    <optgroup label="일기">
                      {share.entries.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <span className="text-muted-foreground text-[13px] leading-relaxed font-normal break-keep">
                  고른 기록은 아기 이름과 날짜 없이 “생후 49일째” 같은 나이와 함께 보입니다. 메모는 나누지 않아요. 올린 뒤에 기록을 고쳐도 글은 바뀌지 않습니다.
                </span>
              </label>
            )}
            <p className="text-muted-foreground text-[13px] leading-relaxed break-keep">
              서로 존중하는 말로 써 주세요. 여기의 글은 각자의 경험이고, 아기의 건강이 걱정될 때는 소아과에 물어보세요. 다른 사람의 개인정보나 광고는 가려질 수 있습니다.
            </p>
            <Button type="submit" size="xl">
              올리기
            </Button>
          </form>
        </CardContent>
      </Card>
    </Frame>,
  );
});

community.get(`${HOME}/:id`, async (req, res) => {
  if (!signedIn(req, res)) return;
  const user = req.user!;
  let post: Post;
  try {
    post = await getPost(user, String(req.params.id));
  } catch (err) {
    if (err instanceof UserError) return problem(req, res, err, HOME, 404);
    throw err;
  }
  const [nickname, threads] = await Promise.all([getNickname(user), listComments(user, post.id)]);
  const replying = typeof req.query.reply === "string" ? req.query.reply : null;
  const open = typeof req.query.open === "string" ? req.query.open : null;
  send(
    res,
    <Frame req={req}>
      <BackRow label="커뮤니티" go={HOME} />
      <Notice code={req.query.notice} />
      <PostCard post={post} full back={HOME} />
      <Card id="comments" data-comments className="scroll-mt-20 gap-2 pb-2">
        <CardHeader>
          <CardTitle className="tabular-nums">댓글 {post.comments}개</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-2">
          {nickname ? (
            <CommentForm postId={post.id} label="댓글 쓰기" />
          ) : (
            <Button asChild variant="outline">
              <a href={`${HOME}#nickname`}>닉네임을 정하고 댓글 쓰기</a>
            </Button>
          )}
          {threads.length > 0 && (
            <ul className="divide-y">
              {threads.map((t) => (
                <Thread key={t.id} t={t} postId={post.id} canWrite={!!nickname} replying={replying} open={open === t.id} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </Frame>,
  );
});

// ---------------------------------------------------------------- writing

/** Something the member can put right (a taken nickname, a post that is gone): said on a page with the way back. */
function problem(req: Request, res: Response, err: UserError, back: string, status = 400) {
  send(
    res,
    <Frame req={req}>
      <BackRow label="커뮤니티" go={HOME} />
      <Alert variant="destructive" data-problem={err.code}>
        <CircleAlert />
        <AlertTitle>그대로 할 수 없었어요</AlertTitle>
        <AlertDescription>
          <p className="break-keep">{err.message}</p>
        </AlertDescription>
      </Alert>
      <Button asChild variant="outline">
        <a href={back}>돌아가기</a>
      </Button>
    </Frame>,
    status,
  );
}

type Fields = Record<string, string | undefined>;

/** A form of the community: signed in, its fields as strings, and what the member can put right said on a page. */
function post(path: string, back: (req: Request) => string, fn: (user: User, body: Fields, req: Request) => Promise<string>) {
  community.post(path, form, async (req, res) => {
    if (!signedIn(req, res)) return;
    const body: Fields = {};
    for (const [k, v] of Object.entries((req.body ?? {}) as Record<string, unknown>)) if (typeof v === "string") body[k] = v;
    try {
      res.redirect(303, await fn(req.user!, body, req));
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      if (err.code === "NO_NICKNAME") return void res.redirect(303, `${HOME}#nickname`);
      problem(req, res, err, back(req));
    }
  });
}

const targetOf = (body: Fields): Target => ({ kind: body.kind === "comment" ? "comment" : "post", id: body.id ?? "" });

post(`${HOME}/nickname`, () => `${HOME}?nick=1#nickname`, async (user, body) => {
  await setNickname(user, body.nickname);
  return `${HOME}?notice=nickname`;
});

post(HOME, () => `${HOME}/new`, async (user, body) => {
  let shared: Shared | null = null;
  const [kind, a, b] = (body.share ?? "").split(":");
  if (kind === "day" || kind === "diary") {
    const ctx = await getFamilyContext(user);
    if (!ctx) throw new UserError("NO_FAMILY", "나눌 기록이 없습니다.");
    if (kind === "diary") shared = await shareDiary(ctx, a ?? "");
    else {
      const baby = ctx.babies.find((x) => x.id === a);
      if (!baby) throw new UserError("BABY_NOT_FOUND", "나눌 기록의 아기를 찾을 수 없습니다.");
      shared = await shareDay(ctx, baby, b);
    }
  }
  const made = await addPost(user, { text: body.text, shared });
  return `${HOME}/${made.id}`;
});

post(`${HOME}/like`, (req) => backOf((req.body as Fields | undefined)?.back, HOME), async (user, body) => {
  const { post_id } = await setLike(user, targetOf(body));
  return backOf(body.back, `${HOME}/${post_id}`);
});

post(`${HOME}/delete`, () => HOME, async (user, body) => {
  const target = targetOf(body);
  const { post_id } = await remove(user, target);
  return target.kind === "post" ? `${HOME}?notice=removed` : `${HOME}/${post_id}?notice=removed#comments`;
});

post(`${HOME}/report`, () => HOME, async (user, body) => {
  const target = targetOf(body);
  const { post_id } = await report(user, target, body.reason);
  return target.kind === "post" ? `${HOME}?notice=reported` : `${HOME}/${post_id}?notice=reported#comments`;
});

post(`${HOME}/:id/comments`, (req) => `${HOME}/${String(req.params.id)}`, async (user, body, req) => {
  const made = await addComment(user, String(req.params.id), { text: body.text, replyTo: body.reply_to || undefined });
  return `${HOME}/${made.post_id}?open=${made.parent_id ?? made.id}#c-${made.id}`;
});
