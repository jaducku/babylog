import { App, applyDocumentTheme, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Milk,
  Minus,
  Package,
  Pill,
  Plus,
  Syringe,
  Trash2,
  UserPlus,
  Users,
  Weight,
  X,
} from "lucide-react";
import { AnimatePresence, LazyMotion, MotionConfig, domMax, m } from "motion/react";
import { type ComponentProps, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Alert, AlertDescription } from "@babylog/ui/components/alert";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { Label } from "@babylog/ui/components/label";
import { Separator } from "@babylog/ui/components/separator";
import { Tabs, TabsList, TabsTrigger } from "@babylog/ui/components/tabs";
import { ToggleGroup, ToggleGroupItem } from "@babylog/ui/components/toggle-group";
import { cn } from "@babylog/ui/utils";
import { COLORS, DIAPER, FEED, SIDE, TEXTURES, ago, babyAge, fmtDate, gramsDelta, kg, nowHM, recordText, shiftDate, won } from "./labels";
import { FormulaScreen } from "./formula";
import { VaccinesScreen } from "./vaccines";
import { BusyBar, Collapse, EASE_OUT, SegmentPill, SOFT, SPRING, SwapText, listItem, useGroupId } from "./motion";
import { Report, type ReportArgs } from "./report";
import type { CatalogItem, Dashboard, DiaperKind, FeedKind, FormulaProduct, FormulaView, Ready, RecordRow, RecordsView, RecordType, Side, Supplement, VaccinesView } from "./types";
import "./index.css";
import markUrl from "./mark.png";

const app = new App({ name: "Baby Log", version: "0.2.0" }, {}, { autoResize: true });

function applyContext(ctx: McpUiHostContext) {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  // Keep clear of notches and home indicators when the host reports them (mobile, fullscreen).
  const inset = ctx.safeAreaInsets;
  if (inset) {
    const root = document.documentElement.style;
    for (const side of ["top", "right", "bottom", "left"] as const) root.setProperty(`--safe-${side}`, `${inset[side]}px`);
  }
}

class ToolError extends Error {}

async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await app.callServerTool({ name, arguments: args });
  const text = res.content?.find((c) => c.type === "text")?.text ?? "";
  if (res.isError) throw new ToolError(text || "요청에 실패했습니다.");
  const readOnly =
    name === "get_dashboard" ||
    name === "get_records" ||
    (name === "manage_formula" && (args.action === "list" || args.action === "catalog")) ||
    (name === "manage_supplements" && (args.action ?? "list") === "list") ||
    (name === "manage_vaccines" && (args.action ?? "schedule") === "schedule");
  if (!readOnly && text) noteAction(text);
  return (res.structuredContent ?? {}) as Record<string, unknown>;
}

// ------------------------------------------------------------------ model context

/**
 * What the person did in this screen, so Claude knows about it on the next turn
 * ("기저귀 방금 갈았어" right after logging one here shouldn't make a duplicate).
 * The host keeps only the latest update, so each update carries the recent actions.
 */
const actions: string[] = [];
function noteAction(text: string) {
  actions.push(text.split("\n")[0]!);
  if (actions.length > 8) actions.shift();
}

function syncModelContext(d: Dashboard) {
  if (!app.getHostCapabilities()?.updateModelContext || actions.length === 0 || !d.family) return;
  const lines = ["사용자가 베이비로그 기록 화면에서 직접 한 일 (이미 저장됨, 다시 기록하지 말 것):", ...actions.map((a) => `- ${a}`)];
  if (d.baby) {
    const last = (r: RecordRow | null) => (r ? `${r.local_date} ${r.local_time} ${recordText(r)}` : "없음");
    lines.push("", `현재 ${d.baby.name}: 마지막 수유 ${last(d.last.feeding)}, 마지막 기저귀 ${last(d.last.diaper)}, 최근 몸무게 ${last(d.last.weight)}`);
  }
  app.updateModelContext({ content: [{ type: "text", text: lines.join("\n") }] }).catch(() => {});
}

// ------------------------------------------------------------------ root

let pushData: (d: Dashboard) => void = () => {};
let pushReport: (v: RecordsView) => void = () => {};
let pendingData: Dashboard | null = null;
let pendingReport: RecordsView | null = null;
let pushFormula: (v: FormulaView) => void = () => {};
let pendingFormula: FormulaView | null = null;
let pushVaccines: (v: VaccinesView) => void = () => {};
let pendingVaccines: VaccinesView | null = null;
app.ontoolresult = (result) => {
  const sc = result.structuredContent as Record<string, unknown> | undefined;
  if (sc?.view === "formula") {
    // manage_formula opens the formula inventory
    pendingFormula = sc as unknown as FormulaView;
    pushFormula(pendingFormula);
  } else if (sc?.view === "vaccines") {
    // manage_vaccines opens the vaccination schedule
    pendingVaccines = sc as unknown as VaccinesView;
    pushVaccines(pendingVaccines);
  } else if (sc?.view === "records") {
    // get_records opens the feeding / diaper / weight report
    pendingReport = sc as unknown as RecordsView;
    pushReport(pendingReport);
  } else if (sc && "now" in sc) {
    pendingData = sc as unknown as Dashboard;
    pushData(pendingData);
  }
};
app.onhostcontextchanged = applyContext;

type Run = (fn: () => Promise<unknown>, after?: { baby?: string; date?: string }) => Promise<boolean>;

