import { AlertTriangle, ChevronLeft, Minus, PackageOpen, Pencil, Plus, Trash2, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Alert, AlertDescription } from "../../src/components/ui/alert";
import { Badge } from "../../src/components/ui/badge";
import { Button } from "../../src/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../../src/components/ui/card";
import { Input } from "../../src/components/ui/input";
import { Label } from "../../src/components/ui/label";
import { cn } from "../../src/lib/utils";
import { dday, shortDate } from "./labels";
import type { FormulaCan, FormulaProduct, FormulaView } from "./types";

/** Run manage_formula with these arguments; resolves to false when it failed (the error is shown by the caller). */
export type Act = (args: Record<string, unknown>) => Promise<boolean>;

/** Unopened cans this close to expiry, and opened cans this close to their use-by date, are highlighted. */
const SOON = { unopened: 30, opened: 3 };

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-2">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function Count({ value, onChange, min = 0 }: { value: number; onChange: (n: number) => void; min?: number }) {
  return (
    <div className="flex items-center gap-1">
      <Button type="button" variant="outline" size="icon-lg" onClick={() => onChange(Math.max(min, value - 1))} aria-label="통 줄이기">
        <Minus />
      </Button>
      <span className="w-10 text-center text-lg font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <Button type="button" variant="outline" size="icon-lg" onClick={() => onChange(Math.min(24, value + 1))} aria-label="통 늘리기">
        <Plus />
      </Button>
    </div>
  );
}

function DueBadge({ can }: { can: FormulaCan }) {
  if (can.days_left == null) return null;
  const limit = can.status === "opened" ? SOON.opened : SOON.unopened;
  const variant = can.days_left < 0 ? "destructive" : can.days_left <= limit ? "default" : "secondary";
  return (
    <Badge variant={variant} className="tabular-nums">
      {dday(can.days_left)}
    </Badge>
  );
}

