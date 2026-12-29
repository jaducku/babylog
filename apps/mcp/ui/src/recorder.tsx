import { Check, Droplets, Milk, Pill, Ruler, Tablets } from "lucide-react";
import { useEffect, useState } from "react";
import { isMeasure, MEASURE_TYPES, type MeasureType } from "@babylog/core/records";
import { cn } from "@babylog/ui/utils";
import { call } from "./app";
import { Segmented, TapButton } from "./controls";
import { recordDetail, TYPE_NAME } from "./labels";
import { Collapse } from "./motion";
import { RecordForm, type Sheet } from "./record-form";
import type { Ready, RecordRow, RecordType, Run, Supplement } from "./types";

const MEASURE_NAME = Object.fromEntries(MEASURE_TYPES.map((t) => [t, TYPE_NAME[t]])) as Record<MeasureType, string>;
const KINDS = [
  { mode: "feeding", label: TYPE_NAME.feeding, icon: <Milk /> },
  { mode: "diaper", label: TYPE_NAME.diaper, icon: <Droplets /> },
  // one button for all measurements; the form asks which
  { mode: "weight", label: "측정", icon: <Ruler /> },
] as const;

/** The baby's last record of a type, which a new one starts from. */
export const lastOf = (data: Ready, mode: RecordType): RecordRow | null => (mode === "supplement" ? null : (data.last?.[mode] ?? null));

/** Writes a new record on `date`, and says for a moment that it did. */
export function useLog(data: Ready, run: Run, date: string) {
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), 4000);
    return () => clearTimeout(t);
  }, [done]);
  async function log(mode: RecordType, args: Record<string, unknown>): Promise<boolean> {
    const tool = isMeasure(mode) ? "log_measurement" : { feeding: "log_feeding", diaper: "log_diaper", supplement: "manage_supplements" }[mode];
    let saved: RecordRow | undefined;
    const ok = await run(
      async () => {
        saved = (await call(tool, { baby: data.baby!.id, ...args })).record as RecordRow | undefined;
      },
      { date },
    );
    if (ok) setDone(`기록했어요${saved ? ` · ${saved.local_time} ${recordDetail(saved)}` : ""}`);
    return ok;
  }
  return { log, done, clear: () => setDone(null) };
}

export function Done({ text }: { text: string | null }) {
  return (
    <div role="status">
      <Collapse show={!!text}>
        <p className="text-muted-foreground flex items-center justify-center gap-2 pt-3 text-center text-[13px]">
          <Check className="size-4 shrink-0" />
          {text}
        </p>
      </Collapse>
    </div>
  );
}

/** Buttons for a new record on `date`; the form unfolds under them. A supplement's usual dose takes one tap. */
export function Recorder({ data, run, date }: { data: Ready; run: Run; date: string }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const { log, done, clear } = useLog(data, run, date);
  const { today } = data;
  const isToday = date === today;
  // The chosen day's records; none while another day is still being read.
  const given = data.date === date ? data.records : [];

  const save = async (mode: RecordType, args: Record<string, unknown>) => {
    if (await log(mode, args)) setSheet(null);
  };
  const open = (next: Sheet) => {
    clear();
    setSheet(sheet?.mode === next.mode && sheet.supplement?.id === next.supplement?.id ? null : next);
  };
  const give = (s: Supplement) => {
    const already = given.some((r) => r.supplement_id === s.id);
    // Another dose, an earlier day, or a medicine needs a look at the amount and the time.
    if (already || !isToday || data.date !== date || s.kind === "medicine") open({ mode: "supplement", supplement: s });
    else void save("supplement", { action: "log", supplement: s.id });
  };

  return (
    <div className="recorder grid grid-cols-1" role="group" aria-label={isToday ? "기록하기" : "이 날 기록 추가"}>
      <div className="grid grid-cols-3 gap-2">
        {KINDS.map(({ mode, label, icon }) => {
          const on = sheet != null && (sheet.mode === mode || (isMeasure(mode) && isMeasure(sheet.mode)));
          const filled = sheet ? on : isToday && !isMeasure(mode);
          return (
            <TapButton
              key={mode}
              size="xl"
              variant={filled ? "default" : "outline"}
              className="px-2 has-[>svg]:px-2"
              aria-expanded={on}
              aria-label={`${label} 기록`}
              onClick={() => (on ? setSheet(null) : open({ mode }))}
            >
              {icon}
              {label}
            </TapButton>
          );
        })}
      </div>
      {data.supplements.length > 0 && (
        <ul className="supplements grid grid-cols-2 gap-2 pt-2" aria-label="영양제·약">
          {data.supplements.map((s) => {
            const times = given.filter((r) => r.supplement_id === s.id); // oldest first
            const count = times.length;
            const when = times.at(-1)?.local_time;
            const on = sheet?.supplement?.id === s.id;
            return (
              <li key={s.id} className="grid min-w-0 last:odd:col-span-2">
                <TapButton
                  variant="outline"
                  className={cn("h-12 min-w-0 justify-start px-3", on && "border-primary")}
                  aria-expanded={on}
                  aria-label={`${s.name} ${s.serving}${s.unit} ${count ? `더 먹임 (${when})` : "먹임"}`}
                  onClick={() => give(s)}
                >
                  {count ? <Check /> : s.kind === "medicine" ? <Tablets className="text-muted-foreground" /> : <Pill className="text-muted-foreground" />}
                  <span className="min-w-0 flex-1 truncate text-left">{s.name}</span>
                  <span className="text-muted-foreground shrink-0 text-[13px] font-normal tabular-nums">
                    {count ? `${when}${times.length > 1 ? ` 외 ${times.length - 1}` : ""}` : "먹임"}
                  </span>
                </TapButton>
              </li>
            );
          })}
        </ul>
      )}
      <Collapse show={!!sheet}>
        {sheet && (
          <div className="grid grid-cols-1 gap-4 px-1 pt-4 pb-1">
            {isMeasure(sheet.mode) && <Segmented label="잰 것" value={sheet.mode} options={MEASURE_NAME} onChange={(mode) => mode && setSheet({ mode })} />}
            <RecordForm
              key={`${sheet.mode}-${sheet.supplement?.id}`}
              sheet={sheet}
              last={lastOf(data, sheet.mode)}
              supplements={data.supplements}
              products={data.formula.products}
              tz={data.family.timezone}
              date={date}
              today={today}
              onCancel={() => setSheet(null)}
              onSave={(args) => void save(sheet.mode, args)}
            />
          </div>
        )}
      </Collapse>
      <Done text={done} />
    </div>
  );
}