function Root() {
  const [data, setData] = useState<Dashboard | null>(pendingData);
  const [report, setReport] = useState<RecordsView | null>(pendingReport);
  const [formula, setFormula] = useState<FormulaView | null>(pendingFormula);
  const [vaccines, setVaccines] = useState<VaccinesView | null>(pendingVaccines);
  const [babyId, setBabyId] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pushData = (d) => {
      setData(d);
      if ("baby" in d && d.baby) setBabyId(d.baby.id);
    };
    pushReport = setReport;
    pushFormula = setFormula;
    pushVaccines = setVaccines;
    if (pendingData) pushData(pendingData);
    if (pendingReport) setReport(pendingReport);
    if (pendingFormula) setFormula(pendingFormula);
    if (pendingVaccines) setVaccines(pendingVaccines);
  }, []);

  async function reload(opts: { baby?: string; date?: string } = {}) {
    const baby = opts.baby ?? babyId;
    const date = opts.date ?? (data && data.family ? data.date : undefined);
    const d = (await call("get_dashboard", { ...(baby ? { baby } : {}), ...(date ? { date } : {}) })) as unknown as Dashboard;
    setData(d);
    if ("baby" in d && d.baby) setBabyId(d.baby.id);
    syncModelContext(d);
  }

  /** Run a mutation, then refresh. Errors show in an alert. */
  const run: Run = async (fn, after = {}) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await reload(after);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  async function openReport(args: ReportArgs) {
    setBusy(true);
    setError(null);
    try {
      setReport((await call("get_records", args)) as unknown as RecordsView);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  /** Run manage_formula and show the inventory it returns. */
  async function formulaAction(args: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      setFormula((await call("manage_formula", args)) as unknown as FormulaView);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Run manage_vaccines for a baby and show the schedule it returns. */
  async function vaccinesAction(baby: string, args: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      setVaccines((await call("manage_vaccines", { baby, ...args })) as unknown as VaccinesView);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Save the birthday asked for on the vaccination screen, then recompute the schedule. */
  async function saveBirth(baby: string, date: string) {
    setBusy(true);
    setError(null);
    try {
      await call("manage_family", { action: "update_baby", baby, birth_date: date });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
      return;
    }
    setBusy(false);
    await vaccinesAction(baby, {});
  }

  function closeVaccines() {
    setVaccines(null);
    run(async () => {});
  }

  /** Search the formula catalog without leaving the screen (errors just mean no results). */
  async function searchCatalog(query: string): Promise<CatalogItem[]> {
    try {
      return ((await call("manage_formula", { action: "catalog", query })) as unknown as FormulaView).catalog ?? [];
    } catch {
      return [];
    }
  }

  function closeFormula() {
    setFormula(null);
    // stock and products may have changed: refresh the home screen
    run(async () => {});
  }

  function closeReport() {
    setReport(null);
    run(async () => {}); // records may have been added in the chat meanwhile
  }

  const shared = !!data?.family && data.family.members.length > 1;

  // Which screen is up; report and formula sit "to the right" of home, so they slide in from the right and back out to it.
  const screen = report ? "report" : formula ? "formula" : vaccines ? "vaccines" : !data ? "loading" : data.family ? "home" : "setup";
  const depth = screen === "report" || screen === "formula" || screen === "vaccines" ? 1 : 0;
  const lastDepth = useRef(depth);
  const dir = depth >= lastDepth.current ? 1 : -1;
  useEffect(() => {
    lastDepth.current = depth;
  }, [depth]);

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
          <AnimatePresence initial={false}>
            {error && (
              <m.div
                key="error"
                initial={{ opacity: 0, y: -12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1, x: [0, -6, 6, -3, 3, 0], transition: { ...SPRING, x: { duration: 0.4, delay: 0.1 } } }}
                exit={{ opacity: 0, y: -8, transition: { duration: 0.15 } }}
              >
                <Alert variant="destructive" onClick={() => setError(null)}>
                  <AlertCircle />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              </m.div>
            )}
          </AnimatePresence>
          <AnimatePresence mode="wait" custom={dir}>
            <m.div
              key={screen}
              custom={dir}
              variants={SCREEN}
              initial="enter"
              animate="center"
              exit="exit"
              className="flex flex-col gap-4"
            >
              {report ? (
                <Report v={report} shared={shared} open={openReport} onBack={closeReport} />
              ) : formula ? (
                <FormulaScreen v={formula} act={formulaAction} search={searchCatalog} onBack={closeFormula} />
              ) : vaccines ? (
                <VaccinesScreen
                  v={vaccines}
                  act={(args) => vaccinesAction(vaccines.baby.id, args)}
                  saveBirth={(date) => saveBirth(vaccines.baby.id, date)}
                  onBack={closeVaccines}
                />
              ) : !data ? (
                <Loading />
              ) : data.family ? (
                <Home
                  data={data}
                  run={run}
                  reload={reload}
                  openReport={openReport}
                  openFormula={() => formulaAction({ action: "list" })}
                  openVaccines={(baby) => vaccinesAction(baby, {})}
                />
              ) : (
                <Setup name={data.me.name} run={run} />
              )}
            </m.div>
          </AnimatePresence>
        </main>
      </MotionConfig>
    </LazyMotion>
  );
}

const SCREEN = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 28 }),
  center: { opacity: 1, x: 0, transition: { x: SOFT, opacity: { duration: 0.2 } } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -20, transition: { duration: 0.14, ease: EASE_OUT } }),
};

