import { AlertCircle, Check, ChevronDown, ChevronRight, Droplets, ExternalLink, Milk, Pill, Syringe, TrendingUp, Users, Weight } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { MonthCalendar, recordItem } from "@babylog/report/calendar";
import { DayFigures, dayLabel } from "@babylog/report/day";
import { WeightBody } from "@babylog/report/growth";
import { NowPanel } from "@babylog/report/now";
import { StackRow } from "@babylog/web-kit/lists";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { Tabs, TabsList, TabsTrigger } from "@babylog/ui/components/tabs";
import { cn } from "@babylog/ui/utils";
import { app, call } from "./app";
import { TapButton } from "./controls";
import { FamilySection } from "./family";
import { FormulaSection, type Act, type Search } from "./formula";
import { ago, babyAge, kg, nowHM, recordDetail, TYPE_NAME } from "./labels";
import { Collapse, EASE_OUT, listItem, SOFT } from "./motion";
import { PeriodSection } from "./period";
import { RecordForm, type Sheet } from "./record-form";
import { Section } from "./section";
import type { FormulaView, Ready, RecordRow, RecordsView, RecordType, Supplement, VaccinesView } from "./types";
import { VaccinesSection, type VaccineAct } from "./vaccines";

/** Run a change, then load the screen again (for a baby and day). False when it failed; the error is shown above. */
export type Run = (fn: () => Promise<unknown>, after?: { baby?: string; date?: string }) => Promise<boolean>;

/** A subject that can stand alone, when Claude opened it or a notice was tapped. */
export type Focus = "day" | "weight" | "period" | "formula" | "vaccines";

export interface ScreenProps {
  data: Ready;
  run: Run;
  go: (o: { baby?: string; date?: string }) => void;
  setFocus: (f: Focus) => void;
  formula: FormulaView;
  formulaAct: Act;
  search: Search;
  vaccines: VaccinesView | null;
  loadVaccines: () => void;
  vaccineAct: VaccineAct;
  period: RecordsView | null;
  loadPeriod: (days: number) => void;
}

/**
 * The one screen, in the order of the web report: now, the calendar, the chosen day, and the other
 * subjects folded below. What the web cannot do sits where it is needed: new records under "now",
 * corrections inside the record's own row.
 */
