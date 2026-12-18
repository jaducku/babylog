import { Router, type Request, type Response } from "express";
import { config } from "../config.js";
import { ago, COLOR, DIAPER, FEED, SIDE, TEXTURE } from "../format.js";
import {
  exportRecords,
  getFamilyContext,
  lastRecords,
  listMembers,
  listRecords,
  summarize,
  today,
  type DaySummary,
  type FamilyContext,
  type RecordRow,
} from "../repo.js";
import { columnChart } from "./charts.js";
import { html, type Html } from "./html.js";
import { connectorUrl, copyField, page } from "./layout.js";
import { accountUrl } from "./session.js";

/** The user portal: service intro, connector guide, and a view-only report of the user's own family. */
export const portal = Router();

portal.get("/", (req, res) => {
  const s = req.session;
  res.send(
    page(
      { title: "아기 수유·기저귀 기록", session: s },
      html`
<h1>아기 수유·기저귀 기록,<br>Claude에게 말로 남기세요</h1>
<p class="muted">Baby Log는 Claude 커넥터로 쓰는 육아 기록 서비스입니다. “방금 분유 120ml 먹였어”라고 말하면 기록되고, 가족이 같은 기록을 봅니다.</p>
<div class="btns">
  ${s
    ? html`<a class="btn primary" href="/app">내 기록 보기</a>`
    : html`<a class="btn primary" href="/signup">회원가입</a><a class="btn" href="/login">로그인</a>`}
</div>

<h2>이렇게 씁니다</h2>
<ol class="steps">
  <li><b>회원가입</b><br><span class="muted">이메일로 계정을 만듭니다.</span></li>
  <li><b>Claude에 커넥터 추가</b><br><span class="muted">Claude 설정 → 커넥터 → 사용자 지정 커넥터 추가에 아래 주소를 넣습니다.</span>
    ${copyField(connectorUrl())}<a class="small" href="/connect">자세한 연결 방법</a></li>
  <li><b>대화로 기록</b><br><span class="muted">“2시에 왼쪽 15분 수유”, “기저귀 갈았어, 노란 대변”, “오늘 기록 보여줘”</span></li>
</ol>

<h2>할 수 있는 것</h2>
<ul>
  <li>수유: 분유·유축 양(ml), 직수 좌우·시간</li>
  <li>기저귀: 소변·대변, 변 색과 상태</li>
  <li>가족 공유: 초대 코드로 함께 기록</li>
  <li>Claude 안의 기록 화면에서 바로 입력·수정</li>
  <li>웹 리포트: 일별 요약과 그래프, CSV 내려받기 (보기 전용)</li>
</ul>

<h2>기록은 가족만 봅니다</h2>
<p class="muted">운영 콘솔은 호출 수·오류 같은 사용 통계만 다룹니다. 운영자용 데이터베이스 권한에는 기록, 아기, 가족 정보를 읽을 권한이 없습니다.</p>
`,
    ),
  );
});

portal.get("/connect", (req, res) => {
  res.send(
    page(
      { title: "Claude 연결 방법", session: req.session },
      html`
<h1>Claude에 연결하기</h1>
<p class="muted">Baby Log는 Claude의 사용자 지정 커넥터로 연결합니다. 한 번 연결하면 웹·데스크톱·모바일 Claude에서 모두 쓸 수 있습니다.</p>
<h2>커넥터 주소</h2>
${copyField(connectorUrl())}
<h2>순서</h2>
<ol class="steps">
  <li>claude.ai 또는 Claude 데스크톱 앱에서 <b>설정 → 커넥터</b>를 엽니다.</li>
  <li><b>사용자 지정 커넥터 추가</b>를 누르고 이름(예: Baby Log)과 위 주소를 넣습니다.</li>
  <li><b>연결</b>을 누르면 Baby Log 로그인 창이 열립니다. 로그인하고 권한을 허용합니다.</li>
  <li>새 대화에서 “아기 기록 보여줘”라고 말해 보세요. 처음이면 아기 이름을 묻고 가족을 만듭니다.</li>
</ol>
<div class="note">조직(Team·Enterprise) 계정은 조직 관리자가 커넥터를 먼저 추가해야 할 수 있습니다.</div>
<h2>가족과 함께 쓰기</h2>
<p>먼저 쓰는 사람이 Claude에게 “초대 코드 만들어줘”라고 하면 8자리 코드가 나옵니다. 가족은 각자 가입·연결한 뒤 “초대 코드 ABCD2345로 참여”라고 말하면 됩니다. 코드는 7일 동안 한 번 쓸 수 있습니다.</p>
`,
    ),
  );
});

