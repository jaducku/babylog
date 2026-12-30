import express, { Router, type Request, type Response } from "express";
import { Check, Copy, KeyRound, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@babylog/ui/components/alert";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { getFamilyContext, UserError } from "@babylog/core/repo";
import { shortDate, shortStamp, todayIn } from "@babylog/core/format";
import { createToken, listTokens, MAX_TOKENS, revokeToken, TOKEN_DAYS, type TokenInfo } from "@babylog/core/tokens";
import { send } from "@babylog/web-kit/layout";
import { version } from "./build.js";
import { config } from "./config.js";
import { signedIn } from "./family.js";
import { BackRow } from "@babylog/report/nav";
import { AppBar, AppTabs } from "./app-tabs.js";
import { Page } from "./page.js";

/**
 * Personal access tokens: made, listed and revoked here, used on the service MCP server. As with
 * invites, the session cookie is SameSite=Lax, so no other site can send these forms.
 */
export const tokens = Router();

/** A new token is on the page it was made on: never kept by the browser. */
tokens.use("/app/tokens", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

const DAYS_LABEL: Record<(typeof TOKEN_DAYS)[number], string> = { 30: "30일", 90: "90일", 365: "1년" };

function CopyBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-1 gap-2">
      <span className="text-[15px] font-medium">{label}</span>
      <code className="bg-muted/50 rounded-lg border p-3 font-mono text-[13px] break-all">{value}</code>
      <Button type="button" variant="outline" data-copy={value} className="group h-11">
        <Copy className="group-data-[copied]:hidden" />
        <Check className="hidden group-data-[copied]:block" />
        <span className="group-data-[copied]:hidden">복사</span>
        <span className="hidden group-data-[copied]:inline">복사됨</span>
      </Button>
    </div>
  );
}

/** Shown once, right after it was made. */
function NewToken({ token }: { token: string }) {
  return (
    <Card data-new-token>
      <CardHeader>
        <CardTitle>토큰을 만들었어요</CardTitle>
        <CardDescription className="leading-relaxed break-keep">지금만 볼 수 있습니다. 이 화면을 벗어나면 다시 보여 드릴 수 없으니 먼저 복사해 두세요.</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4">
        <CopyBlock label="토큰" value={token} />
        <CopyBlock label="Claude Code에 연결하는 명령" value={`claude mcp add --transport http --scope user babylog ${config.mcpUrl} --header "Authorization: Bearer ${token}"`} />
        <p className="text-muted-foreground text-[13px] leading-relaxed break-keep">
          다른 MCP 프로그램에는 주소 <code className="font-mono break-all">{config.mcpUrl}</code>과 헤더 <code className="font-mono">Authorization: Bearer 토큰</code>을
          넣으세요.
        </p>
      </CardContent>
    </Card>
  );
}

function TokenRow({ t, todayStr }: { t: TokenInfo; todayStr: string }) {
  return (
    <li data-token className="grid grid-cols-1 gap-1 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 truncate font-medium">{t.name}</span>
        <code className="text-muted-foreground shrink-0 font-mono text-[13px]">…{t.hint}</code>
        {t.expired && <Badge variant="secondary">만료됨</Badge>}
      </div>
      <span className="text-muted-foreground text-[13px] leading-relaxed tabular-nums">
        {shortDate(t.expires_on, todayStr)}까지 · {t.last_used ? `마지막 사용 ${shortStamp(t.last_used, todayStr)}` : "아직 안 씀"}
      </span>
      <details className="group">
        <summary className="text-muted-foreground flex h-11 w-fit cursor-pointer list-none items-center text-[15px] underline underline-offset-4 [&::-webkit-details-marker]:hidden">
          {t.expired ? "지우기" : "폐기하기"}
        </summary>
        <form method="post" action={`/app/tokens/${t.id}/revoke`} className="grid grid-cols-1 gap-2 pt-1">
          {!t.expired && <p className="text-muted-foreground text-[13px] break-keep">이 토큰을 쓰는 프로그램은 바로 연결이 끊기고, 되돌릴 수 없습니다.</p>}
          <Button type="submit" variant="destructive" className="h-11">
            {t.expired ? "목록에서 지우기" : "토큰 폐기"}
          </Button>
        </form>
      </details>
    </li>
  );
}

