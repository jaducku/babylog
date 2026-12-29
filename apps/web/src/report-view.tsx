import { ChevronRight, Download, Droplets, KeyRound, Milk, RefreshCw, Ruler, Smartphone, Syringe, Thermometer, UserPlus, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { cn } from "@babylog/ui/utils";
import { babyAge } from "@babylog/core/format";
import { dayNutrition, type Food, type SupplementFood } from "@babylog/core/nutrition";
import { isMeasure, isMedicine, measurements, shiftDate, summarize, TYPE_NAME, usualGap, type Baby, type DaySummary, type RecordRow } from "@babylog/core/records";
import type { VaccinePlan } from "@babylog/core/vaccine-plan";
import { DayRecords, daysInMonth, emptyDay, isMonth, MonthCalendar } from "@babylog/report/calendar";
import { DayFigures, dayLabel } from "@babylog/report/day";
import { birthOf, MEASURE_ICON, MeasureBody, MeasureTable } from "@babylog/report/measures";
import { BackRow, isTab, NavRow, PAGES, tabLabel, tabOf, type PageId } from "@babylog/report/nav";
import { Ago, NowPanel } from "@babylog/report/now";
import { ProfileTable } from "@babylog/report/profile";
import { VaccineCard } from "@babylog/report/vaccines";
import { LinkTabs } from "@babylog/web-kit/lists";
import { AppTabs } from "./app-tabs.js";

/**
 * The report as a pure view: portal.tsx reads the query and loads the
 * records, this draws them. Nothing here touches the database.
 *
 * It has the four tabs of the MCP App (today, records, baby, more) and a page for each subject inside
 * them, all at /app?view=…, which the service worker draws from the records on the device.
 */

/** Pages of the MCP App that the web has elsewhere (the family) or not at all. */
const NOT_HERE: readonly PageId[] = ["trend", "formula", "family"];

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

function link(q: Record<string, string | undefined>): string {
  const params = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => Boolean(e[1])));
  const s = params.toString();
  return s ? `/app?${s}` : "/app";
}

/** What the page's query asks for: which page, which baby, which month and day of the calendar. */
export function reportQuery(query: Record<string, unknown>, babies: Baby[], todayStr: string) {
  const baby = babies.find((b) => b.id === query.baby) ?? babies[0]!;
  // An address with only a day or a month is a link from before there were pages.
  const asPage = PAGES.find((p) => p === query.view && !NOT_HERE.includes(p));
  const view = asPage ?? (query.date || query.month ? "records" : "today");
  // The last 7 days: enough for today's totals and the usual gap behind the rings.
  const days = 7;
  const from = shiftDate(todayStr, -(days - 1));
  const thisMonth = todayStr.slice(0, 7);
  const asked = isDate(query.date) && query.date <= todayStr ? query.date : undefined;
  const month = isMonth(query.month) && query.month <= thisMonth ? query.month : (asked ?? todayStr).slice(0, 7);
  // The day shown under the calendar: the one asked for, else today in this month, else the month's last day.
  const selected = asked?.startsWith(month) ? asked : month === thisMonth ? todayStr : `${month}-${daysInMonth(month)}`;
  return { view, baby, days, from, month, selected };
}

export interface ReportProps {
  family: { name: string; timezone: string; babies: Baby[] };
  q: ReturnType<typeof reportQuery>;
  todayStr: string;
  /** Minutes into the family's day right now. */
  nowMin: number;
  /** The last 7 days' records, and the calendar month's. Oldest first. */
  records: RecordRow[];
  monthRecords: RecordRow[];
  /** All of the baby's measurements, oldest first. */
  measured: RecordRow[];
  /** What 100ml of each formula product holds, by product id. */
  foods: Record<string, Food>;
  supplements: Record<string, SupplementFood>;
  vaccines: VaccinePlan;
  last: { feeding: RecordRow | null; diaper: RecordRow | null };
  members: { name: string | null; email: string | null; role: string }[];
  email: string;
  /** When the records were fetched from the server (ISO). */
  syncedAt: string;
  /** Build of the page scripts. */
  version: string;
}

