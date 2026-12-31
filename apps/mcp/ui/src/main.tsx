import { AlertCircle, ExternalLink } from "lucide-react";
import { AnimatePresence, LazyMotion, MotionConfig, domMax, m } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { CommunityView } from "@babylog/core/community-post";
import { isMeasure } from "@babylog/core/records";
import type { PageId } from "@babylog/report/nav";
import { Alert, AlertDescription } from "@babylog/ui/components/alert";
import { Button } from "@babylog/ui/components/button";
import { Card } from "@babylog/ui/components/card";
import { cn } from "@babylog/ui/utils";
import { app, applyContext, call, syncModelContext } from "./app";
import { BabyPage, MeasurePage } from "./baby";
import { CommunityPage } from "./community";
import { DiaryPage } from "./diary";
import { FamilySection, Setup } from "./family";
import { FormulaSection } from "./formula";
import { TYPE_NAME } from "./labels";
import { BusyBar, SPRING } from "./motion";
import { PeriodSection } from "./period";
import { RecordsPage } from "./records";
import { type Notice, Toast, UiContext, Unit } from "./sheet";
import { TodayPage, Waiting } from "./today";
import type { CatalogItem, Dashboard, FormulaView, PageProps, RecordsView, Run, VaccinesView } from "./types";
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
let shown: () => void = () => {};
app.onhostcontextchanged = (ctx) => {
  applyContext(ctx);
  shown();
};

/** A screen read longer ago than this is read again when it comes back into view. */
const STALE_MS = 60_000;
/** What show_baby_log calls its screens, where the pages have another name. */
const SCREENS: Record<string, PageId> = { now: "today", day: "records" };
/** What show_baby_log hands over: the dashboard, the screen asked for, and what that screen draws beyond the dashboard. */
type Shown = Dashboard & { screen?: string; period?: RecordsView; schedule?: VaccinesView; community?: CommunityView };

/**
 * One small screen for each request: now, a day, the trends, a measurement, the baby, the diary, the community, the vaccinations,
 * the formula, the family. The tool call says which; a line in a screen may open a related one, with a way back. There are no tabs.
 */
