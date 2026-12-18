import { Router, type NextFunction, type Request, type Response } from "express";
import { config } from "../config.js";
import { asOperator } from "../db.js";
import { columnChart } from "./charts.js";
import { html, type Html } from "./html.js";
import { page } from "./layout.js";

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
    return void res.status(403).send(page({ title: "권한 없음", session: req.session }, html`<h1>권한이 없습니다</h1>
<p class="muted">운영 콘솔은 Keycloak 렐름 역할 <code>admin</code>이 있는 계정만 쓸 수 있습니다. 역할을 받은 뒤에는 다시 로그인하세요.</p>`));
  }
  res.set("Cache-Control", "no-store");
  next();
});

function nav(active: string): Html {
  const items: [string, string][] = [
    ["/admin", "대시보드"],
    ["/admin/tools", "도구"],
    ["/admin/calls", "호출 이력"],
    ["/admin/users", "사용자"],
  ];
  return html`<nav class="sub">${items.map(([href, label]) => html`<a class="${href === active ? "on" : ""}" href="${href}">${label}</a>`)}
  ${config.adminLogsUrl ? html`<a href="${config.adminLogsUrl}" target="_blank" rel="noopener">서버 로그 ↗</a>` : null}</nav>`;
}

const send = (req: Request, res: Response, title: string, active: string, body: Html) =>
  res.send(page({ title, session: req.session, area: "admin", nav: nav(active) }, body));

const num = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString("ko-KR");
const ms = (n: number | string | null | undefined) => (n == null ? "—" : `${Math.round(Number(n)).toLocaleString("ko-KR")}ms`);
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
const shortId = (id: string | null) => (id ? id.slice(0, 8) : "—");
const kst = (d: Date | string | null) =>
  d
    ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium", hourCycle: "h23" }).format(new Date(d))
    : "—";

// ---------------------------------------------------------------- dashboard