export function ReportView(props: ReportProps) {
  const { family, q, todayStr, syncedAt, version } = props;
  const { baby, view } = q;
  const babyQ = family.babies.length > 1 ? baby.id : undefined;
  const age = baby.birth_date ? babyAge(baby.birth_date, todayStr) : null;
  const to = (page: PageId) => link({ view: page === "today" ? undefined : page, baby: babyQ });
  const tab = tabOf(view);
  const at = view === "today" ? undefined : view;

  return (
    <>
      {/* Pull to refresh (client/report.ts): slides out from under the header. Outside data-report, which a refresh swaps. */}
      <div
        data-pull
        role="status"
        className="bg-card text-card-foreground pointer-events-none fixed top-14 left-1/2 z-[5] flex h-11 items-center gap-2 rounded-lg border px-4 text-[15px] font-medium whitespace-nowrap shadow-md"
      >
        <RefreshCw className="size-4" aria-hidden="true" />
        <span data-pull-label />
      </div>
      <div data-report data-view={view} data-order={PAGES.indexOf(view)} data-today={todayStr} data-tz={family.timezone} className="grid grid-cols-1 gap-6">
        <AppTabs active={tab} to={to} />
        <script src={`/static/client/motion-on.js?v=${version}`} />
        <script src={`/static/client/report.js?v=${version}`} defer />

        <div data-page className="grid grid-cols-1 gap-6">
          {isTab(view) ? (
            <>
              {family.babies.length > 1 && (
                <LinkTabs items={family.babies.map((b) => ({ href: link({ view: at, baby: b.id }), label: b.name, active: b.id === baby.id }))} />
              )}
              <header className="flex items-start justify-between gap-3">
                <div className="grid min-w-0 gap-1">
                  <h1 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold">
                    {baby.name}
                    {age && <span className="text-[13px] font-medium whitespace-nowrap tabular-nums">{age}</span>}
                  </h1>
                  <p className="text-muted-foreground text-[13px]">
                    <Ago at={syncedAt} /> 동기화
                    <span className="hidden pointer-coarse:inline"> · 당겨서 새로고침</span>
                  </p>
                </div>
                {/* A mouse cannot pull. */}
                <Button asChild variant="outline" size="icon-lg" className="ml-auto size-11 shrink-0 pointer-coarse:hidden">
                  <a href={link({ view: at, baby: babyQ, sync: "1" })} data-refresh aria-label="새 기록 불러오기" title="새 기록 불러오기">
                    <RefreshCw />
                  </a>
                </Button>
                {view === "records" && (
                  <Button asChild variant="outline" className="h-11 shrink-0">
                    <a href={`/app/export.csv${babyQ ? `?baby=${babyQ}` : ""}`} aria-label="기록 CSV 내려받기" title="기록 CSV 내려받기">
                      <Download />
                      CSV
                    </a>
                  </Button>
                )}
              </header>
            </>
          ) : (
            <BackRow label={tabLabel(tab)} go={to(tab)}>
              {baby.name}
            </BackRow>
          )}
          {view === "today" ? (
            <Today {...props} to={to} />
          ) : view === "records" ? (
            <Records {...props} babyQ={babyQ} />
          ) : view === "baby" ? (
            <BabyFacts {...props} to={to} />
          ) : view === "vaccines" ? (
            <VaccineCard plan={props.vaccines} todayStr={todayStr} />
          ) : isMeasure(view) ? (
            <MeasureCard {...props} type={view} />
          ) : (
            <More {...props} />
          )}
        </div>
      </div>
    </>
  );
}

/** A day's nutrition by its records, and the baby's last weighing. */
function nutritionOf(date: string, records: RecordRow[], { foods, supplements, measured, q }: ReportProps) {
  return dayNutrition(date, { records, foods, supplements, weights: measured, birthDate: q.baby.birth_date });
}

/** A day: with `sum` its figures (on the records tab; today's totals are in the panel above), and its records in order of time. */
function DayCard({ from, date, sum, title, busy, ...props }: ReportProps & { /** Records that hold the day. */ from: RecordRow[]; date: string; sum?: DaySummary; title: string; busy?: ReactNode }) {
  const { q, todayStr, nowMin, members, records: week } = props;
  const isToday = date === todayStr;
  const own = from.filter((r) => r.local_date === date);
  // Beside an unfinished today: what the full days before it came to.
  const past = sum && isToday ? Array.from({ length: q.days - 1 }, (_, i) => shiftDate(q.from, i)).flatMap((d) => nutritionOf(d, week, props)?.kcal ?? []) : [];
  return (
    <Card data-cal-day id="day" className="relative scroll-mt-20 gap-4 overflow-hidden pb-2">
      {busy}
      <CardHeader className="grid-cols-[1fr_auto] items-baseline">
        <CardTitle>{title}</CardTitle>
        <CardDescription className="tabular-nums">{own.length}건</CardDescription>
      </CardHeader>
      <div data-cal-body className="grid grid-cols-1 gap-3">
        {sum && own.length > 0 && (
          <div className="px-4">
            <DayFigures
              records={own}
              sum={sum}
              nutrition={nutritionOf(date, own, props)}
              isToday={isToday}
              nowMin={nowMin}
              averageKcal={past.length ? Math.round(past.reduce((a, b) => a + b, 0) / past.length) : null}
            />
          </div>
        )}
        <CardContent className="px-2 md:px-4">
          <DayRecords records={own} showAuthor={members.length > 1} />
        </CardContent>
      </div>
    </Card>
  );
}

