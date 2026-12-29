import { AlertCircle, ExternalLink, Maximize2, Milk, Minimize2, Syringe, TrendingUp, Users } from "lucide-react";
import { AnimatePresence, LazyMotion, MotionConfig, domMax, m } from "motion/react";
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { isMeasure } from "@babylog/core/records";
import { BackRow, isTab, NavRow, PAGES, TabBar, tabLabel, tabOf, type PageId, type Tab } from "@babylog/report/nav";
import { Alert, AlertDescription } from "@babylog/ui/components/alert";
import { Button } from "@babylog/ui/components/button";
import { Card } from "@babylog/ui/components/card";
import { cn } from "@babylog/ui/utils";
import { app, applyContext, call, display, fitScreen, switchDisplay, syncModelContext } from "./app";
import { BabyPage, MeasurePage } from "./baby";
import { FamilySection, Setup } from "./family";
import { FormulaSection } from "./formula";
import { babyAge, TYPE_NAME } from "./labels";
import { BusyBar, EASE_OUT, SOFT, SPRING } from "./motion";
import { PeriodSection } from "./period";
import { RecordsPage } from "./records";
import { type Notice, Toast, UiContext } from "./sheet";
import { TodayPage, Waiting } from "./today";
import type { CatalogItem, Dashboard, FormulaView, PageProps, Ready, RecordsView, Run, VaccinesView } from "./types";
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
  fitScreen();
  shown();
};

/** A screen read longer ago than this is read again when it comes back into view. */
const STALE_MS = 60_000;

/**
 * Four tabs (today, records, baby, more), and a page of its own for each subject inside them.
 * A tool call opens the page it is about; the dashboard is read beside it, so the tabs work from there.
 */