admin.get("/", async (req, res) => {
  const data = await asOperator(async (tx) => {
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
  const { totals, day, daily, weekly } = data;
  const label = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;
  const tick = (d: string) => String(Number(d.slice(8)));
  const series = (key: keyof (typeof daily)[number]) =>
    daily.map((d) => ({ label: label(d.day), tick: tick(d.day), value: Number(d[key]) }));

  send(req, res, "대시보드", "/admin", html`
<h1>대시보드</h1>
<h2>지난 24시간</h2>
<div class="cards">
  <div class="card"><div class="k">도구 호출</div><div class="v">${num(day.calls)}</div></div>
  <div class="card"><div class="k">활성 사용자</div><div class="v">${num(day.users)}</div><div class="d">7일 ${num(weekly.active)}</div></div>
  <div class="card"><div class="k">서버 오류</div><div class="v ${Number(day.server_errors) ? "bad" : ""}">${num(day.server_errors)}</div><div class="d">${pct(Number(day.server_errors), Number(day.calls))}</div></div>
  <div class="card"><div class="k">사용자 오류·거부</div><div class="v">${num(day.user_errors)}</div><div class="d">${pct(Number(day.user_errors), Number(day.calls))}</div></div>
  <div class="card"><div class="k">응답 p95</div><div class="v">${ms(day.p95)}</div></div>
</div>
<h2>누적</h2>
<div class="cards">
  <div class="card"><div class="k">가입자</div><div class="v">${num(totals.users)}</div></div>
  <div class="card"><div class="k">가족</div><div class="v">${num(totals.families)}</div></div>
  <div class="card"><div class="k">아기</div><div class="v">${num(totals.babies)}</div></div>
  <div class="card"><div class="k">기록</div><div class="v">${num(totals.records)}</div></div>
</div>
<h2>최근 30일 (KST)</h2>
${columnChart("하루 도구 호출", "회", series("tool_calls"))}
${columnChart("하루 활성 사용자", "명", series("active_users"))}
${columnChart("하루 가입", "명", series("signups"))}
<details><summary>일별 표 보기</summary><div class="scroll"><table>
  <thead><tr><th>날짜</th><th class="n">가입</th><th class="n">활성 사용자</th><th class="n">새 기록</th><th class="n">도구 호출</th><th class="n">서버 오류</th></tr></thead>
  <tbody>${[...daily].reverse().map((d) => html`<tr>
    <td>${d.day}</td><td class="n">${num(d.signups)}</td><td class="n">${num(d.active_users)}</td><td class="n">${num(d.records_created)}</td>
    <td class="n">${num(d.tool_calls)}</td><td class="n">${num(d.server_errors)}</td></tr>`)}</tbody>
</table></div></details>`);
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

  send(req, res, "도구", "/admin/tools", html`
<h1>도구별 사용</h1>
<div class="tabs">${(["24h", "7d", "30d"] as const).map((r) => html`<a class="${r === range ? "on" : ""}" href="/admin/tools?range=${r}">${r === "24h" ? "24시간" : r === "7d" ? "7일" : "30일"}</a>`)}</div>
<div class="scroll"><table>
  <thead><tr><th>도구</th><th class="n">호출</th><th class="n">사용자</th><th class="n">성공률</th><th class="n">사용자 오류</th><th class="n">거부</th><th class="n">서버 오류</th><th class="n">p50</th><th class="n">p95</th></tr></thead>
  <tbody>${tools.length === 0 ? html`<tr class="zero"><td colspan="9">호출 없음</td></tr>` : tools.map((t) => html`<tr>
    <td><a href="/admin/calls?tool=${t.tool}">${t.tool}</a></td><td class="n">${num(t.calls)}</td><td class="n">${num(t.users)}</td>
    <td class="n">${pct(Number(t.ok), Number(t.calls))}</td><td class="n">${num(t.user_error)}</td><td class="n">${num(t.rejected)}</td>
    <td class="n">${num(t.server_error)}</td><td class="n">${ms(t.p50)}</td><td class="n">${ms(t.p95)}</td></tr>`)}</tbody>
</table></div>
<h2>오류 코드</h2>
<div class="scroll"><table>
  <thead><tr><th>도구</th><th>결과</th><th>코드</th><th class="n">횟수</th><th>마지막</th></tr></thead>
  <tbody>${codes.length === 0 ? html`<tr class="zero"><td colspan="5">오류 없음</td></tr>` : codes.map((c) => html`<tr>
    <td>${c.tool}</td><td><span class="badge ${c.outcome}">${OUTCOME_LABEL[c.outcome] ?? c.outcome}</span></td>
    <td><a href="/admin/calls?tool=${c.tool}&outcome=${c.outcome}">${c.error_code ?? "—"}</a></td><td class="n">${num(c.n)}</td><td>${kst(c.last_at)}</td></tr>`)}</tbody>
</table></div>
<p class="small muted">거부: 인자 검증 실패나 없는 도구처럼 도구 실행 전에 막힌 호출. 사용자 오류: 사용자가 고칠 수 있는 오류(예: FUTURE_TIME). 요청 내용은 기록하지 않습니다.</p>`);
});

// ---------------------------------------------------------------- call history

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    "/admin/calls?" + new URLSearchParams(Object.entries({ tool, outcome, user, ...extra }).filter(([, v]) => v)).toString();

  send(req, res, "호출 이력", "/admin/calls", html`
<h1>호출 이력</h1>
<form class="filters" method="get" action="/admin/calls">
  <select name="tool"><option value="">모든 도구</option>${tools.map((t) => html`<option value="${t.tool}" ${t.tool === tool ? "selected" : ""}>${t.tool}</option>`)}</select>
  <select name="outcome"><option value="">모든 결과</option>${OUTCOMES.map((o) => html`<option value="${o}" ${o === outcome ? "selected" : ""}>${OUTCOME_LABEL[o]}</option>`)}</select>
  <input name="user" placeholder="사용자 id (전체 UUID)" value="${user}" size="38">
  <button>보기</button>
  ${tool || outcome || user ? html`<a class="small" href="/admin/calls">초기화</a>` : null}
</form>
<div class="scroll"><table>
  <thead><tr><th>시각 (KST)</th><th>사용자</th><th>도구</th><th>결과</th><th>코드</th><th class="n">시간</th><th>클라이언트</th></tr></thead>
  <tbody>${rows.length === 0 ? html`<tr class="zero"><td colspan="7">호출 없음</td></tr>` : rows.map((r) => html`<tr>
    <td>${kst(r.at)}</td>
    <td>${r.user_id ? html`<a href="${q({ user: r.user_id })}" title="${r.user_id}"><code>${shortId(r.user_id)}</code></a>` : "—"}</td>
    <td>${r.tool}</td><td><span class="badge ${r.outcome}">${OUTCOME_LABEL[r.outcome] ?? r.outcome}</span></td>
    <td>${r.error_code ?? ""}</td><td class="n">${ms(r.duration_ms)}</td><td>${r.client ?? ""}</td></tr>`)}</tbody>
</table></div>
${rows.length === PAGE ? html`<div class="btns"><a class="btn" href="${q({ before: rows[rows.length - 1]!.id })}">더 보기</a></div>` : null}
<p class="small muted">호출 이력은 메타데이터만 담고 90일 뒤 삭제됩니다. 도구 인자·결과·오류 메시지는 저장하지 않습니다.</p>`);
});

