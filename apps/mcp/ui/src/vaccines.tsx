import { Check, ChevronDown, ChevronLeft, Plus, Syringe, Trash2 } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useState } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { Label } from "@babylog/ui/components/label";
import { cn } from "@babylog/ui/utils";
import { babyAge } from "./labels";
import { Collapse, SPRING, listItem } from "./motion";
import type { PlanItem, VaccinationRow, VaccinesView } from "./types";

/** Run manage_vaccines with these arguments (the baby is added); false when it failed. */
export type VaccineAct = (args: Record<string, unknown>) => Promise<boolean>;

/** "12월 1일" this year, "2027년 4월 12일" otherwise. */
const day = (d: string, today: string) =>
  `${d.slice(0, 4) === today.slice(0, 4) ? "" : `${d.slice(0, 4)}년 `}${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;
/** Alternatives not chosen yet ("로타바이러스 (로타릭스)" with a choice) show by the disease group name. */
const title = (i: PlanItem) => (i.choice ? i.name.replace(/\s*\(.*\)$/, "") : i.name);

const daysTo = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

function label(r: VaccinationRow, optional: VaccinesView["optional"]): string {
  if (r.vaccine === "other") return r.name ?? "기타 접종";
  const name = optional.find((o) => o.code === r.vaccine)?.name ?? r.vaccine;
  return r.dose != null && r.vaccine !== "flu" ? `${name} ${r.dose}차` : name;
}

function StatusBadge({ item, today }: { item: PlanItem; today: string }) {
  if (item.given) {
    return (
      <span className="text-muted-foreground inline-flex items-center gap-1 text-xs tabular-nums">
        <Check className="text-primary size-3.5" />
        {day(item.given.given_on, today)}
      </span>
    );
  }
  switch (item.status) {
    case "overdue":
      return <Badge variant="outline" className="border-destructive/40 text-destructive">시기 지남</Badge>;
    case "due":
      return <Badge>지금</Badge>;
    case "soon":
      return <Badge variant="secondary" className="tabular-nums">{item.from ? `${daysTo(today, item.from)}일 뒤` : "곧"}</Badge>;
    default:
      return <span className="text-muted-foreground text-xs tabular-nums">{item.from ? day(item.from, today) : ""}</span>;
  }
}

/** Date (and clinic) for a shot: records it, or fixes / removes one already recorded. */
function ShotForm({
  today,
  birth,
  record,
  onSave,
  onRemove,
}: {
  today: string;
  birth: string | null;
  record?: VaccinationRow | null;
  onSave: (a: { date: string; place: string }) => void;
  onRemove?: () => void;
}) {
  const [date, setDate] = useState(record?.given_on ?? today);
  const [place, setPlace] = useState(record?.place ?? "");
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="grid gap-3 px-4 pt-1 pb-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label className="text-xs">접종일</Label>
          <Input className="h-11" type="date" value={date} min={birth ?? undefined} max={today} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label className="text-xs">기관 (선택)</Label>
          <Input className="h-11" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="예: 튼튼소아과" />
        </div>
      </div>
      <div className="flex gap-2">
        {onRemove && (
          <Button
            type="button"
            variant={confirm ? "destructive" : "outline"}
            className="h-11 flex-1"
            onClick={() => (confirm ? onRemove() : setConfirm(true))}
          >
            <Trash2 />
            {confirm ? "정말 삭제" : "삭제"}
          </Button>
        )}
        <Button type="button" className="h-11 flex-1" disabled={!date} onClick={() => onSave({ date, place })}>
          {record ? "저장" : "맞았어요"}
        </Button>
      </div>
    </div>
  );
}

function ShotRow({ item, v, index, open, onToggle, act }: { item: PlanItem; v: VaccinesView; index: number; open: boolean; onToggle: () => void; act: VaccineAct }) {
  return (
    <m.li {...listItem(index)} className={cn("shot", open && "bg-muted/30")}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="hover:bg-muted/50 flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors"
      >
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-[15px] font-medium">
            {title(item)}{" "}
            <span className="text-muted-foreground font-normal tabular-nums">{item.choice ? `${item.dose}차` : `${item.dose}/${item.doses}차`}</span>
          </span>
          <span className="text-muted-foreground text-xs leading-snug">
            {item.disease} · {item.when}
            {item.choice && <span className="block">{item.choice}</span>}
          </span>
        </span>
        <StatusBadge item={item} today={v.today} />
      </button>
      <Collapse show={open}>
        {item.note && <p className="text-muted-foreground px-4 pb-2 text-xs leading-relaxed">{item.note}</p>}
        {item.status === "later" && !item.given && !item.from ? (
          <p className="text-muted-foreground px-4 pb-4 text-xs">앞 차수를 맞은 날짜로 시기가 정해져요.</p>
        ) : (
          <>
            {!item.given && item.from && (
              <p className="text-muted-foreground px-4 pb-1 text-xs tabular-nums">
                권장 {day(item.from, v.today)} ~ {day(item.until!, v.today)}
              </p>
            )}
            <ShotForm
              key={item.given?.id ?? item.key}
              today={v.today}
              birth={v.birth_date}
              record={item.given}
              onSave={({ date, place }) =>
                item.given
                  ? act({ action: "update", id: item.given.id, date, place: place || null })
                  : act({ action: "record", vaccine: item.vaccine, dose: item.dose, date, ...(place ? { place } : {}) })
              }
              onRemove={item.given ? () => act({ action: "remove", id: item.given!.id }) : undefined}
            />
          </>
        )}
      </Collapse>
    </m.li>
  );
}

function ShotList({ items, v, act }: { items: PlanItem[]; v: VaccinesView; act: VaccineAct }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="divide-y">
      {items.map((i, n) => (
        <ShotRow key={i.key} item={i} v={v} index={n} open={open === i.key} onToggle={() => setOpen(open === i.key ? null : i.key)} act={act} />
      ))}
    </ul>
  );
}

/** Influenza, optional and other shots: what was given, and a form to add one. */
function OtherShots({ v, act }: { v: VaccinesView; act: VaccineAct }) {
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const flu = v.flu;
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="px-4 py-4">
        <CardTitle>인플루엔자·선택 접종</CardTitle>
        <CardDescription>
          {flu
            ? `인플루엔자 ${flu.season}절기: ${
                flu.status === "later" ? `${day(flu.from!, v.today)}(생후 6개월)부터` : flu.status === "done" ? "완료" : `${flu.given.length}/${flu.needed}회`
              }`
            : "국가접종 일정 밖의 접종을 기록해요."}
        </CardDescription>
      </CardHeader>
      {v.others.length > 0 && (
        <ul className="divide-y border-t">
          {v.others.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setOpen(open === r.id ? null : r.id)}
                aria-expanded={open === r.id}
                className="hover:bg-muted/50 flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left"
              >
                <span className="min-w-0 flex-1 text-[15px]">
                  {label(r, v.optional)}
                  {r.product && <span className="text-muted-foreground text-xs"> · {r.product}</span>}
                </span>
                <span className="text-muted-foreground text-xs tabular-nums">{day(r.given_on, v.today)}</span>
              </button>
              <Collapse show={open === r.id}>
                <ShotForm
                  today={v.today}
                  birth={v.birth_date}
                  record={r}
                  onSave={({ date, place }) => act({ action: "update", id: r.id, date, place: place || null })}
                  onRemove={() => act({ action: "remove", id: r.id })}
                />
              </Collapse>
            </li>
          ))}
        </ul>
      )}
      <div className="border-t">
        {!adding ? (
          <button type="button" onClick={() => setAdding(true)} className="hover:bg-muted/50 flex min-h-12 w-full items-center gap-2 px-4 text-[15px] font-medium">
            <Plus className="size-4" />
            접종 추가
          </button>
        ) : (
          <div className="grid gap-3 pt-4">
            <div className="flex flex-wrap gap-2 px-4" role="group" aria-label="접종 고르기">
              {v.optional.map((o) => (
                <Button
                  key={o.code}
                  type="button"
                  variant={code === o.code ? "default" : "outline"}
                  className="h-11 rounded-full px-4"
                  aria-pressed={code === o.code}
                  onClick={() => setCode(o.code)}
                >
                  {o.name}
                </Button>
              ))}
            </div>
            {code && v.optional.find((o) => o.code === code)?.note && (
              <p className="text-muted-foreground px-4 text-xs">{v.optional.find((o) => o.code === code)!.note}</p>
            )}
            <Collapse show={code === "other"}>
              <div className="px-4">
                <Input className="h-11" value={name} onChange={(e) => setName(e.target.value)} placeholder="접종 이름 (예: 장티푸스)" aria-label="접종 이름" />
              </div>
            </Collapse>
            {code && (code !== "other" || name.trim()) && (
              <ShotForm
                key={code}
                today={v.today}
                birth={v.birth_date}
                onSave={async ({ date, place }) => {
                  const ok = await act({ action: "record", vaccine: code, date, ...(code === "other" ? { name: name.trim() } : {}), ...(place ? { place } : {}) });
                  if (ok) {
                    setAdding(false);
                    setCode(null);
                    setName("");
                  }
                }}
              />
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

export function VaccinesScreen({ v, act, saveBirth, onBack }: { v: VaccinesView; act: VaccineAct; saveBirth: (date: string) => void; onBack: () => void }) {
  const [birth, setBirth] = useState("");
  const [showAll, setShowAll] = useState(false);
  const todo = v.items.filter((i) => i.status === "overdue" || i.status === "due" || i.status === "soon");
  const pct = v.counts.total_to_date ? v.counts.done_to_date / v.counts.total_to_date : 1;
  const age = v.birth_date ? babyAge(v.birth_date, v.today) : null;

  return (
    <>
      <header className="flex min-h-11 items-center gap-1">
        <Button variant="ghost" size="icon-lg" className="-ml-3" onClick={onBack} aria-label="기록 화면으로">
          <ChevronLeft className="size-5" />
        </Button>
        <div className="grid min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight">
            예방접종 <span className="text-muted-foreground font-normal">· {v.baby.name}</span>
          </h1>
          {age && <p className="text-muted-foreground text-xs tabular-nums">{age}</p>}
        </div>
      </header>

      {!v.birth_date ? (
        <Card>
          <CardHeader>
            <CardTitle>생일을 알려 주세요</CardTitle>
            <CardDescription>국가예방접종 시기를 생일로 계산해요. 맞은 접종 기록은 생일 없이도 할 수 있어요.</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Input className="h-11 flex-1" type="date" max={v.today} value={birth} onChange={(e) => setBirth(e.target.value)} aria-label="생일" />
            <Button className="h-11" disabled={!birth} onClick={() => saveBirth(birth)}>
              저장
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="summary gap-3">
          <CardHeader>
            <CardDescription>지금까지 시기가 된 국가접종</CardDescription>
            <CardTitle className="text-3xl tabular-nums">
              {v.counts.done_to_date}
              <span className="text-muted-foreground text-lg font-normal"> / {v.counts.total_to_date}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="bg-muted h-2 overflow-hidden rounded-full" role="progressbar" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100}>
              <m.div className="bg-primary h-full rounded-full" initial={{ width: 0 }} animate={{ width: `${pct * 100}%` }} transition={{ ...SPRING, delay: 0.1 }} />
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {v.counts.overdue > 0 && <Badge variant="outline" className="border-destructive/40 text-destructive">시기 지남 {v.counts.overdue}</Badge>}
              {v.counts.due > 0 && <Badge>지금 맞을 접종 {v.counts.due}</Badge>}
              {v.counts.soon > 0 && <Badge variant="secondary">30일 안 {v.counts.soon}</Badge>}
              {v.counts.overdue + v.counts.due + v.counts.soon === 0 && <span className="text-muted-foreground">지금 챙길 국가접종이 없어요</span>}
            </div>
          </CardContent>
        </Card>
      )}

      {todo.length > 0 && (
        <Card className="todo gap-0 py-0">
          <CardHeader className="px-4 py-4">
            <CardTitle className="flex items-center gap-2 [&_svg]:size-4">
              <Syringe />
              챙길 접종
            </CardTitle>
            <CardDescription>누르면 맞은 날을 기록할 수 있어요. 같은 날 여러 접종을 함께 맞는 경우가 많아요.</CardDescription>
          </CardHeader>
          <div className="border-t">
            <ShotList items={todo} v={v} act={act} />
          </div>
        </Card>
      )}

      <Card className="gap-0 py-0">
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          aria-expanded={showAll}
          className="hover:bg-muted/40 flex min-h-14 w-full items-center justify-between gap-2 rounded-xl px-4 text-left"
        >
          <span className="grid">
            <span className="font-semibold">국가예방접종 전체</span>
            <span className="text-muted-foreground text-xs tabular-nums">
              완료 {v.counts.done} / {v.items.length}
            </span>
          </span>
          <m.span animate={{ rotate: showAll ? 180 : 0 }}>
            <ChevronDown className="text-muted-foreground size-5" />
          </m.span>
        </button>
        <AnimatePresence initial={false}>
          {showAll && (
            <m.div key="all" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t">
              <ShotList items={v.items} v={v} act={act} />
            </m.div>
          )}
        </AnimatePresence>
      </Card>

      <OtherShots v={v} act={act} />

      <p className="text-muted-foreground px-1 text-xs leading-relaxed">
        질병관리청 표준예방접종일정 기준의 권장 시기예요. 아기 상황에 따라 달라질 수 있으니 소아청소년과와 예방접종도우미(nip.kdca.go.kr)에서 확인하세요.
      </p>
    </>
  );
}
