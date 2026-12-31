import { ChevronLeft, ChevronRight, MessagesSquare, NotebookPen, Trash2 } from "lucide-react";
import { useState } from "react";
import { DIARY_MAX, diaryDay } from "@babylog/core/diary-day";
import { shiftDate } from "@babylog/core/records";
import { diaryDate, DiaryList } from "@babylog/report/diary";
import { NavRow } from "@babylog/report/nav";
import { Button } from "@babylog/ui/components/button";
import { Input } from "@babylog/ui/components/input";
import { Textarea } from "@babylog/ui/components/textarea";
import { call } from "./app";
import { Field, TapButton } from "./controls";
import { nowHM } from "./labels";
import { SwapText } from "./motion";
import { Sheet, SheetBody, SheetFooter, Unit, useUi } from "./sheet";
import { BabyTabs } from "./today";
import type { DiaryEntry, PageProps } from "./types";

/**
 * The diary of one day: what was written about it, and the memos kept with its records, in order of time.
 * It is written and corrected here; a memo is corrected with its record, on the day's card. The arrows go a day back and forth.
 */
export function DiaryPage({ data, run, load, open }: PageProps) {
  const { today, date } = data;
  const { notify } = useUi();
  const baby = data.baby!;
  const items = diaryDay(date, data.diary, data.records);
  /** The entry being corrected, or a new one. */
  const [draft, setDraft] = useState<DiaryEntry | "new" | null>(null);
  const editing = draft && draft !== "new" ? draft : null;

  async function save(text: string, time: string) {
    if (editing) {
      if (await run(() => call("manage_diary", { action: "update", id: editing.id, text, at: time || null }))) {
        setDraft(null);
        notify("일기를 고쳤어요");
      }
      return;
    }
    let saved: DiaryEntry | undefined;
    const ok = await run(async () => {
      saved = (await call("manage_diary", { action: "write", baby: baby.id, text, date, ...(time ? { at: time } : {}) })).entry as DiaryEntry | undefined;
    });
    if (!ok) return;
    setDraft(null);
    const id = saved?.id;
    notify(
      "일기에 썼어요",
      id
        ? async () => {
            if (await run(() => call("manage_diary", { action: "remove", id }))) notify("쓴 일기를 되돌렸어요");
          }
        : undefined,
    );
  }

  return (
    <Unit
      id="diary"
      title={`일기 · ${diaryDate(date)}`}
      aside={
        <div className="-mr-3 flex">
          <Button variant="ghost" size="icon-lg" className="text-foreground" aria-label="전날" onClick={() => load({ date: shiftDate(date, -1) })}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon-lg" className="text-foreground" aria-label="다음 날" disabled={date >= today} onClick={() => load({ date: shiftDate(date, 1) })}>
            <ChevronRight />
          </Button>
        </div>
      }
    >
      <BabyTabs data={data} load={load} className="border-b px-4 py-2" />
      {items.length > 0 ? (
        <DiaryList items={items} showAuthor={data.family.members.length > 1} onEntry={setDraft} pad="px-4" />
      ) : (
        <p className="text-muted-foreground py-6 text-center text-[13px]">{date === today ? "오늘 쓴 일기가 없어요" : "이 날 쓴 일기가 없어요"}</p>
      )}
      {items.some((i) => i.record) && <p className="text-muted-foreground border-t px-4 py-3 text-[13px] break-keep">기록에 적은 메모는 하루 기록의 기록 목록에서 그 기록을 눌러 고쳐요.</p>}
      <div className="border-t px-4 py-4">
        <TapButton size="xl" className="w-full" aria-haspopup="dialog" onClick={() => setDraft("new")}>
          <NotebookPen />
          일기 쓰기
        </TapButton>
      </div>
      {/* The diary is the family's own; what is shared with other families is the community's. */}
      <div className="border-t">
        <NavRow page="community" icon={<MessagesSquare />} title="커뮤니티" summary="다른 가족과 나누는 글" go={() => open("community")} />
      </div>
      <Sheet open={draft != null} onClose={() => setDraft(null)} title={editing ? "일기 고치기" : `${diaryDate(date)} 일기`}>
        {draft != null && (
          <DiaryForm
            key={editing?.id ?? "new"}
            entry={editing}
            now={date === today ? () => nowHM(data.family.timezone) : null}
            onSave={(text, time) => void save(text, time)}
            onDelete={
              editing
                ? async () => {
                    if (await run(() => call("manage_diary", { action: "remove", id: editing.id }))) {
                      setDraft(null);
                      notify("일기를 지웠어요");
                    }
                  }
                : undefined
            }
          />
        )}
      </Sheet>
    </Unit>
  );
}

/** What is written, and the time of day it is about, if any: left empty, it is the diary of the day as a whole. */
function DiaryForm({ entry, now, onSave, onDelete }: { entry: DiaryEntry | null; /** The time now, on a day that is today. */ now: (() => string) | null; onSave: (text: string, time: string) => void; onDelete?: () => void }) {
  const [text, setText] = useState(entry?.body ?? "");
  const [time, setTime] = useState(entry?.time ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <>
      <SheetBody className="diary-form grid grid-cols-1 content-start gap-4">
        <Field label="글">
          <Textarea value={text} maxLength={DIARY_MAX} onChange={(e) => setText(e.target.value)} placeholder="오늘 있었던 일, 처음 한 것, 짧은 메모" aria-label="일기" />
        </Field>
        <Field label="시각 (선택)">
          <div className="times flex gap-2">
            <Input className="h-11 min-w-0 flex-1" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="시각" />
            {now && (
              <Button type="button" variant="outline" className="h-11 px-3 text-[13px]" onClick={() => setTime(now())}>
                지금
              </Button>
            )}
            <Button type="button" variant="outline" className="h-11 px-3 text-[13px]" disabled={!time} onClick={() => setTime("")}>
              비우기
            </Button>
          </div>
          <p className="text-muted-foreground text-[13px] break-keep">비워 두면 그날의 일기로, 시각을 넣으면 그때의 메모로 남아요.</p>
        </Field>
      </SheetBody>
      <SheetFooter>
        {onDelete && (
          <TapButton
            type="button"
            size="xl"
            variant={confirmDelete ? "destructive" : "outline"}
            className="flex-1"
            animate={confirmDelete ? { x: [0, -5, 5, -3, 3, 0] } : { x: 0 }}
            transition={{ x: { duration: 0.35 } }}
            onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}
          >
            <Trash2 />
            <SwapText text={confirmDelete ? "정말 삭제" : "삭제"} />
          </TapButton>
        )}
        <TapButton type="button" size="xl" className="flex-2" disabled={!text.trim()} onClick={() => onSave(text.trim(), time)}>
          저장
        </TapButton>
      </SheetFooter>
    </>
  );
}