portal.get("/privacy", (req, res) => {
  res.send(
    page(
      { title: "개인정보 처리방침", session: req.session },
      html`<div class="prose">
<h1>개인정보 처리방침</h1>
<h2>모으는 정보</h2>
<ul>
  <li>계정: 이메일, 이름(선택), 비밀번호(인증 서버에 해시로 저장)</li>
  <li>기록: 아기 이름·생일, 수유·기저귀 기록과 메모, 가족 구성원</li>
  <li>이용 기록: 도구 호출 시각, 도구 이름, 성공·실패 여부와 오류 코드, 처리 시간, 클라이언트 종류. 요청 내용과 결과는 남기지 않습니다.</li>
</ul>
<h2>쓰는 곳</h2>
<p>기록 저장·조회와 가족 공유, 서비스 장애 대응과 사용량 파악에만 씁니다. 광고나 제3자 제공에 쓰지 않습니다.</p>
<h2>보관 기간</h2>
<ul>
  <li>계정과 기록: 탈퇴하거나 가족을 떠날 때까지. 마지막 구성원이 가족을 떠나면 그 가족의 기록은 바로 삭제됩니다.</li>
  <li>이용 기록: 90일 뒤 자동 삭제</li>
</ul>
<h2>운영자의 접근</h2>
<p>운영 콘솔은 통계 전용 데이터베이스 권한으로만 조회하며, 이 권한으로는 기록·아기·가족·계정 정보를 읽을 수 없습니다.</p>
<h2>처리 위탁</h2>
<p>서비스는 Railway(미국) 인프라에서 운영됩니다.</p>
${config.contactEmail ? html`<h2>문의</h2><p>${config.contactEmail}</p>` : null}
</div>`,
    ),
  );
});

portal.get("/terms", (req, res) => {
  res.send(
    page(
      { title: "이용약관", session: req.session },
      html`<div class="prose">
<h1>이용약관</h1>
<ul>
  <li>Baby Log는 육아 기록을 돕는 도구이며 의료 조언을 제공하지 않습니다. 아기 건강이 걱정되면 의료진과 상담하세요.</li>
  <li>기록은 사용자가 입력한 그대로 저장되며, 정확성은 사용자에게 책임이 있습니다.</li>
  <li>서비스는 예고 없이 바뀌거나 중단될 수 있습니다. 중요한 기록은 CSV로 내려받아 보관하세요.</li>
  <li>다른 사람의 계정을 쓰거나 서비스를 방해하는 행위는 금지되며, 이 경우 이용을 제한할 수 있습니다.</li>
</ul>
</div>`,
    ),
  );
});

// ---------------------------------------------------------------- report (login required)

function requireLogin(req: Request, res: Response): boolean {
  if (req.session) return true;
  res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  return false;
}

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

