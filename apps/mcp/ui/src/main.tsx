import { AlertCircle, ChevronLeft, Milk, Syringe, TrendingUp, Weight } from "lucide-react";
import { AnimatePresence, LazyMotion, MotionConfig, domMax, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Alert, AlertDescription } from "@babylog/ui/components/alert";
import { Button } from "@babylog/ui/components/button";
import { cn } from "@babylog/ui/utils";
import { app, applyContext, call, syncModelContext } from "./app";
import { Setup } from "./family";
import { FormulaSection } from "./formula";
import { DayCard, type Focus, Home, type Run, Waiting, WeightContent } from "./home";
import { TYPE_NAME } from "./labels";
import { BusyBar, EASE_OUT, SOFT, SPRING } from "./motion";
import { PeriodSection } from "./period";
import { Section } from "./section";
import type { CatalogItem, Dashboard, FormulaView, RecordsView, VaccinesView } from "./types";
import { VaccinesSection } from "./vaccines";
import "./index.css";

/** The result of the tool call that opened the view, and any that follow. */
type Opening = { now: string } | { view: "formula" } | { view: "vaccines" } | { view: "records" };
let pending: Opening | null = null;
let push: (o: Opening) => void = () => {};
app.ontoolresult = (result) => {
  const sc = result.structuredContent as Opening | undefined;
  if (!sc || !("view" in sc || "now" in sc)) return;
  pending = sc;
  push(sc);
};
app.onhostcontextchanged = applyContext;

/**
 * One screen (home.tsx). The only other state is a subject standing alone (`focus`), when a tool
 * call was about that subject or a notice was tapped; from there one button leads to the whole screen.
 */
