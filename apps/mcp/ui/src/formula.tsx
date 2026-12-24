import { AlertTriangle, ChevronLeft, Minus, PackageOpen, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { type ReactNode, useEffect, useState } from "react";
import { Alert, AlertDescription } from "@babylog/ui/components/alert";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { Label } from "@babylog/ui/components/label";
import { cn } from "@babylog/ui/utils";
import { dday, shortDate, won } from "./labels";
import { Collapse, EASE_OUT, listItem } from "./motion";
import type { CatalogItem, FormulaCan, FormulaProduct, FormulaView } from "./types";

/** Run manage_formula with these arguments; resolves to false when it failed (the error is shown by the caller). */
export type Act = (args: Record<string, unknown>) => Promise<boolean>;

const NO_HITS: CatalogItem[] = [];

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

/** Form state for a product's price, can size and mixing ratio (strings as typed). */
interface PricingForm {
  price: string;
  grams: string;
  servingG: string;
  servingMl: string;
}

function pricingForm(p?: FormulaProduct): PricingForm {
  const s = (n: number | null | undefined) => (n == null ? "" : String(n));
  return { price: s(p?.price_won), grams: s(p?.can_grams), servingG: s(p?.serving_g), servingMl: s(p?.serving_ml) };
}

/** Blank → null; otherwise a number in range, or undefined when it is not one. */
function parse(v: string, min: number, max: number, int = true): number | null | undefined {
  if (!v.trim()) return null;
  const n = Number(v.replace(/,/g, ""));
  return Number.isFinite(n) && n >= min && n <= max && (!int || Number.isInteger(n)) ? n : undefined;
}

function pricingArgs(f: PricingForm) {
  return {
    price: parse(f.price, 0, 10_000_000),
    can_grams: parse(f.grams, 1, 100_000),
    serving_g: parse(f.servingG, 0.1, 1000, false),
    serving_ml: parse(f.servingMl, 1, 1000),
  };
}

const ARG = { price: "price", grams: "can_grams", servingG: "serving_g", servingMl: "serving_ml" } as const;

const pricingValid = (f: PricingForm) => Object.values(pricingArgs(f)).every((v) => v !== undefined);

function PricingFields({
  f,
  set,
  priceLabel,
  basis,
}: {
  f: PricingForm;
  set: (f: PricingForm) => void;
  priceLabel: string;
  basis?: "water" | "finished" | null;
}) {
  const num = (key: keyof PricingForm, label: string, placeholder: string, decimal = false) => (
    <Field label={label}>
      <Input
        className="h-11"
        type="number"
        inputMode={decimal ? "decimal" : "numeric"}
        step={decimal ? "0.1" : "1"}
        value={f[key]}
        onChange={(e) => set({ ...f, [key]: e.target.value })}
        placeholder={placeholder}
        aria-invalid={pricingArgs(f)[ARG[key]] === undefined}
      />
    </Field>
  );
  return (
    <div className="pricing grid gap-3">
      <div className="grid grid-cols-2 gap-3">
        {num("price", priceLabel, "예: 32000")}
        {num("grams", "용량(g)", "예: 800")}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {num("servingG", "조유: 분유(g)", "예: 4.3", true)}
        {num("servingMl", basis === "finished" ? "조유: 완성량(ml)" : "조유: 물(ml)", basis === "finished" ? "예: 40" : "예: 30")}
      </div>
      <p className="text-muted-foreground text-xs">
        통 뒷면 조유표의 스푼 무게와 물 양을 넣으면 분유 수유마다 그날 쓰던 통 가격으로 비용이 계산돼요. 통마다 가격이 다르면 통을 눌러 고치세요.
      </p>
    </div>
  );
}

function pricingText(p: FormulaProduct): string | null {
  const parts: string[] = [];
  if (p.current_price != null) parts.push(`1통 ${won(p.current_price)}`);
  if (p.can_grams != null) parts.push(`${p.can_grams.toLocaleString("ko-KR")}g`);
  if (p.cost_per_100ml != null) parts.push(`100ml당 약 ${won(p.cost_per_100ml)}`);
  if (p.kcal_per_100ml != null) parts.push(`100ml당 ${p.kcal_per_100ml}kcal`);
  return parts.length ? parts.join(" · ") : null;
}

/** Inline editor for one can's price (null clears it, so the product's default applies). */
function CanPrice({ can, act, onDone }: { can: FormulaCan; act: Act; onDone: () => void }) {
  const [v, setV] = useState(can.price_won == null ? "" : String(can.price_won));
  const n = parse(v, 0, 10_000_000);
  return (
    <div className="can-price flex items-end gap-2 px-3 pt-1 pb-3">
      <div className="min-w-0 flex-1">
        <Field label="이 통 가격(원)">
          <Input className="h-11" type="number" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} placeholder="비우면 기본 가격" autoFocus />
        </Field>
      </div>
      <Button variant="ghost" className="h-11" onClick={onDone}>
        취소
      </Button>
      <Button
        className="h-11"
        disabled={n === undefined}
        onClick={async () => {
          if (await act({ action: "update_can", can_id: can.id, price: n })) onDone();
        }}
      >
        저장
      </Button>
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

export function FormulaScreen({ v, act, search, onBack }: { v: FormulaView; act: Act; search: Search; onBack: () => void }) {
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

      <AnimatePresence initial={false}>
        {v.products.map((p, i) => (
          <m.div key={p.id} layout="position" {...listItem(i)} exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}>
            <ProductCard p={p} act={act} />
          </m.div>
        ))}
      </AnimatePresence>

      <AddProduct
        key={v.catalog ? `catalog-${v.catalog.length}` : "add"}
        act={act}
        search={search}
        first={v.products.length === 0}
        initial={v.catalog ?? NO_HITS}
      />
    </>
  );
}

