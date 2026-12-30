import { Check, ChevronDown, Syringe } from "lucide-react";
import { Badge } from "@babylog/ui/components/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { vaccinationLabel, type PlanItem, type VaccinePlan } from "@babylog/core/vaccine-plan";

/**
 * Vaccinations on the web, read-only: how far the national schedule is, what to get
 * now or soon, the whole schedule folded, and the other shots given.
 * Recording happens in Claude (manage_vaccines); the MCP App builds its forms on VaccineLine.
 */

const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
const full = (date: string) => `${date.slice(0, 4)}. ${Number(date.slice(5, 7))}. ${Number(date.slice(8))}.`;
/** With the year when it is not this one: the schedule runs to the age of 12. */
const dated = (date: string, todayStr: string) => (date.slice(0, 4) === todayStr.slice(0, 4) ? short(date) : full(date));
const daysTo = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function VaccineStatus({ item, todayStr }: { item: PlanItem; todayStr: string }) {
  if (item.given)
    return (
      <span className="text-muted-foreground inline-flex items-center gap-1 text-[13px] tabular-nums">
        <Check aria-hidden="true" className="size-3" />
        {dated(item.given.given_on, todayStr)}
      </span>
    );
  if (item.status === "overdue")
    return (
      <Badge variant="outline" className="border-destructive/40 text-destructive">
        시기 지남
      </Badge>
    );
  if (item.status === "due") return <Badge variant="outline">지금</Badge>;
  if (item.status === "soon")
    return (
      <Badge variant="secondary" className="tabular-nums">
        {item.from ? `${daysTo(todayStr, item.from)}일 뒤` : "곧"}
      </Badge>
    );
  return <span className="text-muted-foreground shrink-0 text-[13px] tabular-nums">{item.from ? dated(item.from, todayStr) : "앞 차수 뒤"}</span>;
}

/** A dose: its name, when it is due, and its state. */
export function VaccineLine({ item, todayStr }: { item: PlanItem; todayStr: string }) {
  return (
    <>
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="text-[15px] font-medium">
          {item.choice ? item.name.replace(/\s*\(.*\)$/, "") : item.name}{" "}
          <span className="text-muted-foreground font-normal tabular-nums">{item.choice ? `${item.dose}차` : `${item.dose}/${item.doses}차`}</span>
        </span>
        <span className="text-muted-foreground text-[13px]">
          {item.disease} · {item.when}
          {!item.given && item.from && item.until && item.status !== "later" && (
            <span className="tabular-nums">
              {" "}
              · {short(item.from)}~{short(item.until)}
            </span>
          )}
        </span>
      </span>
      <VaccineStatus item={item} todayStr={todayStr} />
    </>
  );
}

function Row(props: { item: PlanItem; todayStr: string }) {
  return (
    <li className="flex min-h-12 items-center gap-3 px-3 py-2">
      <VaccineLine {...props} />
    </li>
  );
}

/** How many of the national doses due by now were given, and what is waiting. */
export function VaccineProgress({ counts }: { counts: VaccinePlan["counts"] }) {
  const ratio = counts.total_to_date ? counts.done_to_date / counts.total_to_date : 1;
  return (
    <div data-rise className="grid grid-cols-1 gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-base font-semibold tabular-nums">
          {counts.done_to_date}
          <span className="text-muted-foreground font-normal"> / {counts.total_to_date}</span>
        </span>
        <span className="text-muted-foreground text-[13px]">지금까지 시기가 된 국가접종</span>
      </div>
      <svg role="img" aria-label={`국가접종 ${counts.done_to_date}/${counts.total_to_date} 완료`} className="block h-2 w-full">
        <rect width="100%" height="100%" rx="4" className="fill-muted" />
        {ratio > 0 && <rect width={`${Math.round(ratio * 1000) / 10}%`} height="100%" rx="4" className="fill-foreground" />}
      </svg>
      <div className="flex flex-wrap gap-2">
        {counts.overdue > 0 && (
          <Badge variant="outline" className="border-destructive/40 text-destructive">
            시기 지남 {counts.overdue}
          </Badge>
        )}
        {counts.due > 0 && <Badge variant="outline">지금 맞을 접종 {counts.due}</Badge>}
        {counts.soon > 0 && <Badge variant="secondary">30일 안 {counts.soon}</Badge>}
      </div>
    </div>
  );
}