async function tokenPage(req: Request, res: Response, { made, error }: { made?: string; error?: string } = {}) {
  const ctx = await getFamilyContext(req.user!);
  const timezone = ctx?.timezone ?? "Asia/Seoul";
  const list = await listTokens(req.user!, timezone);
  const todayStr = todayIn(timezone);
  const full = list.filter((t) => !t.expired).length >= MAX_TOKENS;
  const notice: ReactNode = made ? (
    <NewToken token={made} />
  ) : error ? (
    <Alert variant="destructive">
      <AlertTitle>{error}</AlertTitle>
      <AlertDescription>토큰을 만들지 않았습니다.</AlertDescription>
    </Alert>
  ) : null;
  send(
    res,
    <Page title="액세스 토큰" session={req.session} area="app" tabs>
      <AppBar>
        <div className="min-w-0 flex-1">
          <BackRow label="설정" go="/app?view=more" />
        </div>
      </AppBar>
      <AppTabs active={null} />
      <div className="mx-auto grid max-w-md grid-cols-1 gap-6">
        <div className="grid grid-cols-1 gap-2">
          <h1 className="text-base font-semibold">액세스 토큰</h1>
          <p className="text-muted-foreground text-[15px] leading-relaxed break-keep">
            Claude Code나 스크립트처럼 로그인 창을 쓰기 어려운 프로그램을 베이비로그에 연결할 때 씁니다. Claude 앱과 claude.ai는 토큰 없이{" "}
            <a href="/connect" className="py-4 underline underline-offset-4">
              커넥터로 연결
            </a>
            하세요.
          </p>
        </div>
        {notice}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus className="size-4" /> 새 토큰
            </CardTitle>
            <CardDescription className="leading-relaxed break-keep">
              토큰을 가진 사람은 나처럼 가족 기록을 보고, 남기고, 지울 수 있습니다. 비밀번호처럼 다루고 남에게 보내지 마세요.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {full ? (
              <p className="text-[15px] break-keep">토큰은 {MAX_TOKENS}개까지 만들 수 있습니다. 쓰지 않는 토큰을 폐기하세요.</p>
            ) : (
              <form method="post" action="/app/tokens" className="grid grid-cols-1 gap-4">
                <div className="grid grid-cols-1 gap-2">
                  <label htmlFor="name" className="text-[15px] font-medium">
                    이름
                  </label>
                  <Input id="name" name="name" required maxLength={40} autoComplete="off" placeholder="예: 내 노트북 Claude Code" />
                </div>
                <fieldset className="grid grid-cols-1 gap-2">
                  <legend className="mb-2 text-[15px] font-medium">쓸 수 있는 기간</legend>
                  <div className="grid grid-cols-3 gap-2">
                    {TOKEN_DAYS.map((d) => (
                      <label
                        key={d}
                        className="has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-ring/50 flex h-11 cursor-pointer items-center justify-center rounded-lg border text-[15px] font-medium has-focus-visible:ring-[3px]"
                      >
                        <input type="radio" name="days" value={d} defaultChecked={d === 90} className="sr-only" />
                        {DAYS_LABEL[d]}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Button type="submit" variant={made ? "outline" : "default"} className="h-11">
                  토큰 만들기
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
        {list.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="size-4" /> 내 토큰
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {list.map((t) => (
                  <TokenRow key={t.id} t={t} todayStr={todayStr} />
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
      {made && <script src={`/static/client/token.js?v=${version}`} defer />}
    </Page>,
    error ? 400 : 200,
  );
}

tokens.get("/app/tokens", async (req, res) => {
  if (signedIn(req, res)) await tokenPage(req, res);
});

// Answers with the page itself instead of a redirect: the token is nowhere to be read again.
tokens.post("/app/tokens", express.urlencoded({ extended: false, limit: "4kb" }), async (req, res) => {
  if (!signedIn(req, res)) return;
  const { name, days } = (req.body ?? {}) as Record<string, unknown>;
  try {
    await tokenPage(req, res, { made: await createToken(req.user!, { name: String(name ?? ""), days: Number(days) }) });
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    await tokenPage(req, res, { error: err.message });
  }
});

tokens.post("/app/tokens/:id/revoke", async (req, res) => {
  if (!signedIn(req, res)) return;
  await revokeToken(req.user!, String(req.params.id));
  res.redirect(303, "/app/tokens");
});