export function FormulaScreen({ v, act, onBack }: { v: FormulaView; act: Act; onBack: () => void }) {
  const warnings = v.alerts.filter((a) => a.kind !== "out_of_stock");
  return (
    <>
      <header className="flex min-h-11 items-center gap-1">
        <Button variant="ghost" size="icon-lg" className="-ml-3" onClick={onBack} aria-label="기록 화면으로">
          <ChevronLeft className="size-5" />
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">분유</h1>
      </header>

      {warnings.length > 0 && (
        <Alert className="formula-alerts">
          <AlertTriangle />
          <AlertDescription>
            <ul className="grid gap-1">
              {warnings.map((a, i) => (
                <li key={i}>{a.text}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {v.products.map((p) => (
        <ProductCard key={p.id} p={p} act={act} />
      ))}

      <AddProduct act={act} first={v.products.length === 0} />
    </>
  );
}

function ProductCard({ p, act }: { p: FormulaProduct; act: Act }) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const o = p.opened;

  return (
    <Card className="product gap-4">
      <CardHeader>
        <CardTitle className="text-lg">{p.name}</CardTitle>
        <CardDescription>
          새 통 <strong className={cn("text-foreground", p.stock === 0 && "text-destructive")}>{p.stock}개</strong> · 개봉 후{" "}
          {p.use_within_days}일{p.memo ? ` · ${p.memo}` : ""}
        </CardDescription>
        <CardAction>
          <Button
            variant={editing ? "secondary" : "ghost"}
            size="icon-lg"
            className="-mt-2 -mr-3"
            onClick={() => setEditing(!editing)}
            aria-label={`${p.name} 수정`}
            aria-expanded={editing}
          >
            {editing ? <X className="size-5" /> : <Pencil />}
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="grid gap-4">
        {editing && <EditProduct p={p} act={act} onDone={() => setEditing(false)} />}

        <div className="opened bg-muted flex min-h-14 items-center gap-3 rounded-lg px-3 py-2">
          <PackageOpen className="text-muted-foreground size-5 shrink-0" />
          {o ? (
            <>
              <div className="min-w-0 flex-1 text-[15px] leading-snug">
                <div className="font-medium">사용 중</div>
                <div className="text-muted-foreground text-xs">
                  {o.opened_on && `${shortDate(o.opened_on)} 개봉`}
                  {o.use_by && ` · ${shortDate(o.use_by)}까지`}
                </div>
              </div>
              <DueBadge can={o} />
              <Button variant="outline" className="h-11" onClick={() => act({ action: "finish_can", can_id: o.id })}>
                다 씀
              </Button>
            </>
          ) : (
            <span className="text-muted-foreground flex-1 text-sm">사용 중인 통이 없어요</span>
          )}
        </div>

        {p.cans.length > 0 && (
          <ul className="cans divide-y rounded-lg border">
            {p.cans.map((c, i) => (
              <li key={c.id} className="flex min-h-12 items-center gap-2 py-1 pr-1 pl-3">
                <span className="min-w-0 flex-1 text-[15px]">
                  <span className="text-muted-foreground text-xs">유통기한 </span>
                  {c.expires_on ? shortDate(c.expires_on) : "미입력"}
                </span>
                <DueBadge can={c} />
                <Button
                  variant={i === 0 ? "default" : "ghost"}
                  className="h-11"
                  onClick={() => act({ action: "open_can", can_id: c.id })}
                  aria-label={`유통기한 ${c.expires_on ?? "미입력"} 통 개봉`}
                >
                  개봉
                </Button>
                <Button
                  variant={confirm === c.id ? "destructive" : "ghost"}
                  size={confirm === c.id ? "default" : "icon-lg"}
                  className={cn(confirm === c.id && "h-11")}
                  onClick={async () => {
                    if (confirm !== c.id) return setConfirm(c.id);
                    setConfirm(null);
                    await act({ action: "remove_can", can_id: c.id });
                  }}
                  aria-label={confirm === c.id ? "정말 삭제" : "통 삭제"}
                >
                  {confirm === c.id ? "삭제" : <Trash2 />}
                </Button>
              </li>
            ))}
          </ul>
        )}

        {adding ? (
          <AddCans p={p} act={act} onDone={() => setAdding(false)} />
        ) : (
          <Button variant="secondary" size="xl" onClick={() => setAdding(true)}>
            <Plus />
            통 추가
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function AddCans({ p, act, onDone }: { p: FormulaProduct; act: Act; onDone: () => void }) {
  const [count, setCount] = useState(1);
  const [expires, setExpires] = useState("");
  return (
    <div className="add-cans grid gap-3 rounded-lg border p-3">
      <div className="flex items-end justify-between gap-3">
        <Field label="통 개수">
          <Count value={count} onChange={setCount} min={1} />
        </Field>
        <div className="min-w-0 flex-1">
          <Field label="유통기한">
            <Input className="h-11" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} aria-label="유통기한" />
          </Field>
        </div>
      </div>
      <p className="text-muted-foreground text-xs">유통기한이 다른 통은 나눠서 추가하세요.</p>
      <div className="grid grid-cols-2 gap-3">
        <Button variant="outline" size="xl" onClick={onDone}>
          취소
        </Button>
        <Button
          size="xl"
          onClick={async () => {
            const ok = await act({ action: "add_cans", product: p.id, count, ...(expires ? { expires_on: expires } : {}) });
            if (ok) onDone();
          }}
        >
          추가
        </Button>
      </div>
    </div>
  );
}

function EditProduct({ p, act, onDone }: { p: FormulaProduct; act: Act; onDone: () => void }) {
  const [name, setName] = useState(p.name);
  const [days, setDays] = useState(String(p.use_within_days));
  const [memo, setMemo] = useState(p.memo ?? "");
  const [confirm, setConfirm] = useState(false);
  const daysN = Number(days);
  const valid = name.trim() && Number.isInteger(daysN) && daysN >= 1 && daysN <= 365;
  return (
    <div className="edit-product grid gap-3 rounded-lg border p-3">
      <Field label="이름">
        <Input className="h-11" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="개봉 후 사용 일수">
          <Input className="h-11" type="number" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
        <Field label="메모">
          <Input className="h-11" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="선택" />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Button
          variant={confirm ? "destructive" : "outline"}
          size="xl"
          onClick={async () => {
            if (!confirm) return setConfirm(true);
            await act({ action: "remove_product", product: p.id });
          }}
        >
          {confirm ? "정말 빼기" : "목록에서 빼기"}
        </Button>
        <Button
          size="xl"
          disabled={!valid}
          onClick={async () => {
            const ok = await act({
              action: "update_product",
              product: p.id,
              name: name.trim(),
              use_within_days: daysN,
              memo: memo.trim() || null,
            });
            if (ok) onDone();
          }}
        >
          저장
        </Button>
      </div>
    </div>
  );
}

function AddProduct({ act, first }: { act: Act; first: boolean }) {
  const [open, setOpen] = useState(first);
  const [name, setName] = useState("");
  const [days, setDays] = useState("28");
  const [count, setCount] = useState(1);
  const [expires, setExpires] = useState("");
  const daysN = Number(days);
  const valid = name.trim() && Number.isInteger(daysN) && daysN >= 1 && daysN <= 365;

  if (!open) {
    return (
      <Button variant="outline" size="xl" onClick={() => setOpen(true)}>
        <Plus />
        분유 등록
      </Button>
    );
  }
  return (
    <Card className="add-product gap-5">
      <CardHeader>
        <CardTitle className="text-lg">분유 등록</CardTitle>
        <CardDescription>
          {first ? "먹이는 분유를 등록하면 수유 기록에서 고를 수 있고, 통별 유통기한과 재고를 볼 수 있어요." : "새 제품을 등록해요."}
        </CardDescription>
        {!first && (
          <CardAction>
            <Button variant="ghost" size="icon-lg" className="-mt-2 -mr-3" onClick={() => setOpen(false)} aria-label="닫기">
              <X className="size-5" />
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="grid gap-4">
        <Field label="제품 이름">
          <Input className="h-11" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 앱솔루트 명작 2단계" />
        </Field>
        <Field label="개봉 후 사용 일수">
          <Input className="h-11" type="number" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
        <div className="flex items-end justify-between gap-3">
          <Field label="새 통">
            <Count value={count} onChange={setCount} />
          </Field>
          <div className="min-w-0 flex-1">
            <Field label="유통기한">
              <Input className="h-11" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} aria-label="유통기한" />
            </Field>
          </div>
        </div>
      </CardContent>
      <CardFooter>
        <Button
          size="xl"
          className="w-full"
          disabled={!valid}
          onClick={async () => {
            const ok = await act({
              action: "add_product",
              name: name.trim(),
              use_within_days: daysN,
              ...(count ? { count } : {}),
              ...(count && expires ? { expires_on: expires } : {}),
            });
            if (ok) {
              setName("");
              setExpires("");
              setCount(1);
              setOpen(false);
            }
          }}
        >
          등록
        </Button>
      </CardFooter>
    </Card>
  );
}