function Loading() {
  return (
    <div className="grid gap-3 py-2" aria-label="불러오는 중">
      {[0, 1, 2].map((i) => (
        <m.div
          key={i}
          className={cn("bg-muted rounded-xl", i === 0 ? "h-10 w-1/3" : i === 1 ? "h-24" : "h-48")}
          animate={{ opacity: [0.5, 1, 0.5] }}
          transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.15 }}
        />
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ setup

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-2">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function Setup({ name, run }: { name: string | null; run: Run }) {
  const [babyName, setBabyName] = useState("");
  const [birth, setBirth] = useState("");
  const [code, setCode] = useState("");
  return (
    <>
      <header className="grid justify-items-center gap-2 pt-2 text-center">
        <img src={markUrl} alt="" width={61} height={64} className="h-16 w-auto" />
        <h1 className="text-2xl font-semibold tracking-tight">베이비로그</h1>
        <p className="text-muted-foreground text-sm">{name ? `${name}님, ` : ""}수유와 기저귀를 가족과 함께 기록해요.</p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>새로 시작</CardTitle>
          <CardDescription>아기를 등록하면 가족이 만들어져요.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Field label="아기 이름">
            <Input className="h-11" value={babyName} onChange={(e) => setBabyName(e.target.value)} placeholder="아기 이름" />
          </Field>
          <Field label="생일 (선택)">
            <Input className="h-11" type="date" value={birth} onChange={(e) => setBirth(e.target.value)} />
          </Field>
        </CardContent>
        <CardFooter>
          <Button
            size="xl"
            className="w-full"
            disabled={!babyName.trim()}
            onClick={() =>
              run(() =>
                call("manage_family", { action: "create", baby_name: babyName.trim(), ...(birth ? { birth_date: birth } : {}) }),
              )
            }
          >
            시작하기
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>초대 코드로 참여</CardTitle>
          <CardDescription>가족에게 받은 8자리 코드를 넣으세요.</CardDescription>
        </CardHeader>
        <CardContent>
          <Input
            className="h-11 text-center font-mono text-lg tracking-[0.3em] uppercase placeholder:font-sans placeholder:text-base placeholder:tracking-normal"
            value={code}
            maxLength={8}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="8자리 코드"
            aria-label="초대 코드"
          />
        </CardContent>
        <CardFooter>
          <Button
            size="xl"
            variant="outline"
            className="w-full"
            disabled={code.trim().length < 8}
            onClick={() => run(() => call("manage_family", { action: "join", code }))}
          >
            참여하기
          </Button>
        </CardFooter>
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ home

type Sheet = { mode: RecordType; edit?: RecordRow; supplement?: Supplement } | null;

const TYPE_NAME: Record<RecordType, string> = { feeding: "수유", diaper: "기저귀", weight: "몸무게", supplement: "영양제" };
const LOG_TOOL: Record<RecordType, string> = { feeding: "log_feeding", diaper: "log_diaper", weight: "log_weight", supplement: "manage_supplements" };
const TYPE_ICON: Record<RecordType, ReactNode> = { feeding: <Milk />, diaper: <Droplets />, weight: <Weight />, supplement: <Pill /> };

function summaryParts(s: Ready["summary"], kcal?: number | null): string[] {
  const ml = s.formula_ml + s.pumped_ml;
  return [
    `수유 ${s.feedings}회`,
    ...(ml ? [`${ml}ml`] : []),
    ...(kcal ? [`분유 ${kcal.toLocaleString("ko-KR")}kcal`] : []),
    ...(s.formula_cost ? [`분유 ${won(s.formula_cost)}`] : []),
    ...(s.breast_min ? [`직수 ${s.breast_min}분`] : []),
    `기저귀 ${s.diapers}회`,
    ...(s.dirty ? [`대변 ${s.dirty}`] : []),
    ...(s.weight_g != null ? [`몸무게 ${kg(s.weight_g)}`] : []),
  ];
}

function Home({
  data,
  run,
  reload,
  openReport,
  openFormula,
  openVaccines,
}: {
  data: Ready;
  run: Run;
  reload: (o?: { baby?: string; date?: string }) => Promise<void>;
  openReport: (a: ReportArgs) => void;
  openFormula: () => void;
  openVaccines: (baby: string) => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [sheet, setSheet] = useState<Sheet>(null);
  const [showFamily, setShowFamily] = useState(false);
  // Earlier day: the list slides in from the left; later day: from the right.
  const lastDate = useRef(data.date);
  const dayDir: 1 | -1 = data.date < lastDate.current ? -1 : 1;
  useEffect(() => {
    lastDate.current = data.date;
  }, [data.date]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const { baby, babies, last, summary, records, date, today } = data;
  const tz = data.family.timezone;
  const shared = data.family.members.length > 1;
  const products = data.formula?.products ?? [];
  const warnings = (data.formula?.alerts ?? []).filter((a) => a.kind !== "out_of_stock");

  if (!baby) return <FamilyPanel data={data} run={run} />;

  return (
    <>
      <m.header layout="position" className="flex min-h-11 items-center justify-between gap-2">
        {babies.length > 1 ? (
          <Tabs value={baby.id} onValueChange={(id) => run(async () => {}, { baby: id })}>
            <TabsList className="h-11">
              {babies.map((b) => (
                <TabsTrigger key={b.id} value={b.id} className="px-4 text-[15px]">
                  {b.name}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        ) : (
          <h1 className="text-2xl font-semibold tracking-tight">{baby.name}</h1>
        )}
        <div className="flex shrink-0 items-center">
          <Button variant="ghost" className="h-11 gap-1.5 px-2.5" onClick={() => openVaccines(baby.id)}>
            <Syringe />
            접종
          </Button>
          <Button variant="ghost" className="h-11 gap-1.5 px-2.5" onClick={openFormula}>
            <Package />
            분유
          </Button>
          <Button
            variant={showFamily ? "secondary" : "ghost"}
            className="h-11 gap-1.5 px-2.5"
            onClick={() => setShowFamily(!showFamily)}
            aria-expanded={showFamily}
          >
            <Users />
            가족
          </Button>
        </div>
      </m.header>
      {babies.length > 1 && <h1 className="sr-only">{baby.name}</h1>}
      <m.div layout="position" className="-mt-2">
        {baby.birth_date ? (
          <p className="text-muted-foreground text-sm tabular-nums">
            <SwapText text={babyAge(baby.birth_date, today) ?? `${baby.birth_date} 출생 예정`} />
          </p>
        ) : (
          <button
            type="button"
            className="text-muted-foreground hover:text-foreground -my-3 flex min-h-11 items-center gap-1 text-sm underline-offset-4 hover:underline"
            onClick={() => setShowFamily(true)}
          >
            생일을 등록하면 나이를 보여 줘요
            <ChevronRight className="size-4" />
          </button>
        )}
      </m.div>

      <AnimatePresence initial={false}>
        {showFamily && (
          <m.div
            key="family"
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98, transition: { duration: 0.15 } }}
            style={{ originY: 0 }}
          >
            <FamilyPanel data={data} run={run} />
          </m.div>
        )}
      </AnimatePresence>

      <m.div layout="position" className="grid grid-cols-2 gap-3">
        <LastCard icon={<Milk />} label="마지막 수유" rec={last.feeding} now={now} onOpen={() => openReport({ type: "feeding", days: 7, baby: baby.id })} />
        <LastCard icon={<Droplets />} label="마지막 기저귀" rec={last.diaper} now={now} onOpen={() => openReport({ type: "diaper", days: 7, baby: baby.id })} />
      </m.div>

      <AnimatePresence initial={false}>
        {warnings.length > 0 && (
          <m.button
            key="warning"
            layout="position"
            type="button"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
            whileTap={{ scale: 0.98 }}
            className="formula-warning bg-card hover:bg-muted/40 flex min-h-12 w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm"
            onClick={openFormula}
          >
            <AlertCircle className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              {warnings[0]!.text}
              {warnings.length > 1 && <span className="text-muted-foreground"> 외 {warnings.length - 1}건</span>}
            </span>
            <ChevronRight className="text-muted-foreground size-4 shrink-0" />
          </m.button>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {(data.vaccines?.length ?? 0) > 0 && (
          <m.button
            key="vaccine"
            layout="position"
            type="button"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
            whileTap={{ scale: 0.98 }}
            className="vaccine-due bg-card hover:bg-muted/40 flex min-h-12 w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm"
            onClick={() => openVaccines(baby.id)}
          >
            <Syringe className="text-primary size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              {data.vaccines![0]!.name} {data.vaccines![0]!.dose}차 접종 {data.vaccines![0]!.status === "overdue" ? "시기가 지났어요" : "시기예요"}
              {data.vaccines!.length > 1 && <span className="text-muted-foreground"> 외 {data.vaccines!.length - 1}건</span>}
            </span>
            <ChevronRight className="text-muted-foreground size-4 shrink-0" />
          </m.button>
        )}
      </AnimatePresence>

      <AnimatePresence mode="popLayout" initial={false}>
        {sheet ? (
          <m.div
            key={`form-${sheet.edit?.id ?? sheet.supplement?.id ?? sheet.mode}`}
            layout="position"
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97, transition: { duration: 0.16, ease: EASE_OUT } }}
            style={{ originY: 0 }}
          >
            <RecordForm
              sheet={sheet}
              last={sheet.mode === "supplement" ? null : last[sheet.mode]}
              supplements={data.supplements ?? []}
              tz={tz}
              date={date}
              today={today}
              products={products}
              openFormula={openFormula}
              onCancel={() => setSheet(null)}
              onSave={async (args) => {
                const ok = await run(() =>
                  sheet.edit
                    ? call("edit_record", { id: sheet.edit.id, ...args })
                    : call(LOG_TOOL[sheet.mode], { baby: baby.id, ...args }),
                );
                if (ok) setSheet(null);
              }}
              onDelete={
                sheet.edit
                  ? async () => {
                      const ok = await run(() => call("edit_record", { id: sheet.edit!.id, delete: true }));
                      if (ok) setSheet(null);
                    }
                  : undefined
              }
            />
          </m.div>
        ) : (
          <m.div
            key="actions"
            layout="position"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }}
            className="grid grid-cols-2 gap-3"
          >
            <TapButton size="xl" onClick={() => setSheet({ mode: "feeding" })}>
              <Milk />
              수유 기록
            </TapButton>
            <TapButton size="xl" onClick={() => setSheet({ mode: "diaper" })}>
              <Droplets />
              기저귀 기록
            </TapButton>
            <TapButton
              variant="outline"
              className="col-span-2 h-12 justify-start gap-2 px-4 text-[15px]"
              onClick={() => setSheet({ mode: "weight" })}
            >
              <Weight />
              몸무게 기록
              {last.weight?.weight_g != null && (
                <span className="text-muted-foreground ml-auto text-sm font-normal tabular-nums">
                  {kg(last.weight.weight_g)} · {ago(last.weight.at, now)}
                </span>
              )}
            </TapButton>
          </m.div>
        )}
      </AnimatePresence>

      {!sheet && !!data.supplements?.length && (
        <SupplementCard
          list={data.supplements}
          records={records}
          title={date === today ? "오늘 영양제" : "이 날 영양제"}
          onGive={(s) =>
            // An earlier day needs its time asked; today it is now.
            date === today
              ? run(() => call("manage_supplements", { action: "log", supplement: s.id, baby: baby.id }))
              : setSheet({ mode: "supplement", supplement: s })
          }
          onOpen={(r) => setSheet({ mode: "supplement", edit: r })}
        />
      )}

      <MCard layout="position" className="gap-0 overflow-hidden py-0">
        <div className="flex items-center justify-between px-2 pt-2">
          <TapButton variant="ghost" size="icon-lg" onClick={() => reload({ date: shiftDate(date, -1) })} aria-label="이전 날">
            <ChevronLeft className="size-5" />
          </TapButton>
          <SwapText text={fmtDate(date, today)} dir={dayDir} className="text-[15px] font-semibold" />
          <TapButton
            variant="ghost"
            size="icon-lg"
            disabled={date >= today}
            onClick={() => reload({ date: shiftDate(date, 1) })}
            aria-label="다음 날"
          >
            <ChevronRight className="size-5" />
          </TapButton>
        </div>
        <m.div layout className="flex flex-wrap justify-center gap-1.5 px-4 pt-1 pb-3">
          <AnimatePresence mode="popLayout" initial={false}>
            {summaryParts(summary, data.nutrition?.kcal).map((p) => (
              <m.span
                key={p}
                layout
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.12 } }}
              >
                <Badge variant="secondary" className="font-normal">
                  {p}
                </Badge>
              </m.span>
            ))}
          </AnimatePresence>
        </m.div>
        <Separator />
        <AnimatePresence mode="popLayout" initial={false} custom={dayDir}>
          <m.div
            key={date}
            custom={dayDir}
            variants={DAY}
            initial="enter"
            animate="center"
            exit="exit"
          >
            <DayRecords records={records} shared={shared} onOpen={(r) => setSheet({ mode: r.type, edit: r })} />
          </m.div>
        </AnimatePresence>
      </MCard>
    </>
  );
}

/** The day's supplements: which were given and when, and a button that logs the usual dose. */
function SupplementCard({ list, records, title, onGive, onOpen }: {
  list: Supplement[];
  records: RecordRow[];
  title: string;
  onGive: (s: Supplement) => void;
  onOpen: (r: RecordRow) => void;
}) {
  return (
    <MCard layout="position" className="supplements gap-0 overflow-hidden py-0">
      <h2 className="text-muted-foreground flex items-center gap-1.5 px-4 pt-3 pb-1 text-xs font-medium [&_svg]:size-3.5">
        <Pill />
        {title}
      </h2>
      <ul className="divide-y">
        {list.map((s) => {
          const given = records.filter((r) => r.supplement_id === s.id); // newest first
          const label = `${s.name} ${s.serving}${s.unit}`;
          return (
            <li key={s.id} className="flex min-h-14 items-center gap-2 py-1 pr-2 pl-4">
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-[15px]">{s.name}</span>
                <span className="text-muted-foreground text-xs">
                  1회 {s.serving}
                  {s.unit}
                </span>
              </span>
              {given.length > 0 ? (
                <>
                  <TapButton variant="ghost" className="h-11 gap-1.5 px-3 tabular-nums" onClick={() => onOpen(given[0]!)} aria-label={`${s.name} ${given[0]!.local_time} 기록 수정`}>
                    <Check className="text-primary" />
                    {given[0]!.local_time}
                    {given.length > 1 && ` 외 ${given.length - 1}회`}
                  </TapButton>
                  <TapButton variant="ghost" size="icon-lg" className="size-11" onClick={() => onGive(s)} aria-label={`${label} 더 먹임`}>
                    <Plus />
                  </TapButton>
                </>
              ) : (
                <TapButton variant="outline" className="h-11 px-4" onClick={() => onGive(s)} aria-label={`${label} 먹임`}>
                  먹임
                </TapButton>
              )}
            </li>
          );
        })}
      </ul>
    </MCard>
  );
}

const MCard = m.create(Card);
const MButton = m.create(Button);
/** A button that gives a little under the finger. */
function TapButton(props: ComponentProps<typeof MButton>) {
  return <MButton whileTap={{ scale: 0.95 }} {...props} />;
}

const DAY = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 40 }),
  center: { opacity: 1, x: 0, transition: { x: SOFT, opacity: { duration: 0.18 } } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -40, transition: { duration: 0.14 } }),
};

