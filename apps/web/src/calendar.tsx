import { ChevronLeft, ChevronRight, Droplets, Milk, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@babylog/ui/components/table";
import { cn } from "@babylog/ui/utils";
import { COLOR, DIAPER, FEED, SIDE, TEXTURE, recordDetail, won } from "@babylog/core/format";
import type { DaySummary, RecordRow } from "@babylog/core/repo";
import { StackList } from "@babylog/web-kit/layout";

// ---------------------------------------------------------------- dates ("YYYY-MM-DD", "YYYY-MM")

const WEEKDAYS = "일월화수목금토";

export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1 + n, 1));
  return t.toISOString().slice(0, 7);
}

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

export const emptyDay = (date: string): DaySummary => ({
  date, feedings: 0, formula_ml: 0, formula_cost: 0, pumped_ml: 0, breast_min: 0, diapers: 0, wet: 0, dirty: 0,
});

// ---------------------------------------------------------------- month calendar

export interface CalendarProps {
  /** "YYYY-MM" shown. */
  month: string;
  todayStr: string;
  selected: string;
  byDate: Map<string, DaySummary>;
  /** Link of a day / of another month. */
  dayHref: (date: string) => string;
  monthHref: (month: string) => string;
}

/**
 * A month grid (Sunday first). Each past day links to its records and shows the
 * day's feeding and diaper counts; future days are inert. Server-rendered, no script.
 */