/** Now, what to see to, and today's records. */
function Today(props: ReportProps & { to: (page: PageId) => string }) {
  const { records, todayStr, vaccines, to } = props;
  const sum = summarize(records).find((d) => d.date === todayStr) ?? emptyDay(todayStr);
  const usual = { feeding: usualGap(records, "feeding"), diaper: usualGap(records, "diaper") };
  const due = vaccines.items.filter((i) => i.status === "overdue" || i.status === "due");
  const first = due[0];
  return (
    <>
      <NowPanel last={{ feeding: props.last.feeding, diaper: props.last.diaper }} usual={usual} today={sum} />
      {first && (
        <Card className="overflow-hidden py-0">
          <NavRow
            page="vaccines"
            go={to("vaccines")}
            icon={<Syringe className={cn(first.status === "overdue" && "text-destructive")} />}
            title={`${first.name} ${first.dose}차 접종 ${first.status === "overdue" ? "시기가 지났어요" : "시기예요"}`}
            summary={due.length > 1 ? `외 ${due.length - 1}건` : undefined}
          />
        </Card>
      )}
      <DayCard {...props} from={records} date={todayStr} title="오늘 기록" />
    </>
  );
}

/** The calendar and the chosen day. The page script swaps this block alone when a day or month is tapped. */
function Records({ babyQ, ...props }: ReportProps & { babyQ: string | undefined }) {
  const { q, todayStr, monthRecords } = props;
  const { month, selected } = q;
  const byDate = new Map(summarize(monthRecords).map((d) => [d.date, d]));
  const thisMonth = todayStr.slice(0, 7);
  const at = (o: Record<string, string | undefined>) => `${link({ view: "records", baby: babyQ, ...o })}#calendar`;
  const dot = "size-1.5 rounded-full";
  const legend = [
    { icon: <span className={cn(dot, "bg-chart-1")} />, text: "수유" },
    { icon: <span className={cn(dot, "bg-chart-2")} />, text: "기저귀" },
    { icon: <span className={cn(dot, "bg-chart-3")} />, text: "측정" },
    { icon: <span className="text-destructive font-semibold tabular-nums">38.0°</span>, text: "38℃ 이상인 날의 체온" },
  ];
  return (
    <div data-cal-root className="grid grid-cols-1 gap-6 md:grid-cols-2 md:items-start">
      <Card className="gap-4 pb-4" id="calendar">
        <CardHeader>
          <CardTitle>달력</CardTitle>
          <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>날짜를 누르면 그날 기록을 보여 줍니다.</span>
            <span aria-hidden="true" className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
              {legend.map((l) => (
                <span key={l.text} className="inline-flex items-center gap-1">
                  {l.icon}
                  {l.text}
                </span>
              ))}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent className="px-2 md:px-4">
          <MonthCalendar
            month={month}
            todayStr={todayStr}
            selected={selected}
            byDate={byDate}
            toDay={(date) => at({ date: date === todayStr ? undefined : date })}
            toMonth={(m) => at({ month: m === thisMonth ? undefined : m })}
          />
        </CardContent>
      </Card>
      <DayCard
        {...props}
        from={monthRecords}
        date={selected}
        sum={byDate.get(selected) ?? emptyDay(selected)}
        title={dayLabel(selected, todayStr)}
        busy={<div data-cal-progress aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5" />}
      />
    </div>
  );
}

/** The baby: basic facts, the latest of each measurement, and the vaccinations. */
function BabyFacts({ q, todayStr, measured, vaccines, to }: ReportProps & { to: (page: PageId) => string }) {
  const { counts } = vaccines;
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:items-start">
      <Card className="gap-2 pb-2">
        <CardHeader>
          <CardTitle>기본정보</CardTitle>
          <CardDescription>고칠 때는 Claude에서 “출생 몸무게 3.2kg으로 넣어줘”처럼 말하세요.</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileTable baby={q.baby} todayStr={todayStr} />
        </CardContent>
      </Card>
      <div className="grid grid-cols-1 gap-6">
        <Card className="gap-2 overflow-hidden pb-0">
          <CardHeader>
            <CardTitle>측정</CardTitle>
          </CardHeader>
          <MeasureTable measures={measurements(measured)} todayStr={todayStr} to={to} />
        </Card>
        <Card className="overflow-hidden py-0">
          <NavRow
            page="vaccines"
            go={to("vaccines")}
            icon={<Syringe />}
            title="예방접종"
            summary={
              !vaccines.birth_date ? (
                "생일을 등록하세요"
              ) : (
                <>
                  {counts.overdue > 0 && (
                    <Badge variant="outline" className="border-destructive/40 text-destructive">
                      시기 지남 {counts.overdue}
                    </Badge>
                  )}
                  {counts.due > 0 && <Badge variant="outline">지금 {counts.due}</Badge>}
                  {counts.overdue + counts.due === 0 && `${counts.done_to_date} / ${counts.total_to_date}`}
                </>
              )
            }
          />
        </Card>
      </div>
    </div>
  );
}

