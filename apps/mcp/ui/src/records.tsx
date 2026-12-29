import { ChevronRight, TrendingUp } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { MonthCalendar, recordItem } from "@babylog/report/calendar";
import { DayFigures, dayLabel } from "@babylog/report/day";
import { NavRow } from "@babylog/report/nav";
import { StackRow } from "@babylog/web-kit/lists";
import { Card } from "@babylog/ui/components/card";
import { call } from "./app";
import { nowHM, TYPE_NAME } from "./labels";
import { EASE_OUT, SOFT } from "./motion";
import { RecordForm } from "./record-form";
import { Sheet } from "./sheet";
import { Recorder } from "./recorder";
import type { PageProps, Ready, Run } from "./types";

/** The calendar, the chosen day, and the way to the trends. */
export function RecordsPage({ data, run, load, open }: PageProps) {
  const { today, date } = data;
  const [month, setMonth] = useState(false);
  return (
    <>
      <Card className="calendar gap-1 px-2 py-2">
        <MonthCalendar
          week={!month}
          onToggle={() => setMonth(!month)}
          month={date.slice(0, 7)}
          todayStr={today}
          selected={date}
          byDate={new Map(data.days.map((d) => [d.date, d]))}
          toDay={(d) => () => load({ date: d })}
          toMonth={(mo) => () => load({ date: mo === today.slice(0, 7) ? today : lastDay(mo) })}
        />
      </Card>
      <DayCard data={data} run={run} />
      <Card className="overflow-hidden py-0">
        <NavRow page="trend" icon={<TrendingUp />} title="최근 추이" summary="하루 평균과 일별 그래프" go={() => open("trend")} />
      </Card>
    </>
  );
}

function lastDay(month: string): string {
  const [y, mo] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, mo!, 0)).toISOString().slice(0, 10);
}

const DAY = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 40 }),
  center: { opacity: 1, x: 0, transition: { x: SOFT, opacity: { duration: 0.18 } } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -40, transition: { duration: 0.14 } }),
};

function DayCard({ data, run }: { data: Ready; run: Run }) {
  const { date, today, records } = data;
  // Earlier day: the card's content slides in from the left; later day: from the right.
  const lastDate = useRef(date);
  const dir = date < lastDate.current ? -1 : 1;
  useEffect(() => {
    lastDate.current = date;
  }, [date]);
  const [h, min] = nowHM(data.family.timezone).split(":").map(Number);
  return (
    <Card className="day gap-3 overflow-hidden pt-4 pb-1">
      <div className="flex items-baseline justify-between px-4">
        <h2 className="font-semibold">{dayLabel(date, today)}</h2>
        <span className="text-muted-foreground text-[13px] tabular-nums">{records.length}건</span>
      </div>
      <AnimatePresence mode="popLayout" initial={false} custom={dir}>
        <m.div key={date} custom={dir} variants={DAY} initial="enter" animate="center" exit="exit" className="grid grid-cols-1 gap-3">
          {records.length > 0 && (
            <div className="px-4">
              <DayFigures records={records} sum={data.summary} nutrition={data.nutrition} isToday={date === today} nowMin={h! * 60 + min!} averageKcal={data.average_kcal} />
            </div>
          )}
          {date !== today && (
            <div className="px-4">
              <p className="text-muted-foreground pb-2 text-[13px] font-medium">이 날 기록 추가</p>
              <Recorder data={data} run={run} date={date} />
            </div>
          )}
          <DayRecords data={data} run={run} />
        </m.div>
      </AnimatePresence>
    </Card>
  );
}

/**
 * The day's records, earliest first, as on the web. A tapped row opens its form in a sheet. A new record unfolds
 * with a short highlight, and a deleted one folds away.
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

  if (records.length === 0) return <p className="text-muted-foreground py-6 text-center text-[13px]">기록이 없어요</p>;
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
                  <StackRow item={recordItem(r, shared)} />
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