export function Home(p: ScreenProps) {
  const { data, run, go } = p;
  const { baby, today, date } = data;
  // Elapsed times and the line on today's track move on.
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const [month, setMonth] = useState(false);
  if (!baby) {
    return (
      <Card className="gap-4 px-4 py-4">
        <FamilySection data={data} run={run} />
      </Card>
    );
  }
  const due = data.vaccines;
  const warnings = data.formula.alerts.filter((a) => a.kind !== "out_of_stock");
  const counts = data.vaccine_counts;
  const weight = data.last.weight;

  return (
    <>
      <BabyHeader data={data} run={run} go={go} />

      <NowPanel last={data.last} usual={data.usual} today={data.today_summary} />

      <Card className="gap-0 px-4 py-4">
        <Recorder data={data} run={run} date={today} />
      </Card>

      {(warnings.length > 0 || due.length > 0) && (
        <Card className="notices gap-0 divide-y overflow-hidden py-0">
          {due.length > 0 && (
            <Notice icon={<Syringe className="text-primary" />} more={due.length - 1} onClick={() => p.setFocus("vaccines")}>
              {due[0]!.name} {due[0]!.dose}차 접종 {due[0]!.status === "overdue" ? "시기가 지났어요" : "시기예요"}
            </Notice>
          )}
          {warnings.length > 0 && (
            <Notice icon={<AlertCircle />} more={warnings.length - 1} onClick={() => p.setFocus("formula")}>
              {warnings[0]!.text}
            </Notice>
          )}
        </Card>
      )}

      <Card className="calendar gap-1 px-2 pt-2 pb-1">
        <MonthCalendar
          week={!month}
          month={date.slice(0, 7)}
          todayStr={today}
          selected={date}
          byDate={new Map(data.days.map((d) => [d.date, d]))}
          toDay={(d) => () => go({ date: d })}
          toMonth={(mo) => () => go({ date: mo === today.slice(0, 7) ? today : lastDay(mo) })}
        />
        <Button variant="ghost" className="text-muted-foreground h-11 w-full" aria-expanded={month} onClick={() => setMonth(!month)}>
          {month ? "한 주만 보기" : "한 달 보기"}
          <m.span animate={{ rotate: month ? 180 : 0 }}>
            <ChevronDown />
          </m.span>
        </Button>
      </Card>

      <DayCard data={data} run={run} />

      <Card className="gap-0 divide-y overflow-hidden py-0">
        <Section id="weight" icon={<Weight className="text-chart-3" />} title="몸무게" summary={weight?.weight_g != null ? `${kg(weight.weight_g)} · ${ago(weight.at)}` : "기록 없음"}>
          <WeightContent data={data} />
        </Section>
        <Section
          key={`v-${baby.id}`}
          id="vaccines"
          icon={<Syringe className="text-primary" />}
          title="예방접종"
          summary={
            counts ? (
              <>
                {counts.overdue > 0 && (
                  <Badge variant="outline" className="border-destructive/40 text-destructive">
                    시기 지남 {counts.overdue}
                  </Badge>
                )}
                {counts.due > 0 && <Badge>지금 {counts.due}</Badge>}
                {counts.overdue + counts.due === 0 && `${counts.done_to_date} / ${counts.total_to_date}`}
              </>
            ) : (
              "생일을 등록하세요"
            )
          }
          onOpen={p.loadVaccines}
        >
          {p.vaccines ? <VaccinesSection v={p.vaccines} act={p.vaccineAct} run={run} /> : <Waiting />}
        </Section>
        <Section id="formula" icon={<Milk className="text-chart-1" />} title="분유" summary={formulaSummary(p.formula)}>
          <FormulaSection v={p.formula} act={p.formulaAct} search={p.search} />
        </Section>
        <Section key={`p-${baby.id}`} id="period" icon={<TrendingUp />} title="최근 추이" summary="수유·기저귀" onOpen={() => p.loadPeriod(7)}>
          {p.period ? <PeriodSection v={p.period} onDays={p.loadPeriod} /> : <Waiting />}
        </Section>
        <Section id="family" icon={<Users />} title="가족" summary={`${data.family.members.length}명`}>
          <FamilySection data={data} run={run} />
        </Section>
      </Card>

      {data.web_url && app.getHostCapabilities()?.openLinks && (
        <Button variant="ghost" className="text-muted-foreground h-11" onClick={() => void app.openLink({ url: `${data.web_url}/app` }).catch(() => {})}>
          웹 리포트 열기
          <ExternalLink />
        </Button>
      )}
    </>
  );
}

function lastDay(month: string): string {
  const [y, mo] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, mo!, 0)).toISOString().slice(0, 10);
}

export function Waiting() {
  return <div className="bg-muted h-24 animate-pulse rounded-lg" aria-label="불러오는 중" />;
}

export function formulaSummary(v: FormulaView): string {
  const p = v.products[0];
  if (!p) return "제품을 등록하세요";
  return v.products.length > 1 ? `제품 ${v.products.length}개` : `새 통 ${p.stock}개`;
}

function Notice({ icon, more, onClick, children }: { icon: ReactNode; more: number; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="hover:bg-muted/40 flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left text-sm [&>svg]:size-4 [&>svg]:shrink-0">
      {icon}
      <span className="min-w-0 flex-1 break-keep">
        {children}
        {more > 0 && <span className="text-muted-foreground"> 외 {more}건</span>}
      </span>
      <ChevronRight className="text-muted-foreground" />
    </button>
  );
}

// ------------------------------------------------------------------ baby