function Root() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [formula, setFormula] = useState<FormulaView | null>(null);
  const [vaccines, setVaccines] = useState<VaccinesView | null>(null);
  const [period, setPeriod] = useState<RecordsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = data?.family ? data : null;

  async function load(at: { baby?: string; date?: string } = {}) {
    const baby = at.baby ?? ready?.baby?.id;
    const date = at.date ?? ready?.date;
    const d = (await call("get_dashboard", { ...(baby ? { baby } : {}), ...(date ? { date } : {}) })) as unknown as Dashboard;
    setData(d);
    return d;
  }

  /** Do something with the busy bar on; an error shows above the screen. */
  async function during(fn: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const show = (o: Opening) => {
    setError(null);
    if ("now" in o) {
      setData(o as Dashboard);
      return setFocus(null);
    }
    if (o.view === "formula") {
      setFormula(o as FormulaView);
      setData(null); // what it holds of the formula is older
      return setFocus("formula");
    }
    if (o.view === "vaccines") {
      setVaccines(o as VaccinesView);
      return setFocus("vaccines");
    }
    const v = o as RecordsView;
    if (v.days > 1 && v.type !== "weight") {
      setPeriod(v);
      return setFocus("period");
    }
    // One day, or the weighings: the same cards as on the screen, which can also be corrected.
    setData(null);
    setFocus(v.type === "weight" ? "weight" : "day");
    void during(() => load({ baby: v.baby?.id, date: v.type === "weight" ? undefined : v.from }));
  };
  useEffect(() => {
    push = show;
    if (pending) show(pending);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Make a change, then read again. True once the change is made, even if reading fails: a form left open would invite a duplicate. */
  async function change(fn: () => Promise<unknown>, reread: () => Promise<Dashboard | null>): Promise<boolean> {
    let made = false;
    await during(async () => {
      await fn();
      made = true;
      try {
        syncModelContext(await reread());
      } catch {
        syncModelContext(null);
        throw new Error("저장했지만 화면을 새로 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.");
      }
    });
    return made;
  }

  const run: Run = (fn, after) =>
    change(fn, async () => {
      const d = await load(after);
      // What was unfolded shows the change too.
      if (d.family) await Promise.all([vaccines && loadVaccines(d.baby?.id), period && focus !== "period" && fetchPeriod(period.days, d.baby?.id)]);
      return d;
    });

  async function loadVaccines(baby?: string) {
    setVaccines((await call("manage_vaccines", baby ? { baby } : {})) as unknown as VaccinesView);
  }

  const formulaAct = (args: Record<string, unknown>) =>
    change(
      async () => setFormula((await call("manage_formula", args)) as unknown as FormulaView),
      async () => (ready ? load() : null),
    );

  const vaccineAct = (args: Record<string, unknown>) =>
    change(
      async () => setVaccines((await call("manage_vaccines", { baby: vaccines!.baby.id, ...args })) as unknown as VaccinesView),
      async () => (ready ? load() : null),
    );

  async function fetchPeriod(days: number, baby?: string) {
    const type = focus === "period" ? period?.type : null;
    setPeriod((await call("get_records", { days, ...(type ? { type } : {}), ...(baby ? { baby } : {}) })) as unknown as RecordsView);
  }
  const loadPeriod = (days: number) => void during(() => fetchPeriod(days, focus === "period" ? period?.baby?.id : ready?.baby?.id));

  /** Search the formula catalog without leaving the screen (errors just mean no results). */
  async function search(query: string): Promise<CatalogItem[]> {
    try {
      return ((await call("manage_formula", { action: "catalog", query })) as unknown as FormulaView).catalog ?? [];
    } catch {
      return [];
    }
  }

  /** From a subject alone to the whole screen. Records may have been added in the chat meanwhile. */
  function showAll() {
    const baby = focus === "vaccines" ? vaccines?.baby.id : focus === "period" ? period?.baby?.id : undefined;
    if (focus === "period") setPeriod(null); // may be of one type only
    setFocus(null);
    void during(() => load({ baby }));
  }

  // The dashboard is loaded after every change, so its formula is the newest when there is one.
  const formulaView: FormulaView | null = ready ? { view: "formula", message: null, today: ready.today, ...ready.formula, catalog: focus === "formula" ? formula?.catalog : undefined } : formula;
  const babyName = focus === "vaccines" ? vaccines?.baby.name : focus === "period" ? period?.baby?.name : ready?.baby?.name;
  const home = !focus && ready;
  const screen = focus ?? (ready ? "home" : data ? "setup" : "loading");

  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user" transition={SPRING}>
        <BusyBar busy={busy} />
        <main
          aria-busy={busy}
          className={cn(
            "mx-auto flex max-w-[480px] flex-col gap-4 px-[calc(1rem+var(--safe-left,0px))] pt-[calc(1rem+var(--safe-top,0px))] pb-[calc(1rem+var(--safe-bottom,0px))]",
            busy && "pointer-events-none",
          )}
        >
          {error && (
            <Alert variant="destructive" onClick={() => setError(null)}>
              <AlertCircle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <AnimatePresence mode="wait">
            <m.div key={screen} variants={SCREEN} initial="enter" animate="center" exit="exit" className="flex flex-col gap-4">
              {focus && (
                <header className="flex min-h-11 items-center justify-between gap-2">
                  <Button variant="ghost" className="-ml-3 h-11 gap-1 px-3" onClick={showAll}>
                    <ChevronLeft className="size-5" />
                    전체 기록 보기
                  </Button>
                  {focus !== "formula" && <span className="text-muted-foreground truncate text-sm">{babyName}</span>}
                </header>
              )}
              {focus === "formula" && formulaView && (
                <Section alone id="formula" icon={<Milk className="text-chart-1" />} title="분유">
                  <FormulaSection v={formulaView} act={formulaAct} search={search} />
                </Section>
              )}
              {focus === "vaccines" && (
                <Section alone id="vaccines" icon={<Syringe className="text-primary" />} title="예방접종">
                  {vaccines ? <VaccinesSection v={vaccines} act={vaccineAct} run={run} /> : <Waiting />}
                </Section>
              )}
              {focus === "period" && period && (
                <Section alone id="period" icon={<TrendingUp />} title={period.type ? `${TYPE_NAME[period.type]} 추이` : "추이"}>
                  <PeriodSection v={period} onDays={loadPeriod} />
                </Section>
              )}
              {focus === "weight" && (
                <Section alone id="weight" icon={<Weight className="text-chart-3" />} title="몸무게">
                  {ready ? <WeightContent data={ready} /> : <Waiting />}
                </Section>
              )}
              {focus === "day" && (ready ? <DayCard data={ready} run={run} /> : <Loading />)}
              {home && (
                <Home
                  data={home}
                  run={run}
                  go={(o) => void during(() => load(o))}
                  setFocus={(f) => {
                    setFocus(f);
                    if (f === "vaccines") void during(() => loadVaccines(home.baby?.id));
                  }}
                  formula={formulaView!}
                  formulaAct={formulaAct}
                  search={search}
                  vaccines={vaccines?.baby.id === home.baby?.id ? vaccines : null}
                  loadVaccines={() => void during(() => loadVaccines(home.baby?.id))}
                  vaccineAct={vaccineAct}
                  period={period?.baby?.id === home.baby?.id ? period : null}
                  loadPeriod={loadPeriod}
                />
              )}
              {!focus && !data && <Loading />}
              {!focus && data && !data.family && <Setup name={data.me.name} run={run} />}
            </m.div>
          </AnimatePresence>
        </main>
      </MotionConfig>
    </LazyMotion>
  );
}

const SCREEN = {
  enter: { opacity: 0, y: 12 },
  center: { opacity: 1, y: 0, transition: { y: SOFT, opacity: { duration: 0.2 } } },
  exit: { opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } },
};

function Loading() {
  return (
    <div className="grid gap-3 py-2" aria-label="불러오는 중">
      {["h-10 w-1/3", "h-56", "h-24"].map((c) => (
        <div key={c} className={cn("bg-muted animate-pulse rounded-xl", c)} />
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ boot

createRoot(document.getElementById("root")!).render(<Root />);
app
  .connect()
  .then(async () => {
    const ctx = app.getHostContext();
    if (ctx) applyContext(ctx);
    // The host normally sends the result of the opening call right after connecting; fetch only if it doesn't.
    for (let i = 0; i < 15 && !pending; i++) await new Promise((r) => setTimeout(r, 100));
    if (!pending) {
      pending = (await call("get_dashboard", {})) as unknown as Opening;
      push(pending);
    }
  })
  .catch((e) => console.error(e));
