/**
 * How what is drawn comes in and what keeps moving (Motion). The page works without any of it: every figure is
 * already drawn by the server.
 *
 * - Opening: the rings draw, each day's marks appear in the order they happened, and the small figures of a week
 *   (data-glance) grow, draw and pop as they come into view.
 * - The heartbeat by the baby's name on the home: a light runs along the line and the heart beats as it arrives.
 * - The baby's figure is never quite still, and hops with a laugh when tapped.
 */
import { animate, inView, stagger } from "motion";
import { $$, reduce } from "./dom";
import { ringOffset } from "./live";

export const SPRING = { type: "spring", stiffness: 420, damping: 22 } as const;
export const EASE = [0.2, 0, 0, 1] as const;

/** Marks of a track appear in the order they happened. */
export function popMarks(root: ParentNode, delay = 0) {
  const marks = $$<SVGElement>("[data-pop]", root);
  if (marks.length === 0) return;
  if (reduce.matches) return void marks.forEach((m) => (m.style.opacity = ""));
  animate(marks, { opacity: [0, 1], scale: [0, 1] }, { ...SPRING, delay: stagger(Math.min(0.04, 0.5 / marks.length), { startDelay: delay }) });
}

export function rise(els: Element[], delay = 0) {
  if (els.length === 0 || reduce.matches) return;
  animate(els, { opacity: [0, 1], y: [10, 0] }, { duration: 0.35, ease: EASE, delay: stagger(0.035, { startDelay: delay }) });
}

/** Bars grow from their foot and lines draw from their start. */
export function draw(root: ParentNode, delay = 0) {
  if (reduce.matches) return;
  const bars = $$<SVGElement>("[data-grow]", root);
  for (const b of bars) b.style.opacity = "";
  const tall = bars.filter((b) => b.dataset.grow !== "x");
  const wide = bars.filter((b) => b.dataset.grow === "x");
  if (tall.length) animate(tall, { scaleY: [0, 1] }, { type: "spring", stiffness: 260, damping: 24, delay: stagger(0.035, { startDelay: delay }) });
  if (wide.length) animate(wide, { scaleX: [0, 1] }, { duration: 0.7, ease: EASE, delay });
  for (const l of $$<SVGElement>("[data-draw]", root)) {
    const to = Number(l.getAttribute("stroke-dashoffset") ?? 0);
    l.setAttribute("stroke-dashoffset", "100");
    l.style.opacity = "";
    animate(100, to, { duration: 0.8, ease: EASE, delay, onUpdate: (v) => l.setAttribute("stroke-dashoffset", String(v)) });
  }
}

// ---------------------------------------------------------------- the heartbeat

const BEAT = 1.8;
let beating: { cancel(): void }[] = [];
/** What beats now: the line's light and the heart. */
let beaten: Element[] = [];

/**
 * The heartbeat by the baby's name: a light runs along the line, and the heart beats twice as it gets there.
 * One runs at a time. Called again for the one that already runs, it leaves it running.
 */
export function beat(root: ParentNode = document) {
  const el = root.querySelector<HTMLElement>("[data-heartbeat]");
  const sweep = el?.querySelector<SVGPathElement>("[data-sweep]");
  const heart = el?.querySelector<SVGElement>("[data-beat]");
  if (!reduce.matches && sweep && heart && beaten[0] === sweep && beaten[1] === heart && el!.dataset.heartbeat === "on") return;
  for (const a of beating) a.cancel();
  beating = [];
  beaten = [];
  if (!el || !sweep || !heart) return;
  if (reduce.matches) {
    // Still, as the server drew it: the line whole and the heart at rest.
    el.dataset.heartbeat = "";
    for (const p of ["scale", "transform"]) heart.style.removeProperty(p);
    return;
  }
  el.dataset.heartbeat = "on";
  beaten = [sweep, heart];
  beating = [
    // From before the line's start to past its end (the line is 100 long, the light 14).
    animate(14, -100, { duration: BEAT, ease: "linear", repeat: Infinity, onUpdate: (v) => sweep.setAttribute("stroke-dashoffset", String(v)) }),
    animate(heart, { scale: [1, 1, 1.3, 1, 1.16, 1] }, { duration: BEAT, times: [0, 0.8, 0.86, 0.92, 0.96, 1], ease: "easeOut", repeat: Infinity }),
  ];
}

// ---------------------------------------------------------------- the baby's figure

const MIRROR = { ease: "easeInOut", repeat: Infinity, repeatType: "mirror" } as const;
const FIG_PARTS = "[data-fig-bob], [data-fig-tilt], [data-fig-eye], [data-fig-wave], [data-fig-kick], [data-fig-shadow]";
let living: { cancel(): void }[] = [];
let alive: HTMLElement | null = null;
/** The parts that move now. */
let moved: Element[] = [];
/** The figure that is shown. */
const figure = (root: ParentNode = document) => $$("[data-baby-figure]", root).find((f) => f.getClientRects().length > 0) ?? null;