function Root() {
  const [data, setData] = useState<Dashboard | null>(null);
  /** The screen the call opened, then the ones opened from it. */
  const [trail, setTrail] = useState<PageId[]>(["today"]);
  const page = trail.at(-1)!;
  const [formula, setFormula] = useState<FormulaView | null>(null);
  const [vaccines, setVaccines] = useState<VaccinesView | null>(null);
  const [period, setPeriod] = useState<RecordsView | null>(null);
  const [community, setCommunity] = useState<CommunityView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = data?.family ? data : null;

  async function load(at: { baby?: string; date?: string } = {}) {
    const baby = at.baby ?? ready?.baby?.id;
    const date = at.date ?? (ready?.date !== ready?.today ? ready?.date : undefined); // no date: today, also past midnight
    const d = (await call("get_dashboard", { ...(baby ? { baby } : {}), ...(date ? { date } : {}) })) as unknown as Dashboard;
    readAt.current = Date.now();
    setData(d);
    return d;
  }

  /** When what is on the screen was read. */
  const readAt = useRef(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const notify = useCallback((text: string, undo?: () => void) => setNotice({ id: Date.now(), text, undo }), []);
  const clearNotice = useCallback(() => setNotice(null), []);
  /** Where an open form is drawn, and how many are open: the screen gives its place to a form. */
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [forms, setForms] = useState(0);
  const hold = useCallback((by: 1 | -1) => setForms((n) => n + by), []);

  /** Do something with the busy bar on; an error shows above the screen. */
  const running = useRef(0);
  async function during(fn: () => Promise<unknown>): Promise<boolean> {
    running.current++;
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      if (--running.current === 0) setBusy(false);
    }
  }

  /**
   * The view stays in the chat while records are also made by talking, or by someone else in the family:
   * when it comes back into sight after a while, it reads again. No timer does this.
   */
  const again = useRef(() => {});
  again.current = () => {
    if (!ready || running.current || document.visibilityState !== "visible" || Date.now() - readAt.current < STALE_MS) return;
    // The screen in sight has data of its own on two of them: those are read with the rest.
    void during(async () => {
      const d = await load();
      if (!d.family) return;
      if (page === "vaccines") await loadVaccines(d.baby?.id);
      if (page === "trend" && period) await fetchPeriod(period.days, period.type, period.baby?.id);
      if (page === "community") await loadCommunity();
    });
  };
  useEffect(() => {
    const seen = () => again.current();
    shown = seen;
    document.addEventListener("visibilitychange", seen);
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && seen());
    io.observe(document.documentElement);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      io.disconnect();
    };
  }, []);

  /** Opens a related screen over this one; what is not in the dashboard is read as it opens. */
  function open(next: PageId) {
    if (next === page) return;
    setError(null);
    setNotice(null);
    setTrail((t) => (t.includes(next) ? t.slice(0, t.indexOf(next) + 1) : [...t, next]));
    const baby = ready?.baby?.id;
    if (next === "trend") {
      setPeriod(null);
      void during(() => fetchPeriod(7, null, baby));
    }
    if (next === "vaccines") {
      if (vaccines?.baby.id !== baby) setVaccines(null);
      void during(() => loadVaccines(baby));
    }
    if (next === "community") {
      setCommunity(null);
      void during(loadCommunity);
    }
  }
  /** Back to the screen this one was opened from. Now is about today, whatever day was looked at since. */
  function goBack() {
    setError(null);
    setNotice(null);
    setTrail((t) => t.slice(0, -1));
    if (trail.at(-2) === "today" && ready && ready.date !== ready.today) void during(() => load({ date: ready.today }));
  }

  const show = (o: Opening) => {
    setError(null);
    setNotice(null);
    if ("now" in o) {
      // A result kept from before there was a diary has none: it is drawn without, until it is read again.
      const d = { diary: [], ...(o as Shown) } as Shown;
      const screen = d.screen ?? (d.family && d.date !== d.today ? "day" : "now");
      const first = SCREENS[screen] ?? (screen as PageId);
      setData(d);
      setPeriod(d.period ?? null);
      setVaccines(d.schedule ?? null);
      setCommunity(d.community ?? null);
      setTrail([first]);
      // A conversation opened again shows the result of the old call: read what it is now.
      readAt.current = Date.parse(d.now);
      if (d.family && Date.now() - readAt.current > STALE_MS)
        void during(async () => {
          const now = await load({ baby: d.baby?.id, date: d.date !== d.today ? d.date : undefined });
          if (!now.family) return;
          if (first === "vaccines") await loadVaccines(now.baby?.id);
          if (first === "trend" && d.period) await fetchPeriod(d.period.days, d.period.type, d.period.baby?.id);
          if (first === "community") await loadCommunity();
        });
      return;
    }
    // A result of the tools that opened a screen themselves before show_baby_log opened them all.
    setData(null); // older than what was just opened
    if (o.view === "formula") {
      setFormula(o as FormulaView);
      setTrail(["formula"]);
      return void during(() => load());
    }
    if (o.view === "vaccines") {
      const v = o as VaccinesView;
      setVaccines(v);
      setTrail(["vaccines"]);
      return void during(() => load({ baby: v.baby.id }));
    }
    // One day, or one kind of measurement: the screen where it can also be corrected. Else the trends.
    const v = o as RecordsView;
    const measure = isMeasure(v.type) ? v.type : null;
    if (!measure && v.days > 1) setPeriod(v);
    setTrail([measure ?? (v.days > 1 ? "trend" : "records")]);
    void during(() => load({ baby: v.baby?.id, date: measure || v.days > 1 ? undefined : v.from }));
  };
  useEffect(() => {
    push = show;
    if (pending) show(pending);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const changing = useRef(false);
  /** Make a change, then read again. True once the change is made, even if reading fails: a form left open would invite a duplicate. */
  async function change(fn: () => Promise<unknown>, reread: () => Promise<Dashboard | null>): Promise<boolean> {
    // One change at a time, whatever was tapped meanwhile: a second tap on 저장 must not write twice.
    if (changing.current) return false;
    changing.current = true;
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
    }).finally(() => (changing.current = false));
    return made;
  }

  const run: Run = (fn, after) =>
    change(fn, async () => {
      const d = await load(after);
      if (d.family && page === "vaccines") await loadVaccines(d.baby?.id);
      // The trend card opened before there was a family has nothing to draw yet.
      if (d.family && page === "trend" && !period) await fetchPeriod(7, null, d.baby?.id);
      return d;
    });

  async function loadVaccines(baby?: string) {
    setVaccines((await call("manage_vaccines", baby ? { baby } : {})) as unknown as VaccinesView);
  }

  async function loadCommunity() {
    setCommunity((await call("manage_community", { action: "feed" })) as unknown as CommunityView);
  }
  /** A change in the community: its list is read again, the records are as they were. */
  const communityAct = (fn: () => Promise<unknown>) =>
    change(fn, async () => {
      await loadCommunity();
      return ready;
    });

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

  async function fetchPeriod(days: number, type: RecordsView["type"], baby?: string) {
    setPeriod((await call("get_records", { days, ...(type ? { type } : {}), ...(baby ? { baby } : {}) })) as unknown as RecordsView);
  }

  /** Search the formula catalog without leaving the screen (errors just mean no results). */
  async function search(query: string): Promise<CatalogItem[]> {
    try {
      return ((await call("manage_formula", { action: "catalog", query })) as unknown as FormulaView).catalog ?? [];
    } catch {
      return [];
    }
  }

  // The dashboard is loaded after every change, so its formula is the newest when there is one.
  const formulaView: FormulaView | null = ready ? { view: "formula", message: null, today: ready.today, ...ready.formula, catalog: page === "formula" ? formula?.catalog : undefined } : formula;
  const babyName = page === "vaccines" ? vaccines?.baby.name : page === "trend" ? period?.baby?.name : ready?.baby?.name;
  // A screen comes with a baby to show; before that there is only the family to set up.
  const props: PageProps | null = ready?.baby ? { data: ready, run, load: (o) => void during(() => load(o)), open } : null;
  const setup = data != null && !props;
  const ui = useMemo(() => ({ busy, notify, back: trail.length > 1 ? goBack : null, slot, hold }), [busy, notify, trail, slot, hold, ready?.date]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user" transition={SPRING}>
        <UiContext.Provider value={ui}>
          <BusyBar busy={busy} />
          <div className="relative grid max-w-[480px] grid-cols-1 gap-2 p-1 pt-[calc(var(--safe-top,0px)+4px)] pb-[calc(var(--safe-bottom,0px)+4px)]">
            {error && (
              <Alert variant="destructive" onClick={() => setError(null)}>
                <AlertCircle />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {/* A form takes the place of the screen, which keeps what it was showing. */}
            <main aria-busy={busy} hidden={forms > 0} className={cn("grid grid-cols-1", busy && "pointer-events-none")}>
              <AnimatePresence mode="wait" initial={false}>
                <m.div
                  key={setup ? "setup" : page}
                  data-page={setup ? "setup" : page}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { duration: 0.18 } }}
                  exit={{ opacity: 0, transition: { duration: 0.08 } }}
                  className="grid grid-cols-1 gap-4"
                >
                  {setup ? (
                    data.family ? (
                      <Unit id="family" title="가족">
                        <div className="grid gap-4 px-4 py-4">
                          <FamilySection data={data} run={run} />
                        </div>
                      </Unit>
                    ) : (
                      <Setup name={data.me.name} run={run} />
                    )
                  ) : page === "formula" && formulaView ? (
                    <Unit id="formula" title="분유">
                      <div className="grid gap-4 px-4 py-4">
                        <FormulaSection v={formulaView} act={formulaAct} search={search} />
                      </div>
                    </Unit>
                  ) : page === "vaccines" ? (
                    <Unit id="vaccines" title="예방접종" aside={babyName}>
                      <div className="grid gap-4 px-4 py-4">{vaccines ? <VaccinesSection v={vaccines} act={vaccineAct} run={run} /> : <Waiting />}</div>
                    </Unit>
                  ) : page === "trend" ? (
                    <Unit id="period" title={period?.type ? `${TYPE_NAME[period.type]} 추이` : "최근 추이"} aside={babyName}>
                      <div className="grid gap-4 px-4 py-4">
                        {period ? <PeriodSection v={period} onDays={(days) => void during(() => fetchPeriod(days, period.type, period.baby?.id))} /> : <Waiting />}
                      </div>
                      {ready?.web_url && app.getHostCapabilities()?.openLinks && (
                        <Button variant="ghost" className="text-muted-foreground h-11 w-full rounded-none border-t" onClick={() => void app.openLink({ url: `${ready.web_url}/app` }).catch(() => {})}>
                          더 긴 기간은 웹 리포트에서
                          <ExternalLink />
                        </Button>
                      )}
                    </Unit>
                  ) : page === "community" && ready ? (
                    <CommunityPage data={ready} view={community} act={communityAct} read={during} />
                  ) : !props ? (
                    <Loading />
                  ) : page === "family" ? (
                    <Unit id="family" title="가족">
                      <div className="grid gap-4 px-4 py-4">
                        <FamilySection data={props.data} run={run} />
                      </div>
                    </Unit>
                  ) : page === "records" ? (
                    <RecordsPage {...props} />
                  ) : page === "baby" ? (
                    <BabyPage {...props} />
                  ) : page === "diary" ? (
                    <DiaryPage {...props} />
                  ) : isMeasure(page) ? (
                    <MeasurePage key={props.data.baby!.id} data={props.data} run={run} type={page} />
                  ) : (
                    <TodayPage {...props} />
                  )}
                </m.div>
              </AnimatePresence>
            </main>
            <div ref={setSlot} className="grid grid-cols-1 empty:hidden" />
            <Toast notice={notice} onDone={clearNotice} />
          </div>
        </UiContext.Provider>
      </MotionConfig>
    </LazyMotion>
  );
}

function Loading() {
  return (
    <Card className="gap-3 px-4 py-4" aria-label="불러오는 중">
      {["h-6 w-1/3", "h-24"].map((c) => (
        <div key={c} className={cn("bg-muted animate-pulse rounded-lg", c)} />
      ))}
    </Card>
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
