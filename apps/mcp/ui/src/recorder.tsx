import { Check, Droplets, Milk, Pill, Ruler, Tablets } from "lucide-react";
import { useState } from "react";
import { isMeasure, MEASURE_TYPES, type MeasureType } from "@babylog/core/records";
import { call } from "./app";
import { Segmented, TapButton } from "./controls";
import { recordDetail, TYPE_NAME } from "./labels";
import { RecordForm, type Sheet as Draft } from "./record-form";
import { Sheet, useUi } from "./sheet";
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

/** Writes a new record on `date`, says under the card that it did, and offers to take it back. */
export function useLog(data: Ready, run: Run, date: string) {
  const { notify } = useUi();
  return async function log(mode: RecordType, args: Record<string, unknown>): Promise<boolean> {
    const tool = isMeasure(mode) ? "log_measurement" : { feeding: "log_feeding", diaper: "log_diaper", supplement: "manage_supplements" }[mode];
    let saved: RecordRow | undefined;
    const ok = await run(
      async () => {
        saved = (await call(tool, { baby: data.baby!.id, ...args })).record as RecordRow | undefined;
      },
      { date },
    );
    const id = saved?.id;
    if (ok)
      notify(
        `기록했어요${saved ? ` · ${saved.local_time} ${recordDetail(saved)}` : ""}`,
        id
          ? async () => {
              if (await run(() => call("edit_record", { id, delete: true }), { date })) notify("기록을 되돌렸어요");
            }
          : undefined,
      );
    return ok;
  };
}

/** What the sheet of a new record is called. */
const sheetTitle = (draft: Draft) => (draft.supplement ? draft.supplement.name : isMeasure(draft.mode) ? "측정 기록" : `${TYPE_NAME[draft.mode]} 기록`);

/**
 * Buttons for a new record on `date`; the form takes the card's place. A supplement's usual dose takes one tap.
 * `quiet`: the buttons are not what the screen is for, and stay outlined.
 */
export function Recorder({ data, run, date, quiet = false }: { data: Ready; run: Run; date: string; quiet?: boolean }) {
  // The sheet keeps what it was about while it goes away.
  const [draft, setDraft] = useState<Draft>({ mode: "feeding" });
  const [open, setOpen] = useState(false);
  const log = useLog(data, run, date);
  const { today } = data;
  const isToday = date === today;
  // The chosen day's records; none while another day is still being read.
  const given = data.date === date ? data.records : [];

  const save = async (mode: RecordType, args: Record<string, unknown>) => {
    if (await log(mode, args)) setOpen(false);
  };
  const show = (next: Draft) => {
    setDraft(next);
    setOpen(true);
  };
  const give = (s: Supplement) => {
    const already = given.some((r) => r.supplement_id === s.id);
    // Another dose, an earlier day, or a medicine needs a look at the amount and the time.
    if (already || !isToday || data.date !== date || s.kind === "medicine") show({ mode: "supplement", supplement: s });
    else void save("supplement", { action: "log", supplement: s.id });
  };

  return (
    <div className="recorder grid grid-cols-1" role="group" aria-label={isToday ? "기록하기" : "이 날 기록 추가"}>
      <div className="grid grid-cols-3 gap-2">
        {KINDS.map(({ mode, label, icon }) => (
          <TapButton
            key={mode}
            size="xl"
            variant={!quiet && isToday && !isMeasure(mode) ? "default" : "outline"}
            className="px-2 has-[>svg]:px-2"
            aria-haspopup="dialog"
            aria-label={`${label} 기록`}
            onClick={() => show({ mode })}
          >
            {icon}
            {label}
          </TapButton>
        ))}
      </div>
      {data.supplements.length > 0 && (
        <ul className="supplements grid grid-cols-2 gap-2 pt-2" aria-label="영양제·약">
          {data.supplements.map((s) => {
            const times = given.filter((r) => r.supplement_id === s.id); // oldest first
            const count = times.length;
            const when = times.at(-1)?.local_time;
            return (
              <li key={s.id} className="grid min-w-0 last:odd:col-span-2">
                <TapButton
                  variant="outline"
                  className="h-12 min-w-0 justify-start px-3"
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
      <Sheet open={open} onClose={() => setOpen(false)} title={sheetTitle(draft)}>
        <RecordForm
          key={`${draft.mode}-${draft.supplement?.id}`}
          sheet={draft}
          last={lastOf(data, draft.mode)}
          supplements={data.supplements}
          products={data.formula.products}
          tz={data.family.timezone}
          date={date}
          today={today}
          onSave={(args) => void save(draft.mode, args)}
          top={isMeasure(draft.mode) && <Segmented label="잰 것" value={draft.mode} options={MEASURE_NAME} onChange={(mode) => mode && setDraft({ mode })} />}
        />
      </Sheet>
    </div>
  );
}