function ProductCard({ p, act }: { p: FormulaProduct; act: Act }) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [pricing, setPricing] = useState<string | null>(null);
  const o = p.opened;
  const priceOf = (c: FormulaCan) => (c.price_won != null ? won(c.price_won) : p.price_won != null ? `${won(p.price_won)}(기본)` : "가격 입력");

  return (
    <Card className="product gap-4">
      <CardHeader>
        <CardTitle className="text-lg">{p.name}</CardTitle>
        <CardDescription>
          새 통 <strong className={cn("text-foreground", p.stock === 0 && "text-destructive")}>{p.stock}개</strong> · 개봉 후{" "}
          {p.use_within_days}일{p.memo ? ` · ${p.memo}` : ""}
          <span className="price block">
            {pricingText(p) ?? "가격·용량·조유 기준을 넣으면 수유 비용이 계산돼요"}
            {pricingText(p) && p.cost_per_100ml == null && " · 비용 계산에 정보가 더 필요해요"}
          </span>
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
        <Collapse show={editing}>
          <EditProduct p={p} act={act} onDone={() => setEditing(false)} />
        </Collapse>

        <div className="bg-muted rounded-lg">
        <div className="opened flex min-h-14 items-center gap-3 px-3 py-2">
          <PackageOpen className="text-muted-foreground size-5 shrink-0" />
          {o ? (
            <>
              <button
                type="button"
                className="min-h-11 min-w-0 flex-1 text-left text-[15px] leading-snug"
                onClick={() => setPricing(pricing === o.id ? null : o.id)}
                aria-label="사용 중인 통 가격 고치기"
              >
                <div className="font-medium">사용 중</div>
                <div className="text-muted-foreground text-xs">
                  {o.opened_on && `${shortDate(o.opened_on)} 개봉`}
                  {o.use_by && ` · ${shortDate(o.use_by)}까지`}
                  <span className="can-price-text"> · {priceOf(o)}</span>
                </div>
              </button>
              <DueBadge can={o} />
              <Button variant="outline" className="h-11" onClick={() => act({ action: "finish_can", can_id: o.id })}>
                다 씀
              </Button>
            </>
          ) : (
            <span className="text-muted-foreground flex-1 text-sm">사용 중인 통이 없어요</span>
          )}
        </div>
        <Collapse show={!!o && pricing === o.id}>{o && <CanPrice can={o} act={act} onDone={() => setPricing(null)} />}</Collapse>
        </div>

        {p.cans.length > 0 && (
          <ul className="cans divide-y rounded-lg border">
            <AnimatePresence initial={false}>
            {p.cans.map((c, i) => (
              <m.li
                key={c.id}
                layout="position"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
                className="overflow-hidden"
              >
                <div className="flex min-h-12 items-center gap-2 py-1 pr-1 pl-3">
                <button
                  type="button"
                  className="min-h-11 min-w-0 flex-1 text-left text-[15px] leading-snug"
                  onClick={() => setPricing(pricing === c.id ? null : c.id)}
                  aria-label={`유통기한 ${c.expires_on ?? "미입력"} 통 가격 고치기`}
                >
                  <span className="text-muted-foreground text-xs">유통기한 </span>
                  {c.expires_on ? shortDate(c.expires_on) : "미입력"}
                  <span className="can-price-text text-muted-foreground block text-xs">{priceOf(c)}</span>
                </button>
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
                </div>
                <Collapse show={pricing === c.id}>
                  <CanPrice can={c} act={act} onDone={() => setPricing(null)} />
                </Collapse>
              </m.li>
            ))}
            </AnimatePresence>
          </ul>
        )}

        <AnimatePresence mode="popLayout" initial={false}>
          {adding ? (
            <m.div key="add" initial={{ opacity: 0, y: 10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }}>
              <AddCans p={p} act={act} onDone={() => setAdding(false)} />
            </m.div>
          ) : (
            <m.div key="btn" className="grid" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} whileTap={{ scale: 0.97 }}>
              <Button variant="secondary" size="xl" onClick={() => setAdding(true)}>
                <Plus />
                통 추가
              </Button>
            </m.div>
          )}
        </AnimatePresence>
      </CardContent>
    </Card>
  );
}

