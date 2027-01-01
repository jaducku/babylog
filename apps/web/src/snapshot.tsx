import type { DiaryEntry } from "@babylog/core/diary-day";
import type { Food, SupplementFood } from "@babylog/core/nutrition";
import { isMeasure, latest, shiftDate, type Baby, type RecordRow } from "@babylog/core/records";
import { vaccinePlan, type VaccinationRow } from "@babylog/core/vaccine-plan";
import { daysInMonth } from "@babylog/report/calendar";
import { DOSE_DAYS, ReportView, reportQuery } from "./report-view.js";

/**
 * Everything the report shows, fetched at one moment. The server draws the first page from it;
 * after that the service worker (sw/sw.tsx) keeps it on the device and draws every page from it,
 * until it is read again: when the app comes into view with a snapshot more than a minute old, or
 * on a pull to refresh. No server code here: it runs in both places.
 */
export interface Snapshot {
  schema: number;
  /** When it was fetched (ISO). */
  at: string;
  email: string;
  family: { name: string; timezone: string };
  members: { name: string | null; email: string | null; role: string }[];
  /** Records are oldest first; the diary is in the order of its days. */
  babies: (Baby & { records: RecordRow[]; vaccinations: VaccinationRow[]; diary: DiaryEntry[] })[];
  /** What 100ml of each formula product holds, by product id (products with label values only). */
  foods: Record<string, Food>;
  /** What a serving of each supplement holds, by supplement id. */
  supplements: Record<string, SupplementFood>;
}

/** Raise when Snapshot changes shape: devices then fetch it anew instead of drawing an old one. */
export const SNAPSHOT_SCHEMA = 6;
export const SNAPSHOT_URL = "/app/snapshot.json";

/** The query flag that asks for a sync before the report is drawn. */
export const SYNC = "sync";

/** A report address (path and query) with the sync flag. */
export function syncUrl(path: string): string {
  const url = new URL(path, "http://x");
  url.searchParams.set(SYNC, "1");
  return url.pathname + url.search;
}

/** Date and minutes into the day in a time zone. */
function clock(timezone: string, now: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { today: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/**
 * The baby an address means, with more than one in the family. Every link inside the report names its baby; an
 * address that names none (the app opened from the home screen, the logo) means the baby looked at last.
 * `last`: that baby, as whoever draws the page remembers it (the service worker on the device, the server in a cookie).
 * `chose`: the baby to remember from now on, when the address named one.
 */
export function withBaby(query: Record<string, unknown>, babies: { id: string }[], last: string | null | undefined): { query: Record<string, unknown>; chose?: string } {
  if (babies.length < 2) return { query };
  const asked = babies.find((b) => b.id === query.baby);
  if (asked) return { query, chose: asked.id };
  return last && babies.some((b) => b.id === last) ? { query: { ...query, baby: last } } : { query };
}

export function SnapshotReport({ snapshot, query, version }: { snapshot: Snapshot; query: Record<string, unknown>; version: string }) {
  const { family, babies } = snapshot;
  const { today, minutes } = clock(family.timezone, new Date());
  const q = reportQuery(query, babies, today);
  const { records, vaccinations, diary } = babies.find((b) => b.id === q.baby.id)!;
  const monthEnd = `${q.month}-${daysInMonth(q.month)}`;
  return (
    <ReportView
      family={{ ...family, babies }}
      q={q}
      todayStr={today}
      nowMin={minutes}
      records={records.filter((r) => r.local_date >= q.from)}
      // With the day before the month: the first feeding of the month is told how long after the last one it was.
      monthRecords={records.filter((r) => r.local_date >= shiftDate(`${q.month}-01`, -1) && r.local_date <= monthEnd)}
      measured={records.filter((r) => isMeasure(r.type))}
      given={records.filter((r) => r.type === "supplement" && r.local_date > shiftDate(today, -DOSE_DAYS))}
      diary={diary}
      noted={records.filter((r) => r.memo)}
      foods={snapshot.foods}
      supplements={snapshot.supplements}
      vaccines={vaccinePlan(q.baby.birth_date, today, vaccinations)}
      last={{ feeding: latest(records, "feeding"), diaper: latest(records, "diaper") }}
      members={snapshot.members}
      email={snapshot.email}
      syncedAt={snapshot.at}
      version={version}
    />
  );
}