/**
 * The day's records. Rows come in one after another when the day opens; after
 * that a new record unfolds at its place with a short highlight, and a deleted
 * one folds away.
 */
function DayRecords({ records, shared, onOpen }: { records: RecordRow[]; shared: boolean; onOpen: (r: RecordRow) => void }) {
  const seen = useRef<Set<string> | null>(null);
  const first = seen.current === null;
  const known = seen.current ?? new Set<string>();
  useEffect(() => {
    seen.current = new Set(records.map((r) => r.id));
  }, [records]);

  if (records.length === 0) {
    return (
      <m.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-muted-foreground py-8 text-center text-sm">
        기록이 없어요
      </m.p>
    );
  }
  return (
    <ul className="divide-y">
      <AnimatePresence initial={false}>
        {records.map((r, i) => {
          const fresh = !first && !known.has(r.id);
          return (
            <m.li
              key={r.id}
              layout="position"
              {...(first ? listItem(i) : { initial: fresh ? { opacity: 0, height: 0 } : false, animate: { opacity: 1, height: "auto" } })}
              exit={{ opacity: 0, height: 0, transition: { duration: 0.22, ease: EASE_OUT } }}
              className="relative overflow-hidden"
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
              <m.button
                type="button"
                whileTap={{ scale: 0.98 }}
                className="row hover:bg-muted/50 focus-visible:bg-muted/50 relative flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left transition-colors outline-none"
                onClick={() => onOpen(r)}
                aria-label={`${r.local_time} 기록 수정`}
              >
                <time className="text-muted-foreground w-11 shrink-0 text-sm tabular-nums">{r.local_time}</time>
                <span className="text-muted-foreground shrink-0 [&_svg]:size-4">{TYPE_ICON[r.type]}</span>
                <span className="min-w-0 flex-1 text-[15px]">
                  {recordText(r)}
                  {r.memo && <span className="text-muted-foreground"> · {r.memo}</span>}
                </span>
                {shared && r.created_by_name && <span className="text-muted-foreground shrink-0 text-xs">{r.created_by_name}</span>}
                <ChevronRight className="text-muted-foreground size-4 shrink-0" />
              </m.button>
            </m.li>
          );
        })}
      </AnimatePresence>
    </ul>
  );
}

