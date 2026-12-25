import { Download, Droplets, KeyRound, Milk, RefreshCw, Smartphone, UserPlus, Users, Weight } from "lucide-react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { babyAge } from "@babylog/core/format";
import { dayNutrition, type Food, type SupplementFood } from "@babylog/core/nutrition";
import { shiftDate, summarize, usualGap, type Baby, type DaySummary, type RecordRow } from "@babylog/core/records";
import { LinkTabs } from "@babylog/web-kit/lists";
import { DayRecords, daysInMonth, emptyDay, isMonth, MonthCalendar } from "@babylog/report/calendar";
import { DayFigures, dayLabel } from "@babylog/report/day";
import { WeightCard } from "@babylog/report/growth";
import { Ago, NowPanel } from "@babylog/report/now";
import { VaccineCard } from "@babylog/report/vaccines";
import type { VaccinePlan } from "@babylog/core/vaccine-plan";

/**
 * The report page as a pure view: portal.tsx reads the query and loads the
 * records, this draws them. Nothing here touches the database.
 */

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** "2026-11-02" → "2026년 11월 2일" */
function birthText(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

function link(q: Record<string, string | undefined>): string {
  const params = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => Boolean(e[1])));
  const s = params.toString();
  return s ? `/app?${s}` : "/app";
}

/** What the page's query asks for: which baby, which month and day of the calendar. */
export function reportQuery(query: Record<string, unknown>, babies: Baby[], todayStr: string) {
  const baby = babies.find((b) => b.id === query.baby) ?? babies[0]!;
  // The last 7 days: enough for today's totals and the usual gap behind the rings.
  const days = 7;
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
  /** The last 7 days' records, and the calendar month's. */
  records: RecordRow[];
  monthRecords: RecordRow[];
  /** The baby's weighings, oldest first. */
  weights: RecordRow[];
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

export function ReportView({ family, q, todayStr, nowMin, records, monthRecords, weights, foods, supplements, vaccines, last, members, email, syncedAt, version }: ReportProps) {
  const { baby, days, from, month, selected } = q;
  const thisMonth = todayStr.slice(0, 7);
  const babyQ = family.babies.length > 1 ? baby.id : undefined;
  const byDate = new Map(summarize(records).map((d) => [d.date, d]));
  const daily: DaySummary[] = [];
  for (let i = 0; i < days; i++) {
    const date = shiftDate(from, i);
    daily.push(byDate.get(date) ?? emptyDay(date));
  }
  const monthByDate = new Map(summarize(monthRecords).map((d) => [d.date, d]));
  const dayRecords = monthRecords.filter((r) => r.local_date === selected);
  const facts = { foods, supplements, weights, birthDate: baby.birth_date };
  const nutrition = dayNutrition(selected, { records: dayRecords, ...facts });
  // Beside an unfinished today: what the full days before it came to.
  const past =
    selected === todayStr ? daily.slice(0, -1).flatMap((d) => dayNutrition(d.date, { records, ...facts })?.kcal ?? []) : [];
  const averageKcal = past.length ? Math.round(past.reduce((a, b) => a + b, 0) / past.length) : null;
  const todaySum = daily[daily.length - 1]!;
  const showAuthor = members.length > 1;
  const age = baby.birth_date ? babyAge(baby.birth_date, todayStr) : null;
  const usual = { feeding: usualGap(records, "feeding"), diaper: usualGap(records, "diaper") };

  return (
    <>
      {/* Pull to refresh (client/report.ts): slides out from under the header. Outside data-report, which a refresh swaps. */}
      <div
        data-pull
        role="status"
        className="bg-card text-card-foreground pointer-events-none fixed top-14 left-1/2 z-[5] flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium whitespace-nowrap shadow-md"
      >
        <RefreshCw className="text-brand size-4" aria-hidden="true" />
        <span data-pull-label />
      </div>
      <div data-report data-today={todayStr} data-tz={family.timezone} className="grid grid-cols-1 gap-6">
        {family.babies.length > 1 && (
          <LinkTabs items={family.babies.map((b) => ({ href: link({ baby: b.id }), label: b.name, active: b.id === baby.id }))} />
        )}
        <header className="flex items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{baby.name}</h1>
            <p className="text-muted-foreground flex flex-wrap gap-x-2 text-sm tabular-nums">
              {baby.birth_date ? (
                <>
                  {age && <span className="text-foreground font-medium whitespace-nowrap">{age}</span>}
                  <span className="whitespace-nowrap">{birthText(baby.birth_date)} 출생</span>
                </>
              ) : (
                "생일을 Claude에 알려 주면 나이를 함께 보여 줍니다"
              )}
            </p>
            <p className="text-muted-foreground text-xs">
              <Ago at={syncedAt} /> 동기화
              <span className="hidden pointer-coarse:inline"> · 당겨서 새로고침</span>
            </p>
          </div>
          {/* A mouse cannot pull. */}
          <Button asChild variant="outline" size="icon-lg" className="ml-auto size-11 shrink-0 pointer-coarse:hidden">
            <a href={link({ baby: babyQ, sync: "1" })} data-refresh aria-label="새 기록 불러오기" title="새 기록 불러오기">
              <RefreshCw />
            </a>
          </Button>
          <Button asChild variant="outline" className="h-11 shrink-0">
            <a href={`/app/export.csv${babyQ ? `?baby=${babyQ}` : ""}`} aria-label="기록 CSV 내려받기" title="기록 CSV 내려받기">
              <Download />
              CSV
            </a>
          </Button>
        </header>

        <script src={`/static/client/motion-on.js?v=${version}`} />

        <NowPanel last={last} usual={usual} today={todaySum} />

        <div data-cal-root className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
          <Card className="gap-4 pb-4" id="calendar">
            <CardHeader>
              <CardTitle>달력</CardTitle>
              <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>날짜를 누르면 그날 기록을 보여 줍니다.</span>
                <span className="inline-flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-0.5">
                    <Milk className="text-brand size-3" />
                    수유
                  </span>
                  <span className="inline-flex items-center gap-0.5">
                    <Droplets className="text-chart-2 size-3" />
                    기저귀 횟수
                  </span>
                  <span className="inline-flex items-center gap-0.5">
                    <Weight className="text-chart-3 size-3" />
                    몸무게 잰 날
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
                toDay={(date) => `${link({ baby: babyQ, date: date === todayStr ? undefined : date })}#calendar`}
                toMonth={(m) => `${link({ baby: babyQ, month: m === thisMonth ? undefined : m })}#calendar`}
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
                <div className="px-4 sm:px-6">
                  <DayFigures
                    records={dayRecords}
                    sum={monthByDate.get(selected) ?? emptyDay(selected)}
                    nutrition={nutrition}
                    isToday={selected === todayStr}
                    nowMin={nowMin}
                    averageKcal={averageKcal}
                  />
                </div>
              )}
              <CardContent className="px-2 sm:px-6">
                <DayRecords records={dayRecords} showAuthor={showAuthor} />
              </CardContent>
            </div>
          </Card>
        </div>
        <script src={`/static/client/report.js?v=${version}`} defer />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
          <WeightCard weights={weights} todayStr={todayStr} />
          <VaccineCard plan={vaccines} todayStr={todayStr} />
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
              <Button asChild variant="outline" className="h-11">
                <a href="/app/family">
                  <UserPlus />
                  가족 초대
                </a>
              </Button>
              <p className="text-muted-foreground text-xs">기록 입력·수정, 아기 추가·생일, 가족 나가기는 Claude에서 합니다.</p>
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
      </div>
    </>
  );
}
