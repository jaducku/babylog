import type { ReactNode } from "react";
import { cn } from "@babylog/ui/utils";

/**
 * The elapsed-time rings of the report. The ring's arc is an SVG attribute (the site's CSP allows no inline
 * styles); elements carrying data-ring are kept live by client/report.ts.
 */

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