const SAY = { weight: "몸무게 6.2kg", temperature: "체온 36.8도", height: "키 62.5cm", head: "머리둘레 41cm" } as const;

function MeasureCard({ type, measured, todayStr, q, records }: ReportProps & { type: keyof typeof SAY }) {
  const points = measurements(measured)[type];
  const Icon = MEASURE_ICON[type];
  return (
    <Card data-measure={type} className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="text-chart-3 size-4" /> {TYPE_NAME[type]}
        </CardTitle>
        <CardDescription>Claude에서 “{SAY[type]}”처럼 남깁니다.</CardDescription>
      </CardHeader>
      <CardContent>
        {points.length > 0 ? <MeasureBody type={type} points={points} todayStr={todayStr} birth={birthOf(type, q.baby)} doses={records.filter(isMedicine)} /> : <p className="text-muted-foreground text-[15px]">아직 기록이 없어요.</p>}
      </CardContent>
    </Card>
  );
}

/** The family, the account, the app on the home screen, and the site's own pages. */
function More({ family, members, email }: ReportProps) {
  return (
    <>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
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
                  <Badge key={i} variant={m.role === "owner" ? "outline" : "secondary"}>
                    {m.name ?? m.email ?? "이름 없음"}
                  </Badge>
                ))}
              </div>
              <Button asChild variant="outline" className="h-11">
                <a href="/app/family">
                  <UserPlus />
                  가족 초대
                </a>
              </Button>
              <p className="text-muted-foreground text-[13px]">기록 입력·수정, 아기 추가·생일, 가족 나가기는 Claude에서 합니다.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="size-4" /> 계정
              </CardTitle>
              <CardDescription>{email}</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2">
              <Button asChild variant="outline" className="h-11">
                <a href="/account/password">비밀번호 변경</a>
              </Button>
              <Button asChild variant="outline" className="h-11">
                <a href="/app/tokens">액세스 토큰</a>
              </Button>
            </CardContent>
          </Card>
        </div>
        {/* Hidden once installed (site.css). */}
        <Card data-install>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Smartphone className="size-4" /> 앱으로 설치
            </CardTitle>
            <CardDescription className="leading-relaxed break-keep">
              홈 화면에 두면 앱처럼 바로 열립니다. iPhone은 Safari의 공유 버튼에서 “홈 화면에 추가”, Android는 Chrome 메뉴에서 “홈 화면에 추가”를
              누르세요.
            </CardDescription>
          </CardHeader>
        </Card>
        <Card className="gap-0 divide-y overflow-hidden py-0">
          {[
            { href: "/connect", text: "Claude 연결 방법" },
            { href: "/privacy", text: "개인정보 처리방침" },
            { href: "/terms", text: "이용약관" },
          ].map((x) => (
            <a key={x.href} href={x.href} className="hover:bg-muted/40 flex min-h-12 items-center justify-between gap-2 px-4 text-[15px]">
              {x.text}
              <ChevronRight aria-hidden="true" className="text-muted-foreground size-4" />
            </a>
          ))}
        </Card>
    </>
  );
}
