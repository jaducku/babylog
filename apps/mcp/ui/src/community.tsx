import { ChevronDown, Ellipsis, Heart, MessageCircle, PenLine, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  COMMENT_MAX,
  NICKNAME_MAX,
  NICKNAME_MIN,
  POST_MAX,
  REASON_NAME,
  type Comment,
  type CommunityView,
  type Post,
  type PostView,
  type ReportReason,
} from "@babylog/core/community-post";
import { Byline, SharedBlock } from "@babylog/report/community";
import { Button } from "@babylog/ui/components/button";
import { Input } from "@babylog/ui/components/input";
import { Textarea } from "@babylog/ui/components/textarea";
import { cn } from "@babylog/ui/utils";
import { call } from "./app";
import { Field, Segmented, TapButton } from "./controls";
import { shortDate } from "./labels";
import { SwapText } from "./motion";
import { Sheet, SheetBody, SheetFooter, UiContext, Unit, useUi } from "./sheet";
import { Waiting } from "./today";
import type { Ready } from "./types";

/**
 * The community card: the latest posts of every family, and one of them with its comments opened in its place.
 * Posts and comments are read, written, liked and reported here; the same is done on the web and by talking.
 * Replies lie folded under their comment, one level deep.
 */

/** What a form of the card is about. */
type Form = { kind: "post" } | { kind: "comment"; replyTo?: Comment } | { kind: "more"; target: { kind: "post" | "comment"; id: string }; mine: boolean };

