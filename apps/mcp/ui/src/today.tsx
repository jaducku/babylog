import { AlertCircle, Syringe } from "lucide-react";
import { useEffect, useState } from "react";
import { NavRow } from "@babylog/report/nav";
import { NowPanel } from "@babylog/report/now";
import { Button } from "@babylog/ui/components/button";
import { Card } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { Tabs, TabsList, TabsTrigger } from "@babylog/ui/components/tabs";
import { cn } from "@babylog/ui/utils";
import { call } from "./app";
import { babyAge } from "./labels";
import { Collapse } from "./motion";
import { DayRecords } from "./records";
import { Recorder } from "./recorder";
import type { PageProps } from "./types";

/** Now, a new record, what to see to, and today's records in the order they happened. */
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
  return (
    <>
      <BabyHeader data={data} run={run} load={load} />

      <NowPanel last={{ feeding: data.last?.feeding ?? null, diaper: data.last?.diaper ?? null }} usual={data.usual} today={data.today_summary} />

      <Card className="gap-0 px-4 py-4">
        <Recorder data={data} run={run} date={today} />
      </Card>

      {(warnings.length > 0 || due.length > 0) && (
        <Card className="notices gap-0 divide-y overflow-hidden py-0">
          {due.length > 0 && (
            <NavRow
              page="vaccines"
              go={() => open("vaccines")}
              icon={<Syringe className={cn(due[0]!.status === "overdue" && "text-destructive")} />}
              title={`${due[0]!.name} ${due[0]!.dose}차 접종 ${due[0]!.status === "overdue" ? "시기가 지났어요" : "시기예요"}`}
              summary={more(due.length)}
            />
          )}
          {warnings.length > 0 && <NavRow page="formula" go={() => open("formula")} icon={<AlertCircle className="text-destructive" />} title={warnings[0]!.text} summary={more(warnings.length)} />}
        </Card>
      )}

      <Card className="day gap-3 overflow-hidden pt-4 pb-1">
        <div className="flex items-baseline justify-between px-4">
          <h2 className="font-semibold">오늘 기록</h2>
          {data.date === today && <span className="text-muted-foreground text-[13px] tabular-nums">{data.records.length}건</span>}
        </div>
        {/* Another day was chosen on the records page: today is on its way. */}
        {data.date === today ? <DayRecords data={data} run={run} /> : <Waiting className="mx-4 mb-3" />}
      </Card>
    </>
  );
}

export function Waiting({ className }: { className?: string }) {
  return <div className={cn("bg-muted h-24 animate-pulse rounded-lg", className)} aria-label="불러오는 중" />;
}

/** Switches between babies, when there is more than one. */
export function BabyTabs({ data, load }: Pick<PageProps, "data" | "load">) {
  if (data.babies.length < 2) return null;
  return (
    <Tabs value={data.baby!.id} onValueChange={(id) => load({ baby: id })}>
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

/** The baby's name and age, as on the web; the birth date is asked for right here when it is missing. */
export function BabyHeader({ data, run, load }: Pick<PageProps, "data" | "run" | "load">) {
  const { today } = data;
  const baby = data.baby!;
  const [asking, setAsking] = useState(false);
  const [birth, setBirth] = useState("");
  return (
    <header className="grid gap-2">
      <BabyTabs data={data} load={load} />
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h1 className="font-semibold">{baby.name}</h1>
        {baby.birth_date ? (
          <p className="text-[15px] font-medium tabular-nums">{babyAge(baby.birth_date, today) ?? `${baby.birth_date} 출생 예정`}</p>
        ) : (
          <button type="button" aria-expanded={asking} className="text-muted-foreground min-h-11 text-[13px] underline underline-offset-4" onClick={() => setAsking(!asking)}>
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