/**
 * The baby's figure (packages/report: BabyFigure) is never quite still: it rises and settles, tilts its head,
 * blinks, and waves a hand or wiggles its feet. The shadow under it narrows as it rises. One figure moves at a time, and only one that is shown.
 * What each part turns about is in site.css. A figure that already moves is left to it: it does not start over
 * when what is around it changes.
 */
export function live(root: ParentNode = document) {
  const fig = figure(root);
  if (fig && fig === alive && !reduce.matches && living.length > 0 && moved.every((p) => p.isConnected)) return;
  for (const a of living) a.cancel();
  living = [];
  moved = [];
  // Still, as the server drew it.
  for (const p of alive?.isConnected ? $$<SVGElement>(FIG_PARTS, alive) : []) for (const k of ["transform", "scale", "rotate", "translate"]) p.style.removeProperty(k);
  alive = fig;
  if (!fig || reduce.matches) return;
  const run = (sel: string, keyframes: Parameters<typeof animate>[1], options: Parameters<typeof animate>[2]) => {
    const els = $$<SVGElement>(sel, fig);
    if (els.length === 0) return;
    moved.push(...els);
    living.push(animate(els, keyframes, options));
  };
  run("[data-fig-bob]", { y: [0, -3] }, { ...MIRROR, duration: 3.6 });
  run("[data-fig-shadow]", { scale: [1, 0.94] }, { ...MIRROR, duration: 3.6 });
  run("[data-fig-tilt]", { rotate: [-2.5, 2.5] }, { ...MIRROR, duration: 5 });
  run("[data-fig-eye]", { scaleY: [1, 1, 0.1, 1] }, { duration: 4.6, times: [0, 0.93, 0.96, 1], ease: "easeInOut", repeat: Infinity });
  run("[data-fig-wave]", { rotate: [0, -16] }, { ...MIRROR, duration: 1.3 });
  run('[data-fig-kick="l"]', { rotate: [-5, 5] }, { ...MIRROR, duration: 1.9 });
  run('[data-fig-kick="r"]', { rotate: [5, -5] }, { ...MIRROR, duration: 1.9 });
}

/** The figure shown is not the one that moves (the screen was turned, and another figure shows). */
export const figureChanged = () => figure() !== alive;

/** Tapped, the figure hops with a laugh and lands (the laughing face shows while data-giggle is set: site.css). */
export function giggle(fig: HTMLElement) {
  const body = fig.querySelector<SVGElement>("[data-fig-bob]");
  if (!body || reduce.matches || fig.dataset.giggle != null) return;
  fig.dataset.giggle = "";
  const done = () => {
    fig.removeAttribute("data-giggle");
    // The rise and fall it was in takes up again.
    if (fig.isConnected) live();
  };
  for (const a of living) a.cancel();
  living = [];
  const hop: Parameters<typeof animate>[2] = { duration: 0.75, times: [0, 0.3, 0.6, 0.8, 1], ease: "easeOut" };
  const shadow = fig.querySelector<SVGElement>("[data-fig-shadow]");
  if (shadow) void animate(shadow, { scale: [1, 0.78, 1, 0.92, 1] }, hop);
  void animate(body, { y: [0, -14, 0, -5, 0], scale: [1, 1.04, 0.97, 1.01, 1] }, hop).then(done, done);
}

// ---------------------------------------------------------------- opening

/** The page the document came with plays in. */
export function intro() {
  const held = $$<HTMLElement | SVGElement>("[data-pop], [data-rise], [data-grow], [data-draw]");
  // Take over from the CSS that held these back (see motion-on.ts).
  for (const el of held) el.style.opacity = "0";
  (window as { __reportReady?: boolean }).__reportReady = true;
  document.documentElement.classList.remove("motion-on");
  if (reduce.matches) return void held.forEach((el) => (el.style.opacity = ""));

  for (const c of $$<SVGCircleElement>("circle[data-ring]")) {
    c.dataset.drawing = "1";
    animate(100, ringOffset(c), {
      duration: 1.1,
      ease: EASE,
      delay: 0.15,
      onUpdate: (v) => c.setAttribute("stroke-dashoffset", String(v)),
      onComplete: () => delete c.dataset.drawing,
    });
  }
  rise($$("[data-rise]"), 0.1);
  beat();
  live();

  for (const g of $$("[data-glance]")) {
    inView(
      g,
      () => {
        draw(g, 0.15);
        popMarks(g, 0.35);
      },
      { amount: 0.3 },
    );
  }
  const line = document.querySelector("[data-line]");
  if (line) inView(line, () => popMarks(line, 0.15), { amount: 0.3 });
  const day = document.querySelector("[data-cal-day]");
  if (day) inView(day, () => popMarks(day, 0.1), { amount: 0.2 });
}
