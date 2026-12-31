import { Router, type Request, type Response } from "express";
import { Check, Copy, Share2, UserPlus, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import {
  cancelInvite,
  createInvite,
  findInvite,
  getFamilyContext,
  isUnusedFamily,
  joinFamily,
  listInvites,
  listMembers,
  normalizeInvite,
  UserError,
} from "@babylog/core/repo";
import { shortStamp, todayIn } from "@babylog/core/format";
import { send } from "@babylog/web-kit/layout";
import { version } from "./build.js";
import { config } from "./config.js";
import { BackRow } from "@babylog/report/nav";
import { AppBar, AppTabs } from "./app-tabs.js";
import { Page } from "./page.js";
import { syncUrl } from "./snapshot.js";

/**
 * Family sharing on the web: make an invite link, and join a family by one. Besides access tokens
 * (tokens.tsx) the only thing the web app changes; records stay with Claude. The session cookie is SameSite=Lax, so no other site
 * can send these forms, and opening a link (or a messenger previewing it) never joins by itself.
 */
export const family = Router();

const inviteUrl = (code: string) => `${config.publicUrl}/join/${code}`;

/** Invite pages carry a code: never kept by the browser. */
family.use(["/app/family", "/join"], (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

export function signedIn(req: Request, res: Response): boolean {
  if (req.session && req.user) return true;
  res.redirect(303, `/login?next=${encodeURIComponent(req.method === "GET" ? req.originalUrl : "/app")}`);
  return false;
}

/** The place to type a code someone read out, for those without a link. */
export function JoinByCode() {
  return (
    <form action="/join" className="grid gap-2 text-left">
      <label htmlFor="code" className="text-[15px] font-medium">
        가족에게 받은 초대 코드
      </label>
      <div className="flex gap-2">
        <Input id="code" name="code" required maxLength={12} autoComplete="off" autoCapitalize="characters" placeholder="8자리 코드" />
        <Button type="submit">
          참여
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- inviting

family.get("/app/family", async (req, res) => {
  if (!signedIn(req, res)) return;
  const ctx = await getFamilyContext(req.user!);
  if (!ctx) return void res.redirect("/app");
  const [members, invites] = await Promise.all([listMembers(ctx), listInvites(ctx)]);
  send(
    res,
    <Page title="가족" session={req.session} area="app" tabs>
      <AppBar>
        <div className="min-w-0 flex-1">
          <BackRow label="설정" go="/app?view=more" />
        </div>
      </AppBar>
      <AppTabs active={null} />
      <div className="mx-auto grid max-w-md grid-cols-1 gap-6">
        <h1 className="text-base font-semibold">{ctx.familyName}</h1>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserPlus className="size-4" /> 가족 초대
            </CardTitle>
            <CardDescription className="leading-relaxed break-keep">
              링크를 받은 사람이 로그인하고 “참여하기”를 누르면 같은 기록을 봅니다. 링크 하나로 한 사람만, 7일 안에 참여할 수 있습니다.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4">
            {invites.map((i) => (
              <div key={i.code} data-invite className="bg-muted/50 grid grid-cols-1 gap-3 rounded-lg border p-3">
                <div className="grid grid-cols-1 gap-1">
                  <code className="font-mono text-[13px] break-all">{inviteUrl(i.code)}</code>
                  <span className="text-muted-foreground text-[13px] tabular-nums">{shortStamp(i.expires_at, todayIn(ctx.timezone))}까지</span>
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    hidden
                    data-share={inviteUrl(i.code)}
                    data-text={`${ctx.familyName} 육아 기록을 함께 봐요.`}
                    className="h-11 flex-1 [&[hidden]]:hidden"
                  >
                    <Share2 />
                    보내기
                  </Button>
                  <Button type="button" variant="outline" data-copy={inviteUrl(i.code)} className="group h-11 flex-1">
                    <Copy className="group-data-[copied]:hidden" />
                    <Check className="hidden group-data-[copied]:block" />
                    <span className="group-data-[copied]:hidden">복사</span>
                    <span className="hidden group-data-[copied]:inline">복사됨</span>
                  </Button>
                  <form method="post" action={`/app/family/invites/${i.code}/cancel`}>
                    <Button type="submit" variant="ghost" className="text-muted-foreground h-11">
                      취소
                    </Button>
                  </form>
                </div>
              </div>
            ))}
            <form method="post" action="/app/family/invites">
              <Button type="submit" variant={invites.length ? "outline" : "default"} className="h-11 w-full">
                <UserPlus />
                {invites.length ? "한 명 더 초대하기" : "초대 링크 만들기"}
              </Button>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="size-4" /> 구성원 {members.length}명
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {members.map((m, i) => (
                <li key={i} className="flex min-h-11 items-center justify-between gap-2 py-2">
                  <span className="min-w-0 truncate">{m.name ?? m.email ?? "이름 없음"}</span>
                  <Badge variant={m.role === "owner" ? "outline" : "secondary"}>{m.role === "owner" ? "관리자" : "구성원"}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <script src={`/static/client/share.js?v=${version}`} defer />
    </Page>,
  );
});

family.post("/app/family/invites", async (req, res) => {
  if (!signedIn(req, res)) return;
  const ctx = await getFamilyContext(req.user!);
  // Enough open links for one family; the page shows them and lets one be cancelled.
  if (ctx && (await listInvites(ctx)).length < 10) await createInvite(ctx, req.user!);
  res.redirect(303, "/app/family");
});

family.post("/app/family/invites/:code/cancel", async (req, res) => {
  if (!signedIn(req, res)) return;
  const ctx = await getFamilyContext(req.user!);
  if (ctx) await cancelInvite(ctx, String(req.params.code));
  res.redirect(303, "/app/family");
});

// ---------------------------------------------------------------- joining

function JoinPage({ req, title, children, action }: { req: Request; title: string; children: ReactNode; action: ReactNode }) {
  return (
    <Page title="가족 초대" session={req.session} area={req.session ? "app" : "site"}>
      <div className="mx-auto grid max-w-md grid-cols-1 gap-6 py-8 text-center">
        <div className="bg-muted mx-auto flex size-12 items-center justify-center rounded-full">
          <Users className="size-5" />
        </div>
        <div className="grid grid-cols-1 gap-2">
          <h1 className="text-base font-semibold text-balance break-keep">{title}</h1>
          <div className="text-muted-foreground grid gap-2 text-[15px] leading-relaxed break-keep">{children}</div>
        </div>
        <div className="grid grid-cols-1 gap-2">{action}</div>
        {req.session && <p className="text-muted-foreground text-[13px]">로그인 계정: {req.session.email ?? req.session.name ?? ""}</p>}
      </div>
    </Page>
  );
}

const toReport = (
  <Button asChild variant="outline" size="xl">
    <a href="/app">내 기록으로</a>
  </Button>
);

const invalid = (req: Request) => (
  <JoinPage req={req} title="쓸 수 없는 초대예요" action={toReport}>
    <p>이미 쓴 초대이거나 7일이 지났습니다. 가족에게 새 링크를 부탁하세요.</p>
  </JoinPage>
);

family.get("/join", (req, res) => {
  const code = normalizeInvite(typeof req.query.code === "string" ? req.query.code : "");
  res.redirect(303, code ? `/join/${code}` : "/app");
});

family.get("/join/:code", async (req, res) => {
  const code = normalizeInvite(req.params.code);
  if (!req.session || !req.user) {
    // Says nothing about the family, nor whether the code is good, before a login.
    const next = encodeURIComponent(`/join/${code}`);
    return send(
      res,
      <JoinPage
        req={req}
        title="가족의 육아 기록에 초대받았어요"
        action={
          <>
            <Button asChild size="xl">
              <a href={`/signup?next=${next}`}>처음이에요 · 회원가입</a>
            </Button>
            <Button asChild size="xl" variant="outline">
              <a href={`/login?next=${next}`}>계정이 있어요 · 로그인</a>
            </Button>
          </>
        }
      >
        <p>로그인하면 어느 가족의 초대인지 보여 드립니다. 참여하면 수유·기저귀·측정 기록을 함께 봅니다.</p>
      </JoinPage>,
    );
  }
  const [invite, mine] = await Promise.all([findInvite(code), getFamilyContext(req.user)]);
  if (!invite) return send(res, invalid(req), 404);
  if (mine?.familyId === invite.family_id) {
    return send(
      res,
      <JoinPage req={req} title={`이미 ${invite.family} 가족이에요`} action={toReport}>
        <p>이 링크는 초대할 분에게 보내세요.</p>
      </JoinPage>,
    );
  }
  if (mine && !(await isUnusedFamily(mine))) {
    return send(
      res,
      <JoinPage req={req} title="이미 다른 가족에 속해 있어요" action={toReport}>
        <p>
          지금은 {mine.familyName}에 있고, 한 계정은 한 가족에만 속할 수 있습니다. 참여하려면 Claude에서 “가족에서 나가기”를 먼저 한 뒤 이 링크를 다시
          여세요.
        </p>
        <p className="text-foreground font-medium">혼자 있는 가족에서 나가면 그 가족의 기록은 모두 삭제됩니다.</p>
      </JoinPage>,
    );
  }
  send(
    res,
    <JoinPage
      req={req}
      title={`${invite.family}에 참여할까요?`}
      action={
        <form method="post" action={`/join/${code}`}>
          <Button type="submit" size="xl" className="w-full">
            참여하기
          </Button>
        </form>
      }
    >
      <p>
        {invite.invited_by ? `${invite.invited_by}님이 초대했습니다. ` : ""}
        참여하면 {invite.babies.length ? `${invite.babies.join(", ")}의 ` : ""}기록을 함께 보고, 가족에게 내 이름이 보입니다.
      </p>
      {mine && <p>지금 있는 {mine.familyName}은(는) 기록이 없어 참여하면서 지워집니다.</p>}
    </JoinPage>,
  );
});

family.post("/join/:code", async (req, res) => {
  const code = normalizeInvite(req.params.code);
  if (!req.session || !req.user) return void res.redirect(303, `/join/${code}`);
  try {
    await joinFamily(req.user, code, { replaceUnused: true });
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    // Used or expired meanwhile, or in a family with records: the page says which.
    return void res.redirect(303, `/join/${code}`);
  }
  res.redirect(303, syncUrl("/app"));
});
