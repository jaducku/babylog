import { Trash2 } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { type ReactNode, useState } from "react";
import { Button } from "@babylog/ui/components/button";
import { Input } from "@babylog/ui/components/input";
import { ToggleGroup, ToggleGroupItem } from "@babylog/ui/components/toggle-group";
import { isMeasure, MEASURES } from "@babylog/core/records";
import { Field, fieldText, fieldValue, MeasureField, Segmented, Stepper, TapButton } from "./controls";
import { COLORS, DIAPER, FEED, nowHM, SIDE, TEXTURES } from "./labels";
import { Collapse, SwapText } from "./motion";
import { SheetBody, SheetFooter } from "./sheet";
import type { DiaperKind, FeedKind, FormulaProduct, RecordRow, RecordType, Side, Supplement } from "./types";

/** A record to write: its kind, and the one being corrected or the supplement being given. */
export interface Sheet {
  mode: RecordType;
  edit?: RecordRow;
  supplement?: Supplement;
}

const OTHER_SIDE: Record<Side, Side> = { left: "right", right: "left", both: "both" };

/** "HH:MM" some minutes before another, around midnight too. */
const earlier = (hm: string, minutes: number) => {
  const [h, m] = hm.split(":").map(Number);
  const t = (((h! * 60 + m! - minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

/** The fields and buttons of a record, new or being corrected: what goes inside a sheet. */
export function RecordForm(props: {
  sheet: Sheet;
  last: RecordRow | null;
  tz: string;
  date: string;
  today: string;
  products: FormulaProduct[];
  supplements: Supplement[];
  onSave: (args: Record<string, unknown>) => void;
  onDelete?: () => void;
  /** Goes above the fields (the choice of what was measured). */
  top?: ReactNode;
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
  // A measurement as typed ("6.24"). Growth starts from the last value; a temperature is read afresh.
  const measure = isMeasure(sheet.mode) ? sheet.mode : null;
  const before = measure ? (prev?.[MEASURES[measure].column] ?? null) : null;
  const [measured, setMeasured] = useState(() => {
    const start = measure && (e ? e[MEASURES[measure].column] : measure === "temperature" ? null : before);
    return measure && start != null ? fieldText(measure, start) : "";
  });
  const value = measure && fieldValue(measure, measured);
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
        side: breast ? (side ?? clear) : clear,
        amount_ml: breast ? clear : ml,
        duration_min: breast ? minutes : clear,
        formula: feedKind === "formula" && formulaId ? formulaId : clear,
      });
    } else if (measure) {
      if (value != null) props.onSave({ ...base, [MEASURES[measure].arg]: value / MEASURES[measure].scale });
    } else if (sheet.mode === "supplement") {
      if (dose > 0) props.onSave({ ...base, dose, ...(e ? {} : { action: "log", supplement: supplementId }) });
    } else {
      const stool = diaperKind !== "wet";
      props.onSave({ ...base, kind: diaperKind, stool_color: stool ? color : clear, stool_texture: stool ? texture : clear });
    }
  }

  return (
    <>
      <SheetBody className="record-form grid grid-cols-1 content-start gap-4">
        {props.top}
        {sheet.mode === "feeding" ? (
          <>
            <Segmented label="수유 종류" value={feedKind} options={FEED} onChange={(v) => v && setFeedKind(v)} />
            <Collapse show={feedKind === "breast"}>
              <Segmented label="방향" value={side} options={SIDE} onChange={setSide} allowEmpty />
            </Collapse>
            <Collapse show={feedKind === "formula" && props.products.length > 0}>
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
                      className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:border-primary h-11 max-w-full flex-none rounded-lg border px-4 transition-[background-color,color,border-color,scale] first:rounded-lg last:rounded-lg active:scale-95"
                    >
                      <span className="truncate">{p.name}</span>
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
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
        ) : measure ? (
          <MeasureField type={measure} value={measured} onChange={setMeasured} prev={before} />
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
                    className="swatches w-full justify-between p-2"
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
                  <p className="swatch-label text-muted-foreground text-center text-[13px]">
                    <SwapText text={color ? COLORS[color as keyof typeof COLORS][0] : "변 색 (선택)"} />
                  </p>
                </div>
                <Segmented label="변 상태" value={texture as keyof typeof TEXTURES | null} options={TEXTURES} onChange={setTexture} allowEmpty />
              </div>
            </Collapse>
          </>
        )}

        {recordDate ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={`${recordDate.slice(5).replace("-", "/")} 시각`}>
              <Input className="h-11" type="time" value={time} onChange={(ev) => setTime(ev.target.value)} />
            </Field>
            <Field label="메모">
              <Input className="h-11" value={memo} onChange={(ev) => setMemo(ev.target.value)} placeholder="선택" />
            </Field>
          </div>
        ) : (
          <>
            {/* Mostly written down a little after the fact: the time steps back without the keyboard. */}
            <Field label="시각">
              <div className="times flex gap-2">
                <Input className="h-11 min-w-0 flex-1" type="time" value={time} onChange={(ev) => setTime(ev.target.value)} />
                {[15, 5].map((n) => (
                  <Button key={n} type="button" variant="outline" className="h-11 px-3 text-[13px] tabular-nums" aria-label={`${n}분 앞으로`} onClick={() => setTime(earlier(time || nowHM(tz), n))}>
                    −{n}분
                  </Button>
                ))}
                <Button type="button" variant="outline" className="h-11 px-3 text-[13px]" onClick={() => setTime(nowHM(tz))}>
                  지금
                </Button>
              </div>
            </Field>
            <Field label="메모">
              <Input className="h-11" value={memo} onChange={(ev) => setMemo(ev.target.value)} placeholder="선택" />
            </Field>
          </>
        )}
      </SheetBody>

      <SheetFooter>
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
        <TapButton type="button" size="xl" className="flex-2" onClick={save} disabled={(measure != null && value == null) || (sheet.mode === "supplement" && !(dose > 0))}>
          저장
        </TapButton>
      </SheetFooter>
    </>
  );
}

