/**
 * What moves on with the clock, with no request: elapsed times (time[data-ago]), the rings (circle[data-ring]),
 * the "now" mark on today's line of feedings, and the icon of a ring that blinks when it is nearly time.
 * All of it is worked out from what the page was drawn with (data-* attributes).
 */
import { animate } from "motion";
import { $$, reduce } from "./dom";

/** Same wording as span() in @babylog/core/format. */
function span(min: number): string {
  const [h, m] = [Math.floor(min / 60), min % 60];
  return h ? (m ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`;
}

/** Same wording as ago() in @babylog/core/format. */
function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return m ? `${h}시간 ${m}분 전` : `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

export const ringOffset = (c: SVGCircleElement) => {
  const min = (Date.now() - new Date(c.dataset.at!).getTime()) / 60_000;
  return 100 - Math.min(1, Math.max(0, min / Number(c.dataset.usual))) * 100;
};

export function tick() {
  for (const t of $$<HTMLTimeElement>("time[data-ago]")) {
    const text = ago(t.dateTime);
    if (t.textContent !== text) t.textContent = text;
  }
  for (const c of $$<SVGCircleElement>("circle[data-ring]")) {
    if (!c.dataset.drawing) c.setAttribute("stroke-dashoffset", String(ringOffset(c)));
  }
  // The day's line of feedings: "now" moves down it, and its words stay clear of the last feeding's.
  for (const g of $$<SVGGElement>("g[data-now-mark]")) {
    g.dataset.drawn ??= String(Date.now());
    const y = (Math.min(1440, Number(g.dataset.now) + (Date.now() - Number(g.dataset.drawn)) / 60_000) / 1440) * 100;
    const row = `${Math.min(100, Math.max(y, parseFloat(g.dataset.least!)))}%`;
    const svg = g.ownerSVGElement!;
    svg.querySelector("[data-line=past]")?.setAttribute("y2", `${y}%`);
    svg.querySelector("[data-line=ahead]")?.setAttribute("y1", `${y}%`);
    g.querySelector("[data-now-dot]")?.setAttribute("cy", `${y}%`);
    g.querySelector("[data-now-lead]")?.setAttribute("y1", `${y}%`);
    g.querySelector("[data-now-lead]")?.setAttribute("y2", row);
    for (const t of g.querySelectorAll("[data-now-row]")) t.setAttribute("y", row);
    const said = g.querySelector<SVGTSpanElement>("[data-so-far]");
    if (said) {
      const min = Math.max(0, Math.round((Date.now() - new Date(said.dataset.soFar!).getTime()) / 60_000));
      const text = min < 1 ? "방금" : `${span(min)}째`;
      if (said.textContent !== text) said.textContent = text;
    }
  }
  blink();
}

/** How long before the usual gap is up the icon starts to blink (minutes). */
const SOON_MIN = 10;
const blinking = new Map<HTMLElement, { cancel(): void }>();

const soon = (el: HTMLElement) => (Date.now() - new Date(el.dataset.at!).getTime()) / 60_000 >= Number(el.dataset.usual) - SOON_MIN;

/**
 * The icon in a ring blinks slowly once the usual gap since the last record is ten minutes away, and goes on
 * past it: the next record draws the page again, and the ring starts over.
 */
export function blink() {
  for (const [el, a] of blinking) {
    if (el.isConnected && !reduce.matches && soon(el)) continue;
    a.cancel();
    el.style.removeProperty("opacity");
    blinking.delete(el);
  }
  if (reduce.matches) return;
  for (const el of $$("[data-ring-icon][data-usual]")) {
    if (!blinking.has(el) && soon(el)) blinking.set(el, animate(el, { opacity: [1, 0.25, 1] }, { duration: 2.4, ease: "easeInOut", repeat: Infinity }));
  }
}