function shiftDate(date: string, days: number): string {
  const t = new Date(`${date}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

function dayLabel(date: string, todayStr: string): string {
  const [, m, d] = date.split("-").map(Number);
  const wd = "일월화수목금토"[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const rel = date === todayStr ? " 오늘" : date === shiftDate(todayStr, -1) ? " 어제" : "";
  return `${m}월 ${d}일 (${wd})${rel}`;
}

function detail(r: RecordRow): string {
  const p: string[] = [];
  if (r.type === "feeding") {
    p.push(FEED[r.feed_kind ?? ""] ?? "수유");
    if (r.side) p.push(SIDE[r.side]!);
    if (r.amount_ml != null) p.push(`${r.amount_ml}ml`);
    if (r.duration_min != null) p.push(`${r.duration_min}분`);
  } else {
    p.push(DIAPER[r.diaper_kind ?? ""] ?? "기저귀");
    if (r.stool_color) p.push(COLOR[r.stool_color] ?? r.stool_color);
    if (r.stool_texture) p.push(TEXTURE[r.stool_texture] ?? r.stool_texture);
  }
  return p.join(" · ");
}

function feedAmounts(s: DaySummary): string {
  const p: string[] = [];
  if (s.formula_ml) p.push(`분유 ${s.formula_ml}ml`);
  if (s.pumped_ml) p.push(`유축 ${s.pumped_ml}ml`);
  if (s.breast_min) p.push(`직수 ${s.breast_min}분`);
  return p.join(" · ");
}

function link(q: Record<string, string | undefined>): string {
  const params = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => Boolean(e[1])));
  const s = params.toString();
  return s ? `/app?${s}` : "/app";
}

portal.get("/app", async (req, res) => {
  if (!requireLogin(req, res)) return;
  const s = req.session!;
  const ctx = await getFamilyContext(s.user);
  if (!ctx || ctx.babies.length === 0) {
    return void res.send(
      page(
        { title: "내 기록", session: s, area: "app" },
        html`
<h1>아직 기록이 없어요</h1>
<p class="muted">기록은 Claude에서 시작합니다. 커넥터를 연결한 뒤 “Baby Log 시작해줘”라고 말하거나, 가족에게 받은 초대 코드로 참여하세요.</p>
<div class="btns"><a class="btn primary" href="/connect">Claude 연결 방법</a></div>
<p class="small muted">로그인 계정: ${s.user.email ?? s.user.name ?? ""}</p>`,
      ),
    );
  }
  res.send(page({ title: "내 기록", session: s, area: "app" }, await report(req, ctx)));
});

async function report(req: Request, ctx: FamilyContext): Promise<Html> {
  const baby = ctx.babies.find((b) => b.id === req.query.baby) ?? ctx.babies[0]!;
  const days = req.query.days === "30" ? 30 : 7;
  const todayStr = await today(ctx.timezone);
  const from = shiftDate(todayStr, -(days - 1));
  const selected = isDate(req.query.date) && req.query.date <= todayStr ? req.query.date : todayStr;
  const babyQ = ctx.babies.length > 1 ? baby.id : undefined;
  const daysQ = days === 30 ? "30" : undefined;

  const [records, last, members, dayRecords] = await Promise.all([
    listRecords(ctx, { babyId: baby.id, from, days, limit: 10000 }),
    lastRecords(ctx, baby.id),
    listMembers(ctx),
    listRecords(ctx, { babyId: baby.id, from: selected, days: 1 }),
  ]);
  const byDate = new Map(summarize(records).map((d) => [d.date, d]));
  const daily: DaySummary[] = [];
  for (let i = 0; i < days; i++) {
    const date = shiftDate(from, i);
    daily.push(byDate.get(date) ?? { date, feedings: 0, formula_ml: 0, pumped_ml: 0, breast_min: 0, diapers: 0, wet: 0, dirty: 0 });
  }
  const todaySum = daily[daily.length - 1]!;
  const tick = (d: string) => String(Number(d.slice(8)));
  const showAuthor = members.length > 1;

  return html`
${ctx.babies.length > 1
  ? html`<div class="tabs">${ctx.babies.map((b) => html`<a class="${b.id === baby.id ? "on" : ""}" href="${link({ baby: b.id, days: daysQ })}">${b.name}</a>`)}</div>`
  : null}
<h1>${baby.name}</h1>
<p class="muted small">${ctx.familyName}${baby.birth_date ? ` · ${baby.birth_date} 출생` : ""} · 기록은 Claude에서 입력·수정합니다</p>

<div class="cards">
  <div class="card"><div class="k">마지막 수유</div><div class="v">${last.feeding ? ago(last.feeding.at) : "—"}</div><div class="d">${last.feeding ? `${last.feeding.local_time} · ${detail(last.feeding)}` : "기록 없음"}</div></div>
  <div class="card"><div class="k">마지막 기저귀</div><div class="v">${last.diaper ? ago(last.diaper.at) : "—"}</div><div class="d">${last.diaper ? `${last.diaper.local_time} · ${detail(last.diaper)}` : "기록 없음"}</div></div>
  <div class="card"><div class="k">오늘 수유</div><div class="v">${todaySum.feedings}회</div><div class="d">${feedAmounts(todaySum) || " "}</div></div>
  <div class="card"><div class="k">오늘 기저귀</div><div class="v">${todaySum.diapers}회</div><div class="d">소변 ${todaySum.wet} · 대변 ${todaySum.dirty}</div></div>
</div>

<h2>기간 요약</h2>
<div class="tabs">
  <a class="${days === 7 ? "on" : ""}" href="${link({ baby: babyQ })}">최근 7일</a>
  <a class="${days === 30 ? "on" : ""}" href="${link({ baby: babyQ, days: "30" })}">최근 30일</a>
</div>
${columnChart("하루 수유 횟수", "회", daily.map((d) => ({ label: dayLabel(d.date, todayStr), tick: tick(d.date), value: d.feedings })))}
${columnChart("하루 기저귀 횟수", "회", daily.map((d) => ({ label: dayLabel(d.date, todayStr), tick: tick(d.date), value: d.diapers })))}
<div class="scroll"><table>
  <thead><tr><th>날짜</th><th class="n">수유</th><th class="n">분유</th><th class="n">유축</th><th class="n">직수</th><th class="n">기저귀</th><th class="n">소변</th><th class="n">대변</th></tr></thead>
  <tbody>${[...daily].reverse().map(
    (d) => html`<tr class="${d.feedings + d.diapers === 0 ? "zero" : ""}">
      <td><a href="${link({ baby: babyQ, days: daysQ, date: d.date === todayStr ? undefined : d.date })}#day">${dayLabel(d.date, todayStr)}</a></td>
      <td class="n">${d.feedings}</td><td class="n">${d.formula_ml ? `${d.formula_ml}ml` : "—"}</td><td class="n">${d.pumped_ml ? `${d.pumped_ml}ml` : "—"}</td>
      <td class="n">${d.breast_min ? `${d.breast_min}분` : "—"}</td><td class="n">${d.diapers}</td><td class="n">${d.wet}</td><td class="n">${d.dirty}</td>
    </tr>`,
  )}</tbody>
</table></div>

<h2 id="day">${dayLabel(selected, todayStr)} 기록</h2>
${dayRecords.length === 0
  ? html`<p class="muted">이 날의 기록이 없습니다.</p>`
  : html`<div class="scroll"><table>
  <thead><tr><th>시간</th><th>종류</th><th>내용</th><th>메모</th>${showAuthor ? html`<th>기록</th>` : null}</tr></thead>
  <tbody>${dayRecords.map(
    (r) => html`<tr><td>${r.local_time}</td><td>${r.type === "feeding" ? "수유" : "기저귀"}</td><td>${detail(r)}</td>
      <td class="wrap">${r.memo ?? ""}</td>${showAuthor ? html`<td>${r.created_by_name ?? ""}</td>` : null}</tr>`,
  )}</tbody>
</table></div>`}

<h2>가족</h2>
<p>${members.map((m) => m.name ?? m.email ?? "이름 없음").join(", ")} <span class="muted small">· 시간대 ${ctx.timezone}</span></p>
<p class="small muted">초대 코드 만들기, 아기 추가, 가족 나가기는 Claude에서 합니다.</p>

<h2>내보내기와 계정</h2>
<div class="btns">
  <a class="btn" href="/app/export.csv${babyQ ? `?baby=${babyQ}` : ""}">${baby.name} 전체 기록 CSV</a>
  <a class="btn" href="${accountUrl}">계정 관리</a>
</div>
`;
}

portal.get("/app/export.csv", async (req, res) => {
  if (!requireLogin(req, res)) return;
  const ctx = await getFamilyContext(req.session!.user);
  if (!ctx) return void res.redirect("/app");
  const baby = ctx.babies.find((b) => b.id === req.query.baby) ?? ctx.babies[0];
  const rows = baby ? await exportRecords(ctx, baby.id) : [];
  const header = ["날짜", "시간", "아기", "종류", "수유 방법", "방향", "양(ml)", "시간(분)", "기저귀", "변 색", "변 상태", "메모", "기록한 사람"];
  const lines = rows.map((r) =>
    [
      r.local_date,
      r.local_time,
      r.baby_name,
      r.type === "feeding" ? "수유" : "기저귀",
      r.feed_kind ? FEED[r.feed_kind] : "",
      r.side ? SIDE[r.side] : "",
      r.amount_ml ?? "",
      r.duration_min ?? "",
      r.diaper_kind ? DIAPER[r.diaper_kind] : "",
      r.stool_color ? (COLOR[r.stool_color] ?? r.stool_color) : "",
      r.stool_texture ? (TEXTURE[r.stool_texture] ?? r.stool_texture) : "",
      r.memo ?? "",
      r.created_by_name ?? "",
    ].map(csvCell),
  );
  const stamp = (await today(ctx.timezone)).replaceAll("-", "");
  res
    .type("text/csv; charset=utf-8")
    .set("Content-Disposition", `attachment; filename="baby-log-${stamp}.csv"`)
    .set("Cache-Control", "no-store")
    .send("\uFEFF" + [header.map(csvCell), ...lines].map((l) => l.join(",")).join("\r\n") + "\r\n");
});

/** Quote for CSV and defuse spreadsheet formulas in free text. */
function csvCell(v: string | number | undefined): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