/** What to see to: how far the schedule is, and the doses overdue, due now or within 30 days, else the next ones. */
export function VaccineTodo({ plan, todayStr }: { plan: VaccinePlan; todayStr: string }) {
  const todo = plan.items.filter((i) => i.status === "overdue" || i.status === "due" || i.status === "soon");
  const next = todo.length ? [] : plan.items.filter((i) => i.status === "later" && i.from).slice(0, 3);
  return (
    <>
      {plan.birth_date && <VaccineProgress counts={plan.counts} />}

      {todo.length > 0 && (
        <ul data-vaccine-todo className="divide-y rounded-lg border">
          {todo.map((i) => (
            <Row key={i.key} item={i} todayStr={todayStr} />
          ))}
        </ul>
      )}
      {next.length > 0 && (
        <div className="grid grid-cols-1 gap-2">
          <p className="text-muted-foreground text-[13px]">지금 챙길 접종은 없어요. 다음 일정:</p>
          <ul className="divide-y rounded-lg border">
            {next.map((i) => (
              <Row key={i.key} item={i} todayStr={todayStr} />
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

export function VaccineCard({ plan, todayStr }: { plan: VaccinePlan; todayStr: string }) {
  const { counts } = plan;
  const flu = plan.flu;
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Syringe className="size-4" /> 예방접종
        </CardTitle>
        <CardDescription>
          {plan.birth_date
            ? "질병관리청 표준예방접종일정 기준입니다. 접종 기록은 Claude에서 “오늘 DTaP 2차 맞았어”처럼 남깁니다."
            : "생일을 등록하면 국가예방접종 시기를 계산해 보여 줍니다. Claude에서 생일을 알려 주세요."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4">
        <VaccineTodo plan={plan} todayStr={todayStr} />

        {plan.birth_date && (
          <details className="group rounded-lg border">
            <summary className="hover:bg-muted/50 flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
              <span>
                국가예방접종 전체 <span className="text-muted-foreground font-normal tabular-nums">완료 {counts.done}/{plan.items.length}</span>
              </span>
              <ChevronDown aria-hidden="true" className="text-muted-foreground size-4 transition-transform group-open:rotate-180" />
            </summary>
            <ul className="divide-y border-t">
              {plan.items.map((i) => (
                <Row key={i.key} item={i} todayStr={todayStr} />
              ))}
            </ul>
          </details>
        )}

        {(flu || plan.others.length > 0) && (
          <div className="grid grid-cols-1 gap-2">
            <p className="text-[15px] font-medium">인플루엔자·선택 접종</p>
            {flu && (
              <p className="text-muted-foreground text-[13px]">
                인플루엔자 {flu.season}절기:{" "}
                {flu.status === "later" && flu.from
                  ? `${full(flu.from)}(생후 6개월)부터`
                  : flu.status === "done"
                    ? "완료"
                    : `${flu.given.length}/${flu.needed}회${flu.needed === 2 ? " (첫 절기는 4주 간격 2회)" : ""}`}
              </p>
            )}
            {plan.others.length > 0 && (
              <ul className="divide-y rounded-lg border text-[15px]">
                {plan.others.map((r) => (
                  <li key={r.id} className="flex min-h-11 items-center gap-3 px-3 py-2">
                    <span className="min-w-0 flex-1">
                      {vaccinationLabel(r)}
                      {r.product && <span className="text-muted-foreground text-[13px]"> · {r.product}</span>}
                    </span>
                    <span className="text-muted-foreground text-[13px] tabular-nums">{full(r.given_on)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