function Root() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [page, setPage] = useState<PageId>("today");
  /** The tab a page was opened from: where back leads. */
  const [tab, setTab] = useState<Tab>("today");
  const [formula, setFormula] = useState<FormulaView | null>(null);
  const [vaccines, setVaccines] = useState<VaccinesView | null>(null);
  const [period, setPeriod] = useState<RecordsView | null>(null);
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
  const [mode, setMode] = useState(display);
  const [notice, setNotice] = useState<Notice | null>(null);
  const notify = useCallback((text: string, undo?: () => void) => setNotice({ id: Date.now(), text, undo }), []);
  const clearNotice = useCallback(() => setNotice(null), []);
  const ui = useMemo(() => ({ busy, error, notify }), [busy, error, notify]);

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
    setMode(display());
    if (!ready || running.current || document.visibilityState !== "visible" || Date.now() - readAt.current < STALE_MS) return;
    // The page in sight has data of its own on two pages: those are read with the rest.
    void during(async () => {
      const d = await load();
      if (!d.family) return;
      if (page === "vaccines") await loadVaccines(d.baby?.id);
      if (page === "trend" && period) await fetchPeriod(period.days, period.type, period.baby?.id);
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

  /** The direction the next page slides in from. */
  const dir = useRef(1);
  /** What scrolls, where each page was scrolled to when it was left, and where the next one starts. */
  const view = useRef<HTMLElement>(null);
  const left = useRef(new Map<PageId, number>());
  const start = useRef(0);
  function turn(next: PageId, from: Tab = tabOf(next)) {
    dir.current = PAGES.indexOf(next) < PAGES.indexOf(page) ? -1 : 1;
    left.current.set(page, view.current?.scrollTop ?? 0);
    // Back to the tab a page was opened from: where it was. Anywhere else begins at the top.
    start.current = next === tab && !isTab(page) ? (left.current.get(next) ?? 0) : 0;
    setNotice(null);
    setPage(next);
    setTab(from);
  }

  /** Opens a page; what is not in the dashboard is read as it opens. */
  function open(next: PageId) {
    if (next === page) return view.current?.scrollTo({ top: 0, behavior: "smooth" });
    setError(null);
    turn(next, isTab(next) ? next : tab);
    const baby = ready?.baby?.id;
    if (next === "trend") {
      setPeriod(null);
      void during(() => fetchPeriod(7, null, baby));
    }
    if (next === "vaccines") {
      if (vaccines?.baby.id !== baby) setVaccines(null);
      void during(() => loadVaccines(baby));
    }
    if (next === "today" && ready && ready.date !== ready.today) void during(() => load({ date: ready.today }));
  }

  const show = (o: Opening) => {
    setError(null);
    if ("now" in o) {
      const d = o as Dashboard;
      setData(d);
      turn(d.family && d.date !== d.today ? "records" : "today");
      // A conversation opened again shows the result of the old call: read what it is now.
      readAt.current = Date.parse(d.now);
      if (d.family && Date.now() - readAt.current > STALE_MS) void during(() => load({ baby: d.baby?.id, date: d.date !== d.today ? d.date : undefined }));
      return;
    }
    setData(null); // older than what was just opened
    if (o.view === "formula") {
      setFormula(o as FormulaView);
      turn("formula");
      return void during(() => load());
    }
    if (o.view === "vaccines") {
      const v = o as VaccinesView;
      setVaccines(v);
      turn("vaccines");
      return void during(() => load({ baby: v.baby.id }));
    }
    // One day, or one kind of measurement: the page where it can also be corrected. Else the trends.
    const v = o as RecordsView;
    const measure = isMeasure(v.type) ? v.type : null;
    if (!measure && v.days > 1) setPeriod(v);
    turn(measure ?? (v.days > 1 ? "trend" : "records"));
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
  // The tabs come with a baby to show; before that there is only the family to set up.
  const props: PageProps | null = ready?.baby ? { data: ready, run, load: (o) => void during(() => load(o)), open } : null;
  const setup = data != null && !props;

  const baby = ready?.baby;
  const age = baby?.birth_date ? (babyAge(baby.birth_date, ready!.today) ?? `${baby.birth_date} 출생 예정`) : null;

  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user" transition={SPRING}>
        <UiContext.Provider value={ui}>
          <BusyBar busy={busy} />
          {/* As tall as the frame: the page scrolls between the two bars, which do not move. */}
          <div className="flex h-dvh flex-col pt-[calc(var(--safe-top,0px))] pr-[calc(var(--safe-right,0px))] pl-[calc(var(--safe-left,0px))]">
            <header data-topbar className="bg-card shrink-0 border-b pr-1 pl-4">
              <div className="mx-auto flex h-12 max-w-[480px] items-center gap-2">
                {!setup && !isTab(page) ? (
                  <div className="min-w-0 flex-1">
                    <BackRow label={tabLabel(tab)} go={() => open(tab)}>
                      {page !== "formula" && page !== "family" && babyName}
                    </BackRow>
                  </div>
                ) : (
                  <div className="flex min-w-0 flex-1 items-baseline gap-2">
                    <h1 className="truncate font-semibold">{baby?.name ?? "베이비로그"}</h1>
                    {age && <p className="text-muted-foreground shrink-0 text-[13px] tabular-nums">{age}</p>}
                  </div>
                )}
                {mode.canSwitch && (
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    data-display={mode.mode}
                    className="text-muted-foreground shrink-0"
                    aria-label={mode.mode === "fullscreen" ? "대화 안으로 줄이기" : "전체 화면으로 보기"}
                    onClick={() => void switchDisplay().then(() => setMode(display()))}
                  >
                    {mode.mode === "fullscreen" ? <Minimize2 /> : <Maximize2 />}
                  </Button>
                )}
              </div>
            </header>
            <div className="relative flex min-h-0 flex-1 flex-col">
              <main ref={view} aria-busy={busy} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-width:none]">
                <div className={cn("mx-auto flex max-w-[480px] flex-col gap-4 p-4", busy && "pointer-events-none")}>
                  {error && (
                    <Alert variant="destructive" onClick={() => setError(null)}>
                      <AlertCircle />
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  )}
                  <AnimatePresence mode="wait" initial={false} custom={dir.current}>
                    <m.div
                      key={setup ? "setup" : page}
                      data-page={setup ? "setup" : page}
                      custom={dir.current}
                      variants={PAGE}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      className={cn("flex flex-col", isTab(page) ? "gap-6" : "gap-4")}
                    >
                      <ScrollStart view={view} at={start} />
                      {setup ? (
                        data.family ? (
                          <Card className="gap-4 px-4 py-4">
                            <FamilySection data={data} run={run} />
                          </Card>
                        ) : (
                          <Setup name={data.me.name} run={run} />
                        )
                      ) : page === "formula" && formulaView ? (
                        <Subject id="formula" icon={<Milk className="text-chart-1" />} title="분유">
                          <FormulaSection v={formulaView} act={formulaAct} search={search} />
                        </Subject>
                      ) : page === "vaccines" ? (
                        <Subject id="vaccines" icon={<Syringe />} title="예방접종">
                          {vaccines ? <VaccinesSection v={vaccines} act={vaccineAct} run={run} /> : <Waiting />}
                        </Subject>
                      ) : page === "trend" ? (
                        <Subject id="period" icon={<TrendingUp />} title={period?.type ? `${TYPE_NAME[period.type]} 추이` : "최근 추이"}>
                          {period ? <PeriodSection v={period} onDays={(days) => void during(() => fetchPeriod(days, period.type, period.baby?.id))} /> : <Waiting />}
                        </Subject>
                      ) : !props ? (
                        <Loading />
                      ) : page === "family" ? (
                        <Subject id="family" icon={<Users />} title="가족">
                          <FamilySection data={props.data} run={run} />
                        </Subject>
                      ) : page === "today" ? (
                        <TodayPage {...props} />
                      ) : page === "records" ? (
                        <RecordsPage {...props} />
                      ) : page === "baby" ? (
                        <BabyPage {...props} />
                      ) : isMeasure(page) ? (
                        <MeasurePage key={props.data.baby!.id} data={props.data} run={run} type={page} />
                      ) : (
                        <MorePage data={props.data} open={open} />
                      )}
                    </m.div>
                  </AnimatePresence>
                </div>
              </main>
              <Toast notice={notice} onDone={clearNotice} />
            </div>
            {!setup && (
              <div data-tabbar className="bg-card shrink-0 border-t px-4 pb-[calc(var(--safe-bottom,0px))]">
                <TabBar active={tab} to={(t) => () => open(t)} className="mx-auto max-w-[480px]" />
              </div>
            )}
          </div>
        </UiContext.Provider>
      </MotionConfig>
    </LazyMotion>
  );
}