function AddCans({ p, act, onDone }: { p: FormulaProduct; act: Act; onDone: () => void }) {
  const [count, setCount] = useState(1);
  const [expires, setExpires] = useState("");
  const [price, setPrice] = useState("");
  const priceN = parse(price, 0, 100_000_000);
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
      <Field label={count > 1 ? `구매 가격(${count}통 합계, 원)` : "구매 가격(원)"}>
        <Input
          className="h-11"
          type="number"
          inputMode="numeric"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          placeholder={p.price_won != null ? `비우면 1통 ${won(p.price_won)}` : "선택"}
          aria-invalid={priceN === undefined}
        />
      </Field>
      <p className="text-muted-foreground text-xs">유통기한이나 가격이 다른 통은 나눠서 추가하세요.</p>
      <div className="grid grid-cols-2 gap-3">
        <Button variant="outline" size="xl" onClick={onDone}>
          취소
        </Button>
        <Button
          size="xl"
          disabled={priceN === undefined}
          onClick={async () => {
            const ok = await act({
              action: "add_cans",
              product: p.id,
              count,
              ...(expires ? { expires_on: expires } : {}),
              ...(priceN != null ? { price: Math.round(priceN / count) } : {}),
            });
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
  const [pricing, setPricing] = useState(() => pricingForm(p));
  const [confirm, setConfirm] = useState(false);
  const daysN = Number(days);
  const valid = name.trim() && Number.isInteger(daysN) && daysN >= 1 && daysN <= 365 && pricingValid(pricing);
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
      <PricingFields f={pricing} set={setPricing} priceLabel="기본 가격(1통, 원)" basis={p.serving_basis} />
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
              ...pricingArgs(pricing),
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

export type Search = (query: string) => Promise<CatalogItem[]>;

const MONTHS = (c: CatalogItem) =>
  c.age_from_months == null ? null : c.age_to_months == null ? `${c.age_from_months}개월~` : `${c.age_from_months}~${c.age_to_months}개월`;

/** "매일유업 · 0~6개월 · 독일 수입판 · 스푼 4.3g/물 30ml" */
function catalogLine(c: CatalogItem): string {
  const parts = [c.maker];
  const m = MONTHS(c);
  if (m) parts.push(m);
  if (c.market === "import") parts.push(`${c.origin_country ?? "해외"} 수입판`);
  if (c.form === "stick") parts.push("스틱");
  if (c.form === "liquid") parts.push("액상");
  if (c.serving_g != null) parts.push(c.serving_basis === "finished" ? `${c.serving_g}g→${c.serving_ml}ml 완성` : `${c.serving_g}g/물 ${c.serving_ml}ml`);
  if (c.discontinued) parts.push("단종");
  return parts.join(" · ");
}

/** Search box over the global catalog; picking an entry hands it to onPick. */
function CatalogPicker({ search, initial, onPick, onManual }: { search: Search; initial: CatalogItem[]; onPick: (c: CatalogItem) => void; onManual: () => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<CatalogItem[]>(initial);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (!q) return setHits(initial);
    let live = true;
    setLoading(true);
    const t = setTimeout(async () => {
      const found = await search(q);
      if (live) setHits(found), setLoading(false);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query, search, initial]);
  return (
    <div className="catalog-picker grid gap-3">
      <Field label="분유 찾기">
        <div className="relative">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            className="h-11 pl-9"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="예: 명작 2단계, 독일 압타밀 1"
            aria-label="분유 찾기"
            autoFocus
          />
        </div>
      </Field>
      {hits.length > 0 && (
        <ul className="catalog-hits divide-y rounded-lg border" aria-busy={loading}>
          {hits.map((c) => (
            <li key={c.code}>
              <button type="button" className="hover:bg-muted/40 min-h-12 w-full px-3 py-2 text-left" onClick={() => onPick(c)}>
                <div className="text-[15px] leading-snug font-medium">{c.name}</div>
                <div className="text-muted-foreground text-xs">{catalogLine(c)}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.trim() && !loading && hits.length === 0 && <p className="text-muted-foreground text-sm">찾는 분유가 없어요. 다른 이름으로 찾아보세요.</p>}
      <Button variant="link" className="h-11 justify-self-start px-0" onClick={onManual}>
        목록에 없어요 · 직접 입력
      </Button>
    </div>
  );
}

function AddProduct({ act, search, first, initial }: { act: Act; search: Search; first: boolean; initial: CatalogItem[] }) {
  const [open, setOpen] = useState(first || initial.length > 0);
  /** "pick" = searching the catalog; "form" = details of the picked (or a hand-typed) product. */
  const [step, setStep] = useState<"pick" | "form">("pick");
  const [picked, setPicked] = useState<CatalogItem | null>(null);
  const [name, setName] = useState("");
  const [days, setDays] = useState("28");
  const [count, setCount] = useState(1);
  const [expires, setExpires] = useState("");
  const [pricing, setPricing] = useState(() => pricingForm());
  const daysN = Number(days);
  const valid = name.trim() && Number.isInteger(daysN) && daysN >= 1 && daysN <= 365 && pricingValid(pricing);

  function reset() {
    setStep("pick");
    setPicked(null);
    setName("");
    setDays("28");
    setExpires("");
    setCount(1);
    setPricing(pricingForm());
  }
  function pick(c: CatalogItem | null) {
    setPicked(c);
    setName(c?.name ?? "");
    setDays(String(c?.use_within_days ?? 28));
    const s = (n: number | null | undefined) => (n == null ? "" : String(n));
    setPricing({ price: "", grams: s(c?.can_grams), servingG: s(c?.serving_g), servingMl: s(c?.serving_ml) });
    setStep("form");
  }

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
          {step === "pick"
            ? first
              ? "먹이는 분유를 찾아 고르면 용량과 조유 기준이 채워져요. 수유 기록에서 고르고, 통별 유통기한과 재고를 볼 수 있어요."
              : "먹이는 분유를 찾아 골라요."
            : picked
              ? catalogLine(picked)
              : "분유 정보를 직접 입력해요."}
        </CardDescription>
        {(!first || step === "form") && (
          <CardAction>
            <Button
              variant="ghost"
              size="icon-lg"
              className="-mt-2 -mr-3"
              onClick={() => (step === "form" ? reset() : setOpen(false))}
              aria-label={step === "form" ? "다시 찾기" : "닫기"}
            >
              {step === "form" ? <ChevronLeft className="size-5" /> : <X className="size-5" />}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="grid gap-4">
        {step === "pick" ? (
          <CatalogPicker search={search} initial={initial} onPick={pick} onManual={() => pick(null)} />
        ) : (
          <>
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
            <PricingFields f={pricing} set={setPricing} priceLabel="1통 가격(원)" basis={picked?.serving_basis} />
          </>
        )}
      </CardContent>
      {step === "form" && (
        <CardFooter>
          <Button
            size="xl"
            className="w-full"
            disabled={!valid}
            onClick={async () => {
              const ok = await act({
                action: "add_product",
                ...(picked ? { catalog: picked.code } : {}),
                name: name.trim(),
                use_within_days: daysN,
                ...pricingArgs(pricing),
                ...(count ? { count } : {}),
                ...(count && expires ? { expires_on: expires } : {}),
              });
              if (ok) {
                reset();
                setOpen(false);
              }
            }}
          >
            등록
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
