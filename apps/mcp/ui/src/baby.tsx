import { Pencil, Syringe } from "lucide-react";
import { useRef, useState } from "react";
import { birthOf, MeasureBody, MeasureTable } from "@babylog/report/measures";
import { NavRow } from "@babylog/report/nav";
import { ProfileTable } from "@babylog/report/profile";
import { isMeasure, MEASURES, type MeasureType } from "@babylog/core/records";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Input } from "@babylog/ui/components/input";
import { call } from "./app";
import { Field, fieldText, Segmented, TapButton } from "./controls";
import { TYPE_NAME } from "./labels";
import { Collapse } from "./motion";
import { RecordForm } from "./record-form";
import { lastOf, useLog } from "./recorder";
import { Sheet, Unit } from "./sheet";
import { BabyTabs } from "./today";
import type { Baby, PageProps, Ready, Run } from "./types";

/**
 * The baby: the latest of each measurement, each of which opens its own screen, the vaccinations, then the basic facts.
 * What is measured comes first: it is what changes. The facts that do not are read and corrected under it.
 */
export function BabyPage({ data, run, load, open }: PageProps) {
  const baby = data.baby!;
  const counts = data.vaccine_counts;
  const [editing, setEditing] = useState(false);
  return (
    <Unit id="baby" title="아기" aside={baby.name}>
      <BabyTabs data={data} load={load} className="border-b px-4 py-2" />
      <section data-section="measures" className="grid grid-cols-1 gap-2 pt-4">
        <h2 className="px-4 font-semibold">측정</h2>
        <MeasureTable measures={data.measures} todayStr={data.today} to={(type) => () => open(type)} />
      </section>
      <div className="border-t">
        <NavRow
          page="vaccines"
          go={() => open("vaccines")}
          icon={<Syringe />}
          title="예방접종"
          summary={
            counts ? (
              <>
                {counts.overdue > 0 && (
                  <Badge variant="outline" className="border-destructive/40 text-destructive">
                    시기 지남 {counts.overdue}
                  </Badge>
                )}
                {counts.due > 0 && <Badge variant="outline">지금 {counts.due}</Badge>}
                {counts.overdue + counts.due === 0 && `${counts.done_to_date} / ${counts.total_to_date}`}
              </>
            ) : (
              "생일을 등록하세요"
            )
          }
        />
      </div>
      <section data-section="profile" className="border-t px-4 py-2">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">기본정보</h2>
          <Button variant="ghost" className="text-muted-foreground -mr-3 h-11 px-3" aria-expanded={editing} onClick={() => setEditing(!editing)}>
            <Pencil />
            {editing ? "닫기" : "고치기"}
          </Button>
        </div>
        <Collapse show={editing}>
          <ProfileForm key={baby.id} baby={baby} today={data.today} run={run} onDone={() => setEditing(false)} />
        </Collapse>
        <Collapse show={!editing}>
          <ProfileTable baby={baby} todayStr={data.today} />
        </Collapse>
      </section>
    </Unit>
  );
}

const SEX_NAME = { female: "여아", male: "남아" } as const;