/** A later page comes in from the right, an earlier one from the left. */
const PAGE = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 48 }),
  center: { opacity: 1, x: 0, transition: { x: SOFT, opacity: { duration: 0.18 } } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -24, transition: { duration: 0.1, ease: EASE_OUT } }),
};

/** Puts the view where the page that just came in starts. */
function ScrollStart({ view, at }: { view: RefObject<HTMLElement | null>; at: RefObject<number> }) {
  useLayoutEffect(() => {
    if (view.current) view.current.scrollTop = at.current;
  }, [view, at]);
  return null;
}

/** A page about one subject: a card with its title. */
function Subject({ id, icon, title, children }: { id: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Card data-section={id} className="gap-4 px-4 py-4">
      <h2 className="flex items-center gap-2 font-semibold [&_svg]:size-4">
        {icon}
        {title}
      </h2>
      {children}
    </Card>
  );
}

/** What is set up once in a while: formula products, the family, and the report on the web. */
function MorePage({ data, open }: { data: Ready; open: (page: PageId) => void }) {
  const { products } = data.formula;
  const formula = products.length > 1 ? `제품 ${products.length}개` : products[0] ? `새 통 ${products[0].stock}개` : "제품을 등록하세요";
  return (
    <>
      <Card className="gap-0 divide-y overflow-hidden py-0">
        <NavRow page="formula" icon={<Milk className="text-chart-1" />} title="분유" summary={formula} go={() => open("formula")} />
        <NavRow page="family" icon={<Users />} title="가족" summary={`${data.family.members.length}명`} go={() => open("family")} />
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

function Loading() {
  return (
    <div className="grid gap-3 py-2" aria-label="불러오는 중">
      {["h-11 w-1/3", "h-56", "h-24"].map((c) => (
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
    fitScreen();
    shown();
    // The host normally sends the result of the opening call right after connecting; fetch only if it doesn't.
    for (let i = 0; i < 15 && !pending; i++) await new Promise((r) => setTimeout(r, 100));
    if (!pending) {
      pending = (await call("get_dashboard", {})) as unknown as Opening;
      push(pending);
    }
  })
  .catch((e) => console.error(e));