function LastCard({ icon, label, rec, now, onOpen }: { icon: ReactNode; label: string; rec: RecordRow | null; now: number; onOpen: () => void }) {
  return (
    <MCard
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.97 }}
      className="last hover:bg-muted/40 focus-visible:ring-ring/50 relative cursor-pointer gap-1 overflow-hidden px-4 py-4 text-left transition-colors outline-none focus-visible:ring-[3px]"
      role="button"
      tabIndex={0}
      aria-label={`${label} · 일별 기록 보기`}
      onClick={onOpen}
      onKeyDown={(e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
    >
      <div className="text-muted-foreground flex items-center justify-between gap-1.5 text-xs font-medium [&_svg]:size-3.5">
        <span className="flex items-center gap-1.5">
          {icon}
          {label}
        </span>
        <ChevronRight className="opacity-60" />
      </div>
      <AnimatePresence mode="popLayout" initial={false}>
        {rec ? (
          // keyed by the record: a newer one slides in and the card flashes once
          <m.div key={rec.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -14 }} className="grid gap-1">
            <SwapText text={ago(rec.at, now)} className="text-xl font-semibold tracking-tight" />
            <div className="text-muted-foreground text-xs leading-snug">
              {rec.local_time} · {recordText(rec)}
            </div>
          </m.div>
        ) : (
          <m.div key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-muted-foreground pt-1 text-sm">
            기록 없음
          </m.div>
        )}
      </AnimatePresence>
      <Flash trigger={rec?.id ?? null} />
    </MCard>
  );
}

/** A short tint over a card when `trigger` changes after the first render (a new last record). */
function Flash({ trigger }: { trigger: string | null }) {
  const first = useRef(trigger);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (trigger !== first.current) setN((x) => x + 1);
    first.current = trigger;
  }, [trigger]);
  if (n === 0) return null;
  return (
    <m.span
      key={n}
      aria-hidden="true"
      className="bg-primary/15 pointer-events-none absolute inset-0"
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{ duration: 1.2, ease: "easeOut" }}
    />
  );
}

// ------------------------------------------------------------------ form

