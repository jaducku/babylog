import { Router, type Request, type Response } from "express";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Input } from "@babylog/ui/components/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@babylog/ui/components/table";
import { PageHeader, StackList } from "@babylog/web-kit/layout";
import { config } from "./config.js";
import { kst, Note, TableCard, view } from "./console.js";
import { accountsEnabled, adminIds, getAccount, listAccounts, setAdmin, setEnabled, type Account } from "./keycloak.js";

/**
 * Account management: who has an account, suspend / restore it, give or take the admin role.
 * It reads accounts from Keycloak (email, sign-up date, state) and never touches our database:
 * records, babies and families stay out of the operator's reach.
 */
export const accounts = Router();

const PAGE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS = ["suspend", "restore", "grant-admin", "revoke-admin"] as const;
type Action = (typeof ACTIONS)[number];
const ACTION_LABEL: Record<Action, string> = { suspend: "정지", restore: "정지 해제", "grant-admin": "운영자 지정", "revoke-admin": "운영자 해제" };
const DONE: Record<string, string> = {
  suspend: "계정을 정지했습니다.",
  restore: "계정 정지를 풀었습니다.",
  "grant-admin": "운영자로 지정했습니다. 다시 로그인하면 반영됩니다.",
  "revoke-admin": "운영자에서 뺐습니다. 이미 받은 토큰과 세션이 끝나면 반영됩니다.",
  self: "자기 계정은 바꿀 수 없습니다.",
  missing: "계정을 찾지 못했습니다.",
};

function ActionForm({ account, action, back, destructive }: { account: Account; action: Action; back: string; destructive?: boolean }) {
  return (
    <form method="post" action={`/accounts/${account.id}/${action}`}>
      <input type="hidden" name="back" value={back} />
      <Button type="submit" size="sm" variant={destructive ? "destructive" : "outline"} className="h-11 sm:h-8">
        {ACTION_LABEL[action]}
      </Button>
    </form>
  );
}

accounts.get("/accounts", async (req: Request, res: Response) => {
  if (!accountsEnabled) {
    return view(req, res, "계정 관리", "/accounts", <PageHeader title="계정 관리" description="ADMIN_CLIENT_SECRET 이 없어 계정 관리를 쓸 수 없습니다." />);
  }
  const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const page = Math.max(0, Number(req.query.page) || 0);
  const [{ accounts: rows, total }, admins] = await Promise.all([listAccounts({ search, first: page * PAGE, max: PAGE }), adminIds()]);
  const me = req.session!.sub;
  const here = "/accounts?" + new URLSearchParams({ ...(search ? { q: search } : {}), ...(page ? { page: String(page) } : {}) }).toString();
  const pageLink = (p: number) => "/accounts?" + new URLSearchParams({ ...(search ? { q: search } : {}), page: String(p) }).toString();
  const done = typeof req.query.done === "string" ? DONE[req.query.done] : undefined;

  const badges = (a: Account) => (
    <span className="flex flex-wrap gap-1">
      {!a.enabled && <Badge variant="destructive">정지</Badge>}
      {admins.has(a.id) && <Badge variant="secondary">운영자</Badge>}
      {a.id === me && <Badge variant="outline">나</Badge>}
    </span>
  );
  const actions = (a: Account) =>
    a.id === me ? null : (
      <span className="flex flex-wrap gap-2">
        {a.enabled ? <ActionForm account={a} action="suspend" back={here} destructive /> : <ActionForm account={a} action="restore" back={here} />}
        {admins.has(a.id) ? <ActionForm account={a} action="revoke-admin" back={here} /> : <ActionForm account={a} action="grant-admin" back={here} />}
      </span>
    );

  view(
    req,
    res,
    "계정 관리",
    "/accounts",
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="계정 관리" description="계정(이메일·가입일·상태)만 다룹니다. 아기·가족·기록은 볼 수 없습니다." />
      {done && (
        <p role="status" className="bg-muted rounded-md px-4 py-3 text-sm">
          {done}
        </p>
      )}
      <form method="get" action="/accounts" className="flex gap-2">
        <Input name="q" defaultValue={search} placeholder="이메일로 찾기" aria-label="이메일로 찾기" className="h-11 max-w-sm text-base" />
        <Button type="submit" variant="outline" className="h-11">
          찾기
        </Button>
      </form>
      <TableCard
        title={`계정 ${total.toLocaleString("ko-KR")}개`}
        footer={
          page > 0 || (page + 1) * PAGE < total ? (
            <div className="flex gap-2">
              {page > 0 && (
                <Button asChild variant="outline">
                  <a href={pageLink(page - 1)}>이전</a>
                </Button>
              )}
              {(page + 1) * PAGE < total && (
                <Button asChild variant="outline">
                  <a href={pageLink(page + 1)}>다음</a>
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        <StackList
          empty="계정 없음"
          items={rows.map((a) => ({
            key: a.id,
            title: <span className="break-all">{a.email ?? "(이메일 없음)"}</span>,
            aside: badges(a),
            lines: [[`가입 ${a.createdAt ? kst(new Date(a.createdAt)) : "—"}`]],
            footer: actions(a),
          }))}
        />
        <Table containerClassName="hidden sm:block">
          <TableHeader>
            <TableRow>
              <TableHead>이메일</TableHead>
              <TableHead>가입</TableHead>
              <TableHead>상태</TableHead>
              <TableHead>관리</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="text-muted-foreground py-8 text-center">
                  계정 없음
                </TableCell>
              </TableRow>
            )}
            {rows.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="break-all">{a.email ?? "(이메일 없음)"}</TableCell>
                <TableCell className="text-muted-foreground tabular-nums">{a.createdAt ? kst(new Date(a.createdAt)) : "—"}</TableCell>
                <TableCell>{badges(a)}</TableCell>
                <TableCell>{actions(a)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableCard>
      <Note>정지하면 그 계정은 로그인할 수 없고 열려 있던 세션이 끝납니다. 기록은 지워지지 않으며, 정지를 풀면 다시 쓸 수 있습니다.</Note>
    </div>,
  );
});

accounts.post("/accounts/:id/:action", async (req: Request, res: Response) => {
  // The session cookie is SameSite=Lax; also refuse a form posted from another origin.
  const origin = req.get("origin");
  if (origin && origin !== new URL(config.publicUrl).origin) return void res.status(403).send("Forbidden");
  const id = String(req.params.id);
  const action = String(req.params.action) as Action;
  if (!accountsEnabled || !UUID.test(id) || !ACTIONS.includes(action)) return void res.status(404).send("Not found");
  const backRaw = typeof req.body?.back === "string" ? req.body.back : "";
  const back = /^\/accounts(\?|$)/.test(backRaw) ? backRaw : "/accounts";
  const done = (code: string) => res.redirect(303, `${back}${back.includes("?") ? "&" : "?"}done=${code}`);

  if (id === req.session!.sub) return void done("self");
  if (!(await getAccount(id))) return void done("missing");
  if (action === "suspend") await setEnabled(id, false);
  else if (action === "restore") await setEnabled(id, true);
  else await setAdmin(id, action === "grant-admin");
  // Who did what to which account: ids only.
  console.log(JSON.stringify({ level: "info", context: "admin action", action, actor: req.session!.sub, target: id }));
  done(action);
});
