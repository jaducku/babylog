import { Droplets, Milk, Pill, Ruler } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@babylog/ui/utils";
import { recordDetail } from "@babylog/core/format";
import { HIGH_TEMP_C, isMeasure, type RecordRow } from "@babylog/core/records";

/**
 * The report's pictures of a day: a 24-hour timeline with a track for each kind of record, and the
 * elapsed-time rings.
 *
 * The timeline is read like beads on wires: a wire for feedings (a capsule, longer for more; hollow for
 * the breast), one for diapers (a ring when wet, filled when there was stool), and one each for
 * measurements and for supplements and medicines on the days that have them. The night hours are the
 * darker ends of each wire, and a needle marks now.
 *
 * Positions are SVG attributes in percent: the site's CSP allows no inline styles, and percent keeps
 * the marks round at any width. Each track is a nested svg, so a mark's height is a share of its own
 * track. Elements carrying data-pop / data-ring / data-now are animated and kept live by client/report.ts.
 */

const minutesOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const pct = (min: number) => `${Math.round((min / 1440) * 10000) / 100}%`;
const share = (v: number) => `${Math.round(v * 100) / 100}%`;

/** Hours drawn as night on every track. */
const NIGHT: [number, number][] = [
  [0, 6],
  [20, 24],
];

/** The height of the timeline by its number of tracks (24px each). */
const TRACKS: Record<number, string> = { 2: "h-12", 3: "h-18", 4: "h-24" };

/** A capsule standing on its track: half its length as a share of the track, from how much there was of `most`. */
const half = (amount: number | null, most: number) => 10 + (amount != null ? Math.min(1, amount / most) : 0.4) * 20;

function mark(r: RecordRow) {
  const at = minutesOf(r.local_time);
  const x = pct(at);
  const title = <title>{`${r.local_time} ${recordDetail(r)}`}</title>;
  if (r.type === "feeding") {
    const breast = r.feed_kind === "breast";
    const h = breast ? half(r.duration_min, 30) : half(r.amount_ml, 200);
    const ends = { x1: x, x2: x, y1: share(50 - h), y2: share(50 + h), strokeLinecap: "round" as const };
    return (
      <g key={r.id} data-pop data-x={at}>
        {title}
        <line {...ends} strokeWidth="6" className="stroke-chart-1" />
        {breast && <line {...ends} strokeWidth="2" className="stroke-card" />}
      </g>
    );
  }
  if (r.type === "diaper") {
    const stool = r.diaper_kind !== "wet";
    return (
      <circle key={r.id} data-pop data-x={at} cx={x} cy="50%" r="4.5" strokeWidth={stool ? 1 : 1.5} className={stool ? "fill-chart-2 stroke-card" : "fill-card stroke-chart-2"}>
        {title}
      </circle>
    );
  }
  const high = r.temp_c != null && r.temp_c >= HIGH_TEMP_C;
  return (
    <circle
      key={r.id}
      data-pop
      data-x={at}
      cx={x}
      cy="50%"
      r="4"
      strokeWidth="1"
      className={cn("stroke-card", r.type === "supplement" ? "fill-foreground/60" : high ? "fill-destructive" : "fill-chart-3")}
    >
      {title}
    </circle>
  );
}

