import { html, type Html } from "./html.js";

export interface Point {
  label: string; // full label for the tooltip, e.g. "12월 3일 (수)"
  tick: string; // short axis label, e.g. "3"
  value: number;
}

/**
 * One-series column chart as inline SVG: thin columns from a single baseline,
 * recessive grid, a native tooltip per column (hover/focus), value on the last column.
 * The page shows the same numbers in a table next to it.
 */
export function columnChart(title: string, unit: string, points: Point[]): Html {
  // SVG text scales with the drawing, so draw one variant per layout width and let CSS
  // show the one that matches; labels then stay at their real size on phones and desktops.
  return html`<figure class="chart">
  <figcaption>${title}</figcaption>
  ${[340, 560, 680, 1040].map((w) => svg(w, title, unit, points))}
</figure>`;
}

function svg(W: number, title: string, unit: string, points: Point[]): Html {
  const H = 180, L = 32, R = 8, T = 16, B = 22;
  const plotW = W - L - R, plotH = H - T - B;
  const max = niceMax(Math.max(1, ...points.map((p) => p.value)));
  const band = plotW / Math.max(1, points.length);
  const barW = Math.min(24, Math.max(2, band * 0.6));
  const y = (v: number) => T + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const every = Math.ceil(points.length / Math.max(4, Math.floor(plotW / 48)));
  const last = points.length - 1;

  return html`<svg class="w${W}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}">
    ${ticks.map((t) => html`<line class="grid" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/>
    <text class="axis" x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`)}
    ${points.map((p, i) => {
      const x = L + band * i + (band - barW) / 2;
      const h = Math.max(0, y(0) - y(p.value));
      const r = Math.min(4, barW / 2, h);
      return html`<g class="col" tabindex="0">
      <rect class="hit" x="${L + band * i}" y="${T}" width="${band}" height="${plotH}"/>
      ${h > 0 ? html`<path class="bar" d="${roundTop(x, y(0), barW, h, r)}"/>` : null}
      <title>${p.label}: ${p.value}${unit}</title>
      ${i % every === 0 || i === last ? html`<text class="axis" x="${x + barW / 2}" y="${H - 6}" text-anchor="middle">${p.tick}</text>` : null}
      ${i === last ? html`<text class="value" x="${x + barW / 2}" y="${y(p.value) - 4}" text-anchor="middle">${p.value}</text>` : null}
    </g>`;
    })}
  </svg>`;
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
