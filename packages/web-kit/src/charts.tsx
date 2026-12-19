import { cn } from "@babylog/ui/utils";

export interface Point {
  label: string; // full label for the tooltip, e.g. "12월 3일 (수)"
  tick: string; // short axis label, e.g. "3"
  value: number;
}

/** Which drawing width to show at which breakpoint (Tailwind classes, so the CSS build sees them). */
export type Variant = { w: number; className: string };

/** Charts half the content width on md+ (portal report). */
export const HALF: Variant[] = [
  { w: 320, className: "block sm:hidden md:block lg:hidden" },
  { w: 480, className: "hidden sm:block md:hidden lg:block" },
];
/** Charts in a 3-column row on lg, full width below (admin dashboard). */
export const THIRD: Variant[] = [
  { w: 320, className: "block sm:hidden lg:block" },
  { w: 560, className: "hidden sm:block lg:hidden" },
];

/**
 * One-series column chart as inline SVG: thin columns from a single baseline,
 * recessive grid, a native tooltip per column (hover/focus), value on the last column.
 * SVG text scales with the drawing, so one variant is drawn per layout width and CSS
 * shows the one that fits; labels stay at their real size. The page also shows the numbers in a table.
 */
export function ColumnChart({ title, unit, points, variants }: { title: string; unit: string; points: Point[]; variants: Variant[] }) {
  return (
    <figure className="grid gap-3">
      <figcaption className="text-sm font-medium">{title}</figcaption>
      {variants.map((v) => (
        <Svg key={v.className} width={v.w} className={v.className} title={title} unit={unit} points={points} />
      ))}
    </figure>
  );
}

function Svg({ width: W, className, title, unit, points }: { width: number; className: string; title: string; unit: string; points: Point[] }) {
  const H = 170, L = 28, R = 4, T = 16, B = 22;
  const plotW = W - L - R, plotH = H - T - B;
  const max = niceMax(Math.max(1, ...points.map((p) => p.value)));
  const band = plotW / Math.max(1, points.length);
  const barW = Math.min(24, Math.max(2, band * 0.6));
  const y = (v: number) => T + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const every = Math.ceil(points.length / Math.max(4, Math.floor(plotW / 44)));
  const last = points.length - 1;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} className={cn("h-auto w-full overflow-visible", className)}>
      {ticks.map((t) => (
        <g key={t}>
          <line className="stroke-border" strokeDasharray={t === 0 ? undefined : "3 3"} x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
          <text className="fill-muted-foreground text-[11px]" x={L - 6} y={y(t) + 4} textAnchor="end">
            {fmt(t)}
          </text>
        </g>
      ))}
      {points.map((p, i) => {
        const x = L + band * i + (band - barW) / 2;
        const h = Math.max(0, y(0) - y(p.value));
        const r = Math.min(4, barW / 2, h);
        return (
          <g key={i} className="group outline-none" tabIndex={0}>
            <rect className="fill-transparent group-hover:fill-muted group-focus:fill-muted" x={L + band * i} y={T} width={band} height={plotH} rx={4} />
            {h > 0 && <path className="fill-chart-1" d={roundTop(x, y(0), barW, h, r)} />}
            <title>{`${p.label}: ${p.value}${unit}`}</title>
            {(i % every === 0 || i === last) && (
              <text className="fill-muted-foreground text-[11px]" x={x + barW / 2} y={H - 6} textAnchor="middle">
                {p.tick}
              </text>
            )}
            {i === last && (
              <text className="fill-foreground text-xs font-semibold" x={x + barW / 2} y={y(p.value) - 5} textAnchor="middle">
                {p.value}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function roundTop(x: number, base: number, w: number, h: number, r: number): string {
  const top = base - h;
  return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${base}Z`;
}

function niceMax(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