/** The baby's name and age, as on the web; the birth date is asked for right here when it is missing. */
function BabyHeader({ data, run, go }: Pick<ScreenProps, "data" | "run" | "go">) {
  const { babies, today } = data;
  const baby = data.baby!;
  const [asking, setAsking] = useState(false);
  const [birth, setBirth] = useState("");
  return (
    <header className="grid gap-2">
      {babies.length > 1 && (
        <Tabs value={baby.id} onValueChange={(id) => go({ baby: id })}>
          <TabsList className="h-12 max-w-full overflow-x-auto">
            {babies.map((b) => (
              <TabsTrigger key={b.id} value={b.id} className="px-4 text-[15px]">
                {b.name}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      <div className="flex min-h-11 flex-wrap items-baseline gap-x-3">
        <h1 className="text-2xl font-semibold tracking-tight">{baby.name}</h1>
        {baby.birth_date ? (
          <p className="text-sm font-medium tabular-nums">{babyAge(baby.birth_date, today) ?? `${baby.birth_date} 출생 예정`}</p>
        ) : (
          <button type="button" aria-expanded={asking} className="text-muted-foreground min-h-11 text-sm underline underline-offset-4" onClick={() => setAsking(!asking)}>
            생일 등록하기
          </button>
        )}
      </div>
      <Collapse show={asking && !baby.birth_date}>
        <div className="flex gap-2 p-1">
          <Input className="h-11 flex-1" type="date" max={today} value={birth} onChange={(e) => setBirth(e.target.value)} aria-label="생일" />
          <Button className="h-11" disabled={!birth} onClick={() => run(() => call("manage_family", { action: "update_baby", baby: baby.id, birth_date: birth }))}>
            저장
          </Button>
        </div>
      </Collapse>
    </header>
  );
}

// ------------------------------------------------------------------ recording

const LOG_TOOL: Record<RecordType, string> = { feeding: "log_feeding", diaper: "log_diaper", weight: "log_weight", supplement: "manage_supplements" };
const KINDS = [
  { mode: "feeding", icon: <Milk /> },
  { mode: "diaper", icon: <Droplets /> },
  { mode: "weight", icon: <Weight /> },
] as const;

/** Buttons for a new record on `date`; the form unfolds under them. A supplement's usual dose takes one tap. */
function Recorder({ data, run, date }: { data: Ready; run: Run; date: string }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), 4000);
    return () => clearTimeout(t);
  }, [done]);
  const { today } = data;
  const baby = data.baby!;
  const isToday = date === today;
  // The chosen day's records; today's are known only while today is chosen.
  const given = data.date === date ? data.records : [];

  async function log(mode: RecordType, args: Record<string, unknown>) {
    let saved: RecordRow | undefined;
    const ok = await run(
      async () => {
        saved = (await call(LOG_TOOL[mode], { baby: baby.id, ...args })).record as RecordRow | undefined;
      },
      { date },
    );
    if (!ok) return;
    setSheet(null);
    setDone(`기록했어요${saved ? ` · ${saved.local_time} ${recordDetail(saved)}` : ""}`);
  }
  const open = (next: Sheet) => {
    setDone(null);
    setSheet(sheet?.mode === next.mode && sheet.supplement?.id === next.supplement?.id ? null : next);
  };
  const give = (s: Supplement) => {
    const already = given.some((r) => r.supplement_id === s.id);
    // Another dose, or an earlier day, needs a look at the amount and the time.
    if (already || !isToday || data.date !== date) open({ mode: "supplement", supplement: s });
    else void log("supplement", { action: "log", supplement: s.id });
  };

  return (
    <div className="recorder grid grid-cols-1" role="group" aria-label={isToday ? "기록하기" : "이 날 기록 추가"}>
      <div className="grid grid-cols-3 gap-2">
        {KINDS.map(({ mode, icon }) => {
          const on = sheet?.mode === mode;
          const filled = sheet ? on : isToday && mode !== "weight";
          return (
            <TapButton key={mode} size="xl" variant={filled ? "default" : "outline"} className="gap-1.5 px-2 has-[>svg]:px-2" aria-expanded={on} aria-label={`${TYPE_NAME[mode]} 기록`} onClick={() => open({ mode })}>
              {icon}
              {TYPE_NAME[mode]}
            </TapButton>
          );
        })}
      </div>
      {data.supplements.length > 0 && (
        <ul className="supplements grid grid-cols-2 gap-2 pt-2" aria-label="영양제">
          {data.supplements.map((s) => {
            const times = given.filter((r) => r.supplement_id === s.id); // newest first
            // With another day chosen, today's times are not here, but the totals say whether it was given.
            const count = times.length || (isToday ? (data.today_summary.supplements[s.name] ?? 0) : 0);
            const when = times[0]?.local_time ?? "오늘 먹임";
            const on = sheet?.supplement?.id === s.id;
            return (
              <li key={s.id} className="grid min-w-0 last:odd:col-span-2">
                <TapButton
                  variant="outline"
                  className={cn("h-11 min-w-0 justify-start px-3", on && "border-primary")}
                  aria-expanded={on}
                  aria-label={`${s.name} ${s.serving}${s.unit} ${count ? `더 먹임 (${when})` : "먹임"}`}
                  onClick={() => give(s)}
                >
                  {count ? <Check className="text-primary" /> : <Pill className="text-muted-foreground" />}
                  <span className="min-w-0 flex-1 truncate text-left">{s.name}</span>
                  <span className="text-muted-foreground shrink-0 text-xs font-normal tabular-nums">
                    {count ? `${when}${times.length > 1 ? ` 외 ${times.length - 1}` : ""}` : "먹임"}
                  </span>
                </TapButton>
              </li>
            );
          })}
        </ul>
      )}
      <Collapse show={!!sheet}>
        {sheet && (
          <div className="px-1 pt-4 pb-1">
            <RecordForm
              key={`${sheet.mode}-${sheet.supplement?.id}`}
              sheet={sheet}
              last={sheet.mode === "supplement" ? null : data.last[sheet.mode]}
              supplements={data.supplements}
              products={data.formula.products}
              tz={data.family.timezone}
              date={date}
              today={today}
              onCancel={() => setSheet(null)}
              onSave={(args) => void log(sheet.mode, args)}
            />
          </div>
        )}
      </Collapse>
      <div role="status">
        <Collapse show={!!done}>
          <p className="text-muted-foreground flex items-center justify-center gap-1.5 pt-3 text-center text-sm">
            <Check className="text-primary size-4 shrink-0" />
            {done}
          </p>
        </Collapse>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the chosen day

const DAY = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 40 }),
  center: { opacity: 1, x: 0, transition: { x: SOFT, opacity: { duration: 0.18 } } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -40, transition: { duration: 0.14 } }),
};

