import { Router, type NextFunction, type Request, type Response } from "express";
import { ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@babylog/ui/components/table";
import { config } from "./config.js";
import { asOperator } from "@babylog/core/db";
import { cn } from "@babylog/ui/utils";
import { ColumnChart, THIRD } from "@babylog/web-kit/charts";
import { LinkTabs, LogoutButton, PageHeader, send, Shell, StackList, Stat, SubNav } from "@babylog/web-kit/layout";

/**
 * Operator console. Every query runs through asOperator(), i.e. as the
 * `babylog_operator` database role, which can read tool-call metadata and
 * aggregate views only: no records, babies, families, names or emails.
 */
export const admin = Router();

const OUTCOMES = ["ok", "user_error", "rejected", "server_error"] as const;
const OUTCOME_LABEL: Record<string, string> = { ok: "성공", user_error: "사용자 오류", rejected: "거부", server_error: "서버 오류" };

admin.use((req: Request, res: Response, next: NextFunction) => {
  if (!req.session) return void res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (!req.session.admin) {
    return send(
      res,
      <Shell title="권한 없음" badge="운영" actions={<LogoutButton />}>
        <div className="mx-auto grid max-w-md gap-4 py-10 text-center">
          <div className="bg-muted mx-auto flex size-12 items-center justify-center rounded-full">
            <ShieldAlert className="size-5" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">권한이 없습니다</h1>
          <p className="text-muted-foreground text-sm leading-relaxed">
            운영 콘솔은 Keycloak 렐름 역할 <code className="bg-muted rounded px-1 font-mono">admin</code>이 있는 계정만 쓸 수 있습니다. 역할을 받은
            뒤에는 다시 로그인하세요.
          </p>
        </div>
      </Shell>,
      403,
    );
  }
  res.set("Cache-Control", "no-store");
  next();
});

export function view(req: Request, res: Response, title: string, active: string, body: ReactNode) {
  const items = [
    { href: "/", label: "대시보드" },
    { href: "/tools", label: "도구" },
    { href: "/calls", label: "호출 이력" },
    { href: "/users", label: "활동" },
    { href: "/accounts", label: "계정" },
    { href: "/programs", label: "프로그램" },
  ].map((i) => ({ ...i, active: i.href === active }));
  if (config.logsUrl) items.push({ href: config.logsUrl, label: "서버 로그", active: false, external: true } as never);
  send(
    res,
    <Shell title={title} area="admin" badge="운영" actions={<LogoutButton />} nav={<SubNav items={items} />}>
      {body}
    </Shell>,
  );
}

const num = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString("ko-KR");
const ms = (n: number | string | null | undefined) => (n == null ? "—" : `${Math.round(Number(n)).toLocaleString("ko-KR")}ms`);
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
const shortId = (id: string | null) => (id ? id.slice(0, 8) : "—");
export const kst = (d: Date | string | null) =>
  d
    ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium", hourCycle: "h23" }).format(new Date(d))
    : "—";

function Outcome({ value }: { value: string }) {
  const variant = value === "server_error" ? "destructive" : value === "ok" ? "secondary" : "outline";
  return <Badge variant={variant}>{OUTCOME_LABEL[value] ?? value}</Badge>;
}

export function TableCard({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <Card className="gap-2 pb-2">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="px-2 sm:px-4">{children}</CardContent>
      {footer && <div className="px-6 pt-2 pb-4">{footer}</div>}
    </Card>
  );
}

function Empty({ cols, text }: { cols: number; text: string }) {
  return (
    <TableRow>
      <TableCell colSpan={cols} className="text-muted-foreground py-8 text-center">
        {text}
      </TableCell>
    </TableRow>
  );
}

const bad = (v: unknown, text: string) => (Number(v) > 0 ? <span className="text-destructive font-medium">{text}</span> : text);

export const Note = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground text-xs leading-relaxed">{children}</p>;

// ---------------------------------------------------------------- dashboard

admin.get("/", async (req, res) => {
  const { totals, day, daily, weekly } = await asOperator(async (tx) => {
    const [totals] = await tx<{ users: string; families: string; babies: string; records: string }[]>`select * from operator_totals`;
    const [day] = await tx<{ calls: string; users: string; server_errors: string; user_errors: string; p95: number | null }[]>`
      select count(*) as calls, count(distinct user_id) as users,
        count(*) filter (where outcome = 'server_error') as server_errors,
        count(*) filter (where outcome in ('user_error', 'rejected')) as user_errors,
        percentile_cont(0.95) within group (order by duration_ms) as p95
      from tool_calls where at > now() - interval '24 hours'`;
    const daily = await tx<{ day: string; signups: string; active_users: string; records_created: string; tool_calls: string; server_errors: string }[]>`
      select to_char(day, 'YYYY-MM-DD') as day, signups, active_users, records_created, tool_calls, server_errors
      from operator_daily where day > (now() at time zone 'Asia/Seoul')::date - 30 order by day`;
    const [weekly] = await tx<{ active: string }[]>`
      select count(distinct user_id) as active from tool_calls where at > now() - interval '7 days'`;
    return { totals: totals!, day: day!, daily, weekly: weekly! };
  });
  const label = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;
  const tick = (d: string) => String(Number(d.slice(8)));
  const series = (key: "tool_calls" | "active_users" | "signups") =>
    daily.map((d) => ({ label: label(d.day), tick: tick(d.day), value: Number(d[key]) }));

  view(
    req,
    res,
    "대시보드",
    "/",
    <div className="grid grid-cols-1 gap-8">
      <PageHeader title="대시보드" description="사용 통계만 다룹니다. 기록 내용·이름·이메일은 볼 수 없습니다." />
      <section className="grid grid-cols-1 gap-3">
        <h2 className="text-muted-foreground text-sm font-medium">지난 24시간</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          <Stat label="도구 호출" value={num(day.calls)} />
          <Stat label="활성 사용자" value={num(day.users)} hint={`7일 ${num(weekly.active)}`} />
          <Stat label="서버 오류" value={num(day.server_errors)} hint={pct(Number(day.server_errors), Number(day.calls))} tone={Number(day.server_errors) ? "bad" : undefined} />
          <Stat label="사용자 오류·거부" value={num(day.user_errors)} hint={pct(Number(day.user_errors), Number(day.calls))} />
          <Stat label="응답 p95" value={ms(day.p95)} />
        </div>
      </section>
      <section className="grid grid-cols-1 gap-3">
        <h2 className="text-muted-foreground text-sm font-medium">누적</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="가입자" value={num(totals.users)} />
          <Stat label="가족" value={num(totals.families)} />
          <Stat label="아기" value={num(totals.babies)} />
          <Stat label="기록" value={num(totals.records)} />
        </div>
      </section>
      <Card>
        <CardHeader>
          <CardTitle>최근 30일</CardTitle>
          <CardDescription>한국 시간 기준 일별</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <ColumnChart title="도구 호출" unit="회" points={series("tool_calls")} variants={THIRD} />
          <ColumnChart title="활성 사용자" unit="명" points={series("active_users")} variants={THIRD} />
          <ColumnChart title="가입" unit="명" points={series("signups")} variants={THIRD} />
        </CardContent>
        <CardContent>
          <details className="group">
            <summary className="text-muted-foreground hover:text-foreground flex min-h-11 cursor-pointer items-center text-sm sm:min-h-0">일별 표 보기</summary>
            <StackList
              className="mt-2"
              items={[...daily].reverse().map((d) => ({
                key: String(d.day),
                title: d.day,
                aside: `호출 ${num(d.tool_calls)}`,
                lines: [[`가입 ${num(d.signups)}`, `활성 ${num(d.active_users)}`, `기록 ${num(d.records_created)}`, bad(d.server_errors, `서버 오류 ${num(d.server_errors)}`)]],
              }))}
            />
            <Table className="mt-3" containerClassName="hidden sm:block">
              <TableHeader>
                <TableRow>
                  <TableHead>날짜</TableHead>
                  <TableHead className="text-right">가입</TableHead>
                  <TableHead className="text-right">활성 사용자</TableHead>
                  <TableHead className="text-right">새 기록</TableHead>
                  <TableHead className="text-right">도구 호출</TableHead>
                  <TableHead className="text-right">서버 오류</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...daily].reverse().map((d) => (
                  <TableRow key={d.day} className="tabular-nums">
                    <TableCell>{d.day}</TableCell>
                    <TableCell className="text-right">{num(d.signups)}</TableCell>
                    <TableCell className="text-right">{num(d.active_users)}</TableCell>
                    <TableCell className="text-right">{num(d.records_created)}</TableCell>
                    <TableCell className="text-right">{num(d.tool_calls)}</TableCell>
                    <TableCell className="text-right">{num(d.server_errors)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </details>
        </CardContent>
      </Card>
    </div>,
  );
});

// ---------------------------------------------------------------- tools

admin.get("/tools", async (req, res) => {
  const hours = req.query.range === "24h" ? 24 : req.query.range === "30d" ? 720 : 168;
  const range = hours === 24 ? "24h" : hours === 720 ? "30d" : "7d";
  const { tools, codes } = await asOperator(async (tx) => {
    const tools = await tx<{ tool: string; calls: string; ok: string; user_error: string; rejected: string; server_error: string; p50: number; p95: number; users: string }[]>`
      select tool, count(*) as calls,
        count(*) filter (where outcome = 'ok') as ok,
        count(*) filter (where outcome = 'user_error') as user_error,
        count(*) filter (where outcome = 'rejected') as rejected,
        count(*) filter (where outcome = 'server_error') as server_error,
        percentile_cont(0.5) within group (order by duration_ms) as p50,
        percentile_cont(0.95) within group (order by duration_ms) as p95,
        count(distinct user_id) as users
      from tool_calls where at > now() - make_interval(hours => ${hours})
      group by tool order by count(*) desc`;
    const codes = await tx<{ tool: string; outcome: string; error_code: string; n: string; last_at: Date }[]>`
      select tool, outcome, error_code, count(*) as n, max(at) as last_at
      from tool_calls where at > now() - make_interval(hours => ${hours}) and outcome <> 'ok'
      group by tool, outcome, error_code order by count(*) desc limit 50`;
    return { tools, codes };
  });

  view(
    req,
    res,
    "도구",
    "/tools",
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="도구별 사용">
        <LinkTabs
          items={(["24h", "7d", "30d"] as const).map((r) => ({
            href: `/tools?range=${r}`,
            label: r === "24h" ? "24시간" : r === "7d" ? "7일" : "30일",
            active: r === range,
          }))}
        />
      </PageHeader>
      <TableCard title="도구" description="성공률은 전체 호출 중 성공 비율">
        <StackList
          empty="호출 없음"
          items={tools.map((t) => ({
            key: t.tool,
            title: <span className="font-mono text-[13px]">{t.tool}</span>,
            aside: `${num(t.calls)}회`,
            href: `/calls?tool=${t.tool}`,
            lines: [
              [`성공 ${pct(Number(t.ok), Number(t.calls))}`, `사용자 ${num(t.users)}`, `p50 ${ms(t.p50)}`, `p95 ${ms(t.p95)}`],
              [`사용자 오류 ${num(t.user_error)}`, `거부 ${num(t.rejected)}`, bad(t.server_error, `서버 오류 ${num(t.server_error)}`)],
            ],
          }))}
        />
        <Table containerClassName="hidden sm:block">
          <TableHeader>
            <TableRow>
              <TableHead>도구</TableHead>
              <TableHead className="text-right">호출</TableHead>
              <TableHead className="text-right">사용자</TableHead>
              <TableHead className="text-right">성공률</TableHead>
              <TableHead className="text-right">사용자 오류</TableHead>
              <TableHead className="text-right">거부</TableHead>
              <TableHead className="text-right">서버 오류</TableHead>
              <TableHead className="text-right">p50</TableHead>
              <TableHead className="text-right">p95</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tools.length === 0 ? (
              <Empty cols={9} text="호출 없음" />
            ) : (
              tools.map((t) => (
                <TableRow key={t.tool} className="tabular-nums">
                  <TableCell>
                    <a className="font-mono text-[13px] underline-offset-4 hover:underline" href={`/calls?tool=${t.tool}`}>
                      {t.tool}
                    </a>
                  </TableCell>
                  <TableCell className="text-right">{num(t.calls)}</TableCell>
                  <TableCell className="text-right">{num(t.users)}</TableCell>
                  <TableCell className="text-right">{pct(Number(t.ok), Number(t.calls))}</TableCell>
                  <TableCell className="text-right">{num(t.user_error)}</TableCell>
                  <TableCell className="text-right">{num(t.rejected)}</TableCell>
                  <TableCell className={cn("text-right", Number(t.server_error) > 0 && "text-destructive font-medium")}>{num(t.server_error)}</TableCell>
                  <TableCell className="text-right">{ms(t.p50)}</TableCell>
                  <TableCell className="text-right">{ms(t.p95)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableCard>
      <TableCard title="오류 코드" description="성공이 아닌 호출을 도구·결과·코드별로 묶었습니다.">
        <StackList
          empty="오류 없음"
          items={codes.map((c, i) => ({
            key: String(i),
            title: <span className="font-mono text-[13px]">{c.error_code ?? "—"}</span>,
            aside: `${num(c.n)}회`,
            href: `/calls?tool=${c.tool}&outcome=${c.outcome}`,
            lines: [[<Outcome value={c.outcome} />, <span className="font-mono text-[13px]">{c.tool}</span>], [`마지막 ${kst(c.last_at)}`]],
          }))}
        />
        <Table containerClassName="hidden sm:block">
          <TableHeader>
            <TableRow>
              <TableHead>도구</TableHead>
              <TableHead>결과</TableHead>
              <TableHead>코드</TableHead>
              <TableHead className="text-right">횟수</TableHead>
              <TableHead>마지막</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {codes.length === 0 ? (
              <Empty cols={5} text="오류 없음" />
            ) : (
              codes.map((c, i) => (
                <TableRow key={i}>
                  <TableCell className="font-mono text-[13px]">{c.tool}</TableCell>
                  <TableCell>
                    <Outcome value={c.outcome} />
                  </TableCell>
                  <TableCell>
                    <a className="font-mono text-[13px] underline-offset-4 hover:underline" href={`/calls?tool=${c.tool}&outcome=${c.outcome}`}>
                      {c.error_code ?? "—"}
                    </a>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{num(c.n)}</TableCell>
                  <TableCell className="text-muted-foreground">{kst(c.last_at)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableCard>
      <Note>
        거부: 인자 검증 실패나 없는 도구처럼 도구 실행 전에 막힌 호출. 사용자 오류: 사용자가 고칠 수 있는 오류(예: FUTURE_TIME). 요청 내용은 기록하지
        않습니다.
      </Note>
    </div>,
  );
});

// ---------------------------------------------------------------- call history

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const selectClass =
  "border-input dark:bg-input/30 h-11 rounded-md border bg-transparent px-3 text-base shadow-xs sm:h-9 sm:text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]";

admin.get("/calls", async (req, res) => {
  const tool = typeof req.query.tool === "string" && /^[\w-]{1,64}$/.test(req.query.tool) ? req.query.tool : "";
  const outcome = (OUTCOMES as readonly string[]).includes(String(req.query.outcome)) ? String(req.query.outcome) : "";
  const user = typeof req.query.user === "string" && UUID.test(req.query.user) ? req.query.user : "";
  const before = /^\d{1,18}$/.test(String(req.query.before ?? "")) ? String(req.query.before) : "";
  const PAGE = 100;

  const { rows, tools } = await asOperator(async (tx) => {
    const rows = await tx<{ id: string; at: Date; user_id: string | null; tool: string; outcome: string; error_code: string | null; duration_ms: number; client: string | null }[]>`
      select id, at, user_id, tool, outcome, error_code, duration_ms, client from tool_calls
      where true
        ${tool ? tx`and tool = ${tool}` : tx``}
        ${outcome ? tx`and outcome = ${outcome}` : tx``}
        ${user ? tx`and user_id = ${user}` : tx``}
        ${before ? tx`and id < ${before}` : tx``}
      order by id desc limit ${PAGE}`;
    const tools = await tx<{ tool: string }[]>`select distinct tool from tool_calls where at > now() - interval '30 days' order by tool`;
    return { rows, tools };
  });
  const q = (extra: Record<string, string>) =>
    "/calls?" + new URLSearchParams(Object.entries({ tool, outcome, user, ...extra }).filter(([, v]) => v)).toString();

  view(
    req,
    res,
    "호출 이력",
    "/calls",
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="호출 이력" description="최신순 · 한국 시간" />
      <form method="get" action="/calls" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <select name="tool" defaultValue={tool} className={selectClass} aria-label="도구">
          <option value="">모든 도구</option>
          {tools.map((t) => (
            <option key={t.tool} value={t.tool}>
              {t.tool}
            </option>
          ))}
        </select>
        <select name="outcome" defaultValue={outcome} className={selectClass} aria-label="결과">
          <option value="">모든 결과</option>
          {OUTCOMES.map((o) => (
            <option key={o} value={o}>
              {OUTCOME_LABEL[o]}
            </option>
          ))}
        </select>
        <Input name="user" placeholder="사용자 id (전체 UUID)" defaultValue={user} className="col-span-2 h-11 text-base sm:h-9 sm:w-80 sm:text-sm" aria-label="사용자 id" />
        <Button type="submit" className="h-11 sm:h-9">보기</Button>
        {(tool || outcome || user) && (
          <Button asChild variant="ghost" className="h-11 sm:h-9">
            <a href="/calls">초기화</a>
          </Button>
        )}
      </form>
      <TableCard
        title={`${rows.length}건`}
        footer={
          rows.length === PAGE ? (
            <Button asChild variant="outline">
              <a href={q({ before: rows[rows.length - 1]!.id })}>더 보기</a>
            </Button>
          ) : undefined
        }
      >
        <StackList
          empty="호출 없음"
          items={rows.map((r) => ({
            key: String(r.id),
            title: <span className="font-mono text-[13px]">{r.tool}</span>,
            aside: <span className="text-muted-foreground">{kst(r.at)}</span>,
            lines: [
              [<Outcome value={r.outcome} />, ...(r.error_code ? [<span className="font-mono text-[13px]">{r.error_code}</span>] : []), ms(r.duration_ms)],
              [
                r.user_id ? (
                  <a href={q({ user: r.user_id })} title={r.user_id} className="font-mono text-[13px] underline underline-offset-4">
                    {shortId(r.user_id)}
                  </a>
                ) : (
                  "사용자 없음"
                ),
                ...(r.client ? [r.client] : []),
              ],
            ],
          }))}
        />
        <Table containerClassName="hidden sm:block">
          <TableHeader>
            <TableRow>
              <TableHead>시각</TableHead>
              <TableHead>사용자</TableHead>
              <TableHead>도구</TableHead>
              <TableHead>결과</TableHead>
              <TableHead>코드</TableHead>
              <TableHead className="text-right">시간</TableHead>
              <TableHead>클라이언트</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <Empty cols={7} text="호출 없음" />
            ) : (
              rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-muted-foreground tabular-nums">{kst(r.at)}</TableCell>
                  <TableCell>
                    {r.user_id ? (
                      <a href={q({ user: r.user_id })} title={r.user_id} className="font-mono text-[13px] underline-offset-4 hover:underline">
                        {shortId(r.user_id)}
                      </a>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-[13px]">{r.tool}</TableCell>
                  <TableCell>
                    <Outcome value={r.outcome} />
                  </TableCell>
                  <TableCell className="font-mono text-[13px]">{r.error_code ?? ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{ms(r.duration_ms)}</TableCell>
                  <TableCell className="text-muted-foreground">{r.client ?? ""}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableCard>
      <Note>호출 이력은 메타데이터만 담고 90일 뒤 삭제됩니다. 도구 인자·결과·오류 메시지는 저장하지 않습니다.</Note>
    </div>,
  );
});

// ---------------------------------------------------------------- users

admin.get("/users", async (req, res) => {
  const page = Math.max(0, Math.min(1000, Number.parseInt(String(req.query.page ?? "0"), 10) || 0));
  const PAGE = 100;
  const { rows, summary } = await asOperator(async (tx) => {
    const rows = await tx<{ id: string; created_at: Date; last_seen_at: Date | null; in_family: boolean; calls_7d: string; errors_7d: string }[]>`
      select u.id, u.created_at, u.last_seen_at, u.in_family,
        count(c.id) as calls_7d, count(c.id) filter (where c.outcome = 'server_error') as errors_7d
      from operator_users u
      left join tool_calls c on c.user_id = u.id and c.at > now() - interval '7 days'
      group by u.id, u.created_at, u.last_seen_at, u.in_family
      order by u.last_seen_at desc nulls last, u.created_at desc
      limit ${PAGE} offset ${page * PAGE}`;
    const [summary] = await tx<{ total: string; in_family: string; seen_7d: string; seen_30d: string }[]>`
      select count(*) as total, count(*) filter (where in_family) as in_family,
        count(*) filter (where last_seen_at > now() - interval '7 days') as seen_7d,
        count(*) filter (where last_seen_at > now() - interval '30 days') as seen_30d
      from operator_users`;
    return { rows, summary: summary! };
  });

  view(
    req,
    res,
    "사용자 활동",
    "/users",
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="사용자 활동" description="도구 호출 기준의 활동입니다. 이름·이메일과 기록 내용은 보여 주지 않습니다." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="전체" value={num(summary.total)} />
        <Stat label="가족 있음" value={num(summary.in_family)} hint={pct(Number(summary.in_family), Number(summary.total))} />
        <Stat label="7일 내 접속" value={num(summary.seen_7d)} />
        <Stat label="30일 내 접속" value={num(summary.seen_30d)} />
      </div>
      <TableCard
        title="최근 접속순"
        footer={
          page > 0 || rows.length === PAGE ? (
            <div className="flex gap-2">
              {page > 0 && (
                <Button asChild variant="outline">
                  <a href={`/users?page=${page - 1}`}>이전</a>
                </Button>
              )}
              {rows.length === PAGE && (
                <Button asChild variant="outline">
                  <a href={`/users?page=${page + 1}`}>다음</a>
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        <StackList
          empty="사용자 없음"
          items={rows.map((u) => ({
            key: u.id,
            title: <span className="font-mono text-[13px]">{shortId(u.id)}</span>,
            aside: <Badge variant={u.in_family ? "secondary" : "outline"}>{u.in_family ? "가족 있음" : "가족 없음"}</Badge>,
            href: `/calls?user=${u.id}`,
            lines: [[`마지막 접속 ${kst(u.last_seen_at)}`], [`가입 ${kst(u.created_at)}`], [`7일 호출 ${num(u.calls_7d)}`, bad(u.errors_7d, `서버 오류 ${num(u.errors_7d)}`)]],
          }))}
        />
        <Table containerClassName="hidden sm:block">
          <TableHeader>
            <TableRow>
              <TableHead>사용자 id</TableHead>
              <TableHead>가입</TableHead>
              <TableHead>마지막 접속</TableHead>
              <TableHead>가족</TableHead>
              <TableHead className="text-right">7일 호출</TableHead>
              <TableHead className="text-right">7일 서버 오류</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((u) => (
              <TableRow key={u.id}>
                <TableCell>
                  <a href={`/calls?user=${u.id}`} title={u.id} className="font-mono text-[13px] underline-offset-4 hover:underline">
                    {shortId(u.id)}
                  </a>
                </TableCell>
                <TableCell className="text-muted-foreground tabular-nums">{kst(u.created_at)}</TableCell>
                <TableCell className="text-muted-foreground tabular-nums">{kst(u.last_seen_at)}</TableCell>
                <TableCell>
                  <Badge variant={u.in_family ? "secondary" : "outline"}>{u.in_family ? "있음" : "없음"}</Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums">{num(u.calls_7d)}</TableCell>
                <TableCell className={cn("text-right tabular-nums", Number(u.errors_7d) > 0 && "text-destructive font-medium")}>{num(u.errors_7d)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableCard>
    </div>,
  );
});
