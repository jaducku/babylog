import { cn } from "@babylog/ui/utils";

export interface Point {
  label: string; // full label for the tooltip, e.g. "12월 3일 (수)"
  tick: string; // short axis label, e.g. "3"
  value: number;
}

/**
 * Drawing widths and the chart widths they are shown at (Tailwind classes, so the CSS build sees them):
 * close enough together that the 13px labels are never blown up by much.
 */
const DRAWINGS = [
  { w: 320, className: "block @sm:hidden" },
  { w: 400, className: "hidden @sm:block @lg:hidden" },
  { w: 520, className: "hidden @lg:block @2xl:hidden" },
  { w: 680, className: "hidden @2xl:block" },
];

/**
 * One-series column chart as inline SVG: thin columns from a single baseline,
 * recessive grid, a native tooltip per column (hover/focus), value on the last column.
 * SVG text scales with the drawing, so it is drawn at a few widths and CSS shows the one
 * that fits the chart's own width. The page also shows the numbers in a table.
 */
export function ColumnChart({ title, unit, points }: { title: string; unit: string; points: Point[] }) {
  return (
    <figure className="@container">
      <figcaption className="mb-3 text-[15px] font-medium">{title}</figcaption>
      {DRAWINGS.map((d) => (
        <Svg key={d.w} width={d.w} className={d.className} title={title} unit={unit} points={points} />
      ))}
    </figure>
  );
}

function Svg({ width: W, className, title, unit, points }: { width: number; className: string; title: string; unit: string; points: Point[] }) {
  const H = 176, L = 36, R = 12, T = 20, B = 24;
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
          <text className="fill-muted-foreground text-[13px]" x={L - 6} y={y(t) + 4} textAnchor="end">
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
              <text className="fill-muted-foreground text-[13px]" x={x + barW / 2} y={H - 6} textAnchor="middle">
                {p.tick}
              </text>
            )}
            {i === last && (
              <text className="fill-foreground text-[13px] font-semibold" x={x + barW / 2} y={y(p.value) - 5} textAnchor="middle">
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
