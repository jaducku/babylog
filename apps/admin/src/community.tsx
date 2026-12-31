import { Router, type Request, type Response } from "express";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { describeShared, REASON_NAME, type ReportReason, type Shared } from "@babylog/core/community-post";
import { asOperator } from "@babylog/core/db";
import { PageHeader } from "@babylog/web-kit/layout";
import { config } from "./config.js";
import { kst, Note, view } from "./console.js";

/**
 * Moderating the community. The operator reads what members reported and nothing else of the community: the reported
 * posts and comments as any member reads them (nickname, words, what was shared with the post), with no account behind
 * them, through the view operator_community_reports. The one thing changed here is hidden_at: a hidden post or comment
 * is read by its writer alone. Both run as the `babylog_operator` role, which has no other right on these tables.
 */
export const community = Router();

interface Reported {
  kind: "post" | "comment";
  id: string;
  post_id: string;
  nickname: string | null;
  body: string;
  shared: Shared | null;
  created_at: Date;
  hidden_at: Date | null;
  reports: number;
  reasons: ReportReason[];
  reported_at: Date;
}

const DONE: Record<string, string> = { hidden: "가렸습니다. 쓴 사람에게만 보입니다.", shown: "다시 보이게 했습니다." };
const KIND = { post: "글", comment: "댓글" } as const;

community.get("/community", async (req: Request, res: Response) => {
  // What still shows comes first, the latest report first.
  const rows = await asOperator((tx) => tx<Reported[]>`select * from operator_community_reports order by (hidden_at is not null), reported_at desc limit 200`);
  const open = rows.filter((r) => !r.hidden_at).length;
  const done = typeof req.query.done === "string" ? DONE[req.query.done] : undefined;
  view(
    req,
    res,
    "커뮤니티 신고",
    "/community",
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="커뮤니티 신고" description="회원이 신고한 글과 댓글입니다. 가리면 쓴 사람에게만 보이고, 다시 보이게 할 수 있습니다." />
      {done && (
        <p role="status" className="bg-muted rounded-lg px-4 py-3 text-[15px]">
          {done}
        </p>
      )}
      <Card className="gap-2 pb-2">
        <CardHeader>
          <CardTitle className="tabular-nums">
            확인할 신고 {open}건{rows.length > open ? ` · 가린 것 ${rows.length - open}건` : ""}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-muted-foreground py-8 text-center text-[13px]">신고된 글이 없습니다.</p>
          ) : (
            <ul className="divide-y">
              {rows.map((r) => (
                <li key={`${r.kind}-${r.id}`} data-reported={r.id} className="grid grid-cols-1 gap-2 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{KIND[r.kind]}</Badge>
                    <span className="min-w-0 truncate text-[15px] font-medium">{r.nickname ?? "탈퇴한 회원"}</span>
                    <span className="text-muted-foreground text-[13px] tabular-nums">{kst(r.created_at)}</span>
                    {r.hidden_at && <Badge variant="secondary">가려짐</Badge>}
                  </div>
                  <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap">{r.body}</p>
                  {r.shared && <p className="bg-muted/50 rounded-lg border p-3 text-[13px] leading-relaxed break-words whitespace-pre-wrap">{describeShared(r.shared)}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-muted-foreground text-[13px] tabular-nums">
                      신고 {r.reports}건 · {r.reasons.map((x) => REASON_NAME[x] ?? x).join(", ")} · 마지막 신고 {kst(r.reported_at)}
                    </span>
                    <form method="post" action={`/community/${r.kind}/${r.id}/${r.hidden_at ? "show" : "hide"}`}>
                      <Button type="submit" variant={r.hidden_at ? "outline" : "default"} aria-label={`${r.nickname ?? ""}의 ${KIND[r.kind]} ${r.hidden_at ? "다시 보이기" : "가리기"}`}>
                        {r.hidden_at ? "다시 보이기" : "가리기"}
                      </Button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Note>여기에는 신고된 글과 댓글만 보입니다. 신고되지 않은 글, 쓴 사람의 계정, 가족의 기록은 볼 수 없습니다.</Note>
      <Note>가린 글은 지워지지 않습니다. 쓴 사람은 “가려짐” 표시와 함께 계속 보고, 스스로 지울 수 있습니다.</Note>
    </div>,
  );
});

community.post("/community/:kind/:id/:action", async (req: Request, res: Response) => {
  // The session cookie is SameSite=Lax; also refuse a form posted from another origin.
  const origin = req.get("origin");
  if (origin && origin !== new URL(config.publicUrl).origin) return void res.status(403).send("Forbidden");
  const { kind, id, action } = req.params as Record<string, string>;
  if ((kind !== "post" && kind !== "comment") || (action !== "hide" && action !== "show") || !/^[0-9a-f-]{36}$/i.test(id ?? "")) return void res.status(404).send("Not found");
  const hide = action === "hide";
  await asOperator(
    (tx) =>
      kind === "post"
        ? tx`update community_posts set hidden_at = ${hide ? tx`now()` : null} where id = ${id!}`
        : tx`update community_comments set hidden_at = ${hide ? tx`now()` : null} where id = ${id!}`,
    { write: true },
  );
  console.log(JSON.stringify({ level: "info", context: "admin action", action: `community-${action}`, actor: req.session!.sub, target: `${kind}:${id}` }));
  res.redirect(303, `/community?done=${hide ? "hidden" : "shown"}`);
});