function Segmented<T extends string>({
  value,
  options,
  onChange,
  allowEmpty = false,
  label,
}: {
  value: T | null;
  options: Record<T, string>;
  onChange: (v: T | null) => void;
  allowEmpty?: boolean;
  label: string;
}) {
  const group = useGroupId();
  return (
    <ToggleGroup
      type="single"
      aria-label={label}
      value={value ?? ""}
      onValueChange={(v) => (v ? onChange(v as T) : allowEmpty && onChange(null))}
      className="bg-muted w-full gap-[3px] rounded-lg p-[3px]"
    >
      {(Object.keys(options) as T[]).map((k) => (
        <ToggleGroupItem
          key={k}
          value={k}
          className="text-muted-foreground data-[state=on]:text-foreground relative h-10 rounded-md text-[15px] transition-colors first:rounded-md last:rounded-md hover:bg-transparent data-[state=on]:bg-transparent data-[state=on]:font-semibold"
        >
          {value === k && <SegmentPill group={group} />}
          <span className="relative">{options[k]}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function Stepper({ value, step, unit, label, onChange }: { value: number; step: number; unit: string; label: string; onChange: (v: number) => void }) {
  // Bumps the number up or down when a +/- button changes it (typing does not move it).
  const [bump, setBump] = useState({ n: 0, dir: 0 });
  const change = (v: number) => {
    setBump((b) => ({ n: b.n + 1, dir: Math.sign(v - value) }));
    onChange(v);
  };
  return (
    <div className="stepper flex items-center justify-between gap-2">
      <TapButton type="button" variant="outline" size="icon-lg" className="rounded-full" whileTap={{ scale: 0.85 }} onClick={() => change(Math.max(0, value - step))} aria-label="줄이기">
        <Minus />
      </TapButton>
      <label className="flex flex-1 items-baseline justify-center gap-1">
        <m.input
          key={bump.n}
          initial={bump.n ? { y: bump.dir * -10, opacity: 0.4, scale: 0.94 } : false}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          transition={SPRING}
          type="number"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
          className="w-24 bg-transparent text-right text-4xl font-semibold tracking-tight tabular-nums outline-none"
          aria-label={label}
        />
        <span className="text-muted-foreground text-base">{unit}</span>
      </label>
      <TapButton type="button" variant="outline" size="icon-lg" className="rounded-full" whileTap={{ scale: 0.85 }} onClick={() => change(value + step)} aria-label="늘리기">
        <Plus />
      </TapButton>
    </div>
  );
}

/** Weight in kg: typed with a decimal keypad, or nudged by 50 g; shows the change from the last weighing. */
function WeightField({ value, onChange, prevG, valid }: { value: string; onChange: (v: string) => void; prevG: number | null; valid: boolean }) {
  const [bump, setBump] = useState({ n: 0, dir: 0 });
  const g = Math.round(Number(value.replace(",", ".")) * 1000);
  const nudge = (d: number) => {
    const base = Number.isFinite(g) && g > 0 ? g : (prevG ?? 3500);
    setBump((b) => ({ n: b.n + 1, dir: Math.sign(d) }));
    onChange(String(Math.max(300, base + d) / 1000));
  };
  const delta = valid && prevG != null ? g - prevG : null;
  return (
    <div className="grid gap-2">
      <div className="stepper flex items-center justify-between gap-2">
        <TapButton type="button" variant="outline" size="icon-lg" className="rounded-full" whileTap={{ scale: 0.85 }} onClick={() => nudge(-50)} aria-label="50g 줄이기">
          <Minus />
        </TapButton>
        <label className="flex flex-1 items-baseline justify-center gap-1">
          <m.input
            key={bump.n}
            initial={bump.n ? { y: bump.dir * -10, opacity: 0.4, scale: 0.94 } : false}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            transition={SPRING}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            placeholder="0.00"
            onChange={(ev) => onChange(ev.target.value.replace(/[^0-9.,]/g, ""))}
            className="placeholder:text-muted-foreground/50 w-28 bg-transparent text-right text-4xl font-semibold tracking-tight tabular-nums outline-none"
            aria-label="몸무게 (kg)"
            aria-invalid={value !== "" && !valid}
          />
          <span className="text-muted-foreground text-base">kg</span>
        </label>
        <TapButton type="button" variant="outline" size="icon-lg" className="rounded-full" whileTap={{ scale: 0.85 }} onClick={() => nudge(50)} aria-label="50g 늘리기">
          <Plus />
        </TapButton>
      </div>
      <p className="text-muted-foreground text-center text-xs tabular-nums">
        <SwapText
          text={
            value !== "" && !valid
              ? "0.3 ~ 30kg 사이로 적어 주세요"
              : delta != null && prevG != null
                ? `지난번 ${kg(prevG)}보다 ${gramsDelta(delta)}`
                : "kg 단위, 소수점 두 자리까지"
          }
        />
      </p>
    </div>
  );
}

const OTHER_SIDE: Record<Side, Side> = { left: "right", right: "left", both: "both" };

function RecordForm(props: {
  sheet: NonNullable<Sheet>;
  last: RecordRow | null;
  tz: string;
  date: string;
  today: string;
  products: FormulaProduct[];
  supplements: Supplement[];
  openFormula: () => void;
  onCancel: () => void;
  onSave: (args: Record<string, unknown>) => void;
  onDelete?: () => void;
}) {
  const { sheet, tz, date, today } = props;
  const e = sheet.edit;
  // A new feeding starts like the last one (same kind and amount, the other breast),
  // so the usual case is one tap on 저장.
  const prev = e ? null : props.last;
  const [time, setTime] = useState(e?.local_time ?? nowHM(tz));
  const [memo, setMemo] = useState(e?.memo ?? "");
  const [feedKind, setFeedKind] = useState<FeedKind>(e?.feed_kind ?? prev?.feed_kind ?? "formula");
  const [side, setSide] = useState<Side | null>(e ? e.side : prev?.side ? OTHER_SIDE[prev.side] : null);
  const [ml, setMl] = useState(e?.amount_ml ?? prev?.amount_ml ?? 120);
  const [minutes, setMinutes] = useState(e?.duration_min ?? prev?.duration_min ?? 15);
  // The formula used last time (or the most recently used product), if it is still on the list.
  const known = (id: string | null | undefined) => (id && props.products.some((p) => p.id === id) ? id : null);
  const [formulaId, setFormulaId] = useState<string | null>(
    e ? e.formula_product_id : (known(prev?.formula_product_id) ?? props.products[0]?.id ?? null),
  );
  const [diaperKind, setDiaperKind] = useState<DiaperKind>(e?.diaper_kind ?? "wet");
  // kilograms as typed ("6.24"); a new weighing starts from the last one
  const startG = e?.weight_g ?? prev?.weight_g ?? null;
  const [weight, setWeight] = useState(startG != null ? String(startG / 1000) : "");
  const weightKg = Number(weight.replace(",", "."));
  const weightOk = weight.trim() !== "" && Number.isFinite(weightKg) && weightKg >= 0.3 && weightKg <= 30;
  const [color, setColor] = useState<string | null>(e?.stool_color ?? null);
  const [texture, setTexture] = useState<string | null>(e?.stool_texture ?? null);
  const supplementId = e?.supplement_id ?? sheet.supplement?.id ?? null;
  const supplement = props.supplements.find((s) => s.id === supplementId);
  const [dose, setDose] = useState(e?.dose ?? sheet.supplement?.serving ?? 1);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const recordDate = e?.local_date ?? (date === today ? null : date);

  function save() {
    const at = recordDate ? `${recordDate}T${time}` : time;
    const clear = e ? null : undefined; // when editing, null clears a field
    const base: Record<string, unknown> = { at, memo: memo.trim() || clear };
    if (sheet.mode === "feeding") {
      const breast = feedKind === "breast";
      props.onSave({
        ...base,
        kind: feedKind,
        side: breast ? side : clear,
        amount_ml: breast ? clear : ml,
        duration_min: breast ? minutes : clear,
        formula: feedKind === "formula" && formulaId ? formulaId : clear,
      });
    } else if (sheet.mode === "weight") {
      if (!weightOk) return;
      props.onSave({ ...base, weight_kg: Math.round(weightKg * 1000) / 1000 });
    } else if (sheet.mode === "supplement") {
      if (dose > 0) props.onSave({ ...base, dose, ...(e ? {} : { action: "log", supplement: supplementId }) });
    } else {
      const stool = diaperKind !== "wet";
      props.onSave({ ...base, kind: diaperKind, stool_color: stool ? color : clear, stool_texture: stool ? texture : clear });
    }
  }

  return (
    <Card className="gap-5">
      <CardHeader>
        <CardTitle className="text-lg">
          {sheet.mode === "supplement" ? (e?.supplement_name ?? supplement?.name ?? TYPE_NAME.supplement) : TYPE_NAME[sheet.mode]} {e ? "수정" : "기록"}
        </CardTitle>
        <CardAction>
          <Button variant="ghost" size="icon-lg" className="-mt-2 -mr-3" onClick={props.onCancel} aria-label="닫기">
            <X className="size-5" />
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="grid gap-4">
        {sheet.mode === "feeding" ? (
          <>
            <Segmented label="수유 종류" value={feedKind} options={FEED} onChange={(v) => v && setFeedKind(v)} />
            <Collapse show={feedKind === "breast"}>
              <Segmented label="방향" value={side} options={SIDE} onChange={setSide} allowEmpty />
            </Collapse>
            <Collapse show={feedKind === "formula"}>
              {props.products.length > 0 ? (
                <ToggleGroup
                  type="single"
                  aria-label="분유 제품"
                  value={formulaId ?? ""}
                  onValueChange={(v) => setFormulaId(v || null)}
                  className="products w-full flex-wrap justify-start gap-2"
                >
                  {props.products.map((p) => (
                    <ToggleGroupItem
                      key={p.id}
                      value={p.id}
                      className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:border-primary h-11 flex-none rounded-full border px-4 text-[15px] transition-[background-color,color,border-color,scale] first:rounded-full last:rounded-full active:scale-95"
                    >
                      {p.name}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              ) : (
                <Button type="button" variant="ghost" className="text-muted-foreground h-11 justify-start" onClick={props.openFormula}>
                  <Package />
                  분유 제품 등록하기
                  <ChevronRight className="ml-auto" />
                </Button>
              )}
            </Collapse>
            <AnimatePresence mode="popLayout" initial={false}>
              <m.div
                key={feedKind === "breast" ? "min" : "ml"}
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16, transition: { duration: 0.12 } }}
              >
                {feedKind === "breast" ? (
                  <Stepper value={minutes} step={5} unit="분" label="시간 (분)" onChange={setMinutes} />
                ) : (
                  <Stepper value={ml} step={10} unit="ml" label="양 (ml)" onChange={setMl} />
                )}
              </m.div>
            </AnimatePresence>
          </>
        ) : sheet.mode === "weight" ? (
          <WeightField value={weight} onChange={setWeight} prevG={e ? null : (prev?.weight_g ?? null)} valid={weightOk} />
        ) : sheet.mode === "supplement" ? (
          <Stepper value={dose} step={Math.min(1, supplement?.serving ?? 1)} unit={e?.supplement_unit ?? supplement?.unit ?? ""} label="먹인 양" onChange={(v) => setDose(Math.round(v * 100) / 100)} />
        ) : (
          <>
            <Segmented label="기저귀" value={diaperKind} options={DIAPER} onChange={(v) => v && setDiaperKind(v)} />
            <Collapse show={diaperKind !== "wet"}>
              <div className="grid gap-4">
                <div className="grid gap-2">
                  <ToggleGroup
                    type="single"
                    aria-label="대변 색"
                    value={color ?? ""}
                    onValueChange={(v) => setColor(v || null)}
                    className="swatches w-full justify-between"
                  >
                    {Object.entries(COLORS).map(([k, [label, hex]]) => (
                      <ToggleGroupItem
                        key={k}
                        value={k}
                        aria-label={label}
                        title={label}
                        style={{ background: hex }}
                        className="ring-offset-background data-[state=on]:ring-foreground size-11 min-w-11 flex-none rounded-full border border-black/10 p-0 transition-[scale,box-shadow] duration-200 first:rounded-full last:rounded-full active:scale-90 data-[state=on]:scale-110 data-[state=on]:ring-2 data-[state=on]:ring-offset-2"
                      />
                    ))}
                  </ToggleGroup>
                  <p className="swatch-label text-muted-foreground text-center text-xs">
                    <SwapText text={color ? COLORS[color as keyof typeof COLORS][0] : "변 색 (선택)"} />
                  </p>
                </div>
                <Segmented label="변 상태" value={texture as keyof typeof TEXTURES | null} options={TEXTURES} onChange={setTexture} allowEmpty />
              </div>
            </Collapse>
          </>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label={recordDate ? `${recordDate.slice(5).replace("-", "/")} 시각` : "시각"}>
            <Input className="h-11" type="time" value={time} onChange={(ev) => setTime(ev.target.value)} />
          </Field>
          <Field label="메모">
            <Input className="h-11" value={memo} onChange={(ev) => setMemo(ev.target.value)} placeholder="선택" />
          </Field>
        </div>
      </CardContent>

      <CardFooter className="gap-3">
        {props.onDelete && (
          <TapButton
            type="button"
            size="xl"
            variant={confirmDelete ? "destructive" : "outline"}
            className="flex-1"
            animate={confirmDelete ? { x: [0, -5, 5, -3, 3, 0] } : { x: 0 }}
            transition={{ x: { duration: 0.35 } }}
            onClick={() => (confirmDelete ? props.onDelete!() : setConfirmDelete(true))}
          >
            <Trash2 />
            <SwapText text={confirmDelete ? "정말 삭제" : "삭제"} />
          </TapButton>
        )}
        <TapButton type="button" size="xl" className="flex-1" onClick={save} disabled={(sheet.mode === "weight" && !weightOk) || (sheet.mode === "supplement" && !(dose > 0))}>
          저장
        </TapButton>
      </CardFooter>
    </Card>
  );
}

// ------------------------------------------------------------------ family

/** A baby's name and age, with the birth date to set or correct. */
function BabyRow({ baby, today, run }: { baby: Ready["babies"][number]; today: string; run: Run }) {
  const [birth, setBirth] = useState(baby.birth_date ?? "");
  useEffect(() => setBirth(baby.birth_date ?? ""), [baby.birth_date]);
  const changed = birth !== "" && birth !== baby.birth_date;
  const age = baby.birth_date ? babyAge(baby.birth_date, today) : null;
  return (
    <li className="grid gap-2 rounded-lg border p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[15px] font-semibold">{baby.name}</span>
        <span className="text-muted-foreground text-xs tabular-nums">{age ?? (baby.birth_date ? "" : "생일 미등록")}</span>
      </div>
      <div className="flex gap-2">
        <Input
          className="h-11 flex-1"
          type="date"
          max={today}
          value={birth}
          onChange={(e) => setBirth(e.target.value)}
          aria-label={`${baby.name} 생일`}
        />
        <AnimatePresence initial={false}>
          {changed && (
            <MButton
              key="save"
              className="h-11"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.12 } }}
              whileTap={{ scale: 0.95 }}
              onClick={() => run(() => call("manage_family", { action: "update_baby", baby: baby.id, birth_date: birth }))}
            >
              저장
            </MButton>
          )}
        </AnimatePresence>
      </div>
    </li>
  );
}

function FamilyPanel({ data, run }: { data: Ready; run: Run }) {
  const [invite, setInvite] = useState<{ code: string; expires_at: string } | null>(null);
  const [newBaby, setNewBaby] = useState("");
  const [newBirth, setNewBirth] = useState("");
  return (
    <Card className="gap-5">
      <CardHeader>
        <CardTitle className="text-lg">{data.family.name}</CardTitle>
        <CardDescription>구성원 {data.family.members.length}명 · {data.family.timezone}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <ul className="divide-y rounded-lg border">
          {data.family.members.map((m, i) => (
            <li key={i} className="flex min-h-11 items-center justify-between gap-2 px-3 py-2 text-[15px]">
              <span className="truncate">{m.name ?? m.email ?? "?"}</span>
              <Badge variant={m.role === "owner" ? "default" : "secondary"}>{m.role === "owner" ? "관리자" : "구성원"}</Badge>
            </li>
          ))}
        </ul>

        <AnimatePresence mode="popLayout" initial={false}>
          {invite ? (
            <m.div
              key="code"
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              className="invite bg-muted grid justify-items-center gap-1 rounded-lg p-4"
            >
              <strong className="font-mono text-2xl font-semibold tracking-[0.3em]" aria-label={invite.code}>
                {[...invite.code].map((ch, i) => (
                  <m.span
                    key={i}
                    aria-hidden="true"
                    className="inline-block"
                    initial={{ opacity: 0, y: 12, rotateX: -90 }}
                    animate={{ opacity: 1, y: 0, rotateX: 0 }}
                    transition={{ ...SPRING, delay: 0.08 + i * 0.05 }}
                  >
                    {ch}
                  </m.span>
                ))}
              </strong>
              <m.span initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.55 } }} className="text-muted-foreground text-xs">
                {invite.expires_at}까지 · 1회용
              </m.span>
            </m.div>
          ) : (
            <TapButton
              key="make"
              exit={{ opacity: 0, scale: 0.94 }}
              size="xl"
              variant="outline"
              onClick={() =>
                run(async () => setInvite((await call("manage_family", { action: "invite" })) as { code: string; expires_at: string }))
              }
            >
              <UserPlus />
              초대 코드 만들기
            </TapButton>
          )}
        </AnimatePresence>

        <Separator />

        <div className="grid gap-3">
          <h3 className="font-semibold">아기</h3>
          <ul className="grid gap-3">
            {data.babies.map((b) => (
              <BabyRow key={b.id} baby={b} today={data.today} run={run} />
            ))}
          </ul>
        </div>

        <Separator />

        <div className="grid gap-3">
          <h3 className="font-semibold">아기 추가</h3>
          <Input className="h-11" value={newBaby} onChange={(e) => setNewBaby(e.target.value)} placeholder="이름" aria-label="아기 이름" />
          <Input className="h-11" type="date" value={newBirth} onChange={(e) => setNewBirth(e.target.value)} aria-label="생일 (선택)" />
          <Button
            size="xl"
            variant="secondary"
            disabled={!newBaby.trim()}
            onClick={async () => {
              const ok = await run(() =>
                call("manage_family", { action: "add_baby", baby_name: newBaby.trim(), ...(newBirth ? { birth_date: newBirth } : {}) }),
              );
              if (ok) {
                setNewBaby("");
                setNewBirth("");
              }
            }}
          >
            추가
          </Button>
        </div>
      </CardContent>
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
    // The host normally sends the show_baby_log result right after connecting; fetch only if it doesn't.
    for (let i = 0; i < 15 && !pendingData && !pendingReport && !pendingFormula && !pendingVaccines; i++) await new Promise((r) => setTimeout(r, 100));
    if (!pendingData && !pendingReport && !pendingFormula && !pendingVaccines) {
      const d = (await call("get_dashboard", {})) as unknown as Dashboard;
      pendingData = d;
      pushData(d);
    }
  })
  .catch((e) => console.error(e));
