/**
 * Page script of the report (bundled to dist/client/report.js, served as /static/client/report.js).
 * The page works without it: every link is a plain page load and every figure is
 * already drawn by the server.
 *
 * - Live: elapsed times (time[data-ago]), the rings (circle[data-ring]) and the
 *   "now" line on today's track move on in the browser, with no request.
 * - Opening: the rings draw and each day's marks appear in the order they happened.
 * - Calendar: a tapped day or month is fetched and only the calendar block is
 *   swapped, inside a view transition where the browser has one; the day's track
 *   and rows then come in.
 */
import { animate, inView, stagger } from "motion";

const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const loadedAt = Date.now();
const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];

// ---------------------------------------------------------------- live values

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

const ringOffset = (c: SVGCircleElement) => {
  const min = (Date.now() - new Date(c.dataset.at!).getTime()) / 60_000;
  return 100 - Math.min(1, Math.max(0, min / Number(c.dataset.usual))) * 100;
};

function tick() {
  for (const t of $$<HTMLTimeElement>("time[data-ago]")) {
    const text = ago(t.dateTime);
    if (t.textContent !== text) t.textContent = text;
  }
  for (const c of $$<SVGCircleElement>("circle[data-ring]")) {
    if (!c.dataset.drawing) c.setAttribute("stroke-dashoffset", String(ringOffset(c)));
  }
  // The line was drawn at the server's "now" (minutes into the family's day); carry it forward.
  for (const l of $$<SVGLineElement>("line[data-now]")) {
    const min = Number(l.dataset.now) + (Date.now() - loadedAt) / 60_000;
    if (min >= 1440) {
      l.remove();
      continue;
    }
    const x = `${(min / 1440) * 100}%`;
    l.setAttribute("x1", x);
    l.setAttribute("x2", x);
  }
}

// ---------------------------------------------------------------- motion

const SPRING = { type: "spring", stiffness: 420, damping: 22 } as const;

/** Marks of a track appear in the order they happened. */
function popMarks(root: ParentNode, delay = 0) {
  const marks = $$<SVGElement>("[data-pop]", root);
  if (marks.length === 0) return;
  if (reduce.matches) return void marks.forEach((m) => (m.style.opacity = ""));
  animate(marks, { opacity: [0, 1], scale: [0, 1] }, { ...SPRING, delay: stagger(Math.min(0.04, 0.5 / marks.length), { startDelay: delay }) });
}

function rise(els: Element[], delay = 0) {
  if (els.length === 0 || reduce.matches) return;
  animate(els, { opacity: [0, 1], y: [10, 0] }, { duration: 0.35, ease: [0.2, 0, 0, 1], delay: stagger(0.035, { startDelay: delay }) });
}

function intro() {
  const held = $$<HTMLElement | SVGElement>("[data-pop], [data-rise]");
  // Take over from the CSS that held these back (see motion-on.ts).
  for (const el of held) el.style.opacity = "0";
  (window as { __reportReady?: boolean }).__reportReady = true;
  document.documentElement.classList.remove("motion-on");
  if (reduce.matches) return void held.forEach((el) => (el.style.opacity = ""));

  for (const c of $$<SVGCircleElement>("circle[data-ring]")) {
    c.dataset.drawing = "1";
    animate(100, ringOffset(c), {
      duration: 1.1,
      ease: [0.2, 0, 0, 1],
      delay: 0.15,
      onUpdate: (v) => c.setAttribute("stroke-dashoffset", String(v)),
      onComplete: () => delete c.dataset.drawing,
    });
  }
  rise($$("[data-rise]"), 0.1);

  // Each day's row plays when it scrolls into view, newest (top) first.
  const rows = $$("[data-rhythm-row]");
  let shown = 0;
  for (const row of rows) {
    inView(
      row,
      () => {
        popMarks(row, Math.min(shown++, 8) * 0.07);
        setTimeout(() => (shown = Math.max(0, shown - 1)), 400);
      },
      { amount: 0.6 },
    );
  }
  const day = document.querySelector("[data-cal-day]");
  if (day) inView(day, () => popMarks(day, 0.1), { amount: 0.2 });
}

// ---------------------------------------------------------------- calendar navigation

const ROOT = "[data-cal-root]";
let ctrl: AbortController | undefined;

async function go(url: string, opts: { push?: boolean; link?: HTMLAnchorElement } = {}) {
  const root = document.querySelector<HTMLElement>(ROOT);
  if (!root) return location.assign(url);
  ctrl?.abort();
  ctrl = new AbortController();
  const kind = opts.link?.dataset.calLink ?? "day";
  if (kind === "day" && opts.link) {
    // Mark the chosen day at once, whether it was tapped in the calendar or in the rhythm chart.
    const date = opts.link.dataset.calDate;
    for (const a of $$("[data-cal-link=day][aria-current]", root)) a.removeAttribute("aria-current");
    (date ? root.querySelector(`[data-cal-date="${date}"]`) : opts.link)?.setAttribute("aria-current", "date");
  }
  const busy = setTimeout(() => root.setAttribute("aria-busy", "true"), 120);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: "text/html" } });
    if (!res.ok || res.redirected) throw new Error("reload");
    const next = new DOMParser().parseFromString(await res.text(), "text/html").querySelector<HTMLElement>(ROOT);
    if (!next) throw new Error("reload");
    clearTimeout(busy);
    if (opts.push) history.pushState(null, "", url.split("#")[0]);
    const swap = () => root.replaceWith(next);
    const html = document.documentElement;
    html.dataset.calNav = kind;
    const vt = (document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } }).startViewTransition;
    if (vt && !reduce.matches) {
      const t = vt.call(document, swap);
      // The new day's marks and rows come in while the card itself rises.
      setTimeout(() => arrive(next), 120);
      await t.finished.catch(() => {});
    } else {
      swap();
      if (!reduce.matches) next.querySelector("[data-cal-day]")?.classList.add("cal-day-in");
      arrive(next);
    }
    delete html.dataset.calNav;
    tick();
    if (kind === "day") {
      const card = next.querySelector("[data-cal-day]");
      const top = card?.getBoundingClientRect().top ?? 0;
      const outside = !opts.link?.closest(ROOT);
      // Bring the day's card into view when it starts below the fold (phones), or when the day was chosen elsewhere on the page.
      if (outside) card?.scrollIntoView({ behavior: reduce.matches ? "auto" : "smooth", block: "start" });
      else if (top > innerHeight - 96) scrollBy({ top: top - innerHeight * 0.4, behavior: reduce.matches ? "auto" : "smooth" });
    }
  } catch (e) {
    clearTimeout(busy);
    if ((e as Error)?.name !== "AbortError") location.assign(url);
  }
}

function arrive(root: HTMLElement) {
  const day = root.querySelector("[data-cal-day]");
  if (!day) return;
  popMarks(day);
  rise($$("[data-cal-body] [data-slot=stack-list] > li, [data-cal-body] tbody > tr", day).slice(0, 14), 0.05);
}

document.addEventListener("click", (e) => {
  const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[data-cal-link]");
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  void go(a.href, { push: true, link: a });
});
addEventListener("popstate", () => {
  if (document.querySelector(ROOT)) void go(location.href);
});

// ---------------------------------------------------------------- start

tick();
setInterval(tick, 30_000);
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && tick());
intro();