export function DayCard({ data, run }: { data: Ready; run: Run }) {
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
        <span className="text-muted-foreground text-sm tabular-nums">{records.length}건</span>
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
              <p className="text-muted-foreground pb-2 text-xs font-medium">이 날 기록 추가</p>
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
 * The day's records, as on the web. A tapped row unfolds its form in place. Rows come in one after
 * another when the day opens; after that a new record unfolds with a short highlight, and a deleted
 * one folds away.
 */
function DayRecords({ data, run }: { data: Ready; run: Run }) {
  const { records } = data;
  const [open, setOpen] = useState<string | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const first = seen.current === null;
  const known = seen.current ?? new Set<string>();
  useEffect(() => {
    seen.current = new Set(records.map((r) => r.id));
  }, [records]);
  const shared = data.family.members.length > 1;

  if (records.length === 0) return <p className="text-muted-foreground py-6 text-center text-sm">기록이 없어요</p>;
  return (
    <ul className="divide-y border-t">
      <AnimatePresence initial={false}>
        {records.map((r, i) => {
          const fresh = !first && !known.has(r.id);
          return (
            <m.li
              key={r.id}
              {...(first ? listItem(i) : { initial: fresh ? { opacity: 0, height: 0 } : false, animate: { opacity: 1, height: "auto" } })}
              exit={{ opacity: 0, height: 0, transition: { duration: 0.22, ease: EASE_OUT } }}
              className={cn("relative overflow-hidden", open === r.id && "bg-muted/30")}
            >
              {fresh && (
                <m.span
                  aria-hidden="true"
                  className="bg-primary/10 pointer-events-none absolute inset-0"
                  initial={{ opacity: 1 }}
                  animate={{ opacity: 0 }}
                  transition={{ duration: 1.6, delay: 0.3, ease: "easeOut" }}
                />
              )}
              <button
                type="button"
                className="row hover:bg-muted/50 focus-visible:bg-muted/50 flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left outline-none"
                onClick={() => setOpen(open === r.id ? null : r.id)}
                aria-expanded={open === r.id}
              >
                <StackRow item={recordItem(r, shared)} />
                <ChevronRight className={cn("text-muted-foreground size-4 shrink-0 transition-transform", open === r.id && "rotate-90")} />
              </button>
              <Collapse show={open === r.id}>
                <div className="px-4 pt-2 pb-4">
                  <RecordForm
                    sheet={{ mode: r.type, edit: r }}
                    last={null}
                    supplements={data.supplements}
                    products={data.formula.products}
                    tz={data.family.timezone}
                    date={data.date}
                    today={data.today}
                    onCancel={() => setOpen(null)}
                    onSave={async (args) => {
                      if (await run(() => call("edit_record", { id: r.id, ...args }))) setOpen(null);
                    }}
                    onDelete={async () => {
                      if (await run(() => call("edit_record", { id: r.id, delete: true }))) setOpen(null);
                    }}
                  />
                </div>
              </Collapse>
            </m.li>
          );
        })}
      </AnimatePresence>
    </ul>
  );
}

export function WeightContent({ data }: { data: Ready }) {
  if (data.weights.length === 0) return <p className="text-muted-foreground text-sm">아직 잰 몸무게가 없어요. 위의 몸무게 버튼이나 대화로 남길 수 있어요.</p>;
  return <WeightBody weights={data.weights} />;
}
