import { ChevronLeft, ChevronRight, Droplets, Milk, Pill, UserRound, Weight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@babylog/ui/components/table";
import { cn } from "@babylog/ui/utils";
import { COLOR, DIAPER, FEED, SIDE, TEXTURE, kg, recordDetail, supplementTimes, won } from "@babylog/core/format";
import { emptySummary, shiftDate, TYPE_NAME, type DaySummary, type RecordRow } from "@babylog/core/records";
import { StackList, type StackItem } from "@babylog/web-kit/lists";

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

export const emptyDay = emptySummary;

// ---------------------------------------------------------------- month calendar

/** Where a tap leads: an address (server-rendered pages) or a function (the MCP App). */
export type Go = string | (() => void);

function Act({ go, ...props }: { go: Go } & Omit<ComponentProps<"a"> & ComponentProps<"button">, "ref" | "type">) {
  return typeof go === "string" ? <a href={go} {...props} /> : <button type="button" onClick={go} {...props} />;
}

export interface CalendarProps {
  /** "YYYY-MM" shown. */
  month: string;
  todayStr: string;
  selected: string;
  byDate: Map<string, DaySummary>;
  toDay: (date: string) => Go;
  toMonth: (month: string) => Go;
  /** Only the week of the selected day; the arrows then move by a week. */
  week?: boolean;
}

/**
 * A month grid (Sunday first), or one week of it. Each past day leads to its records and shows the
 * day's feeding and diaper counts; future days are inert. Needs no script.
 */
export function MonthCalendar({ month, todayStr, selected, byDate, toDay, toMonth, week = false }: CalendarProps) {
  const [y, m] = month.split("-").map(Number);
  const first = `${month}-01`;
  const lead = weekday(first);
  const n = daysInMonth(month);
  const cells: (string | null)[] = week ? [] : [...Array<null>(lead).fill(null)];
  if (week) for (let i = 0; i < 7; i++) cells.push(shiftDate(selected, i - weekday(selected)));
  else for (let d = 1; d <= n; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  const thisMonth = todayStr.slice(0, 7);
  const canNext = week ? cells[6]! < todayStr : month < thisMonth;
  const unit = week ? "주" : "달";
  const later = shiftDate(selected, 7);
  const prev = week ? toDay(shiftDate(selected, -7)) : toMonth(shiftMonth(month, -1));
  const next = week ? toDay(later > todayStr ? todayStr : later) : toMonth(shiftMonth(month, 1));
  const away = week ? !cells.includes(todayStr) : month !== thisMonth;

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex items-center justify-between gap-2">
        <Button asChild variant="ghost" size="icon-lg">
          <Act go={prev} data-cal-link="prev" aria-label={`이전 ${unit}`} title={`이전 ${unit}`}>
            <ChevronLeft className="size-5" />
          </Act>
        </Button>
        <div className="flex items-center gap-2">
          <h3 data-cal-title className="text-lg font-semibold tabular-nums">
            {y}년 {m}월
          </h3>
          {away && (
            <Button asChild variant="outline" size="sm" className={cn(week && "h-11")}>
              <Act go={week ? toDay(todayStr) : toMonth(thisMonth)} data-cal-link={month < thisMonth ? "next" : "prev"}>
                {week ? "오늘" : "이번 달"}
              </Act>
            </Button>
          )}
        </div>
        {canNext ? (
          <Button asChild variant="ghost" size="icon-lg">
            <Act go={next} data-cal-link="next" aria-label={`다음 ${unit}`} title={`다음 ${unit}`}>
              <ChevronRight className="size-5" />
            </Act>
          </Button>
        ) : (
          <Button variant="ghost" size="icon-lg" disabled aria-label={`다음 ${unit}`}>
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
                  {date && <DayCell date={date} todayStr={todayStr} selected={selected} sum={byDate.get(date)} go={toDay(date)} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DayCell({ date, todayStr, selected, sum, go }: { date: string; todayStr: string; selected: string; sum?: DaySummary; go: Go }) {
  const day = Number(date.slice(8));
  const future = date > todayStr;
  const isToday = date === todayStr;
  const isSel = date === selected;
  const sunday = weekday(date) === 0;
  const counts = sum && (sum.feedings + sum.diapers > 0 || sum.weight_g != null);
  const label = `${Number(date.slice(5, 7))}월 ${day}일${isToday ? " 오늘" : ""}${
    counts
      ? `, 수유 ${sum.feedings}회, 기저귀 ${sum.diapers}회${sum.weight_g != null ? `, 몸무게 ${kg(sum.weight_g)}` : ""}`
      : future
        ? ""
        : ", 기록 없음"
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
          {sum.weight_g != null && (
            <span className="inline-flex items-center justify-center">
              <Weight aria-hidden="true" className="text-chart-3 size-3 shrink-0 sm:size-3.5" />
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
    <Act
      go={go}
      aria-label={label}
      aria-current={isSel ? "date" : undefined}
      data-cal-link="day"
      data-cal-date={date}
      className={cn(
        cls,
        "group w-full hover:bg-muted/60 active:bg-muted aria-[current=date]:bg-muted transition-[background-color,scale] duration-150 active:scale-95",
        !counts && "text-muted-foreground aria-[current=date]:text-foreground",
      )}
    >
      {body}
    </Act>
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
      {sum.weight_g != null && (
        <div className="bg-muted/50 col-span-2 flex items-center gap-2 rounded-lg border px-3 py-2.5">
          <span className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
            <Weight className="text-chart-3 size-4" />
            몸무게
          </span>
          <span className="ml-auto text-base font-semibold tabular-nums">{kg(sum.weight_g)}</span>
        </div>
      )}
      {supplementTimes(sum) && (
        <div className="bg-muted/50 col-span-2 flex items-center gap-3 rounded-lg border px-3 py-2.5">
          <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-xs font-medium">
            <Pill className="size-4" />
            영양제
          </span>
          <span className="ml-auto text-right text-sm font-semibold break-keep">{supplementTimes(sum)}</span>
        </div>
      )}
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
  if (r.type === "weight") return { label: "몸무게", figure: r.weight_g != null ? kg(r.weight_g) : undefined, facts: [] };
  if (r.type === "supplement") {
    return { label: r.supplement_name ?? "영양제", figure: r.dose != null ? `${r.dose}${r.supplement_unit ?? ""}` : undefined, facts: [] };
  }
  const facts: string[] = [];
  if (r.stool_color) facts.push(COLOR[r.stool_color] ?? r.stool_color);
  if (r.stool_texture) facts.push(TEXTURE[r.stool_texture] ?? r.stool_texture);
  return { label: `기저귀 · ${DIAPER[r.diaper_kind ?? ""] ?? ""}`.replace(/ · $/, ""), facts };
}

function TypeIcon({ r, className }: { r: RecordRow; className?: string }) {
  if (r.type === "weight") {
    return (
      <span className={cn("bg-chart-3/10 text-chart-3 flex size-8 shrink-0 items-center justify-center rounded-full", className)}>
        <Weight className="size-4" />
      </span>
    );
  }
  if (r.type === "supplement") {
    return (
      <span className={cn("bg-muted text-foreground/70 flex size-8 shrink-0 items-center justify-center rounded-full", className)}>
        <Pill className="size-4" />
      </span>
    );
  }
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

/** A record as a phone row: time · icon · label + figure, then details, memo, author. */
export function recordItem(r: RecordRow, showAuthor: boolean): StackItem {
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
}

/** The day's records: a phone list and a table from `sm`. */
export function DayRecords({ records, showAuthor }: { records: RecordRow[]; showAuthor: boolean }) {
  if (records.length === 0) return <p className="text-muted-foreground px-2 py-8 text-center text-sm">이 날의 기록이 없습니다.</p>;
  return (
    <>
      {/* The phone list also serves wide screens, where the day sits in a half-width column beside the calendar. */}
      <StackList
        className="lg:block"
        items={records.map((r) => recordItem(r, showAuthor))}
      />
      <Table containerClassName="hidden sm:block lg:hidden">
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
                  {r.type === "feeding" ? <Milk className="text-brand" /> : r.type === "weight" ? <Weight className="text-chart-3" /> : r.type === "supplement" ? <Pill /> : <Droplets className="text-chart-2" />}
                  {TYPE_NAME[r.type]}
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
