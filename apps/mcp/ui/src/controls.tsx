import { Minus, Plus } from "lucide-react";
import { m } from "motion/react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Button } from "@babylog/ui/components/button";
import { Label } from "@babylog/ui/components/label";
import { ToggleGroup, ToggleGroupItem } from "@babylog/ui/components/toggle-group";
import { MEASURES, toStored, type MeasureType } from "@babylog/core/records";
import { measureDelta, measureText, TYPE_NAME } from "./labels";
import { SegmentPill, SPRING, SwapText, useGroupId } from "./motion";

/** Inputs shared by the forms of the app. */

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-2">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

const MButton = m.create(Button);
/** A button that gives a little under the finger. */
export function TapButton(props: ComponentProps<typeof MButton>) {
  return <MButton whileTap={{ scale: 0.95 }} {...props} />;
}

export function Segmented<T extends string>({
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
      className="bg-muted w-full gap-1 rounded-lg p-1"
    >
      {(Object.keys(options) as T[]).map((k) => (
        <ToggleGroupItem
          key={k}
          value={k}
          className="text-muted-foreground data-[state=on]:text-foreground relative rounded-lg transition-colors first:rounded-lg last:rounded-lg hover:bg-transparent data-[state=on]:bg-transparent data-[state=on]:font-semibold"
        >
          {value === k && <SegmentPill group={group} />}
          <span className="relative">{options[k]}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function Stepper({ value, step, unit, label, onChange }: { value: number; step: number; unit: string; label: string; onChange: (v: number) => void }) {
  // Bumps the number up or down when a +/- button changes it (typing does not move it).
  const [bump, setBump] = useState({ n: 0, dir: 0 });
  const change = (v: number) => {
    setBump((b) => ({ n: b.n + 1, dir: Math.sign(v - value) }));
    onChange(v);
  };
  return (
    <div className="stepper flex items-center justify-between gap-2">
      <TapButton type="button" variant="outline" size="icon-lg" whileTap={{ scale: 0.85 }} onClick={() => change(Math.max(0, value - step))} aria-label="줄이기">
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
          className="w-24 bg-transparent text-right text-[28px] font-semibold tracking-tight tabular-nums outline-none"
          aria-label={label}
        />
        <span className="text-muted-foreground text-base">{unit}</span>
      </label>
      <TapButton type="button" variant="outline" size="icon-lg" whileTap={{ scale: 0.85 }} onClick={() => change(value + step)} aria-label="늘리기">
        <Plus />
      </TapButton>
    </div>
  );
}

/** How a value is nudged, and where it starts when there is nothing to start from (stored units). */
const NUDGE: Record<MeasureType, { step: number; from: number }> = {
  weight: { step: 50, from: 3500 },
  temperature: { step: 0.1, from: 36.5 },
  height: { step: 5, from: 500 },
  head: { step: 1, from: 350 },
};

/** The text of a stored value for its field: 6240 g → "6.24". */
export const fieldText = (type: MeasureType, value: number) => String(Math.round((value / MEASURES[type].scale) * 1000) / 1000);

/** What was typed, as stored; null when it is empty, not a number or out of range. */
export function fieldValue(type: MeasureType, text: string): number | null {
  const n = Number(text.replace(",", "."));
  const { min, max } = MEASURES[type];
  return text.trim() !== "" && n >= min && n <= max ? toStored(type, n) : null;
}

/** A measurement: typed with a decimal keypad, or nudged by a small step; shows the change from the last one. */
export function MeasureField({ type, value, onChange, prev }: { type: MeasureType; value: string; onChange: (v: string) => void; prev: number | null }) {
  const [bump, setBump] = useState({ n: 0, dir: 0 });
  const { unit, min, max } = MEASURES[type];
  const { step, from } = NUDGE[type];
  const stored = fieldValue(type, value);
  const nudge = (d: number) => {
    // An empty field begins at a usual value; a temperature does not carry on from an old one.
    const next = stored != null ? toStored(type, (stored + d) / MEASURES[type].scale) : type === "temperature" ? from : (prev ?? from);
    setBump((b) => ({ n: b.n + 1, dir: Math.sign(d) }));
    onChange(fieldText(type, next));
  };
  const by = measureDelta(type, step).slice(1);
  return (
    <div className="grid gap-2">
      <div className="stepper flex items-center justify-between gap-2">
        <TapButton type="button" variant="outline" size="icon-lg" whileTap={{ scale: 0.85 }} onClick={() => nudge(-step)} aria-label={`${by} 줄이기`}>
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
            placeholder={type === "weight" ? "0.00" : "0.0"}
            onChange={(ev) => onChange(ev.target.value.replace(/[^0-9.,]/g, ""))}
            className="placeholder:text-muted-foreground/50 w-28 bg-transparent text-right text-[28px] font-semibold tracking-tight tabular-nums outline-none"
            aria-label={`${TYPE_NAME[type]} (${unit})`}
            aria-invalid={value !== "" && stored == null}
          />
          <span className="text-muted-foreground text-base">{unit}</span>
        </label>
        <TapButton type="button" variant="outline" size="icon-lg" whileTap={{ scale: 0.85 }} onClick={() => nudge(step)} aria-label={`${by} 늘리기`}>
          <Plus />
        </TapButton>
      </div>
      <p className="text-muted-foreground text-center text-[13px] tabular-nums">
        <SwapText
          text={
            value !== "" && stored == null
              ? `${min} ~ ${max}${unit} 사이로 적어 주세요`
              : stored != null && prev != null
                ? `지난번 ${measureText(type, prev)}보다 ${measureDelta(type, stored - prev)}`
                : `${unit} 단위, 소수점 ${type === "weight" ? "두" : "한"} 자리까지`
          }
        />
      </p>
    </div>
  );
}