export function DayTrack({
  records,
  nowMin,
  className,
}: {
  records: RecordRow[];
  /** Minutes into the day right now, for today's track. */
  nowMin?: number;
  className?: string;
}) {
  // Earliest first, so later marks draw over earlier ones and pop in left to right.
  const sorted = [...records].sort((a, b) => a.local_time.localeCompare(b.local_time));
  const of = (is: (r: RecordRow) => boolean) => sorted.filter(is);
  const tracks = [
    { key: "feeding", icon: <Milk className="text-chart-1" />, records: of((r) => r.type === "feeding"), always: true },
    { key: "diaper", icon: <Droplets className="text-chart-2" />, records: of((r) => r.type === "diaper"), always: true },
    { key: "measure", icon: <Ruler className="text-chart-3" />, records: of((r) => isMeasure(r.type)), always: false },
    { key: "given", icon: <Pill />, records: of((r) => r.type === "supplement"), always: false },
  ].filter((t) => t.always || t.records.length > 0);
  const n = tracks.length;
  return (
    <div data-track aria-hidden="true" className={cn("grid grid-cols-[auto_1fr] gap-x-2 gap-y-1", className)}>
      <div className="text-muted-foreground grid">
        {tracks.map((t) => (
          <span key={t.key} className="flex h-6 items-center [&_svg]:size-4">
            {t.icon}
          </span>
        ))}
      </div>
      <svg className={cn("block w-full overflow-visible", TRACKS[n])}>
        {[6, 12, 18].map((h) => (
          <line key={h} x1={pct(h * 60)} x2={pct(h * 60)} y1="0" y2="100%" className="stroke-border" strokeDasharray="2 3" />
        ))}
        {tracks.map((t, i) => (
          <svg key={t.key} data-track-of={t.key} y={share((i / n) * 100)} height={share(100 / n)} className="overflow-visible">
            <rect y="30%" width="100%" height="40%" rx="4" className="fill-muted" />
            {NIGHT.map(([a, b]) => (
              <rect key={a} x={pct(a * 60)} y="30%" width={pct((b - a) * 60)} height="40%" rx="4" className="fill-foreground/10" />
            ))}
            {t.records.map(mark)}
          </svg>
        ))}
        {nowMin != null && (
          <>
            <line data-now={nowMin} x1={pct(nowMin)} x2={pct(nowMin)} y1="0" y2="100%" className="stroke-foreground" strokeWidth="1.5" />
            {/* the needle's head: a line of no length with round ends is a dot, and moves with the needle */}
            <line data-now={nowMin} x1={pct(nowMin)} x2={pct(nowMin)} y1="0" y2="0" className="stroke-foreground" strokeWidth="6" strokeLinecap="round" />
          </>
        )}
      </svg>
      <div className="text-muted-foreground col-start-2 flex justify-between text-[13px] tabular-nums">
        {["0시", "6", "12", "18", "24"].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- elapsed-time rings

export function gapText(min: number): string {
  const r = Math.max(10, Math.round(min / 10) * 10);
  const h = Math.floor(r / 60);
  const m = r % 60;
  return h ? (m ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`;
}

/**
 * A ring that fills as time passes since the last record, up to the usual gap.
 * Past the usual gap it stays full: it describes the rhythm, it does not raise an alarm.
 * On the web's home the icon inside blinks slowly from ten minutes before the usual gap is up.
 */
export function ElapsedRing({ at, usual, tone, size = "lg", className, children }: { at: string | Date | null; usual: number | null; tone: "feeding" | "diaper"; size?: "lg" | "sm"; className?: string; children: ReactNode }) {
  const iso = at ? new Date(at).toISOString() : undefined;
  const frac = iso && usual ? Math.min(1, Math.max(0, (Date.now() - new Date(iso).getTime()) / 60_000 / usual)) : 0;
  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center", size === "lg" ? "size-16" : "size-12", className)}>
      <svg viewBox="0 0 72 72" aria-hidden="true" className="absolute inset-0 size-full">
        <circle cx="36" cy="36" r="31" fill="none" strokeWidth="6" className="stroke-muted" />
        {iso && usual && (
          <circle
            data-ring
            data-at={iso}
            data-usual={usual}
            cx="36"
            cy="36"
            r="31"
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
            pathLength="100"
            strokeDasharray="100"
            strokeDashoffset={100 - frac * 100}
            transform="rotate(-90 36 36)"
            className={tone === "feeding" ? "stroke-chart-1" : "stroke-chart-2"}
          />
        )}
      </svg>
      {/* The report script blinks the icon when the usual gap is nearly up (client/report.ts). */}
      <span data-ring-icon data-at={usual ? iso : undefined} data-usual={iso && usual ? usual : undefined} className={cn("relative", size === "lg" ? "[&_svg]:size-6" : "[&_svg]:size-5", tone === "feeding" ? "text-chart-1" : "text-chart-2")}>
        {children}
      </span>
    </span>
  );
}
