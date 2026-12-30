/**
 * The diary as data: what was written about a baby's days, and a day as its page shows it.
 * No database here, so the web app's service worker can use it in the browser too. diary.ts reads and writes.
 */
import type { RecordRow } from "./records.js";

/** Something written about a baby's day that belongs to no record. */
export interface DiaryEntry {
  id: string;
  baby_id: string;
  baby_name: string;
  /** The day it is about ("YYYY-MM-DD"), in the family's time zone. */
  day: string;
  /** "HH:MM" when it is about a moment (a bath, a first smile); null when it is about the day as a whole. */
  time: string | null;
  body: string;
  /** Who wrote it. An entry is its writer's: sharing between members will go by this. */
  author_id: string | null;
  author_name: string | null;
}

/** The longest an entry may be (the same as the check in db.ts). */
export const DIARY_MAX = 4000;

/** A line of a diary day: something written, or the memo kept with one of the day's records. */
export type DiaryItem =
  | { key: string; time: string | null; entry: DiaryEntry; record?: undefined }
  | { key: string; time: string; record: RecordRow; entry?: undefined };

export interface DiaryDay {
  date: string;
  items: DiaryItem[];
}

/**
 * The days that have something to read, the latest day first. In a day, what was written about the whole
 * day comes first, then the moments in order of time: the entries with a time and the memos of the records.
 */
export function diaryDays(entries: DiaryEntry[], records: RecordRow[]): DiaryDay[] {
  const byDate = new Map<string, DiaryItem[]>();
  const put = (date: string, item: DiaryItem) => {
    const items = byDate.get(date);
    if (items) items.push(item);
    else byDate.set(date, [item]);
  };
  for (const e of entries) put(e.day, { key: e.id, time: e.time, entry: e });
  for (const r of records) if (r.memo) put(r.local_date, { key: r.id, time: r.local_time, record: r });
  // The sort keeps what is equal in the order it came: entries as they were written, before the memos.
  for (const items of byDate.values()) items.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  return [...byDate.entries()].map(([date, items]) => ({ date, items })).sort((a, b) => b.date.localeCompare(a.date));
}

/** One day of the diary; no lines when nothing was written or noted. */
export function diaryDay(date: string, entries: DiaryEntry[], records: RecordRow[]): DiaryItem[] {
  return diaryDays(entries.filter((e) => e.day === date), records.filter((r) => r.local_date === date))[0]?.items ?? [];
}

/** One entry as the model reads it, id included so it can correct the entry. */
export function describeEntry(e: DiaryEntry): string {
  return `${e.day}${e.time ? ` ${e.time}` : ""} [${e.baby_name}] "${e.body}"${e.author_name ? ` (쓴 사람: ${e.author_name})` : ""} (id: ${e.id})`;
}
