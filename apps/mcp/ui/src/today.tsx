import { AlertCircle, ClipboardList, Syringe } from "lucide-react";
import { useEffect, useState } from "react";
import { NavRow } from "@babylog/report/nav";
import { NowPanel } from "@babylog/report/now";
import { Button } from "@babylog/ui/components/button";
import { Input } from "@babylog/ui/components/input";
import { Tabs, TabsList, TabsTrigger } from "@babylog/ui/components/tabs";
import { cn } from "@babylog/ui/utils";
import { call } from "./app";
import { babyAge, shortDate } from "./labels";
import { Collapse } from "./motion";
import { Recorder } from "./recorder";
import { Unit } from "./sheet";
import type { PageProps } from "./types";

/** Now: how long since the last feeding and diaper with what today has come to, and the buttons for a new record. */
export function TodayPage({ data, run, load, open }: PageProps) {
  // Elapsed times move on.
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const due = data.vaccines;
  const warnings = data.formula.alerts.filter((a) => a.kind !== "out_of_stock");
  const more = (n: number) => (n > 1 ? `외 ${n - 1}건` : undefined);
  const { today } = data;
  const baby = data.baby!;
  return (
    <Unit id="today" title={baby.name} aside={baby.birth_date && (babyAge(baby.birth_date, today) ?? `${baby.birth_date} 출생 예정`)}>
      <BabyHeader data={data} run={run} load={load} />
      <NowPanel className="rounded-none border-0 shadow-none" last={{ feeding: data.last?.feeding ?? null, diaper: data.last?.diaper ?? null }} usual={data.usual} today={data.today_summary} />
      <div className="border-t px-4 py-4">
        <Recorder data={data} run={run} date={today} />
      </div>
      <div className="links divide-y border-t">
        {due.length > 0 && (
          <NavRow
            page="vaccines"
            go={() => open("vaccines")}
            icon={<Syringe className={cn(due[0]!.status === "overdue" && "text-destructive")} />}
            title={`${due[0]!.name} ${due[0]!.dose}차 접종 ${due[0]!.status === "overdue" ? "시기가 지났어요" : "시기예요"}`}
            summary={more(due.length)}
          />
        )}
        {warnings.length > 0 && <NavRow page="formula" go={() => open("formula")} icon={<AlertCircle className="text-destructive" />} title={warnings[0]!.text.replace(/\d{4}-\d{2}-\d{2}/g, (d) => shortDate(d, today))} summary={more(warnings.length)} />}
        {/* How often, which the rows above leave out: the same two counts as the web's home. */}
        <NavRow
          page="records"
          go={() => open("records")}
          icon={<ClipboardList />}
          title="오늘 기록"
          summary={
            <span data-count={data.date === today ? data.records.length : undefined}>
              수유 {data.today_summary.feedings}회 · 기저귀 {data.today_summary.diapers}회
            </span>
          }
        />
      </div>
    </Unit>
  );
}

export function Waiting({ className }: { className?: string }) {
  return <div className={cn("bg-muted h-24 animate-pulse rounded-lg", className)} aria-label="불러오는 중" />;
}

/** Switches between babies, when there is more than one. */
export function BabyTabs({ data, load, className }: Pick<PageProps, "data" | "load"> & { className?: string }) {
  if (data.babies.length < 2) return null;
  return (
    <Tabs value={data.baby!.id} onValueChange={(id) => load({ baby: id })} className={className}>
      <TabsList>
        {data.babies.map((b) => (
          <TabsTrigger key={b.id} value={b.id}>
            {b.name}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** Above now: the babies to switch between, and the birth date asked for right here when it is missing. */
export function BabyHeader({ data, run, load }: Pick<PageProps, "data" | "run" | "load">) {
  const { today } = data;
  const baby = data.baby!;
  const [asking, setAsking] = useState(false);
  const [birth, setBirth] = useState("");
  if (data.babies.length < 2 && baby.birth_date) return null;
  return (
    <div className="baby grid gap-2 border-b px-4 py-2">
      <BabyTabs data={data} load={load} />
      {!baby.birth_date && (
        <>
          <button type="button" aria-expanded={asking} className="text-muted-foreground min-h-11 justify-self-start text-[13px] underline underline-offset-4" onClick={() => setAsking(!asking)}>
            생일 등록하기
          </button>
          <Collapse show={asking}>
            <div className="flex gap-2 p-1">
              <Input className="h-11 flex-1" type="date" max={today} value={birth} onChange={(e) => setBirth(e.target.value)} aria-label="생일" />
              <Button className="h-11" disabled={!birth} onClick={() => run(() => call("manage_family", { action: "update_baby", baby: baby.id, birth_date: birth }))}>
                저장
              </Button>
            </div>
          </Collapse>
        </>
      )}
    </div>
  );
}
