import { Minus, Plus } from "lucide-react";
import { m } from "motion/react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Button } from "@babylog/ui/components/button";
import { Label } from "@babylog/ui/components/label";
import { ToggleGroup, ToggleGroupItem } from "@babylog/ui/components/toggle-group";
import { gramsDelta, kg } from "./labels";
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

export function Stepper({ value, step, unit, label, onChange }: { value: number; step: number; unit: string; label: string; onChange: (v: number) => void }) {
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
export function WeightField({ value, onChange, prevG, valid }: { value: string; onChange: (v: string) => void; prevG: number | null; valid: boolean }) {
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