export function CommunityPage({
  data,
  view,
  act,
  read,
}: {
  data: Ready;
  view: CommunityView | null;
  /** Makes a change, then reads the list again. False when it failed (said above the card). */
  act: (fn: () => Promise<unknown>) => Promise<boolean>;
  /** Reads something with the busy bar on. */
  read: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const ui = useUi();
  const { notify } = ui;
  /** The post that is open, with its comments. */
  const [thread, setThread] = useState<PostView | null>(null);
  /** Older pages read after the first. */
  const [older, setOlder] = useState<{ posts: Post[]; more: boolean } | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  /** The threads whose replies are unfolded. */
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setOlder(null), [view]);

  const readThread = async (id: string) => setThread((await call("manage_community", { action: "read", id })) as unknown as PostView);
  /** A change to the open post or its comments: the post is read again with the list. */
  const change = (fn: () => Promise<unknown>, gone = false) =>
    act(async () => {
      await fn();
      if (gone) setThread(null);
      else if (thread) await readThread(thread.post.id);
    });

  const back = useMemo(() => ({ ...ui, back: () => setThread(null) }), [ui]);
  if (!view) {
    return (
      <Unit id="community" title="커뮤니티">
        <div className="px-4 py-4">
          <Waiting />
        </div>
      </Unit>
    );
  }
  const nickname = view.nickname;
  const posts = older ? [...view.posts, ...older.posts] : view.posts;
  const more = older ? older.more : view.more;

  const forms = (
    <Sheet
      open={form != null}
      onClose={() => setForm(null)}
      title={form?.kind === "post" ? "글쓰기" : form?.kind === "comment" ? (form.replyTo ? `${form.replyTo.nickname}님에게 답글` : "댓글 쓰기") : form?.target.kind === "post" ? "글" : "댓글"}
    >
      {form?.kind === "post" && (
        <PostForm
          data={data}
          onSave={async (args) => {
            if (await act(() => call("manage_community", { action: "post", ...args }))) {
              setForm(null);
              notify("글을 올렸어요");
            }
          }}
        />
      )}
      {form?.kind === "comment" && thread && (
        <TextForm
          key={form.replyTo?.id ?? "comment"}
          max={COMMENT_MAX}
          label={form.replyTo ? "답글" : "댓글"}
          onSave={async (text) => {
            const replyTo = form.replyTo;
            if (await change(() => call("manage_community", { action: "comment", id: thread.post.id, text, ...(replyTo ? { comment: replyTo.id } : {}) }))) {
              if (replyTo) setUnfolded((s) => new Set(s).add(replyTo.parent_id ?? replyTo.id));
              setForm(null);
              notify(replyTo ? "답글을 달았어요" : "댓글을 달았어요");
            }
          }}
        />
      )}
      {form?.kind === "more" && (
        <MoreForm
          what={form.target.kind === "post" ? "글" : "댓글"}
          mine={form.mine}
          onDelete={async () => {
            const { target } = form;
            if (await change(() => call("manage_community", { action: "remove", ...(target.kind === "post" ? { id: target.id } : { comment: target.id }) }), target.kind === "post")) {
              setForm(null);
              notify("지웠어요");
            }
          }}
          onReport={async (reason) => {
            const { target } = form;
            if (await change(() => call("manage_community", { action: "report", reason, ...(target.kind === "post" ? { id: target.id } : { comment: target.id }) }), target.kind === "post")) {
              setForm(null);
              notify("신고했어요. 운영자가 확인합니다");
            }
          }}
        />
      )}
    </Sheet>
  );

  if (thread) {
    const { post, threads } = thread;
    const like = (target: { kind: "post" | "comment"; id: string }, liked: boolean) =>
      void change(() => call("manage_community", { action: "like", on: !liked, ...(target.kind === "post" ? { id: target.id } : { comment: target.id }) }));
    const item = (c: Comment) => (
      <div key={c.id} data-comment={c.id} className="grid grid-cols-1 gap-1 py-2 pr-1 pl-4">
        <div className="flex min-h-11 items-center gap-2">
          <Byline nickname={c.nickname} at={c.created_at} hidden={c.hidden} className="flex-1" />
          <Button variant="ghost" size="icon-lg" className="text-muted-foreground shrink-0" aria-label={c.mine ? "댓글 지우기" : "댓글 신고"} aria-haspopup="dialog" onClick={() => setForm({ kind: "more", target: { kind: "comment", id: c.id }, mine: c.mine })}>
            <Ellipsis />
          </Button>
        </div>
        <p className="pr-3 text-[15px] leading-relaxed break-words whitespace-pre-wrap">
          {c.mention && <span className="text-muted-foreground font-medium">@{c.mention} </span>}
          {c.body}
        </p>
        <div className="-ml-2 flex items-center gap-1">
          <LikeButton liked={c.liked} likes={c.likes} onClick={() => like({ kind: "comment", id: c.id }, c.liked)} />
          {nickname && (
            <Button variant="ghost" size="sm" className="text-muted-foreground min-w-11" data-reply aria-haspopup="dialog" onClick={() => setForm({ kind: "comment", replyTo: c })}>
              답글
            </Button>
          )}
        </div>
      </div>
    );
    return (
      <UiContext.Provider value={back}>
        <Unit id="post" title="글" aside={`댓글 ${post.comments}개`}>
          <div data-post={post.id} className="grid grid-cols-1 gap-3 px-4 pt-3 pb-1">
            <Byline nickname={post.nickname} at={post.created_at} hidden={post.hidden} />
            <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap">{post.body}</p>
            {post.shared && <SharedBlock shared={post.shared} full />}
            <div className="-mx-2 flex items-center gap-1">
              <LikeButton liked={post.liked} likes={post.likes} onClick={() => like({ kind: "post", id: post.id }, post.liked)} />
              <Button variant="ghost" size="sm" className="text-muted-foreground ml-auto" aria-haspopup="dialog" onClick={() => setForm({ kind: "more", target: { kind: "post", id: post.id }, mine: post.mine })}>
                {post.mine ? "삭제" : "신고"}
              </Button>
            </div>
          </div>
          {threads.length > 0 && (
            <ul data-comments className="divide-y border-t">
              {threads.map((t) => (
                <li key={t.id} data-thread={t.id}>
                  {item(t)}
                  {t.replies.length > 0 && (
                    <details
                      data-replies
                      className="group pb-2"
                      open={unfolded.has(t.id)}
                      onToggle={(e) => {
                        const open = e.currentTarget.open;
                        setUnfolded((s) => {
                          if (s.has(t.id) === open) return s;
                          const next = new Set(s);
                          if (open) next.add(t.id);
                          else next.delete(t.id);
                          return next;
                        });
                      }}
                    >
                      <summary className="hover:bg-muted ml-2 inline-flex h-11 cursor-pointer list-none items-center gap-1 rounded-lg px-2 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
                        <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" />
                        답글 {t.replies.length}개
                      </summary>
                      <div className="pl-8">{t.replies.map(item)}</div>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="border-t px-4 py-4">
            {nickname ? (
              <TapButton size="xl" variant="outline" className="w-full" aria-haspopup="dialog" onClick={() => setForm({ kind: "comment" })}>
                <MessageCircle />
                댓글 쓰기
              </TapButton>
            ) : (
              <p className="text-muted-foreground text-center text-[13px] break-keep">목록으로 돌아가 닉네임을 정하면 댓글을 쓸 수 있어요.</p>
            )}
          </div>
          {forms}
        </Unit>
      </UiContext.Provider>
    );
  }

  return (
    <Unit id="community" title="커뮤니티" aside={nickname ?? undefined}>
      {!nickname && (
        <NicknameForm
          onSave={async (name) => {
            if (await act(() => call("manage_community", { action: "nickname", nickname: name }))) notify("닉네임을 정했어요");
          }}
        />
      )}
      {posts.length > 0 ? (
        <ul data-posts className={cn("divide-y", !nickname && "border-t")}>
          {posts.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                data-post={p.id}
                className="hover:bg-muted/50 focus-visible:bg-muted/50 grid w-full grid-cols-1 gap-2 px-4 py-3 text-left outline-none"
                onClick={() => void read(() => readThread(p.id))}
              >
                <Byline nickname={p.nickname} at={p.created_at} hidden={p.hidden} />
                <p className="line-clamp-3 text-[15px] leading-relaxed break-words whitespace-pre-wrap">{p.body}</p>
                {p.shared && <SharedBlock shared={p.shared} />}
                <span className="text-muted-foreground flex items-center gap-3 text-[13px] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Heart aria-hidden="true" className={cn("size-3", p.liked && "fill-current")} />
                    공감 {p.likes}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageCircle aria-hidden="true" className="size-3" />
                    댓글 {p.comments}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={cn("text-muted-foreground px-4 py-6 text-center text-[13px] break-keep", !nickname && "border-t")}>아직 글이 없어요. 오늘 하루나 일기를 첫 글로 나눠 보세요.</p>
      )}
      {more && (
        <Button
          variant="ghost"
          className="text-muted-foreground h-11 w-full rounded-none border-t"
          onClick={() =>
            void read(async () => {
              const next = (await call("manage_community", { action: "feed", before: posts.at(-1)!.created_at })) as unknown as CommunityView;
              setOlder({ posts: [...(older?.posts ?? []), ...next.posts], more: next.more });
            })
          }
        >
          이전 글 더 보기
        </Button>
      )}
      {nickname && (
        <div className="border-t px-4 py-4">
          <TapButton size="xl" className="w-full" aria-haspopup="dialog" onClick={() => setForm({ kind: "post" })}>
            <PenLine />
            글쓰기
          </TapButton>
        </div>
      )}
      {forms}
    </Unit>
  );
}

function LikeButton({ liked, likes, onClick }: { liked: boolean; likes: number; onClick: () => void }) {
  return (
    <Button variant="ghost" data-like aria-pressed={liked} aria-label={liked ? "공감 취소" : "공감"} className={cn("min-w-11 gap-1 px-2 tabular-nums", !liked && "text-muted-foreground")} onClick={onClick}>
      <Heart className={cn(liked && "fill-current")} />
      {likes > 0 && likes}
    </Button>
  );
}

/** The nickname is asked for once, in place: nothing is written before there is one. */
function NicknameForm({ onSave }: { onSave: (nickname: string) => void }) {
  const [name, setName] = useState("");
  const { busy } = useUi();
  return (
    <form
      data-nickname-form
      className="grid grid-cols-1 gap-2 px-4 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim().length >= NICKNAME_MIN) onSave(name.trim());
      }}
    >
      <p className="text-muted-foreground text-[13px] leading-relaxed break-keep">글과 댓글에는 계정의 이름 대신 닉네임만 보입니다. 닉네임을 정하면 글을 쓰고 댓글을 달 수 있어요.</p>
      <div className="flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={NICKNAME_MAX} aria-label="닉네임" placeholder={`닉네임 ${NICKNAME_MIN}~${NICKNAME_MAX}자`} autoComplete="off" />
        <Button type="submit" disabled={busy || name.trim().length < NICKNAME_MIN}>
          정하기
        </Button>
      </div>
    </form>
  );
}

/** A post: what to say, and whether a day's records or a diary entry of the day on the card goes with it. */
function PostForm({ data, onSave }: { data: Ready; onSave: (args: { text: string; share_day?: string; share_diary?: string; baby?: string }) => void }) {
  const [text, setText] = useState("");
  const { date, today, summary, diary } = data;
  const hasDay = summary.feedings + summary.diapers > 0;
  const options = { none: "나누지 않음", ...(hasDay ? { day: "하루 기록" } : {}), ...(diary.length ? { diary: "일기" } : {}) } as Record<"none" | "day" | "diary", string>;
  const [share, setShare] = useState<"none" | "day" | "diary">("none");
  const [entry, setEntry] = useState(diary[0]?.id ?? "");
  const when = date === today ? "오늘" : shortDate(date, today);
  return (
    <>
      <SheetBody className="post-form grid grid-cols-1 content-start gap-4">
        <Field label="글">
          <Textarea value={text} maxLength={POST_MAX} onChange={(e) => setText(e.target.value)} placeholder="오늘 어땠나요? 나누고 싶은 이야기를 써 보세요." aria-label="글" />
        </Field>
        {Object.keys(options).length > 1 && (
          <Field label={`함께 나눌 기록 (${when})`}>
            <Segmented label="함께 나눌 기록" value={share} options={options} onChange={(v) => setShare(v ?? "none")} />
            {share === "day" && (
              <p data-share-note className="text-muted-foreground text-[13px] leading-relaxed break-keep tabular-nums">
                수유 {summary.feedings}회 · 기저귀 {summary.diapers}회와 수유 시각이 아기 이름·날짜 없이 나이와 함께 보입니다. 메모는 나누지 않아요.
              </p>
            )}
            {share === "diary" && (
              <div role="radiogroup" aria-label="나눌 일기" className="grid grid-cols-1 gap-2">
                {diary.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    role="radio"
                    aria-checked={entry === e.id}
                    onClick={() => setEntry(e.id)}
                    className={cn("min-h-11 rounded-lg border px-3 py-2 text-left text-[15px] outline-none focus-visible:ring-[3px]", entry === e.id ? "border-primary bg-muted/50 font-medium" : "text-muted-foreground")}
                  >
                    <span className="line-clamp-2 break-words">{e.body}</span>
                  </button>
                ))}
              </div>
            )}
          </Field>
        )}
        <p className="text-muted-foreground text-[13px] leading-relaxed break-keep">
          서비스를 쓰는 모든 가족이 읽습니다. 닉네임만 보이고 아기 이름은 보이지 않아요. 아기의 건강이 걱정될 때는 소아과에 물어보세요.
        </p>
      </SheetBody>
      <SheetFooter>
        <TapButton
          type="button"
          size="xl"
          className="flex-1"
          disabled={!text.trim()}
          onClick={() => onSave({ text: text.trim(), ...(share === "day" ? { share_day: date, baby: data.baby?.id } : share === "diary" && entry ? { share_diary: entry } : {}) })}
        >
          올리기
        </TapButton>
      </SheetFooter>
    </>
  );
}

function TextForm({ max, label, onSave }: { max: number; label: string; onSave: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <>
      <SheetBody className="grid grid-cols-1 content-start gap-4">
        <Field label={label}>
          <Textarea value={text} maxLength={max} onChange={(e) => setText(e.target.value)} aria-label={label} autoFocus />
        </Field>
      </SheetBody>
      <SheetFooter>
        <TapButton type="button" size="xl" className="flex-1" disabled={!text.trim()} onClick={() => onSave(text.trim())}>
          등록
        </TapButton>
      </SheetFooter>
    </>
  );
}

/** One's own is deleted (asked twice); someone else's is reported, with why. */
function MoreForm({ what, mine, onDelete, onReport }: { what: string; mine: boolean; onDelete: () => void; onReport: (reason: ReportReason) => void }) {
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState<ReportReason>("spam");
  return mine ? (
    <>
      <SheetBody>
        <p className="text-[15px] leading-relaxed break-keep">{what === "글" ? "이 글과 달린 댓글을 모두 지웁니다." : "이 댓글과 달린 답글을 지웁니다."} 되돌릴 수 없어요.</p>
      </SheetBody>
      <SheetFooter>
        <TapButton type="button" size="xl" variant={confirm ? "destructive" : "outline"} className="flex-1" onClick={() => (confirm ? onDelete() : setConfirm(true))}>
          <Trash2 />
          <SwapText text={confirm ? "정말 삭제" : "삭제"} />
        </TapButton>
      </SheetFooter>
    </>
  ) : (
    <>
      <SheetBody className="grid grid-cols-1 content-start gap-4">
        <Field label="신고하는 까닭">
          <div role="radiogroup" aria-label="신고하는 까닭" className="grid grid-cols-2 gap-2">
            {(Object.keys(REASON_NAME) as ReportReason[]).map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={reason === r}
                onClick={() => setReason(r)}
                className={cn("h-11 rounded-lg border px-3 text-[15px] outline-none focus-visible:ring-[3px]", reason === r ? "border-primary bg-muted/50 font-medium" : "text-muted-foreground")}
              >
                {REASON_NAME[r]}
              </button>
            ))}
          </div>
        </Field>
        <p className="text-muted-foreground text-[13px] leading-relaxed break-keep">신고한 {what}은 운영자가 확인하고, 나에게는 더 보이지 않습니다.</p>
      </SheetBody>
      <SheetFooter>
        <TapButton type="button" size="xl" variant="outline" className="flex-1" data-report onClick={() => onReport(reason)}>
          신고
        </TapButton>
      </SheetFooter>
    </>
  );
}
