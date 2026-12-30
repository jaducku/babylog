import { ChevronLeft, ChevronRight, NotebookPen, UserRound } from "lucide-react";
import type { DiaryEntry, DiaryItem } from "@babylog/core/diary-day";
import { Button } from "@babylog/ui/components/button";
import { cn } from "@babylog/ui/utils";
import { recordParts, shiftMonth, TypeIcon } from "./calendar.js";
import { Act, type Go } from "./nav.js";

/**
 * The diary: what was written about a day, and the memos kept with the day's records, read together.
 * The web shows a month of such days, the MCP App one day, where an entry is tapped to correct it.
 */

/** "12월 30일 (수)" */
export function diaryDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m}월 ${d}일 (${"일월화수목금토"[new Date(`${date}T12:00:00Z`).getUTCDay()]})`;
}

/**
 * A day's lines, as diaryDays() orders them: the time (or "일기" for what is about the whole day), what kind
 * of line it is, and the words. A memo says under it which record it was kept with.
 * `onEntry` makes what was written a button (the MCP App corrects it in a form); `pad` is the rows' side padding.
 */
export function DiaryList({ items, showAuthor, onEntry, pad = "px-2" }: { items: DiaryItem[]; showAuthor: boolean; onEntry?: (entry: DiaryEntry) => void; pad?: string }) {
  return (
    <ul data-diary className="divide-y">
      {items.map((it) => {
        const record = it.record ? recordParts(it.record) : null;
        const author = showAuthor ? (it.entry ? it.entry.author_name : it.record.created_by_name) : null;
        const body = (
          <>
            <span className="w-11 shrink-0 pt-1 text-[15px] font-semibold tabular-nums">{it.time ?? <span className="text-muted-foreground text-[13px] font-medium">일기</span>}</span>
            {it.entry ? (
              <span className="bg-muted text-foreground/70 flex size-8 shrink-0 items-center justify-center rounded-full">
                <NotebookPen aria-hidden="true" className="size-4" />
              </span>
            ) : (
              <TypeIcon r={it.record} />
            )}
            <div className="grid min-w-0 flex-1 gap-1">
              <p className="pt-1 text-[15px] break-words whitespace-pre-wrap">{it.entry ? it.entry.body : it.record.memo}</p>
              {(record || author) && (
                <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] tabular-nums">
                  {record && <span className="break-keep">{[`${record.label}${record.figure ? ` ${record.figure}` : ""}`, ...record.facts].join(" · ")}</span>}
                  {author && (
                    <span className="inline-flex items-center gap-1">
                      <UserRound aria-hidden="true" className="size-3" />
                      {author}
                    </span>
                  )}
                </div>
              )}
            </div>
          </>
        );
        const row = cn("flex min-h-12 w-full items-start gap-3 py-3 text-left", pad);
        return (
          <li key={it.key} data-diary-line={it.entry ? "entry" : "memo"}>
            {it.entry && onEntry ? (
              <button type="button" aria-haspopup="dialog" className={cn(row, "hover:bg-muted/50 focus-visible:bg-muted/50 outline-none")} onClick={() => onEntry(it.entry)}>
                {body}
                <ChevronRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0 self-center" />
              </button>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The month of the diary and the way to the ones beside it. Nothing lies before `first`, the earliest month with
 * something to read, or after this month.
 */
export function MonthSwitch({ month, todayStr, first, to }: { month: string; todayStr: string; first: string | null; to: (month: string) => Go }) {
  const [y, m] = month.split("-").map(Number);
  const thisMonth = todayStr.slice(0, 7);
  const arrow = (go: Go | null, label: string, icon: typeof ChevronLeft) => {
    const Icon = icon;
    return go ? (
      <Button asChild variant="ghost" size="icon-lg">
        <Act go={go} data-nav data-month-link aria-label={label} title={label}>
          <Icon className="size-5" />
        </Act>
      </Button>
    ) : (
      <Button variant="ghost" size="icon-lg" disabled aria-label={label}>
        <Icon className="size-5" />
      </Button>
    );
  };
  return (
    <div data-month-switch className="flex items-center justify-between gap-2">
      {arrow(first != null && month > first ? to(shiftMonth(month, -1)) : null, "이전 달", ChevronLeft)}
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold tabular-nums">
          {y}년 {m}월
        </h2>
        {month !== thisMonth && (
          <Button asChild variant="outline">
            <Act go={to(thisMonth)} data-nav>
              이번 달
            </Act>
          </Button>
        )}
      </div>
      {arrow(month < thisMonth ? to(shiftMonth(month, 1)) : null, "다음 달", ChevronRight)}
    </div>
  );
}
