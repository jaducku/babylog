import { Baby as BabyIcon, Check, ChevronDown, ChevronLeft, ChevronRight, CloudOff, Droplets, Heart, History, KeyRound, Milk, NotebookPen, Pill, RefreshCw, Settings, Smartphone, Syringe, Tablets, UserPlus, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { cn } from "@babylog/ui/utils";
import { diaryDay, diaryDays, type DiaryEntry } from "@babylog/core/diary-day";
import { babyAge, longDate, measureText, SEX, shortDate } from "@babylog/core/format";
import { dayNutrition, type Food, type SupplementFood } from "@babylog/core/nutrition";
import { feedingGaps, isMeasure, isMedicine, measurements, shiftDate, summarize, TYPE_NAME, usualGap, type Baby, type DaySummary, type Measurements, type MeasureType, type RecordRow } from "@babylog/core/records";
import type { VaccinePlan } from "@babylog/core/vaccine-plan";
import { DayRecords, daysInMonth, emptyDay, isMonth, MonthCalendar } from "@babylog/report/calendar";
import { DayFigures, dayLabel } from "@babylog/report/day";
import { FeedLine } from "@babylog/report/feed-line";
import { DiaryList, MonthSwitch } from "@babylog/report/diary";
import { NutritionPanel } from "@babylog/report/nutrition";
import { MiniBars, MiniDots, WeekChart } from "@babylog/report/glance";
import { BabyFigure } from "@babylog/report/baby-figure";
import { birthOf, isHigh, MEASURE_ICON, MeasureBody, Spark } from "@babylog/report/measures";
import { BackRow, isTab, NavRow, PAGES, tabLabel, tabOf, type PageId } from "@babylog/report/nav";
import { Ago, NowPanel } from "@babylog/report/now";
import { VaccineCard, VaccineTodo } from "@babylog/report/vaccines";
import { AppTabs, DiarySwitch } from "./app-tabs.js";
import { QuickDiaper, QuickFeeding } from "./quick-buttons.js";

/**
 * The report as a pure view: portal.tsx reads the query and loads the
 * records, this draws them. Nothing here touches the database.
 *
 * A tab for the summary and one for each subject (the baby, feeding and diapers, what was given,
 * vaccinations), a page for each measurement, and the family and account behind the settings button of a tab's header:
 * all at /app?view=…, which the service worker draws from the records on the device.
 */

/** Pages of the MCP App that the web has elsewhere (the family) or not at all. */
const NOT_HERE: readonly PageId[] = ["trend", "formula", "family"];

/** How many measurements of a kind its page lists, the latest ones. */
const MEASURES_LISTED = 100;

/** How far back the page of what was given goes. */
export const DOSE_DAYS = 30;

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
  /** The supplements and medicines given in the last DOSE_DAYS days, oldest first. */
  given: RecordRow[];
  /** Everything written in the baby's diary, and all the records that carry a memo, which is read with it. */
  diary: DiaryEntry[];
  noted: RecordRow[];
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
  // Pages of one group are one screen with another part of it chosen: the page script changes that part alone
  // (client/app/views.ts). The baby and each measurement share the figure; a month of the diary is a page of its own.
  const group = view === "baby" || isMeasure(view) ? "baby" : view === "diary" ? `diary:${q.month}` : view;

  return (
    <>
      {/* Pull to refresh (client/app/pull.ts): slides out from under the header. Outside data-report, which a refresh brings up to date. */}
      <div
        data-pull
        role="status"
        className="bg-card text-card-foreground pointer-events-none fixed top-14 left-1/2 z-[5] flex h-11 items-center gap-2 rounded-lg border px-4 text-[15px] font-medium whitespace-nowrap shadow-md"
      >
        <RefreshCw className="size-4" aria-hidden="true" />
        <span data-pull-label />
      </div>
      {/* What came of a record made with a button of the home (client/app/views.ts): over the tabs for a moment. */}
      <div data-said role="status" className="bg-foreground text-background pointer-events-none fixed left-1/2 z-[5] flex min-h-11 w-max max-w-[calc(100vw-2rem)] items-center rounded-lg px-4 text-[13px] font-medium break-keep shadow-md" />
      {/* What the page script reads of a page (client/app/stores.ts): the order the pages slide past in (the months of the diary lie in a row inside its place), and its group. */}
      <div
        data-report
        data-view={view}
        data-group={group}
        data-baby={babyQ}
        data-order={PAGES.indexOf(view) + (view === "diary" ? monthOrder(q.month) : 0)}
        data-today={todayStr}
        data-tz={family.timezone}
        data-synced={syncedAt}
        className="grid grid-cols-1 gap-4 md:gap-6"
      >
        <AppTabs active={tab} to={to} />
        <script src={`/static/client/motion-on.js?v=${version}`} />
        <script src={`/static/client/report.js?v=${version}`} defer />

        <div data-page className="grid grid-cols-1 gap-4 md:gap-6">
          {isTab(view) ? (
            <>
              <header data-baby-row data-part="head" className="flex items-center gap-2">
                <div className="grid min-w-0 grid-cols-1 gap-1">
                  <h1 className="flex min-w-0 items-baseline gap-2 text-base leading-tight font-semibold">
                    {family.babies.length > 1 ? (
                      <BabyPick babies={family.babies} baby={baby} todayStr={todayStr} to={(id) => link({ view: at, baby: id })} />
                    ) : (
                      <span className="truncate">{baby.name}</span>
                    )}
                    {age && <span className="shrink-0 text-[13px] font-medium whitespace-nowrap tabular-nums">{age}</span>}
                  </h1>
                  <SyncLine at={syncedAt} />
                </div>
                {view === "today" && <Heartbeat />}
                {/* A mouse cannot pull. */}
                <Button asChild variant="outline" size="icon-lg" className="ml-auto size-11 shrink-0 pointer-coarse:hidden">
                  <a href={link({ view: at, baby: babyQ, sync: "1" })} data-refresh aria-label="새 기록 불러오기" title="새 기록 불러오기">
                    <RefreshCw />
                  </a>
                </Button>
                {/* Not a tab: the family and the account are no subject of the baby. It keeps the baby chosen, for the way back. */}
                <Button asChild variant="outline" size="icon-lg" className="size-11 shrink-0 pointer-coarse:ml-auto">
                  <a href={to("more")} data-nav data-to="more" aria-label="설정: 가족과 계정" title="설정">
                    <Settings />
                  </a>
                </Button>
              </header>
            </>
          ) : (
            <BackRow label={tabLabel(tab ?? "today")} go={to(tab ?? "today")}>
              {tab ? baby.name : "설정"}
            </BackRow>
          )}
          {view === "today" ? (
            <Home {...props} to={to} />
          ) : view === "records" ? (
            <Records {...props} babyQ={babyQ} />
          ) : view === "doses" ? (
            <Doses {...props} to={to} />
          ) : view === "given" ? (
            <Given {...props} />
          ) : view === "baby" ? (
            <BabyFacts {...props} to={to} />
          ) : view === "diary" ? (
            <Diary {...props} babyQ={babyQ} />
          ) : view === "vaccines" ? (
            <VaccineCard plan={props.vaccines} todayStr={todayStr} />
          ) : isMeasure(view) ? (
            <MeasurePage {...props} type={view} to={to} />
          ) : (
            <More {...props} />
          )}
        </div>
      </div>
    </>
  );
}

