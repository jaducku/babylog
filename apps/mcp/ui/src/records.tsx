import { ChevronDown, ChevronLeft, ChevronRight, Flame, ListChecks, NotebookPen, Plus, TrendingUp } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { diaryDay } from "@babylog/core/diary-day";
import { minuteOfDay } from "@babylog/core/format";
import { shiftDate } from "@babylog/core/records";
import { DayTotals, MonthCalendar, recordItem } from "@babylog/report/calendar";
import { dayLabel } from "@babylog/report/day";
import { FeedLine } from "@babylog/report/feed-line";
import { NavRow } from "@babylog/report/nav";
import { NutritionPanel } from "@babylog/report/nutrition";
import { Button } from "@babylog/ui/components/button";
import { StackRow } from "@babylog/web-kit/lists";
import { cn } from "@babylog/ui/utils";
import { call } from "./app";
import { TYPE_NAME } from "./labels";
import { Collapse, EASE_OUT } from "./motion";
import { RecordForm } from "./record-form";
import { Sheet, Unit } from "./sheet";
import { BabyTabs } from "./today";
import { Recorder } from "./recorder";
import type { PageProps, Ready, Run } from "./types";

/**
 * One day: its totals, its feedings down the line of the day, and its records, which are corrected here and
 * stay folded until asked for (the line already says when the baby was fed and how much). The arrows go a day
 * back and forth; the date unfolds the month to pick from.
 */
export function RecordsPage({ data, run, load, open }: PageProps) {
  const { today, date, records } = data;
  const [calendar, setCalendar] = useState(false);
  const [intake, setIntake] = useState(false);
  const [listed, setListed] = useState(false);
  const [adding, setAdding] = useState(false);
  // Today's line is drawn up to now, which moves on.
  const [, tick] = useState(0);
  useEffect(() => {
    if (date !== today) return;
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [date, today]);
  const written = diaryDay(date, data.diary, records).length;
  const go = (d: string) => {
    setCalendar(false);
    load({ date: d });
  };
  return (
    <Unit
      id="records"
      className="day"
      title={
        <button
          type="button"
          data-day-title
          aria-expanded={calendar}
          aria-label={`${dayLabel(date, today)}, 달력에서 고르기`}
          className="focus-visible:ring-ring/50 -ml-2 inline-flex h-11 max-w-full items-center gap-1 rounded-lg px-2 font-semibold outline-none focus-visible:ring-[3px]"
          onClick={() => setCalendar(!calendar)}
        >
          <span className="truncate">{dayLabel(date, today)}</span>
          <ChevronDown aria-hidden="true" className={cn("text-muted-foreground size-4 shrink-0 transition-transform", calendar && "rotate-180")} />
        </button>
      }
      aside={
        <div className="-mr-3 flex">
          <Button variant="ghost" size="icon-lg" className="text-foreground" aria-label="전날" onClick={() => go(shiftDate(date, -1))}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon-lg" className="text-foreground" aria-label="다음 날" disabled={date >= today} onClick={() => go(shiftDate(date, 1))}>
            <ChevronRight />
          </Button>
        </div>
      }
    >
      <BabyTabs data={data} load={load} className="border-b px-4 py-2" />
      <Collapse show={calendar}>
        <div className="calendar border-b px-2 py-2">
          <MonthCalendar
            month={date.slice(0, 7)}
            todayStr={today}
            selected={date}
            byDate={new Map(data.days.map((d) => [d.date, d]))}
            toDay={(d) => () => go(d)}
            toMonth={(mo) => () => load({ date: mo === today.slice(0, 7) ? today : lastDay(mo) })}
          />
        </div>
      </Collapse>
      {records.length > 0 && (
        <div className="px-4 py-4">
          <DayTotals sum={data.summary} />
        </div>
      )}
      {data.nutrition && (
        <div className="border-t">
          <button type="button" data-intake aria-expanded={intake} className="hover:bg-muted/40 flex min-h-12 w-full items-center gap-2 px-4 text-left text-[15px] font-medium outline-none" onClick={() => setIntake(!intake)}>
            <Flame aria-hidden="true" className="size-4" />
            영양 섭취
            <span className="text-muted-foreground ml-auto text-[13px] tabular-nums">{data.nutrition.kcal != null && `${Math.round(data.nutrition.kcal)}kcal`}</span>
            <ChevronDown aria-hidden="true" className={cn("text-muted-foreground size-4 shrink-0 transition-transform", intake && "rotate-180")} />
          </button>
          <Collapse show={intake}>
            <div className="px-4 pb-4">
              <NutritionPanel n={data.nutrition} soFar={date === today} average={data.average_kcal} />
            </div>
          </Collapse>
        </div>
      )}
      {/* A day without a feeding keeps the line of the day, empty, and says so. */}
      <div className={cn("px-4", (records.length > 0 || data.nutrition) && "border-t")}>
        <FeedLine records={records} gaps={new Map(Object.entries(data.gaps ?? {}))} isToday={date === today} nowMin={minuteOfDay(data.family.timezone)} />
      </div>
      {records.length > 0 && (
        <div className="border-t">
          <button type="button" data-list aria-expanded={listed} className="hover:bg-muted/40 flex min-h-12 w-full items-center gap-2 px-4 text-left text-[15px] font-medium outline-none" onClick={() => setListed(!listed)}>
            <ListChecks aria-hidden="true" className="size-4" />
            기록 목록
            <span className="text-muted-foreground ml-auto text-[13px] tabular-nums">{records.length}건</span>
            <ChevronDown aria-hidden="true" className={cn("text-muted-foreground size-4 shrink-0 transition-transform", listed && "rotate-180")} />
          </button>
          <Collapse show={listed}>
            <DayRecords key={date} data={data} run={run} />
          </Collapse>
        </div>
      )}
      <div className="border-t">
        <button type="button" data-add aria-expanded={adding} className="hover:bg-muted/40 flex min-h-12 w-full items-center gap-2 px-4 text-left text-[15px] font-medium outline-none" onClick={() => setAdding(!adding)}>
          <Plus aria-hidden="true" className="size-4" />
          {date === today ? "기록 추가" : "이 날 기록 추가"}
          <ChevronDown aria-hidden="true" className={cn("text-muted-foreground ml-auto size-4 shrink-0 transition-transform", adding && "rotate-180")} />
        </button>
        <Collapse show={adding}>
          <div className="px-4 pb-4">
            <Recorder data={data} run={run} date={date} quiet />
          </div>
        </Collapse>
      </div>
      <div className="divide-y border-t">
        {/* What was written about the day, and the memos of its records: read and written on a card of its own. */}
        <NavRow page="diary" icon={<NotebookPen />} title="일기·메모" summary={written ? `${written}건` : "쓰기"} go={() => open("diary")} />
        <NavRow page="trend" icon={<TrendingUp />} title="최근 추이" summary="하루 평균과 일별 그래프" go={() => open("trend")} />
      </div>
    </Unit>
  );
}

function lastDay(month: string): string {
  const [y, mo] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, mo!, 0)).toISOString().slice(0, 10);
}