/** Corrects the basic facts. Only what changed is sent; an emptied field is cleared. */
function ProfileForm({ baby, today, run, onDone }: { baby: Baby; today: string; run: Run; onDone: () => void }) {
  const [name, setName] = useState(baby.name);
  const [birth, setBirth] = useState(baby.birth_date ?? "");
  const birthField = useRef<HTMLInputElement>(null);
  const [sex, setSex] = useState(baby.sex);
  const [weight, setWeight] = useState(baby.birth_weight_g != null ? fieldText("weight", baby.birth_weight_g) : "");
  const [height, setHeight] = useState(baby.birth_height_mm != null ? fieldText("height", baby.birth_height_mm) : "");
  // Undefined: something that cannot be a size at birth was typed.
  const size = (text: string, min: number, max: number) => {
    const n = Number(text.replace(",", "."));
    return text.trim() === "" ? null : n >= min && n <= max ? n : undefined;
  };
  const kilos = size(weight, MEASURES.weight.min, 8);
  const cm = size(height, MEASURES.height.min, 70);
  const decimal = (set: (v: string) => void) => (e: { target: { value: string } }) => set(e.target.value.replace(/[^0-9.,]/g, ""));
  async function save() {
    // A half-typed date reads as empty: it must not clear the birthday.
    if (birthField.current?.reportValidity() === false) return;
    const args = {
      ...(name.trim() !== baby.name ? { baby_name: name.trim() } : {}),
      ...(birth !== (baby.birth_date ?? "") ? { birth_date: birth || null } : {}),
      sex,
      birth_weight_kg: kilos,
      birth_height_cm: cm,
    };
    if (await run(() => call("manage_family", { action: "update_baby", baby: baby.id, ...args }))) onDone();
  }
  return (
    <div className="grid gap-4 p-1 pb-2">
      <div className="grid grid-cols-2 gap-3">
        <Field label="이름">
          <Input className="h-11" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} aria-label="이름" />
        </Field>
        <Field label="생일">
          <Input ref={birthField} className="h-11" type="date" max={today} value={birth} onChange={(e) => setBirth(e.target.value)} aria-label="생일" />
        </Field>
      </div>
      <Segmented label="성별" value={sex} options={SEX_NAME} onChange={setSex} allowEmpty />
      <div className="grid grid-cols-2 gap-3">
        <Field label="출생 몸무게 (kg)">
          <Input className="h-11" inputMode="decimal" value={weight} aria-invalid={kilos === undefined} onChange={decimal(setWeight)} placeholder="예: 3.2" aria-label="출생 몸무게" />
        </Field>
        <Field label="출생 키 (cm)">
          <Input className="h-11" inputMode="decimal" value={height} aria-invalid={cm === undefined} onChange={decimal(setHeight)} placeholder="예: 50" aria-label="출생 키" />
        </Field>
      </div>
      {(kilos === undefined || cm === undefined) && <p className="text-destructive text-[13px]">출생 몸무게는 0.3 ~ 8kg, 키는 20 ~ 70cm 사이로 적어 주세요.</p>}
      <TapButton size="xl" disabled={!name.trim() || kilos === undefined || cm === undefined} onClick={() => void save()}>
        저장
      </TapButton>
    </div>
  );
}

/** One kind of measurement: a new one, the line, and the last ones. */
export function MeasurePage({ data, run, type }: { data: Ready; run: Run; type: MeasureType }) {
  const [adding, setAdding] = useState(false);
  const log = useLog(data, run, data.today);
  const points = data.measures[type];
  return (
    <Unit id={type} title={TYPE_NAME[type]} aside={data.baby!.name}>
      <div className="grid grid-cols-1 gap-4 px-4 py-4">
      {points.length > 0 ? (
        <MeasureBody type={type} points={points} todayStr={data.today} birth={birthOf(type, data.baby!)} doses={data.doses} />
      ) : (
        <p className="text-muted-foreground text-[13px]">아직 기록이 없어요. 아래 버튼이나 대화로 남길 수 있어요.</p>
      )}
      <TapButton size="xl" aria-haspopup="dialog" onClick={() => setAdding(true)}>
        {TYPE_NAME[type]} 기록하기
      </TapButton>
      <Sheet open={adding} onClose={() => setAdding(false)} title={`${TYPE_NAME[type]} 기록`}>
        <RecordForm
          sheet={{ mode: type }}
          last={lastOf(data, type)}
          supplements={[]}
          products={[]}
          tz={data.family.timezone}
          date={data.today}
          today={data.today}
          onSave={async (args) => {
            if (await log(type, args)) setAdding(false);
          }}
        />
      </Sheet>
      {points.length > 0 && <p className="text-muted-foreground text-[13px] break-keep">고치거나 지우려면 그날 하루 기록의 기록 목록에서 기록을 누르세요.</p>}
      </div>
    </Unit>
  );
}
