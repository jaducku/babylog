import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { m } from "motion/react";
import { useState } from "react";
import { vaccinationLabel } from "@babylog/core/vaccine-plan";
import { VaccineLine, VaccineProgress } from "@babylog/report/vaccines";
import { Button } from "@babylog/ui/components/button";
import { Input } from "@babylog/ui/components/input";
import { Label } from "@babylog/ui/components/label";
import { cn } from "@babylog/ui/utils";
import { call } from "./app";
import type { Run } from "./home";
import { Collapse, listItem } from "./motion";
import type { PlanItem, VaccinationRow, VaccinesView } from "./types";

/** Run manage_vaccines with these arguments (the baby is added); false when it failed. */
export type VaccineAct = (args: Record<string, unknown>) => Promise<boolean>;

/** "12월 1일" this year, "2027년 4월 12일" otherwise. */
const day = (d: string, today: string) =>
  `${d.slice(0, 4) === today.slice(0, 4) ? "" : `${d.slice(0, 4)}년 `}${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;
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
        <VaccineLine item={item} todayStr={v.today} />
      </button>
      <Collapse show={open}>
        {item.choice && <p className="text-muted-foreground px-4 pb-1 text-xs">{item.choice}</p>}
        {item.note && <p className="text-muted-foreground px-4 pb-2 text-xs leading-relaxed">{item.note}</p>}
        {item.status === "later" && !item.given && !item.from ? (
          <p className="text-muted-foreground px-4 pb-4 text-xs">앞 차수를 맞은 날짜로 시기가 정해져요.</p>
        ) : (
          <>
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

function ShotList({ items, v, act, flat = false }: { items: PlanItem[]; v: VaccinesView; act: VaccineAct; flat?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className={cn("divide-y", flat ? "border-t" : "overflow-hidden rounded-lg border")}>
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
    <div className="overflow-hidden rounded-lg border">
      <div className="px-4 py-3">
        <h3 className="text-sm font-medium">인플루엔자·선택 접종</h3>
        <p className="text-muted-foreground text-xs">
          {flu
            ? `인플루엔자 ${flu.season}절기: ${
                flu.status === "later" ? `${day(flu.from!, v.today)}(생후 6개월)부터` : flu.status === "done" ? "완료" : `${flu.given.length}/${flu.needed}회`
              }`
            : "국가접종 일정 밖의 접종을 기록해요."}
        </p>
      </div>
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
                  {vaccinationLabel(r)}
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
    </div>
  );
}

/** The schedule as on the web, where each dose opens a form to record or correct it. */
export function VaccinesSection({ v, act, run }: { v: VaccinesView; act: VaccineAct; run: Run }) {
  const [birth, setBirth] = useState("");
  const [showAll, setShowAll] = useState(false);
  const todo = v.items.filter((i) => i.status === "overdue" || i.status === "due" || i.status === "soon");
  return (
    <>
      {v.birth_date ? (
        <VaccineProgress counts={v.counts} />
      ) : (
        <div className="grid gap-2">
          <p className="text-muted-foreground text-sm">국가예방접종 시기를 생일로 계산해요. 맞은 접종은 생일 없이도 기록할 수 있어요.</p>
          <div className="flex gap-2">
            <Input className="h-11 flex-1" type="date" max={v.today} value={birth} onChange={(e) => setBirth(e.target.value)} aria-label="생일" />
            <Button className="h-11" disabled={!birth} onClick={() => run(() => call("manage_family", { action: "update_baby", baby: v.baby.id, birth_date: birth }), { baby: v.baby.id })}>
              저장
            </Button>
          </div>
        </div>
      )}

      {todo.length > 0 && (
        <div className="todo grid gap-2">
          <p className="text-muted-foreground text-xs">누르면 맞은 날을 기록할 수 있어요.</p>
          <ShotList items={todo} v={v} act={act} />
        </div>
      )}

      <div className="overflow-hidden rounded-lg border">
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          aria-expanded={showAll}
          className="hover:bg-muted/40 flex min-h-12 w-full items-center justify-between gap-2 px-4 text-left text-sm font-medium"
        >
          <span>
            국가예방접종 전체{" "}
            <span className="text-muted-foreground font-normal tabular-nums">
              완료 {v.counts.done}/{v.items.length}
            </span>
          </span>
          <ChevronDown className={cn("text-muted-foreground size-4 transition-transform", showAll && "rotate-180")} />
        </button>
        <Collapse show={showAll}>
          <ShotList items={v.items} v={v} act={act} flat />
        </Collapse>
      </div>

      <OtherShots v={v} act={act} />

      <p className="text-muted-foreground text-xs leading-relaxed">
        질병관리청 표준예방접종일정 기준의 권장 시기예요. 아기 상황에 따라 달라질 수 있으니 소아청소년과와 예방접종도우미(nip.kdca.go.kr)에서 확인하세요.
      </p>
    </>
  );
}