// ---------------------------------------------------------------- users

admin.get("/users", async (req, res) => {
  const page_ = Math.max(0, Math.min(1000, Number.parseInt(String(req.query.page ?? "0"), 10) || 0));
  const PAGE = 100;
  const { rows, summary } = await asOperator(async (tx) => {
    const rows = await tx<{ id: string; created_at: Date; last_seen_at: Date | null; in_family: boolean; calls_7d: string; errors_7d: string }[]>`
      select u.id, u.created_at, u.last_seen_at, u.in_family,
        count(c.id) as calls_7d, count(c.id) filter (where c.outcome = 'server_error') as errors_7d
      from operator_users u
      left join tool_calls c on c.user_id = u.id and c.at > now() - interval '7 days'
      group by u.id, u.created_at, u.last_seen_at, u.in_family
      order by u.last_seen_at desc nulls last, u.created_at desc
      limit ${PAGE} offset ${page_ * PAGE}`;
    const [summary] = await tx<{ total: string; in_family: string; seen_7d: string; seen_30d: string; never: string }[]>`
      select count(*) as total, count(*) filter (where in_family) as in_family,
        count(*) filter (where last_seen_at > now() - interval '7 days') as seen_7d,
        count(*) filter (where last_seen_at > now() - interval '30 days') as seen_30d,
        count(*) filter (where last_seen_at is null) as never
      from operator_users`;
    return { rows, summary: summary! };
  });

  send(req, res, "사용자", "/admin/users", html`
<h1>사용자</h1>
<div class="cards">
  <div class="card"><div class="k">전체</div><div class="v">${num(summary.total)}</div></div>
  <div class="card"><div class="k">가족 있음</div><div class="v">${num(summary.in_family)}</div><div class="d">${pct(Number(summary.in_family), Number(summary.total))}</div></div>
  <div class="card"><div class="k">7일 내 접속</div><div class="v">${num(summary.seen_7d)}</div></div>
  <div class="card"><div class="k">30일 내 접속</div><div class="v">${num(summary.seen_30d)}</div></div>
</div>
<div class="scroll"><table>
  <thead><tr><th>사용자 id</th><th>가입</th><th>마지막 접속</th><th>가족</th><th class="n">7일 호출</th><th class="n">7일 서버 오류</th></tr></thead>
  <tbody>${rows.map((u) => html`<tr>
    <td><a href="/admin/calls?user=${u.id}" title="${u.id}"><code>${shortId(u.id)}</code></a></td>
    <td>${kst(u.created_at)}</td><td>${kst(u.last_seen_at)}</td><td>${u.in_family ? "있음" : "없음"}</td>
    <td class="n">${num(u.calls_7d)}</td><td class="n">${num(u.errors_7d)}</td></tr>`)}</tbody>
</table></div>
<div class="btns">
  ${page_ > 0 ? html`<a class="btn" href="/admin/users?page=${page_ - 1}">이전</a>` : null}
  ${rows.length === PAGE ? html`<a class="btn" href="/admin/users?page=${page_ + 1}">다음</a>` : null}
</div>
<p class="small muted">운영 콘솔은 이름·이메일과 기록 내용을 보여 주지 않습니다.</p>`);
});
