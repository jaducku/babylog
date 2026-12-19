import { Router, type Request, type Response } from "express";
import {
  ArrowRight,
  BarChart3,
  Download,
  Droplets,
  KeyRound,
  MessageSquareText,
  Milk,
  ShieldCheck,
  Smartphone,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@babylog/ui/components/table";
import { config } from "../config.js";
import { ago, COLOR, DIAPER, FEED, recordDetail as detail, SIDE, TEXTURE, won } from "@babylog/core/format";
import { cn } from "@babylog/ui/utils";
import {
  exportRecords,
  getFamilyContext,
  lastRecords,
  listMembers,
  listRecords,
  shiftDate,
  summarize,
  today,
  type DaySummary,
  type FamilyContext,
} from "@babylog/core/repo";
import { ColumnChart, HALF } from "./charts.js";
import { brandUrl } from "./assets.js";
import { CopyField, LinkTabs, Page, PageHeader, send, StackList, Stat, THEME_COOKIE } from "./layout.js";

/** The user portal: service intro, connector guide, and a view-only report of the user's own family. */
export const portal = Router();

const connectorUrl = () => config.resourceUrl;

// ---------------------------------------------------------------- public pages

/** Remember light / dark for the site (portal and console), then go back to the page it was chosen on. */
portal.get("/theme", (req, res) => {
  const mode = req.query.mode === "dark" ? "dark" : "light";
  res.cookie(THEME_COOKIE, mode, {
    maxAge: 365 * 86_400_000,
    sameSite: "lax",
    secure: config.publicUrl.startsWith("https:"),
    path: "/",
  });
  let back = "/";
  try {
    const ref = new URL(req.get("referer") ?? "");
    if (ref.origin === new URL(config.publicUrl).origin && ref.pathname !== "/theme") back = ref.pathname + ref.search;
  } catch {
    // no or foreign referer: home
  }
  res.set("Cache-Control", "no-store").redirect(303, back);
});

portal.get("/", (req, res) => {
  const s = req.session;
  send(
    res,
    <Page title="아기 수유·기저귀 기록" session={s}>
      <section className="mx-auto flex max-w-2xl flex-col items-center gap-6 py-6 text-center sm:py-12">
        <img src={brandUrl("logo.png")} alt="베이비로그 Babylog" width={141} height={160} className="h-40 w-auto sm:h-48" />
        <Badge variant="outline" className="gap-1.5 px-3 py-1">
          <MessageSquareText />
          Claude 커넥터
        </Badge>
        <h1 className="text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">
          아기 수유·기저귀 기록,
          <br />
          Claude에게 말로 남기세요
        </h1>
        <p className="text-muted-foreground max-w-xl text-base text-balance sm:text-lg">
          “방금 분유 120ml 먹였어”라고 말하면 기록되고, 가족이 같은 기록을 봅니다. 기록 화면은 대화 안에서 바로 열립니다.
        </p>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          {s ? (
            <Button asChild size="xl">
              <a href="/app">
                내 기록 보기 <ArrowRight />
              </a>
            </Button>
          ) : (
            <>
              <Button asChild size="xl">
                <a href="/signup">
                  회원가입 <ArrowRight />
                </a>
              </Button>
              <Button asChild size="xl" variant="outline">
                <a href="/login">로그인</a>
              </Button>
            </>
          )}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 py-8">
        <h2 className="text-xl font-semibold tracking-tight">이렇게 씁니다</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Step n={1} title="회원가입" text="이메일로 계정을 만듭니다." />
          <Step n={2} title="Claude에 커넥터 추가" text="설정 → 커넥터 → 사용자 지정 커넥터 추가에 아래 주소를 넣습니다.">
            <a className="text-sm underline underline-offset-4" href="/connect">
              자세한 연결 방법
            </a>
          </Step>
          <Step n={3} title="대화로 기록" text="“2시에 왼쪽 15분 수유”, “기저귀 갈았어, 노란 대변”, “오늘 기록 보여줘”" />
        </div>
        <Card className="gap-3 py-5">
          <CardContent className="grid grid-cols-1 gap-2">
            <div className="text-sm font-medium">커넥터 주소</div>
            <CopyField value={connectorUrl()} />
          </CardContent>
        </Card>
      </section>

      <section className="grid grid-cols-1 gap-4 py-8">
        <h2 className="text-xl font-semibold tracking-tight">할 수 있는 것</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Feature icon={<Milk />} title="수유" text="분유·유축 양(ml), 직수 좌우와 시간. 다음 수유는 직전 기록을 기본값으로." />
          <Feature icon={<Droplets />} title="기저귀" text="소변·대변, 변 색과 상태를 함께." />
          <Feature icon={<Users />} title="가족 공유" text="초대 코드 하나로 배우자·조부모와 같은 기록을." />
          <Feature icon={<Smartphone />} title="대화 속 기록 화면" text="Claude 안에서 바로 열리는 휴대폰용 화면으로 입력·수정." />
          <Feature icon={<BarChart3 />} title="웹 리포트" text="7일·30일 그래프와 일별 표, CSV 내려받기 (보기 전용)." />
          <Feature icon={<ShieldCheck />} title="기록은 가족만" text="운영자용 DB 권한에는 기록·아기·가족 정보를 읽을 권한이 없습니다." />
        </div>
      </section>
    </Page>,
  );
});

function Step({ n, title, text, children }: { n: number; title: string; text: string; children?: ReactNode }) {
  return (
    <Card className="gap-3 py-5">
      <CardHeader className="gap-3">
        <span className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-full text-sm font-semibold">
          {n}
        </span>
        <CardTitle>{title}</CardTitle>
        <CardDescription className="leading-relaxed">{text}</CardDescription>
      </CardHeader>
      {children && <CardContent>{children}</CardContent>}
    </Card>
  );
}

function Feature({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <Card className="gap-3 py-5">
      <CardHeader className="gap-2">
        <span className="bg-muted flex size-9 items-center justify-center rounded-lg [&_svg]:size-4">{icon}</span>
        <CardTitle className="pt-1">{title}</CardTitle>
        <CardDescription className="leading-relaxed">{text}</CardDescription>
      </CardHeader>
    </Card>
  );
}

portal.get("/connect", (req, res) => {
  send(
    res,
    <Page title="Claude 연결 방법" session={req.session}>
      <div className="mx-auto grid max-w-2xl gap-6">
        <PageHeader title="Claude에 연결하기" description="한 번 연결하면 웹·데스크톱·모바일 Claude에서 모두 쓸 수 있습니다." />
        <Card>
          <CardHeader>
            <CardTitle>커넥터 주소</CardTitle>
          </CardHeader>
          <CardContent>
            <CopyField value={connectorUrl()} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>순서</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="grid grid-cols-1 gap-4">
              {[
                <>claude.ai 또는 Claude 데스크톱 앱에서 <b>설정 → 커넥터</b>를 엽니다.</>,
                <><b>사용자 지정 커넥터 추가</b>를 누르고 이름(예: 베이비로그)과 위 주소를 넣습니다.</>,
                <><b>연결</b>을 누르면 베이비로그 로그인 창이 열립니다. 로그인하고 권한을 허용합니다.</>,
                <>새 대화에서 “아기 기록 보여줘”라고 말해 보세요. 처음이면 아기 이름을 묻고 가족을 만듭니다.</>,
              ].map((step, i) => (
                <li key={i} className="flex gap-3 text-sm leading-relaxed">
                  <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold">{i + 1}</span>
                  <span className="pt-0.5">{step}</span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>가족과 함께 쓰기</CardTitle>
            <CardDescription className="leading-relaxed">
              먼저 쓰는 사람이 Claude에게 “초대 코드 만들어줘”라고 하면 8자리 코드가 나옵니다. 가족은 각자 가입·연결한 뒤 “초대 코드
              ABCD2345로 참여”라고 말하면 됩니다. 코드는 7일 동안 한 번 쓸 수 있습니다.
            </CardDescription>
          </CardHeader>
        </Card>
        <p className="text-muted-foreground text-sm">조직(Team·Enterprise) 계정은 조직 관리자가 커넥터를 먼저 추가해야 할 수 있습니다.</p>
      </div>
    </Page>,
  );
});

function Prose({ title, children, session }: { title: string; children: ReactNode; session: Request["session"] }) {
  return (
    <Page title={title} session={session}>
      <div className="mx-auto grid max-w-2xl gap-6">
        <PageHeader title={title} />
        <Card>
          <CardContent className="[&_h2]:text-foreground text-muted-foreground grid gap-3 text-sm leading-relaxed [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h2:first-child]:mt-0 [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-1.5 [&_ul]:pl-5">
            {children}
          </CardContent>
        </Card>
      </div>
    </Page>
  );
}

portal.get("/privacy", (req, res) => {
  send(
    res,
    <Prose title="개인정보 처리방침" session={req.session}>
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
      {config.contactEmail && (
        <>
          <h2>문의</h2>
          <p>{config.contactEmail}</p>
        </>
      )}
    </Prose>,
  );
});

portal.get("/terms", (req, res) => {
  send(
    res,
    <Prose title="이용약관" session={req.session}>
      <ul>
        <li>베이비로그는 육아 기록을 돕는 도구이며 의료 조언을 제공하지 않습니다. 아기 건강이 걱정되면 의료진과 상담하세요.</li>
        <li>기록은 사용자가 입력한 그대로 저장되며, 정확성은 사용자에게 책임이 있습니다.</li>
        <li>서비스는 예고 없이 바뀌거나 중단될 수 있습니다. 중요한 기록은 CSV로 내려받아 보관하세요.</li>
        <li>다른 사람의 계정을 쓰거나 서비스를 방해하는 행위는 금지되며, 이 경우 이용을 제한할 수 있습니다.</li>
      </ul>
    </Prose>,
  );
});

// ---------------------------------------------------------------- report (login required)

function requireLogin(req: Request, res: Response): boolean {
  if (req.session) return true;
  res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  return false;
}

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

function dayLabel(date: string, todayStr: string): string {
  const [, m, d] = date.split("-").map(Number);
  const wd = "일월화수목금토"[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const rel = date === todayStr ? " · 오늘" : date === shiftDate(todayStr, -1) ? " · 어제" : "";
  return `${m}월 ${d}일 (${wd})${rel}`;
}

function feedAmounts(s: DaySummary): string {
  const p: string[] = [];
  if (s.formula_ml) p.push(`분유 ${s.formula_ml}ml${s.formula_cost ? ` (${won(s.formula_cost)})` : ""}`);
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
    return send(
      res,
      <Page title="내 기록" session={s} area="app">
        <div className="mx-auto grid max-w-md gap-6 py-10 text-center">
          <div className="bg-muted mx-auto flex size-12 items-center justify-center rounded-full">
            <Milk className="size-5" />
          </div>
          <div className="grid grid-cols-1 gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">아직 기록이 없어요</h1>
            <p className="text-muted-foreground text-sm leading-relaxed">
              기록은 Claude에서 시작합니다. 커넥터를 연결한 뒤 “베이비로그 시작해줘”라고 말하거나, 가족에게 받은 초대 코드로 참여하세요.
            </p>
          </div>
          <Button asChild size="xl" className="mx-auto">
            <a href="/connect">Claude 연결 방법</a>
          </Button>
          <p className="text-muted-foreground text-xs">로그인 계정: {s.user.email ?? s.user.name ?? ""}</p>
        </div>
      </Page>,
    );
  }
  send(
    res,
    <Page title="내 기록" session={s} area="app">
      {await report(req, ctx)}
    </Page>,
  );
});

async function report(req: Request, ctx: FamilyContext) {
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
    daily.push(byDate.get(date) ?? { date, feedings: 0, formula_ml: 0, formula_cost: 0, pumped_ml: 0, breast_min: 0, diapers: 0, wet: 0, dirty: 0 });
  }
  const todaySum = daily[daily.length - 1]!;
  const periodCost = daily.reduce((n, d) => n + d.formula_cost, 0);
  const tick = (d: string) => String(Number(d.slice(8)));
  const showAuthor = members.length > 1;
  const series = (key: "feedings" | "diapers") =>
    daily.map((d) => ({ label: dayLabel(d.date, todayStr), tick: tick(d.date), value: d[key] }));

  return (
    <div className="grid grid-cols-1 gap-6">
      {ctx.babies.length > 1 && (
        <LinkTabs items={ctx.babies.map((b) => ({ href: link({ baby: b.id, days: daysQ }), label: b.name, active: b.id === baby.id }))} />
      )}
      <PageHeader
        title={baby.name}
        description={`${ctx.familyName}${baby.birth_date ? ` · ${baby.birth_date} 출생` : ""} · 기록은 Claude에서 입력·수정합니다`}
      >
        <Button asChild variant="outline">
          <a href={`/app/export.csv${babyQ ? `?baby=${babyQ}` : ""}`}>
            <Download />
            CSV 내려받기
          </a>
        </Button>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="마지막 수유" value={last.feeding ? ago(last.feeding.at) : "—"} hint={last.feeding ? `${last.feeding.local_time} · ${detail(last.feeding)}` : "기록 없음"} />
        <Stat label="마지막 기저귀" value={last.diaper ? ago(last.diaper.at) : "—"} hint={last.diaper ? `${last.diaper.local_time} · ${detail(last.diaper)}` : "기록 없음"} />
        <Stat label="오늘 수유" value={`${todaySum.feedings}회`} hint={feedAmounts(todaySum) || "—"} />
        <Stat label="오늘 기저귀" value={`${todaySum.diapers}회`} hint={`소변 ${todaySum.wet} · 대변 ${todaySum.dirty}`} />
      </div>

      <Card>
        <CardHeader className="sm:grid-cols-[1fr_auto]">
          <div className="grid grid-cols-1 gap-1.5">
            <CardTitle>기간 요약</CardTitle>
            <CardDescription>
              막대에 올리면 날짜별 값이 보입니다.{periodCost > 0 && ` 이 기간 분유 비용 ${won(periodCost)}.`}
            </CardDescription>
          </div>
          <LinkTabs
            className="sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:self-start"
            items={[
              { href: link({ baby: babyQ }), label: "최근 7일", active: days === 7 },
              { href: link({ baby: babyQ, days: "30" }), label: "최근 30일", active: days === 30 },
            ]}
          />
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-8 md:grid-cols-2">
          <ColumnChart title="하루 수유 횟수" unit="회" points={series("feedings")} variants={HALF} />
          <ColumnChart title="하루 기저귀 횟수" unit="회" points={series("diapers")} variants={HALF} />
        </CardContent>
      </Card>

      <Card className="gap-2 pb-2">
        <CardHeader>
          <CardTitle>일별 표</CardTitle>
          <CardDescription>날짜를 누르면 그날 기록을 봅니다.</CardDescription>
        </CardHeader>
        <CardContent className="px-2 sm:px-4">
          <StackList
            items={[...daily].reverse().map((d) => {
              const none = d.feedings + d.diapers === 0;
              const feed = [
                `수유 ${d.feedings}회`,
                ...(d.formula_ml ? [`분유 ${d.formula_ml}ml${d.formula_cost ? ` (${won(d.formula_cost)})` : ""}`] : []),
                ...(d.pumped_ml ? [`유축 ${d.pumped_ml}ml`] : []),
                ...(d.breast_min ? [`직수 ${d.breast_min}분`] : []),
              ];
              return {
                key: d.date,
                title: dayLabel(d.date, todayStr),
                href: `${link({ baby: babyQ, days: daysQ, date: d.date === todayStr ? undefined : d.date })}#day`,
                active: d.date === selected,
                muted: none,
                lines: none ? [["기록 없음"]] : [feed, [`기저귀 ${d.diapers}회`, `소변 ${d.wet}`, `대변 ${d.dirty}`]],
              };
            })}
          />
          <Table containerClassName="hidden sm:block">
            <TableHeader>
              <TableRow>
                <TableHead>날짜</TableHead>
                <TableHead className="text-right">수유</TableHead>
                <TableHead className="text-right">분유</TableHead>
                <TableHead className="text-right">분유 비용</TableHead>
                <TableHead className="text-right">유축</TableHead>
                <TableHead className="text-right">직수</TableHead>
                <TableHead className="text-right">기저귀</TableHead>
                <TableHead className="text-right">소변</TableHead>
                <TableHead className="text-right">대변</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...daily].reverse().map((d) => (
                <TableRow
                  key={d.date}
                  data-state={d.date === selected ? "selected" : undefined}
                  className={cn("tabular-nums", d.feedings + d.diapers === 0 && "text-muted-foreground")}
                >
                  <TableCell>
                    <a className="underline-offset-4 hover:underline" href={`${link({ baby: babyQ, days: daysQ, date: d.date === todayStr ? undefined : d.date })}#day`}>
                      {dayLabel(d.date, todayStr)}
                    </a>
                  </TableCell>
                  <TableCell className="text-right">{d.feedings}</TableCell>
                  <TableCell className="text-right">{d.formula_ml ? `${d.formula_ml}ml` : "—"}</TableCell>
                  <TableCell className="text-right">{d.formula_cost ? won(d.formula_cost) : "—"}</TableCell>
                  <TableCell className="text-right">{d.pumped_ml ? `${d.pumped_ml}ml` : "—"}</TableCell>
                  <TableCell className="text-right">{d.breast_min ? `${d.breast_min}분` : "—"}</TableCell>
                  <TableCell className="text-right">{d.diapers}</TableCell>
                  <TableCell className="text-right">{d.wet}</TableCell>
                  <TableCell className="text-right">{d.dirty}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="gap-2 pb-2" id="day">
        <CardHeader>
          <CardTitle>{dayLabel(selected, todayStr)} 기록</CardTitle>
          <CardDescription>{dayRecords.length}건</CardDescription>
        </CardHeader>
        <CardContent className="px-2 sm:px-4">
          {dayRecords.length === 0 ? (
            <p className="text-muted-foreground px-2 py-6 text-sm">이 날의 기록이 없습니다.</p>
          ) : (
            <>
              <StackList
                items={dayRecords.map((r) => ({
                  key: r.id,
                  leading: <span className="w-11 shrink-0 self-start font-medium tabular-nums">{r.local_time}</span>,
                  title: (
                    <span className="inline-flex items-start gap-1.5">
                      {r.type === "feeding" ? <Milk className="text-brand mt-0.5 size-4 shrink-0" /> : <Droplets className="text-chart-2 mt-0.5 size-4 shrink-0" />}
                      <span>{detail(r)}</span>
                    </span>
                  ),
                  lines: [r.memo ? [r.memo] : [], showAuthor && r.created_by_name ? [r.created_by_name] : []],
                }))}
              />
            <Table containerClassName="hidden sm:block">
              <TableHeader>
                <TableRow>
                  <TableHead>시간</TableHead>
                  <TableHead>종류</TableHead>
                  <TableHead>내용</TableHead>
                  <TableHead>메모</TableHead>
                  {showAuthor && <TableHead>기록</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {dayRecords.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="tabular-nums">{r.local_time}</TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="gap-1">
                        {r.type === "feeding" ? <Milk /> : <Droplets />}
                        {r.type === "feeding" ? "수유" : "기저귀"}
                      </Badge>
                    </TableCell>
                    <TableCell>{detail(r)}</TableCell>
                    <TableCell className="text-muted-foreground min-w-40 whitespace-normal">{r.memo ?? ""}</TableCell>
                    {showAuthor && <TableCell className="text-muted-foreground">{r.created_by_name ?? ""}</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="size-4" /> 가족
            </CardTitle>
            <CardDescription>{ctx.familyName} · 시간대 {ctx.timezone}</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3">
            <div className="flex flex-wrap gap-2">
              {members.map((m, i) => (
                <Badge key={i} variant={m.role === "owner" ? "default" : "secondary"}>
                  {m.name ?? m.email ?? "이름 없음"}
                </Badge>
              ))}
            </div>
            <p className="text-muted-foreground text-xs">초대 코드 만들기, 아기 추가, 가족 나가기는 Claude에서 합니다.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="size-4" /> 계정
            </CardTitle>
            <CardDescription>{req.session!.user.email ?? ""}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <a href="/account/password">비밀번호 변경</a>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

portal.get("/app/export.csv", async (req, res) => {
  if (!requireLogin(req, res)) return;
  const ctx = await getFamilyContext(req.session!.user);
  if (!ctx) return void res.redirect("/app");
  const baby = ctx.babies.find((b) => b.id === req.query.baby) ?? ctx.babies[0];
  const rows = baby ? await exportRecords(ctx, baby.id) : [];
  const header = ["날짜", "시간", "아기", "종류", "수유 방법", "분유 제품", "방향", "양(ml)", "시간(분)", "분유 비용(원)", "기저귀", "변 색", "변 상태", "메모", "기록한 사람"];
  const lines = rows.map((r) =>
    [
      r.local_date,
      r.local_time,
      r.baby_name,
      r.type === "feeding" ? "수유" : "기저귀",
      r.feed_kind ? FEED[r.feed_kind] : "",
      r.formula_name ?? "",
      r.side ? SIDE[r.side] : "",
      r.amount_ml ?? "",
      r.duration_min ?? "",
      r.formula_cost_won ?? "",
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