/**
 * More than one baby: the name is what chooses between them. It opens the babies of the family under it, and one
 * chosen there is shown on the tab that is open, in place (client/report.ts). Without the script each is a link.
 * Its place to tap is 44px high, and the row stays as high as with one baby (site.css closes it on a tap outside).
 */
function BabyPick({ babies, baby, todayStr, to }: { babies: Baby[]; baby: Baby; todayStr: string; to: (id: string) => string }) {
  return (
    <details data-baby-pick className="group relative min-w-0">
      <summary aria-label={`${baby.name}: 다른 아기 보기`} className="-my-3 flex min-h-11 min-w-11 cursor-pointer list-none items-center gap-1 outline-none [&::-webkit-details-marker]:hidden">
        <span className="truncate group-has-[summary:focus-visible]:underline">{baby.name}</span>
        <ChevronDown aria-hidden="true" className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <ul data-baby-list className="bg-popover text-popover-foreground absolute top-full left-0 z-[4] mt-2 grid w-max max-w-[calc(100vw-2rem)] min-w-44 grid-cols-1 gap-1 rounded-lg border p-1 font-normal shadow-md">
        {babies.map((b) => {
          const here = b.id === baby.id;
          const age = b.birth_date ? babyAge(b.birth_date, todayStr) : null;
          return (
            <li key={b.id}>
              <a href={to(b.id)} data-nav aria-current={here ? "true" : undefined} className={cn("hover:bg-muted focus-visible:bg-muted flex min-h-11 items-center gap-2 rounded-lg px-3 outline-none", here && "bg-muted")}>
                <span className="min-w-0 truncate text-[15px] font-medium">{b.name}</span>
                {age && <span className="text-muted-foreground shrink-0 text-[13px] whitespace-nowrap tabular-nums">{age}</span>}
                {here && <Check aria-hidden="true" className="ml-auto size-4 shrink-0" />}
              </a>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/**
 * Under the baby's name: when the records on the device were read from the server. The page script (client/report.ts)
 * reads them again when the app comes into view, and says so here while it does; when it cannot, the line stands out
 * and says that these are the records of then. Without the script it is the plain line.
 */
function SyncLine({ at }: { at: string }) {
  return (
    <p data-sync className="text-muted-foreground truncate text-[13px] leading-tight">
      <span data-sync-if="off">
        <CloudOff aria-hidden="true" className="mr-1 inline size-3 align-baseline" />
        연결 안 됨 ·{" "}
      </span>
      <span data-sync-if="out">로그인이 끝났어요 · </span>
      <span data-sync-if="busy">새 기록 확인 중…</span>
      <span data-sync-at>
        <Ago at={at} /> 동기화
      </span>
      <span data-sync-hint className="hidden pointer-coarse:inline">
        {" "}
        · 당겨서 새로고침
      </span>
    </p>
  );
}

/** A day's nutrition by its records, and the baby's last weighing. */
function nutritionOf(date: string, records: RecordRow[], { foods, supplements, measured, q }: ReportProps) {
  return dayNutrition(date, { records, foods, supplements, weights: measured, birthDate: q.baby.birth_date });
}

/** Feedings and diapers: what their tab is about. The rest of a day is on the other tabs. */
const isFed = (r: RecordRow) => r.type === "feeding" || r.type === "diaper";

/** A day of feedings and diapers: its figures, and its records in order of time. */
function DayCard({
  from,
  date,
  sum,
  title,
  busy,
  className,
  babyQ,
  toDay,
  ...props
}: ReportProps & { /** Records that hold the day. */ from: RecordRow[]; date: string; sum: DaySummary; title: string; busy?: ReactNode; className?: string; babyQ: string | undefined; /** The address of another day. */ toDay: (date: string) => string }) {
  const { q, todayStr, records: week } = props;
  // What was written about the day, and the memos of all its records: read in the diary, not in this list.
  const written = diaryDay(date, props.diary, props.noted).length;
  const isToday = date === todayStr;
  const all = from.filter((r) => r.local_date === date);
  const own = all.filter(isFed);
  // Beside an unfinished today: what the full days before it came to.
  // Supplements count toward the day's nutrition, also on a day with no feeding.
  const nutrition = nutritionOf(date, all, props);
  const past = isToday ? Array.from({ length: q.days - 1 }, (_, i) => shiftDate(q.from, i)).flatMap((d) => nutritionOf(d, week, props)?.kcal ?? []) : [];
  const averageKcal = past.length ? Math.round(past.reduce((x, y) => x + y, 0) / past.length) : null;
  return (
    <Card data-cal-day id="day" className={cn("relative scroll-mt-20 gap-4 overflow-hidden", written > 0 ? "pb-0" : "pb-2", className)}>
      {busy}
      {/* The day before and the day after are one tap away, without going back up to the calendar. */}
      <CardHeader className="grid-cols-[1fr_auto] items-center">
        <CardTitle>{title}</CardTitle>
        <div data-day-step className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon-lg">
            <a href={toDay(shiftDate(date, -1))} data-cal-link="day" data-cal-date={shiftDate(date, -1)} aria-label="전날" title="전날">
              <ChevronLeft className="size-5" />
            </a>
          </Button>
          {isToday ? (
            <Button variant="ghost" size="icon-lg" disabled aria-label="다음 날">
              <ChevronRight className="size-5" />
            </Button>
          ) : (
            <Button asChild variant="ghost" size="icon-lg">
              <a href={toDay(shiftDate(date, 1))} data-cal-link="day" data-cal-date={shiftDate(date, 1)} aria-label="다음 날" title="다음 날">
                <ChevronRight className="size-5" />
              </a>
            </Button>
          )}
        </div>
      </CardHeader>
      <div data-cal-body className="grid grid-cols-1 gap-3">
        <div className="px-4">
          <DayFigures records={own} sum={sum} nutrition={nutrition} isToday={isToday} nowMin={props.nowMin} gaps={feedingGaps(from)} averageKcal={averageKcal} />
        </div>
        {written > 0 && (
          <div className="border-t">
            <NavRow page="diary" go={`${link({ view: "diary", baby: babyQ, date: date === todayStr ? undefined : date })}#${dayId(date)}`} icon={<NotebookPen />} title="이 날의 일기·메모" summary={`${written}건`} />
          </div>
        )}
      </div>
    </Card>
  );
}

/** Two beats on a line: each a small rise, a spike up and down, and a slower rise. The last one ends the line. */
const PULSE = "M0 14H28q3-5 6 0h4l2 3 4-15 4 19 2-7h6q4-7 8 0H108q3-5 6 0h4l2 3 4-15 4 19 2-7h6q4-7 8 0h12";

/**
 * A heartbeat beside the baby's name, in the room left before the buttons: a line a light runs along and a heart
 * that beats as the light arrives (client/report.ts). It is an ornament and measures nothing: red for every baby.
 * Where the room is short the line is cut from its left, and under 64px the heart beats alone.
 */
function Heartbeat() {
  return (
    <span data-heartbeat aria-hidden="true" className="@container text-chart-1 flex h-11 min-w-4 flex-1 items-center justify-end">
      <span className="flex w-full max-w-48 items-center justify-end gap-1">
        <svg viewBox="0 0 160 24" preserveAspectRatio="xMaxYMid slice" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className="hidden h-6 min-w-0 flex-1 @[4rem]:block">
          <path data-trace d={PULSE} strokeWidth="1.5" />
          <path data-sweep d={PULSE} strokeWidth="2" pathLength="100" strokeDasharray="14 100" strokeDashoffset="14" />
        </svg>
        <Heart data-beat className="size-4 shrink-0 fill-current" />
      </span>
    </span>
  );
}

/**
 * A subject of the summary: what there is to know of it today, how its week went, and the way to its tab.
 * The four are the same size and the same three lines, whatever they hold: one for each tab beside the home.
 * On a wide screen with height to spare (`roomy:`, site.css) the icon and the small picture grow into the tile.
 */
function Tile({ page, to, icon, tone, title, figure, viz, children }: { page: PageId; to: (page: PageId) => string; icon: ReactNode; tone: string; title: string; figure: ReactNode; viz?: ReactNode; children: ReactNode }) {
  return (
    <a href={to(page)} data-nav data-to={page} data-rise className="bg-card hover:bg-muted focus-visible:bg-muted roomy:gap-1 roomy:py-2 snug:gap-1 snug:py-2 grid min-w-0 content-center gap-2 p-4 outline-none">
      <span className="flex min-w-0 items-center gap-2">
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full [&_svg]:size-4", tone)}>{icon}</span>
        <span data-title className="min-w-0 truncate text-[15px] font-medium">{title}</span>
      </span>
      <span className="flex h-6 min-w-0 items-center justify-between gap-2">
        {/* The figure is never cut: on a narrow phone the small picture gives way. */}
        <span data-figure className="shrink-0 font-semibold whitespace-nowrap tabular-nums">{figure}</span>
        {viz && <span className="flex min-w-0 flex-1 justify-end [&>svg]:max-w-full">{viz}</span>}
      </span>
      <span className="text-muted-foreground truncate text-[13px] tabular-nums">{children}</span>
    </a>
  );
}

/**
 * The summary: now, and a tile for each subject. The records themselves are on the tabs. Where the screen is
 * wide and high enough (`roomy:`), today's feedings stand beside them down the line of the day.
 */
function Home(props: ReportProps & { to: (page: PageId) => string }) {
  const { q, records, measured, given, todayStr, vaccines, to } = props;
  const week = Array.from({ length: q.days }, (_, i) => shiftDate(q.from, i));
  const byDate = new Map(summarize(records.filter(isFed)).map((d) => [d.date, d]));
  const sum = byDate.get(todayStr) ?? emptyDay(todayStr);
  const fedToday = records.filter((r) => r.type === "feeding" && r.local_date === todayStr);
  const usual = { feeding: usualGap(records, "feeding"), diaper: usualGap(records, "diaper") };
  const latest = measurements(measured);
  const [weight, temp] = [latest.weight.at(-1), latest.temperature.at(-1)];
  const day = (d: string) => (d === todayStr ? "오늘" : d === shiftDate(todayStr, -1) ? "어제" : shortDate(d, todayStr));
  const today = given.filter((r) => r.local_date === todayStr);
  const names = [...new Set(today.map((r) => r.supplement_name ?? "영양제"))];
  const { counts } = vaccines;
  const next = vaccines.items.find((i) => i.status === "soon" || (i.status === "later" && i.from));
  // The diary: what there is to read of today, and the last thing written or noted on any day.
  const written = diaryDay(todayStr, props.diary, props.noted);
  const lastWritten = diaryDays(props.diary, props.noted)[0]?.items.at(-1);
  const none = <span className="text-muted-foreground font-normal">없음</span>;
  return (
    <div data-home className="roomy:grid-rows-[auto_1fr] roomy:gap-4 grid grid-cols-1 gap-4 md:gap-6 side:grid-cols-2">
      <NowPanel last={{ feeding: props.last.feeding, diaper: props.last.diaper }} usual={usual} today={sum} actions={{ feeding: <QuickFeeding baby={q.baby.id} last={props.last.feeding} />, diaper: <QuickDiaper baby={q.baby.id} /> }} />
      <Card data-today-line className="roomy:flex roomy:col-start-2 roomy:row-span-2 roomy:row-start-1 hidden gap-0">
        <CardHeader>
          <CardTitle>오늘 수유</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col">
          <FeedLine fill records={fedToday} gaps={feedingGaps(records)} isToday nowMin={props.nowMin} />
        </CardContent>
      </Card>
      {/* Two by two. The lines between the four are the grid's own ground showing through. */}
      <Card data-summary className="gap-0 overflow-hidden p-0">
        <div className="bg-border grid h-full grid-cols-2 gap-px">
          <Tile
            page="baby"
            to={to}
            icon={<BabyIcon />}
            tone="bg-chart-3/10 text-chart-3"
            title="아기"
            figure={weight ? measureText("weight", weight.value) : none}
            viz={<Spark type="weight" points={latest.weight} />}
          >
            {temp ? (
              <>
                {/* A high reading is marked, and says when it was taken as any other: it may be days old. */}
                <span className={cn(isHigh("temperature", temp.value) && "text-destructive font-semibold")}>체온 {measureText("temperature", temp.value)}</span>
                {` · ${temp.local_date === todayStr ? temp.local_time : day(temp.local_date)}`}
              </>
            ) : weight ? (
              `몸무게 · ${day(weight.local_date)}`
            ) : (
              "잰 기록이 없어요"
            )}
          </Tile>
          <Tile
            page="records"
            to={to}
            icon={<Milk />}
            tone="bg-chart-1/10 text-chart-1"
            title="수유·기저귀"
            figure={`수유 ${sum.feedings}회`}
            viz={<MiniBars tone="feeding" values={week.map((d) => byDate.get(d)?.feedings ?? 0)} />}
          >
            기저귀 {sum.diapers}회
          </Tile>
          <Tile
            page="doses"
            to={to}
            icon={<Pill />}
            tone={cn("bg-muted", counts.overdue > 0 ? "text-destructive" : "text-foreground/70")}
            title="투약·접종"
            figure={today.length ? `투약 ${today.length}건` : none}
            viz={<MiniDots values={week.map((d) => given.filter((r) => r.local_date === d).length)} />}
          >
            {/* A vaccination to see to comes before what was given today: it is the one that asks for something. */}
            {counts.overdue + counts.due > 0 ? (
              <>
                접종 {counts.overdue > 0 && <span className="text-destructive font-semibold">지남 {counts.overdue}</span>}
                {counts.overdue > 0 && counts.due > 0 && " · "}
                {counts.due > 0 && `지금 ${counts.due}`}
              </>
            ) : names.length > 0 ? (
              names.length > 1 ? `${names[0]} 외 ${names.length - 1}` : names[0]
            ) : next ? (
              `다음 접종 ${next.name} ${next.dose}차`
            ) : (
              "오늘 기록 없음"
            )}
          </Tile>
          <Tile
            page="diary"
            to={to}
            icon={<NotebookPen />}
            tone="bg-muted text-foreground/70"
            title="일기"
            figure={written.length ? `오늘 ${written.length}건` : none}
            viz={<MiniDots values={week.map((d) => diaryDay(d, props.diary, props.noted).length)} />}
          >
            {lastWritten ? (lastWritten.entry ? lastWritten.entry.body : lastWritten.record.memo) : "아직 쓴 일기가 없어요"}
          </Tile>
        </div>
      </Card>
    </div>
  );
}

/** The calendar and the chosen day. The page script swaps this block alone when a day or month is tapped. */
function Records({ babyQ, ...props }: ReportProps & { babyQ: string | undefined }) {
  const { q, todayStr, monthRecords, records } = props;
  const weekSums = new Map(summarize(records.filter(isFed)).map((d) => [d.date, d]));
  const week = Array.from({ length: q.days }, (_, i) => shiftDate(q.from, i));
  const { month, selected } = q;
  const byDate = new Map(summarize(monthRecords.filter((r) => isFed(r) && r.local_date.startsWith(month))).map((d) => [d.date, d]));
  const thisMonth = todayStr.slice(0, 7);
  // Without the page script a chosen day opens at its records (under the calendar on a phone), another month at the calendar.
  const at = (o: Record<string, string | undefined>, anchor: "day" | "calendar") => `${link({ view: "records", baby: babyQ, ...o })}#${anchor}`;
  const dot = "size-1.5 rounded-full";
  const legend = [
    { icon: <span className={cn(dot, "bg-chart-1")} />, text: "수유" },
    { icon: <span className={cn(dot, "bg-chart-2")} />, text: "기저귀" },
  ];
  return (
    <div data-cal-root className="grid grid-cols-1 gap-4 md:gap-6 side:grid-cols-2 side:grid-rows-[auto_1fr] side:items-start">
      {/*
        In one column the calendar leads, the day it chose is under it, and the week comes last. Side by side the
        week stands under the calendar. Where the screen is also high enough (`roomy:`, site.css) the two halves
        part: the calendar and the week fill the height of the screen between them, sized to it, and do not scroll;
        the day scrolls beside them on its own. Their two titles are left out there (the room is the calendar's:
        the week's two charts carry the colours of its dots).
      */}
      <div data-cal-pane="calendar" className="contents">
        <Card className="roomy:py-2 order-1 gap-2 pb-2 side:col-start-1 side:row-start-1" id="calendar">
          <CardHeader className="roomy:sr-only grid-cols-[1fr_auto] items-center">
            <CardTitle>달력</CardTitle>
            <CardDescription aria-hidden="true" className="flex items-center gap-3">
              {legend.map((l) => (
                <span key={l.text} className="inline-flex items-center gap-1">
                  {l.icon}
                  {l.text}
                </span>
              ))}
            </CardDescription>
          </CardHeader>
          <CardContent className="px-2 md:px-4">
            <MonthCalendar
              month={month}
              todayStr={todayStr}
              selected={selected}
              byDate={byDate}
              toDay={(date) => at({ date: date === todayStr ? undefined : date }, "day")}
              toMonth={(m) => at({ month: m === thisMonth ? undefined : m }, "calendar")}
            />
          </CardContent>
        </Card>
        <Card data-week-card className="roomy:gap-0 roomy:py-2 order-3 gap-4 side:col-start-1 side:row-start-2">
          <CardHeader className="roomy:sr-only">
            <CardTitle>최근 7일</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <WeekChart icon={<Milk className="text-chart-1" />} title="수유" unit="회" tone="feeding" todayStr={todayStr} days={week.map((d) => ({ date: d, value: weekSums.get(d)?.feedings ?? 0 }))} />
            <WeekChart icon={<Droplets className="text-chart-2" />} title="기저귀" unit="회" tone="diaper" todayStr={todayStr} days={week.map((d) => ({ date: d, value: weekSums.get(d)?.diapers ?? 0 }))} />
          </CardContent>
        </Card>
      </div>
      <div data-cal-pane="day" className="contents">
        <DayCard
          {...props}
          babyQ={babyQ}
          from={monthRecords}
          date={selected}
          toDay={(date) => at({ date: date === todayStr ? undefined : date }, "day")}
          sum={byDate.get(selected) ?? emptyDay(selected)}
          title={dayLabel(selected, todayStr)}
          className="order-2 side:col-start-2 side:row-span-2 side:row-start-1"
          busy={<div data-cal-progress aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5" />}
        />
      </div>
    </div>
  );
}

/**
 * What the baby was given: today's supplements and medicines, and the vaccinations to see to. The days before
 * and the whole schedule are a page away. Facts only: nothing here says what to give.
 */
function Doses({ q, given, todayStr, members, vaccines, to }: ReportProps & { to: (page: PageId) => string }) {
  const today = given.filter((r) => r.local_date === todayStr);
  const inWeek = given.filter((r) => r.local_date >= q.from).length;
  return (
    <div className="grid grid-cols-1 gap-4 md:gap-6 side:grid-cols-2 side:items-start">
      <Card data-doses-today className="gap-2 overflow-hidden pb-0">
        <CardHeader className="grid-cols-[1fr_auto] items-baseline">
          <CardTitle className="flex items-center gap-2">
            <Pill className="size-4" /> 오늘 먹인 것
          </CardTitle>
          <CardDescription className="tabular-nums">{today.length}건</CardDescription>
        </CardHeader>
        <CardContent className="px-2 md:px-4">
          <DayRecords records={today} showAuthor={members.length > 1} empty="오늘 먹인 기록이 없어요." />
        </CardContent>
        <div className="border-t">
          <NavRow page="given" go={to("given")} icon={<History />} title="지난 투약 기록" summary={inWeek ? `최근 7일 ${inWeek}건` : "최근 7일 없음"} />
        </div>
      </Card>
      <Card data-doses-vaccines className="gap-4 overflow-hidden pb-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Syringe className="size-4" /> 챙길 접종
          </CardTitle>
          {!vaccines.birth_date && <CardDescription>생일을 등록하면 국가예방접종 시기를 계산해 보여 줍니다. Claude에서 생일을 알려 주세요.</CardDescription>}
        </CardHeader>
        {vaccines.birth_date && (
          <CardContent className="grid grid-cols-1 gap-4">
            <VaccineTodo plan={vaccines} todayStr={todayStr} />
          </CardContent>
        )}
        <div className="border-t">
          <NavRow page="vaccines" go={to("vaccines")} icon={<Syringe />} title="전체 일정과 맞은 접종" summary={vaccines.birth_date ? `완료 ${vaccines.counts.done}/${vaccines.items.length}` : undefined} />
        </div>
      </Card>
    </div>
  );
}

/** The supplements and medicines given before today: the days of the last week by name, then day by day. */
function Given({ q, given, todayStr, members }: ReportProps) {
  const week = Array.from({ length: q.days }, (_, i) => shiftDate(q.from, i));
  const name = (r: RecordRow) => r.supplement_name ?? "영양제";
  const inWeek = given.filter((r) => r.local_date >= q.from);
  // Supplements first, then medicines, each by name.
  const names = [...new Map(inWeek.map((r) => [name(r), isMedicine(r)])).entries()].sort((a, b) => Number(a[1]) - Number(b[1]) || a[0].localeCompare(b[0], "ko"));
  const times = (n: string, date: string) => inWeek.filter((r) => name(r) === n && r.local_date === date).length;
  // The days before today, the latest first; the records of a day earliest first.
  const before = [...new Set(given.filter((r) => r.local_date < todayStr).map((r) => r.local_date))].sort().reverse();
  const shared = members.length > 1;
  return (
    <div className="grid grid-cols-1 gap-4 md:gap-6 side:grid-cols-2 side:items-start">
      <Card data-doses-week className="gap-4">
        <CardHeader>
          <CardTitle>최근 7일</CardTitle>
          <CardDescription>영양제와 약을 먹인 날입니다. Claude에서 “비타민D 먹였어”처럼 남깁니다.</CardDescription>
        </CardHeader>
        <CardContent>
          {names.length === 0 ? (
            <p className="text-muted-foreground text-[15px]">최근 7일 동안 먹인 기록이 없어요.</p>
          ) : (
            <table data-glance className="w-full table-fixed border-separate border-spacing-0 text-center tabular-nums">
              <thead>
                <tr className="text-muted-foreground text-[13px]">
                  <th className="w-2/5">
                    <span className="sr-only">이름</span>
                  </th>
                  {week.map((d) => (
                    <th key={d} scope="col" className={cn("pb-2 font-medium", d === todayStr && "text-foreground font-semibold")}>
                      {"일월화수목금토"[new Date(`${d}T12:00:00Z`).getUTCDay()]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {names.map(([n, medicine]) => (
                  <tr key={n} data-given={n}>
                    <th scope="row" className="border-t py-3 pr-2 text-left text-[15px] font-medium">
                      <span className="flex min-w-0 items-center gap-2">
                        {medicine ? <Tablets aria-hidden="true" className="text-muted-foreground size-4 shrink-0" /> : <Pill aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />}
                        <span className="truncate">{n}</span>
                      </span>
                    </th>
                    {week.map((d) => {
                      const count = times(n, d);
                      return (
                        <td key={d} className="border-t py-3">
                          <span className="sr-only">{count ? `${count}회` : "없음"}</span>
                          <span
                            data-pop
                            aria-hidden="true"
                            className={cn(
                              "mx-auto flex items-center justify-center rounded-full text-[13px] leading-none font-semibold",
                              count ? (d === todayStr ? "bg-foreground/80 text-background size-6" : "bg-foreground/15 size-6") : "bg-border size-1",
                            )}
                          >
                            {count > 1 && count}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
      <Card data-doses-before className="gap-2 pb-2">
        <CardHeader>
          <CardTitle>지난 기록</CardTitle>
          <CardDescription>최근 {DOSE_DAYS}일</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-2 px-2 md:px-4">
          {before.length === 0 && <p className="text-muted-foreground px-2 py-8 text-center text-[13px]">지난 {DOSE_DAYS}일 동안 먹인 기록이 없어요.</p>}
          {before.map((d) => (
            <section key={d} className="grid grid-cols-1">
              <h3 className="text-muted-foreground px-2 pt-2 text-[13px] font-medium">{dayLabel(d, todayStr)}</h3>
              <DayRecords records={given.filter((r) => r.local_date === d)} showAuthor={shared} />
            </section>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The baby: drawn at its age, with the latest of each measurement around it (each opens its page),
 * and the basic facts. Where the cards stand side by side, how the weight has gone is beside the figure.
 */
function BabyFacts(props: ReportProps & { to: (page: PageId) => string }) {
  const { q, todayStr, measured, to } = props;
  const measures = measurements(measured);
  return (
    <BabyScreen baby={q.baby} todayStr={todayStr} measures={measures} to={to}>
      <BasicFacts baby={q.baby} />
      {measures.weight.length > 0 && (
        <div className="side:block hidden">
          <MeasureCard {...props} type="weight" listed={3} />
        </div>
      )}
    </BabyScreen>
  );
}

/**
 * The baby's screen: the figure, and beside it (under it in one column) what is read of the baby: the basic facts,
 * or the measurement chosen on the figure. Both pages are this one frame, so that choosing a measurement changes
 * what is read and leaves the figure where it is (client/app/patch.ts keeps what is the same on both).
 * `active`: the measurement being read. Its place is what the page script brings into view in one column.
 */
function BabyScreen({ baby, todayStr, measures, to, active, children }: { baby: Baby; todayStr: string; measures: Measurements; to: (page: PageId) => string; active?: MeasureType; children: ReactNode }) {
  return (
    <div data-part="baby" data-baby-root className="grid grid-cols-1 gap-4 md:gap-6 side:grid-cols-2 side:items-start">
      <BabyFigure baby={baby} todayStr={todayStr} measures={measures} to={to} active={active} className={FIGURE} />
      <div data-part="read" data-baby-read data-focus={active ? "" : undefined} className="grid scroll-mt-20 grid-cols-1 gap-4 md:gap-6">
        {children}
      </div>
    </div>
  );
}

/** The figure's box: as wide as a phone's page, and no wider. Beside what is read, on a tablet or a PC, it fits the height of the screen and stays (site.css: data-baby-root). */
const FIGURE = "aspect-[358/426] w-full max-w-90";

/** What does not change about the baby. The name and the age are above, by the figure. */
function BasicFacts({ baby }: { baby: Baby }) {
  const rows: [string, ReactNode][] = [
    ["생일", baby.birth_date && longDate(baby.birth_date)],
    ["성별", baby.sex && SEX[baby.sex]],
    ["출생 몸무게", baby.birth_weight_g != null && measureText("weight", baby.birth_weight_g)],
    ["출생 키", baby.birth_height_mm != null && measureText("height", baby.birth_height_mm)],
  ];
  return (
    <Card data-baby-facts className="gap-2">
      <CardHeader>
        <CardTitle>기본정보</CardTitle>
        <CardDescription>고칠 때는 Claude에서 “출생 몸무게 3.2kg으로 넣어줘”처럼 말하세요.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl data-profile className="grid grid-cols-2 gap-3">
          {rows.map(([label, value]) => (
            <div key={label} className="grid content-start gap-1">
              <dt className="text-muted-foreground text-[13px]">{label}</dt>
              <dd className="text-[15px] font-semibold break-keep tabular-nums">{value || <span className="text-muted-foreground font-normal">없음</span>}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

/** The id of a day in the diary's month, for a link that leads to it. */
const dayId = (date: string) => `day-${date}`;
/** Where a month lies among the pages: after the months before it, and still inside the diary's place. */
const monthOrder = (month: string) => (Number(month.slice(0, 4)) * 12 + Number(month.slice(5))) / 1_000_000;

/**
 * The diary, a month at a time: the days with something to read, the latest first, each with what was written
 * about it and the memos of its records in order of time. It is written in Claude; here it is read.
 */
function Diary({ q, todayStr, diary, noted, members, babyQ }: ReportProps & { babyQ: string | undefined }) {
  const { month } = q;
  const all = diaryDays(diary, noted);
  const days = all.filter((d) => d.date.startsWith(month));
  const thisMonth = todayStr.slice(0, 7);
  return (
    <div data-diary-page className="grid grid-cols-1 gap-4 md:gap-6">
      <DiarySwitch active="diary" diary={link({ view: "diary", baby: babyQ })} />
      <Card className="gap-4 pb-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <NotebookPen className="size-4" /> 일기
          </CardTitle>
          <CardDescription className="leading-relaxed break-keep">Claude에서 “오늘 일기 써줘”, “방금 목욕했어”처럼 남깁니다. 기록에 적은 메모도 여기에 모입니다.</CardDescription>
        </CardHeader>
        <CardContent className="px-2 md:px-4">
          <MonthSwitch month={month} todayStr={todayStr} first={all.at(-1)?.date.slice(0, 7) ?? null} to={(m) => link({ view: "diary", baby: babyQ, month: m === thisMonth ? undefined : m })} />
        </CardContent>
      </Card>
      {days.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center text-[13px]">이 달에 쓴 일기와 메모가 없어요.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:gap-6 side:grid-cols-2 side:items-start xl:grid-cols-3">
          {days.map((d) => (
            <Card key={d.date} id={dayId(d.date)} data-diary-day={d.date} className="scroll-mt-20 gap-2 pb-2">
              <CardHeader className="grid-cols-[1fr_auto] items-baseline">
                <CardTitle>{dayLabel(d.date, todayStr)}</CardTitle>
                <CardDescription className="tabular-nums">{d.items.length}건</CardDescription>
              </CardHeader>
              <CardContent className="px-2 md:px-4">
                <DiaryList items={d.items} showAuthor={members.length > 1} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

const SAY = { weight: "몸무게 6.2kg", temperature: "체온 36.8도", height: "키 62.5cm", head: "머리둘레 41cm" } as const;

/** A measurement's page: the baby's screen with that measurement read beside the figure, its tool and its card on the figure standing out. */
function MeasurePage(props: ReportProps & { type: keyof typeof SAY; to: (page: PageId) => string }) {
  const { q, todayStr, measured, to, type } = props;
  return (
    <BabyScreen baby={q.baby} todayStr={todayStr} measures={measurements(measured)} to={to} active={type}>
      <MeasureCard {...props} />
    </BabyScreen>
  );
}

function MeasureCard({ type, measured, todayStr, q, records, listed = MEASURES_LISTED }: ReportProps & { type: keyof typeof SAY; listed?: number }) {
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
        {points.length > 0 ? <MeasureBody type={type} points={points} todayStr={todayStr} birth={birthOf(type, q.baby)} doses={records.filter(isMedicine)} listed={listed} /> : <p className="text-muted-foreground text-[15px]">아직 기록이 없어요.</p>}
      </CardContent>
    </Card>
  );
}

/** Behind the settings button: the family, the account (and the way out of it), the app on the home screen, light or dark, and the site's own pages. */
function More({ family, members, email }: ReportProps) {
  return (
    <>
        <div className="grid grid-cols-1 gap-4 md:gap-6 side:grid-cols-2">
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
