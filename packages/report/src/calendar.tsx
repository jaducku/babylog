import { ChevronLeft, ChevronRight, Droplets, Milk, Pill, Ruler, Tablets, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@babylog/ui/components/table";
import { cn } from "@babylog/ui/utils";
import { COLOR, DIAPER, FEED, SIDE, TEXTURE, dayMeasure, measureText, medicineTimes, recordDetail, supplementTimes, won } from "@babylog/core/format";
import { emptySummary, HIGH_TEMP_C, isMeasure, isMedicine, MEASURE_TYPES, MEASURES, recordName, shiftDate, TYPE_NAME, type DaySummary, type RecordRow } from "@babylog/core/records";
import { StackList, type StackItem } from "@babylog/web-kit/lists";
import { isHigh, MEASURE_ICON, MeasureValue } from "./measures.js";
import { Act, type Go } from "./nav.js";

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
 * day's feeding and diaper counts, a temperature and whether the baby was measured; future days are inert. Needs no script.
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
          <h3 data-cal-title className="text-base font-semibold tabular-nums">
            {y}년 {m}월
          </h3>
          {away && (
            <Button asChild variant="outline">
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

      <table data-cal-grid className="w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-1">
        <thead>
          <tr>
            {[...WEEKDAYS].map((w) => (
              <th
                key={w}
                scope="col"
                className="text-muted-foreground pb-1 text-[13px] font-medium"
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
  const measured = sum ? MEASURE_TYPES.map((t) => dayMeasure(sum, t)).filter(Boolean) : [];
  const counts = sum && (sum.feedings + sum.diapers > 0 || measured.length > 0);
  const temperature = sum?.measures.temperature?.value;
  const label = `${Number(date.slice(5, 7))}월 ${day}일${isToday ? " 오늘" : ""}${
    counts
      ? `, 수유 ${sum.feedings}회, 기저귀 ${sum.diapers}회${measured.map((m) => `, ${m}`).join("")}${temperature != null && isHigh("temperature", temperature) ? `, ${HIGH_TEMP_C}℃ 이상` : ""}`
      : future
        ? ""
        : ", 기록 없음"
  }`;

  const body = (
    <>
      <span
        className={cn(
          "flex size-7 items-center justify-center rounded-full text-[15px] tabular-nums transition-colors duration-200",
          isToday && "ring-foreground font-semibold ring-1 ring-inset",
          // Selection follows aria-current so the page script can move it the moment a day is tapped.
          "group-aria-[current=date]:bg-primary group-aria-[current=date]:text-primary-foreground group-aria-[current=date]:font-semibold group-aria-[current=date]:ring-0",
        )}
      >
        {day}
      </span>
      {counts && (
        <span className="grid gap-1 text-[13px] leading-none tabular-nums">
          {sum.feedings > 0 && (
            <span className="inline-flex items-center justify-center gap-1">
              <Milk aria-hidden="true" className="text-brand size-3 shrink-0" />
              {sum.feedings}
            </span>
          )}
          {sum.diapers > 0 && (
            <span className="inline-flex items-center justify-center gap-1">
              <Droplets aria-hidden="true" className="text-chart-2 size-3 shrink-0" />
              {sum.diapers}
            </span>
          )}
          {temperature != null && (
            <span className={cn("text-center", isHigh("temperature", temperature) && "text-destructive font-semibold")}>{temperature.toFixed(1)}°</span>
          )}
          {(sum.measures.weight || sum.measures.height || sum.measures.head) && (
            <span className="inline-flex items-center justify-center">
              <Ruler aria-hidden="true" className="text-chart-3 size-3 shrink-0" />
            </span>
          )}
        </span>
      )}
    </>
  );
  const cls = "flex min-h-16 flex-col items-center gap-1 rounded-lg py-1";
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
      {MEASURE_TYPES.map((type) => {
        const m = sum.measures[type];
        if (!m) return null;
        const Icon = MEASURE_ICON[type];
        return (
          <div key={type} className="bg-muted/50 col-span-2 flex items-center gap-2 rounded-lg border px-3 py-3">
            <span className="text-muted-foreground flex items-center gap-2 text-[13px] font-medium">
              <Icon className="text-chart-3 size-4" />
              {TYPE_NAME[type]}
              {m.times > 1 && ` ${m.times}회${type === "temperature" ? " · 최고" : " · 마지막"}`}
            </span>
            <MeasureValue type={type} value={m.value} className="ml-auto" />
          </div>
        );
      })}
      {[
        { key: "supplements", icon: <Pill className="size-4" />, label: "영양제", text: supplementTimes(sum) },
        { key: "medicines", icon: <Tablets className="size-4" />, label: "약", text: medicineTimes(sum) },
      ].map(
        (given) =>
          given.text && (
            <div key={given.key} data-given={given.key} className="bg-muted/50 col-span-2 flex items-center gap-3 rounded-lg border px-3 py-3">
              <span className="text-muted-foreground flex shrink-0 items-center gap-2 text-[13px] font-medium">
                {given.icon}
                {given.label}
              </span>
              <span className="ml-auto text-right text-[15px] font-semibold break-keep">{given.text}</span>
            </div>
          ),
      )}
    </div>
  );
}

function Box({ icon, label, value, facts, extra }: { icon: ReactNode; label: string; value: string; facts: string[]; extra?: string }) {
  return (
    <div className="bg-muted/50 grid content-start gap-1 rounded-lg border p-3">
      <div className="text-muted-foreground flex items-center gap-2 text-[13px] font-medium">
        {icon}
        {label}
      </div>
      <div className="text-base font-semibold tracking-tight tabular-nums">{value}</div>
      {facts.length > 0 && (
        <div className="text-muted-foreground grid text-[13px] leading-relaxed tabular-nums">
          {facts.map((f) => (
            <span key={f}>{f}</span>
          ))}
        </div>
      )}
      {extra && <div className="text-muted-foreground text-[13px] tabular-nums">{extra}</div>}
    </div>
  );
}

/** What a record is, split for a phone row: a short label, the one figure that matters, and the rest. */
function recordParts(r: RecordRow): { label: string; figure?: string; facts: string[] } {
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
  if (isMeasure(r.type)) {
    const value = r[MEASURES[r.type].column];
    return { label: TYPE_NAME[r.type], figure: value != null ? measureText(r.type, value) : undefined, facts: [] };
  }
  if (r.type === "supplement") {
    return { label: r.supplement_name ?? recordName(r), figure: r.dose != null ? `${r.dose}${r.supplement_unit ?? ""}` : undefined, facts: [] };
  }
  const facts: string[] = [];
  if (r.stool_color) facts.push(COLOR[r.stool_color] ?? r.stool_color);
  if (r.stool_texture) facts.push(TEXTURE[r.stool_texture] ?? r.stool_texture);
  return { label: `기저귀 · ${DIAPER[r.diaper_kind ?? ""] ?? ""}`.replace(/ · $/, ""), facts };
}

/** The record's temperature when it is a high one. */
const highTemp = (r: RecordRow) => (r.temp_c != null && isHigh("temperature", r.temp_c) ? r.temp_c : null);

function TypeIcon({ r, className }: { r: RecordRow; className?: string }) {
  if (isMeasure(r.type)) {
    const Icon = MEASURE_ICON[r.type];
    return (
      <span className={cn("bg-chart-3/10 text-chart-3 flex size-8 shrink-0 items-center justify-center rounded-full", className)}>
        <Icon className="size-4" />
      </span>
    );
  }
  if (r.type === "supplement") {
    return (
      <span className={cn("bg-muted text-foreground/70 flex size-8 shrink-0 items-center justify-center rounded-full", className)}>
        {isMedicine(r) ? <Tablets className="size-4" /> : <Pill className="size-4" />}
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
  const high = highTemp(r);
  return {
    key: r.id,
    leading: (
      <>
        <span className="w-11 shrink-0 self-start pt-1 text-[15px] font-semibold tabular-nums">{r.local_time}</span>
        <TypeIcon r={r} className="self-start" />
      </>
    ),
    title: <span className="text-foreground">{p.label}</span>,
    aside: high != null ? <MeasureValue type="temperature" value={high} className="text-base" /> : p.figure ? <span className="text-base font-semibold">{p.figure}</span> : undefined,
    lines: [
      p.facts.length ? [<span className="break-keep">{p.facts.join(" · ")}</span>] : [],
      r.memo ? [<span className="text-foreground/80 break-words whitespace-normal">“{r.memo}”</span>] : [],
      author
        ? [
            <span className="inline-flex items-center gap-1 text-[13px]">
              <UserRound aria-hidden="true" className="size-3" />
              {r.created_by_name}
            </span>,
          ]
        : [],
    ],
  };
}

/** The day's records, earliest first: a phone list and a table from `sm`. */
export function DayRecords({ records, showAuthor }: { records: RecordRow[]; showAuthor: boolean }) {
  if (records.length === 0) return <p className="text-muted-foreground px-2 py-8 text-center text-[13px]">이 날의 기록이 없습니다.</p>;
  return (
    <>
      {/* The phone list also serves wide screens, where the day sits in a half-width column beside the calendar. */}
      <StackList
        className="md:block"
        items={records.map((r) => recordItem(r, showAuthor))}
      />
      <Table containerClassName="hidden sm:block md:hidden">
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
          {records.map((r) => {
            const Icon = isMeasure(r.type) ? MEASURE_ICON[r.type] : r.type === "feeding" ? Milk : isMedicine(r) ? Tablets : r.type === "supplement" ? Pill : Droplets;
            const high = highTemp(r);
            return (
            <TableRow key={r.id}>
              <TableCell className="font-medium tabular-nums">{r.local_time}</TableCell>
              <TableCell>
                <Badge variant="secondary" className="gap-1">
                  <Icon className={cn(isMeasure(r.type) ? "text-chart-3" : r.type === "feeding" ? "text-brand" : r.type === "diaper" && "text-chart-2")} />
                  {recordName(r)}
                </Badge>
              </TableCell>
              <TableCell className="tabular-nums">{high != null ? <MeasureValue type="temperature" value={high} /> : recordDetail(r)}</TableCell>
              <TableCell className="text-muted-foreground min-w-40 whitespace-normal">{r.memo ?? ""}</TableCell>
              {showAuthor && <TableCell className="text-muted-foreground">{r.created_by_name ?? ""}</TableCell>}
            </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </>
  );
}
