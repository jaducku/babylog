import { Download, Droplets, KeyRound, Milk, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { ago, recordDetail as detail, won } from "@babylog/core/format";
import { shiftDate, summarize, type DaySummary, type RecordRow } from "@babylog/core/repo";
import { LinkTabs, PageHeader } from "@babylog/web-kit/layout";
import { DayRecords, DayTotals, daysInMonth, emptyDay, isMonth, MonthCalendar } from "./calendar.js";
import { DayTrack, ElapsedRing, gapText, HourAxis, Rhythm, RhythmLegend, usualGap } from "./rhythm.js";

/**
 * The report page as a pure view: portal.tsx reads the query and loads the
 * records, this draws them. Nothing here touches the database.
 */

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

function dayLabel(date: string, todayStr: string): string {
  const [, m, d] = date.split("-").map(Number);
  const wd = "일월화수목금토"[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const rel = date === todayStr ? " · 오늘" : date === shiftDate(todayStr, -1) ? " · 어제" : "";
  return `${m}월 ${d}일 (${wd})${rel}`;
}

/** "오늘", "어제", "12/17 수": a day's name in the rhythm chart. */
function shortDay(date: string, todayStr: string): string {
  if (date === todayStr) return "오늘";
  if (date === shiftDate(todayStr, -1)) return "어제";
  const wd = "일월화수목금토"[new Date(`${date}T12:00:00Z`).getUTCDay()];
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8))} ${wd}`;
}

/** Half of the "now" panel: a ring filling toward the usual gap, the time since the last record, and what it was. */
function Since({ label, tone, icon, rec, usual }: { label: string; tone: "feeding" | "diaper"; icon: ReactNode; rec: RecordRow | null; usual: number | null }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-5 sm:p-6">
      <ElapsedRing at={rec?.at ?? null} usual={usual} tone={tone}>
        {icon}
      </ElapsedRing>
      <div data-rise className="grid min-w-0 grid-cols-1 gap-0.5">
        <div className="text-muted-foreground text-xs font-medium sm:text-sm">{label}</div>
        <div className="text-xl font-semibold tracking-tight tabular-nums sm:text-3xl">{rec ? <Ago at={rec.at} /> : "기록 없음"}</div>
        {rec && (
          <div className="text-muted-foreground text-xs leading-snug sm:text-sm">
            {rec.local_time} {detail(rec)}
          </div>
        )}
        {usual && <div className="text-muted-foreground text-xs">요즘 간격은 보통 {gapText(usual)}</div>}
      </div>
    </div>
  );
}

/** Time since a record; the report script keeps it counting in the browser. */
function Ago({ at }: { at: string | Date }) {
  const iso = new Date(at).toISOString();
  return (
    <time data-ago dateTime={iso}>
      {ago(iso)}
    </time>
  );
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

export interface Baby {
  id: string;
  name: string;
  birth_date: string | null;
}

/** What the page's query asks for: which baby, how many days of rhythm, which month and day of the calendar. */
export function reportQuery(query: Record<string, unknown>, babies: Baby[], todayStr: string) {
  const baby = babies.find((b) => b.id === query.baby) ?? babies[0]!;
  const days = query.days === "30" ? 30 : 7;
  const from = shiftDate(todayStr, -(days - 1));
  const thisMonth = todayStr.slice(0, 7);
  const asked = isDate(query.date) && query.date <= todayStr ? query.date : undefined;
  const month = isMonth(query.month) && query.month <= thisMonth ? query.month : (asked ?? todayStr).slice(0, 7);
  // The day shown under the calendar: the one asked for, else today in this month, else the month's last day.
  const selected = asked?.startsWith(month) ? asked : month === thisMonth ? todayStr : `${month}-${daysInMonth(month)}`;
  return { baby, days, from, month, selected };
}

export interface ReportProps {
  family: { name: string; timezone: string; babies: Baby[] };
  q: ReturnType<typeof reportQuery>;
  todayStr: string;
  /** Minutes into the family's day right now. */
  nowMin: number;
  /** The rhythm period's records, and the calendar month's. */
  records: RecordRow[];
  monthRecords: RecordRow[];
  last: { feeding: RecordRow | null; diaper: RecordRow | null };
  members: { name: string | null; email: string | null; role: string }[];
  email: string;
}

export function ReportView({ family, q, todayStr, nowMin, records, monthRecords, last, members, email }: ReportProps) {
  const { baby, days, from, month, selected } = q;
  const thisMonth = todayStr.slice(0, 7);
  const babyQ = family.babies.length > 1 ? baby.id : undefined;
  const daysQ = days === 30 ? "30" : undefined;
  const byDate = new Map(summarize(records).map((d) => [d.date, d]));
  const daily: DaySummary[] = [];
  for (let i = 0; i < days; i++) {
    const date = shiftDate(from, i);
    daily.push(byDate.get(date) ?? emptyDay(date));
  }
  const monthByDate = new Map(summarize(monthRecords).map((d) => [d.date, d]));
  const dayRecords = monthRecords.filter((r) => r.local_date === selected);
  const todaySum = daily[daily.length - 1]!;
  const periodCost = daily.reduce((n, d) => n + d.formula_cost, 0);
  const showAuthor = members.length > 1;
  const usual = { feeding: usualGap(records, "feeding"), diaper: usualGap(records, "diaper") };
  const dayHref = (date: string) => `${link({ baby: babyQ, days: daysQ, date: date === todayStr ? undefined : date })}#calendar`;
  const rhythmDays = [...daily].reverse().map((d) => ({
    date: d.date,
    label: shortDay(d.date, todayStr),
    sum: d,
    records: records.filter((r) => r.local_date === d.date),
    href: dayHref(d.date),
  }));
  const periodFeedings = daily.reduce((n, d) => n + d.feedings, 0);
  const periodDiapers = daily.reduce((n, d) => n + d.diapers, 0);
  const perDay = (n: number) => (Math.round((n / days) * 10) / 10).toLocaleString("ko-KR");

  return (
    <div className="grid grid-cols-1 gap-6">
      {family.babies.length > 1 && (
        <LinkTabs items={family.babies.map((b) => ({ href: link({ baby: b.id, days: daysQ }), label: b.name, active: b.id === baby.id }))} />
      )}
      <PageHeader
        title={baby.name}
        description={`${family.name}${baby.birth_date ? ` · ${baby.birth_date} 출생` : ""} · 기록은 Claude에서 입력·수정합니다`}
      >
        <Button asChild variant="outline">
          <a href={`/app/export.csv${babyQ ? `?baby=${babyQ}` : ""}`}>
            <Download />
            CSV 내려받기
          </a>
        </Button>
      </PageHeader>

      <script src="/static/client/motion-on.js" />

      <section aria-label="지금" className="bg-card text-card-foreground grid grid-cols-1 overflow-hidden rounded-xl border shadow-sm">
        <div className="grid grid-cols-2 divide-x">
          <Since
            label="마지막 수유"
            tone="feeding"
            icon={<Milk />}
            rec={last.feeding}
            usual={usual.feeding}
          />
          <Since
            label="마지막 기저귀"
            tone="diaper"
            icon={<Droplets />}
            rec={last.diaper}
            usual={usual.diaper}
          />
        </div>
        <dl data-rise className="bg-muted/40 grid grid-cols-2 divide-x border-t text-sm">
          <div className="flex flex-wrap items-baseline gap-x-2 px-4 py-3 sm:px-6">
            <dt className="text-muted-foreground">오늘 수유</dt>
            <dd className="font-semibold tabular-nums">{todaySum.feedings}회</dd>
            {feedAmounts(todaySum) && <dd className="text-muted-foreground w-full text-xs tabular-nums">{feedAmounts(todaySum)}</dd>}
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2 px-4 py-3 sm:px-6">
            <dt className="text-muted-foreground">오늘 기저귀</dt>
            <dd className="font-semibold tabular-nums">{todaySum.diapers}회</dd>
            <dd className="text-muted-foreground w-full text-xs tabular-nums">
              소변 {todaySum.wet}, 대변 {todaySum.dirty}
            </dd>
          </div>
        </dl>
      </section>

      <Card className="gap-4">
        <CardHeader className="sm:grid-cols-[1fr_auto]">
          <div className="grid grid-cols-1 gap-1.5">
            <CardTitle>하루 리듬</CardTitle>
            <CardDescription>
              하루를 한 줄로 펼쳐, 언제 먹고 언제 갈았는지 날마다 겹쳐 봅니다. 하루 평균 수유 {perDay(periodFeedings)}회, 기저귀 {perDay(periodDiapers)}회
              {periodCost > 0 && `, 이 기간 분유 비용 ${won(periodCost)}`}.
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
        <CardContent className="grid grid-cols-1 gap-4 px-4 sm:px-6">
          <Rhythm days={rhythmDays} nowMin={nowMin} today={todayStr} />
          <RhythmLegend />
        </CardContent>
      </Card>

      <div data-cal-root className="grid grid-cols-1 gap-6">
        <Card className="gap-4 pb-4" id="calendar">
          <CardHeader>
            <CardTitle>달력</CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>날짜를 누르면 그날 기록을 아래에 보여 줍니다.</span>
              <span className="inline-flex items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-0.5">
                  <Milk className="text-brand size-3" />
                  수유
                </span>
                <span className="inline-flex items-center gap-0.5">
                  <Droplets className="text-chart-2 size-3" />
                  기저귀 횟수
                </span>
              </span>
            </CardDescription>
          </CardHeader>
          <CardContent className="px-2 sm:px-6">
            <MonthCalendar
              month={month}
              todayStr={todayStr}
              selected={selected}
              byDate={monthByDate}
              dayHref={dayHref}
              monthHref={(m) => `${link({ baby: babyQ, days: daysQ, month: m === thisMonth ? undefined : m })}#calendar`}
            />
          </CardContent>
        </Card>

        <Card data-cal-day id="day" className="relative scroll-mt-20 gap-4 overflow-hidden pb-2">
          <div data-cal-progress aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5" />
          <CardHeader className="grid-cols-[1fr_auto] items-baseline px-4 sm:px-6">
            <CardTitle>{dayLabel(selected, todayStr)}</CardTitle>
            <CardDescription className="tabular-nums">{dayRecords.length}건</CardDescription>
          </CardHeader>
          <div data-cal-body className="grid grid-cols-1 gap-3">
            {dayRecords.length > 0 && (
              <div className="grid grid-cols-1 gap-3 px-4 sm:px-6">
                <div className="grid grid-cols-1 gap-1">
                  <DayTrack records={dayRecords} size="lg" nowMin={selected === todayStr ? nowMin : undefined} />
                  <HourAxis />
                </div>
                <DayTotals sum={monthByDate.get(selected) ?? emptyDay(selected)} />
              </div>
            )}
            <CardContent className="px-2 sm:px-6">
              <DayRecords records={dayRecords} showAuthor={showAuthor} />
            </CardContent>
          </div>
        </Card>
      </div>
      <script src="/static/client/report.js" defer />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="size-4" /> 가족
            </CardTitle>
            <CardDescription>{family.name} · 시간대 {family.timezone}</CardDescription>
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
            <CardDescription>{email}</CardDescription>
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