export function MonthCalendar({ month, todayStr, selected, byDate, dayHref, monthHref }: CalendarProps) {
  const [y, m] = month.split("-").map(Number);
  const first = `${month}-01`;
  const lead = weekday(first);
  const n = daysInMonth(month);
  const cells: (string | null)[] = [...Array<null>(lead).fill(null)];
  for (let d = 1; d <= n; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  const thisMonth = todayStr.slice(0, 7);
  const canNext = month < thisMonth;

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex items-center justify-between gap-2">
        <Button asChild variant="ghost" size="icon-lg">
          <a href={monthHref(shiftMonth(month, -1))} data-cal-link="prev" aria-label="이전 달" title="이전 달">
            <ChevronLeft className="size-5" />
          </a>
        </Button>
        <div className="flex items-center gap-2">
          <h3 data-cal-title className="text-lg font-semibold tabular-nums">
            {y}년 {m}월
          </h3>
          {month !== thisMonth && (
            <Button asChild variant="outline" size="sm">
              <a href={monthHref(thisMonth)} data-cal-link={month < thisMonth ? "next" : "prev"}>
                이번 달
              </a>
            </Button>
          )}
        </div>
        {canNext ? (
          <Button asChild variant="ghost" size="icon-lg">
            <a href={monthHref(shiftMonth(month, 1))} data-cal-link="next" aria-label="다음 달" title="다음 달">
              <ChevronRight className="size-5" />
            </a>
          </Button>
        ) : (
          <Button variant="ghost" size="icon-lg" disabled aria-label="다음 달">
            <ChevronRight className="size-5" />
          </Button>
        )}
      </div>

      <table data-cal-grid className="w-full table-fixed border-separate border-spacing-0.5 sm:border-spacing-1">
        <thead>
          <tr>
            {[...WEEKDAYS].map((w, i) => (
              <th
                key={w}
                scope="col"
                className={cn("text-muted-foreground pb-1 text-xs font-medium", i === 0 && "text-destructive/80")}
              >
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: cells.length / 7 }, (_, row) => (
            <tr key={row}>
              {cells.slice(row * 7, row * 7 + 7).map((date, col) => (
                <td key={col} className="p-0 align-top">
                  {date && <DayCell date={date} todayStr={todayStr} selected={selected} sum={byDate.get(date)} href={dayHref(date)} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DayCell({ date, todayStr, selected, sum, href }: { date: string; todayStr: string; selected: string; sum?: DaySummary; href: string }) {
  const day = Number(date.slice(8));
  const future = date > todayStr;
  const isToday = date === todayStr;
  const isSel = date === selected;
  const sunday = weekday(date) === 0;
  const counts = sum && sum.feedings + sum.diapers > 0;
  const label = `${Number(date.slice(5, 7))}월 ${day}일${isToday ? " 오늘" : ""}${
    counts ? `, 수유 ${sum.feedings}회, 기저귀 ${sum.diapers}회` : future ? "" : ", 기록 없음"
  }`;

  const body = (
    <>
      <span
        className={cn(
          "flex size-7 items-center justify-center rounded-full text-sm tabular-nums transition-colors duration-200",
          sunday && "text-destructive/80",
          isToday && "text-primary ring-primary font-semibold ring-1 ring-inset",
          // Selection follows aria-current so the page script can move it the moment a day is tapped.
          "group-aria-[current=date]:bg-primary group-aria-[current=date]:text-primary-foreground group-aria-[current=date]:font-semibold group-aria-[current=date]:ring-0",
        )}
      >
        {day}
      </span>
      {counts && (
        <span className="grid gap-0.5 text-[11px] leading-none tabular-nums sm:gap-1 sm:text-xs">
          {sum.feedings > 0 && (
            <span className="inline-flex items-center justify-center gap-0.5">
              <Milk aria-hidden="true" className="text-brand size-3 shrink-0 sm:size-3.5" />
              {sum.feedings}
            </span>
          )}
          {sum.diapers > 0 && (
            <span className="inline-flex items-center justify-center gap-0.5">
              <Droplets aria-hidden="true" className="text-chart-2 size-3 shrink-0 sm:size-3.5" />
              {sum.diapers}
            </span>
          )}
        </span>
      )}
    </>
  );
  const cls = "flex min-h-16 flex-col items-center gap-1 rounded-lg pt-1.5 pb-1 sm:min-h-20";
  if (future) {
    return (
      <span className={cn(cls, "text-muted-foreground/50")} aria-label={label}>
        {body}
      </span>
    );
  }
  return (
    <a
      href={href}
      aria-label={label}
      aria-current={isSel ? "date" : undefined}
      data-cal-link="day"
      className={cn(
        cls,
        "group hover:bg-muted/60 active:bg-muted aria-[current=date]:bg-muted transition-[background-color,scale] duration-150 active:scale-95",
        !counts && "text-muted-foreground aria-[current=date]:text-foreground",
      )}
    >
      {body}
    </a>
  );
}

// ---------------------------------------------------------------- the chosen day

/** Two boxes side by side: the day's feedings and diapers with their breakdown. */
export function DayTotals({ sum }: { sum: DaySummary }) {
  const feed: string[] = [];
  if (sum.formula_ml) feed.push(`분유 ${sum.formula_ml}ml`);
  if (sum.pumped_ml) feed.push(`유축 ${sum.pumped_ml}ml`);
  if (sum.breast_min) feed.push(`직수 ${sum.breast_min}분`);
  return (
    <div className="grid grid-cols-2 gap-2">
      <Box icon={<Milk className="text-brand size-4" />} label="수유" value={`${sum.feedings}회`} facts={feed} extra={sum.formula_cost ? `분유 비용 ${won(sum.formula_cost)}` : undefined} />
      <Box icon={<Droplets className="text-chart-2 size-4" />} label="기저귀" value={`${sum.diapers}회`} facts={[`소변 ${sum.wet} · 대변 ${sum.dirty}`]} />
    </div>
  );
}

function Box({ icon, label, value, facts, extra }: { icon: ReactNode; label: string; value: string; facts: string[]; extra?: string }) {
  return (
    <div className="bg-muted/50 grid content-start gap-1 rounded-lg border p-3">
      <div className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
        {icon}
        {label}
      </div>
      <div className="text-xl font-semibold tracking-tight tabular-nums">{value}</div>
      {facts.length > 0 && (
        <div className="text-muted-foreground grid text-xs leading-relaxed tabular-nums">
          {facts.map((f) => (
            <span key={f}>{f}</span>
          ))}
        </div>
      )}
      {extra && <div className="text-muted-foreground text-xs tabular-nums">{extra}</div>}
    </div>
  );
}

/** What a record is, split for a phone row: a short label, the one figure that matters, and the rest. */
export function recordParts(r: RecordRow): { label: string; figure?: string; facts: string[] } {
  if (r.type === "feeding") {
    const facts: string[] = [];
    if (r.formula_name) facts.push(r.formula_name);
    if (r.side) facts.push(SIDE[r.side]!);
    let figure: string | undefined;
    if (r.amount_ml != null) figure = `${r.amount_ml}ml`;
    if (r.duration_min != null) {
      if (figure) facts.push(`${r.duration_min}분`);
      else figure = `${r.duration_min}분`;
    }
    if (r.formula_cost_won != null) facts.push(won(r.formula_cost_won));
    return { label: FEED[r.feed_kind ?? ""] ?? "수유", figure, facts };
  }
  const facts: string[] = [];
  if (r.stool_color) facts.push(COLOR[r.stool_color] ?? r.stool_color);
  if (r.stool_texture) facts.push(TEXTURE[r.stool_texture] ?? r.stool_texture);
  return { label: `기저귀 · ${DIAPER[r.diaper_kind ?? ""] ?? ""}`.replace(/ · $/, ""), facts };
}

function TypeIcon({ r, className }: { r: RecordRow; className?: string }) {
  return r.type === "feeding" ? (
    <span className={cn("bg-brand/10 text-brand flex size-8 shrink-0 items-center justify-center rounded-full", className)}>
      <Milk className="size-4" />
    </span>
  ) : (
    <span className={cn("bg-chart-2/10 text-chart-2 flex size-8 shrink-0 items-center justify-center rounded-full", className)}>
      <Droplets className="size-4" />
    </span>
  );
}

/** The day's records: a phone list (time · icon · label + figure, then details, memo, author) and a table from `sm`. */
export function DayRecords({ records, showAuthor }: { records: RecordRow[]; showAuthor: boolean }) {
  if (records.length === 0) return <p className="text-muted-foreground px-2 py-8 text-center text-sm">이 날의 기록이 없습니다.</p>;
  return (
    <>
      <StackList
        items={records.map((r) => {
          const p = recordParts(r);
          const author = showAuthor && r.created_by_name;
          return {
            key: r.id,
            leading: (
              <>
                <span className="w-11 shrink-0 self-start pt-1.5 text-sm font-semibold tabular-nums">{r.local_time}</span>
                <TypeIcon r={r} className="self-start" />
              </>
            ),
            title: <span className="text-foreground">{p.label}</span>,
            aside: p.figure ? <span className="text-base font-semibold">{p.figure}</span> : undefined,
            lines: [
              p.facts.length ? [<span className="break-keep">{p.facts.join(" · ")}</span>] : [],
              r.memo ? [<span className="text-foreground/80 break-words whitespace-normal">“{r.memo}”</span>] : [],
              author
                ? [
                    <span className="inline-flex items-center gap-1 text-xs">
                      <UserRound aria-hidden="true" className="size-3" />
                      {r.created_by_name}
                    </span>,
                  ]
                : [],
            ],
          };
        })}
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
          {records.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="font-medium tabular-nums">{r.local_time}</TableCell>
              <TableCell>
                <Badge variant="secondary" className="gap-1">
                  {r.type === "feeding" ? <Milk className="text-brand" /> : <Droplets className="text-chart-2" />}
                  {r.type === "feeding" ? "수유" : "기저귀"}
                </Badge>
              </TableCell>
              <TableCell className="tabular-nums">{recordDetail(r)}</TableCell>
              <TableCell className="text-muted-foreground min-w-40 whitespace-normal">{r.memo ?? ""}</TableCell>
              {showAuthor && <TableCell className="text-muted-foreground">{r.created_by_name ?? ""}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

// ---------------------------------------------------------------- page script (/static/report.js)

/**
 * Page script of the report (served as /static/report.js).
 *
 * Elapsed times (time[data-ago], e.g. 마지막 수유) count on in the browser from the
 * record's timestamp, once a minute and when the tab comes back, with no request
 * to the server. Same wording as ago() in @babylog/core/format.
 *
 * Calendar: Without it every
 * link is a plain page load; with it a tapped day or month is fetched and only the
 * calendar block is swapped, inside a view transition where the browser has one:
 * the day card slides up, the month grid slides toward the month chosen. The
 * tapped day is marked at once and a bar shows on the day card while it loads.
 */
export const REPORT_JS = `(() => {
  function ago(iso) {
    const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (min < 1) return "방금";
    if (min < 60) return min + "분 전";
    const h = Math.floor(min / 60), m = min % 60;
    if (h < 24) return m ? h + "시간 " + m + "분 전" : h + "시간 전";
    return Math.floor(h / 24) + "일 전";
  }
  function tick() {
    document.querySelectorAll("time[data-ago]").forEach((t) => {
      const text = ago(t.dateTime);
      if (t.textContent !== text) t.textContent = text;
    });
  }
  tick();
  setInterval(tick, 30000);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && tick());

  const ROOT = "[data-cal-root]";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let ctrl;

  async function go(url, { push, link } = {}) {
    const root = document.querySelector(ROOT);
    if (!root) return location.assign(url);
    ctrl?.abort();
    ctrl = new AbortController();
    const kind = link?.dataset.calLink ?? "day";
    if (kind === "day") {
      root.querySelectorAll("[data-cal-link=day][aria-current]").forEach((a) => a.removeAttribute("aria-current"));
      link?.setAttribute("aria-current", "date");
    }
    const busy = setTimeout(() => root.setAttribute("aria-busy", "true"), 120);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { accept: "text/html" } });
      if (!res.ok || res.redirected) throw new Error("reload");
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      const next = doc.querySelector(ROOT);
      if (!next) throw new Error("reload");
      clearTimeout(busy);
      if (push) history.pushState(null, "", url.split("#")[0]);
      const swap = () => root.replaceWith(next);
      document.documentElement.dataset.calNav = kind;
      if (document.startViewTransition && !reduce.matches) {
        await document.startViewTransition(swap).finished.catch(() => {});
      } else {
        swap();
        if (!reduce.matches) next.querySelector("[data-cal-day]")?.classList.add("cal-day-in");
      }
      delete document.documentElement.dataset.calNav;
      if (kind === "day") {
        const card = next.querySelector("[data-cal-day]");
        const top = card?.getBoundingClientRect().top ?? 0;
        // Bring the day's card into view when it starts below the fold (phones), keeping the calendar's lower rows above it.
        if (top > innerHeight - 96) scrollBy({ top: top - innerHeight * 0.4, behavior: reduce.matches ? "auto" : "smooth" });
      }
    } catch (e) {
      clearTimeout(busy);
      if (e?.name !== "AbortError") location.assign(url);
    }
  }

  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[data-cal-link]");
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(a.href, { push: true, link: a });
  });
  addEventListener("popstate", () => document.querySelector(ROOT) && go(location.href));
})();`;