/**
 * The day's records, earliest first. A tapped row opens its form in a sheet. A new record unfolds with a short
 * highlight, and a deleted one folds away.
 */
export function DayRecords({ data, run }: { data: Ready; run: Run }) {
  const { records } = data;
  const [open, setOpen] = useState<string | null>(null);
  const editing = records.find((r) => r.id === open);
  const seen = useRef<Set<string> | null>(null);
  const first = seen.current === null;
  const known = seen.current ?? new Set<string>();
  useEffect(() => {
    seen.current = new Set(records.map((r) => r.id));
  }, [records]);
  const shared = data.family.members.length > 1;

  return (
    <>
      <ul className="divide-y border-t">
        <AnimatePresence initial={false}>
          {records.map((r) => {
            const fresh = !first && !known.has(r.id);
            return (
              <m.li
                key={r.id}
                initial={fresh ? { opacity: 0, height: 0 } : false}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0, transition: { duration: 0.22, ease: EASE_OUT } }}
                className="relative overflow-hidden"
              >
                {fresh && (
                  <m.span
                    aria-hidden="true"
                    className="bg-muted pointer-events-none absolute inset-0"
                    initial={{ opacity: 1 }}
                    animate={{ opacity: 0 }}
                    transition={{ duration: 1.6, delay: 0.3, ease: "easeOut" }}
                  />
                )}
                <button
                  type="button"
                  className="row hover:bg-muted/50 focus-visible:bg-muted/50 flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left outline-none"
                  onClick={() => setOpen(r.id)}
                  aria-haspopup="dialog"
                >
                  <StackRow item={recordItem(r, shared, data.gaps?.[r.id])} />
                  <ChevronRight className="text-muted-foreground size-4 shrink-0" />
                </button>
              </m.li>
            );
          })}
        </AnimatePresence>
      </ul>
      <Sheet open={!!editing} onClose={() => setOpen(null)} title={editing ? `${editing.supplement_name ?? TYPE_NAME[editing.type]} 고치기` : ""}>
        {editing && (
          <RecordForm
            key={editing.id}
            sheet={{ mode: editing.type, edit: editing }}
            last={null}
            supplements={data.supplements}
            products={data.formula.products}
            tz={data.family.timezone}
            date={data.date}
            today={data.today}
            onSave={async (args) => {
              if (await run(() => call("edit_record", { id: editing.id, ...args }))) setOpen(null);
            }}
            onDelete={async () => {
              if (await run(() => call("edit_record", { id: editing.id, delete: true }))) setOpen(null);
            }}
          />
        )}
      </Sheet>
    </>
  );
}
