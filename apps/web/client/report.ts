/**
 * Page script of the report (bundled to dist/client/report.js, served as /static/client/report.js).
 * The page works without it: every link is a plain page load and every figure is
 * already drawn by the server.
 *
 * - Live: elapsed times (time[data-ago]), the rings (circle[data-ring]) and the
 *   "now" line on today's track move on in the browser, with no request.
 * - Nearly time: from ten minutes before the usual gap since the last feeding or diaper is up, the icon
 *   in its ring blinks slowly, until a new record starts the ring again.
 * - The heartbeat by the baby's name on the home: a light runs along the line and the heart beats as it
 *   arrives, for as long as the page is open (with the blinking icon, the only motion here that repeats).
 * - Opening: the rings draw, each day's marks appear in the order they happened, and the small
 *   figures of a week (data-glance) grow, draw and pop as they come into view.
 * - Calendar: a tapped day or month is fetched and only the calendar block is
 *   swapped, inside a view transition where the browser has one; the day's track
 *   and rows then come in.
 * - Pages: a tapped tab or line (a[data-nav]) is fetched and the report swapped, sliding in from the
 *   side it lies on while the icon of the tab chosen lands with a small bounce; going back returns to
 *   where the page was scrolled to.
 * - The header: on a phone it slides away while the page is scrolled down and is back as soon as it is
 *   scrolled up (site.css decides where: a tablet or a PC keeps it).
 * - Records: the page is drawn at once from the records on the device (the service worker, sw/sw.tsx), also
 *   with no connection. When the app comes into view (opened, come back to, the connection returns) and those
 *   records were read more than a minute ago, they are read again once and the report is swapped in place.
 *   Not on a timer. When that cannot be done, the records stay and the line under the baby's name says so.
 * - Pull to refresh: pulling down from the top of the page (touch) asks for the
 *   same address with the sync flag and swaps the report in place, at any time.
 * - A new day: the report is drawn again from the records on the device.
 */
import { animate, inView, stagger } from "motion";

const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];

// ---------------------------------------------------------------- live values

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

const ringOffset = (c: SVGCircleElement) => {
  const min = (Date.now() - new Date(c.dataset.at!).getTime()) / 60_000;
  return 100 - Math.min(1, Math.max(0, min / Number(c.dataset.usual))) * 100;
};

function tick() {
  showSync();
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
function blink() {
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

/** Bars grow from their foot and lines draw from their start. */
function draw(root: ParentNode, delay = 0) {
  if (reduce.matches) return;
  const bars = $$<SVGElement>("[data-grow]", root);
  for (const b of bars) b.style.opacity = "";
  const tall = bars.filter((b) => b.dataset.grow !== "x");
  const wide = bars.filter((b) => b.dataset.grow === "x");
  if (tall.length) animate(tall, { scaleY: [0, 1] }, { type: "spring", stiffness: 260, damping: 24, delay: stagger(0.035, { startDelay: delay }) });
  if (wide.length) animate(wide, { scaleX: [0, 1] }, { duration: 0.7, ease: [0.2, 0, 0, 1], delay });
  for (const l of $$<SVGElement>("[data-draw]", root)) {
    const to = Number(l.getAttribute("stroke-dashoffset") ?? 0);
    l.setAttribute("stroke-dashoffset", "100");
    l.style.opacity = "";
    animate(100, to, { duration: 0.8, ease: [0.2, 0, 0, 1], delay, onUpdate: (v) => l.setAttribute("stroke-dashoffset", String(v)) });
  }
}

const BEAT = 1.8;
let beating: { cancel(): void }[] = [];

/**
 * The heartbeat by the baby's name: a light runs along the line, and the heart beats twice as it gets there.
 * One runs at a time: the page it was on is gone by the time the next starts.
 */
function beat(root: ParentNode = document) {
  for (const a of beating) a.cancel();
  beating = [];
  const el = root.querySelector<HTMLElement>("[data-heartbeat]");
  const sweep = el?.querySelector<SVGPathElement>("[data-sweep]");
  const heart = el?.querySelector<SVGElement>("[data-beat]");
  if (!el || !sweep || !heart) return;
  if (reduce.matches) {
    // Still, as the server drew it: the line whole and the heart at rest.
    el.dataset.heartbeat = "";
    for (const p of ["scale", "transform"]) heart.style.removeProperty(p);
    return;
  }
  el.dataset.heartbeat = "on";
  beating = [
    // From before the line's start to past its end (the line is 100 long, the light 14).
    animate(14, -100, { duration: BEAT, ease: "linear", repeat: Infinity, onUpdate: (v) => sweep.setAttribute("stroke-dashoffset", String(v)) }),
    animate(heart, { scale: [1, 1, 1.3, 1, 1.16, 1] }, { duration: BEAT, times: [0, 0.8, 0.86, 0.92, 0.96, 1], ease: "easeOut", repeat: Infinity }),
  ];
}

const MIRROR = { ease: "easeInOut", repeat: Infinity, repeatType: "mirror" } as const;
const FIG_PARTS = "[data-fig-bob], [data-fig-tilt], [data-fig-eye], [data-fig-wave], [data-fig-kick], [data-fig-shadow]";
let living: { cancel(): void }[] = [];
let alive: HTMLElement | null = null;
/** The figure that is shown: a measurement's page has one beside the measurement on a wide screen, and none on a phone. */
const figure = (root: ParentNode = document) => $$("[data-baby-figure]", root).find((f) => f.getClientRects().length > 0) ?? null;

/**
 * The baby's figure (packages/report: BabyFigure) is never quite still: it rises and settles, tilts its head,
 * blinks, and waves a hand or wiggles its feet. The shadow under it narrows as it rises. One figure moves at a time, and only one that is shown.
 * What each part turns about is in site.css.
 */
function live(root: ParentNode = document) {
  for (const a of living) a.cancel();
  living = [];
  // Still, as the server drew it.
  for (const p of alive?.isConnected ? $$<SVGElement>(FIG_PARTS, alive) : []) for (const k of ["transform", "scale", "rotate", "translate"]) p.style.removeProperty(k);
  const fig = (alive = figure(root));
  if (!fig || reduce.matches) return;
  const run = (sel: string, keyframes: Parameters<typeof animate>[1], options: Parameters<typeof animate>[2]) => {
    const els = $$<SVGElement>(sel, fig);
    if (els.length) living.push(animate(els, keyframes, options));
  };
  run("[data-fig-bob]", { y: [0, -3] }, { ...MIRROR, duration: 3.6 });
  run("[data-fig-shadow]", { scale: [1, 0.94] }, { ...MIRROR, duration: 3.6 });
  run("[data-fig-tilt]", { rotate: [-2.5, 2.5] }, { ...MIRROR, duration: 5 });
  run("[data-fig-eye]", { scaleY: [1, 1, 0.1, 1] }, { duration: 4.6, times: [0, 0.93, 0.96, 1], ease: "easeInOut", repeat: Infinity });
  run("[data-fig-wave]", { rotate: [0, -16] }, { ...MIRROR, duration: 1.3 });
  run('[data-fig-kick="l"]', { rotate: [-5, 5] }, { ...MIRROR, duration: 1.9 });
  run('[data-fig-kick="r"]', { rotate: [5, -5] }, { ...MIRROR, duration: 1.9 });
}

/** Tapped, the figure hops with a laugh and lands (the laughing face shows while data-giggle is set: site.css). */
function giggle(fig: HTMLElement) {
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

// Whether the figure is shown can change with the screen (a phone turned on its side).
let turned = 0;
addEventListener("resize", () => {
  clearTimeout(turned);
  turned = window.setTimeout(() => {
    if (figure() !== alive) live();
  }, 200);
});

// These run for as long as the page is open, so they follow the setting when that changes meanwhile.
reduce.addEventListener("change", () => {
  beat();
  blink();
  live();
});

function intro() {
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
      ease: [0.2, 0, 0, 1],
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

// ---------------------------------------------------------------- calendar navigation

const REPORT = "[data-report]";
const ROOT = "[data-cal-root]";
/** The request in flight, if any: a calendar move or a refresh. A calendar move replaces either. */
let ctrl: AbortController | undefined;

/** A newer build took over while this page was open: load the next page whole, with its own scripts and styles. */
let outdated = false;

async function go(url: string, opts: { push?: boolean; link?: HTMLAnchorElement } = {}) {
  const root = document.querySelector<HTMLElement>(ROOT);
  if (!root || outdated) return location.assign(url);
  ctrl?.abort();
  const own = (ctrl = new AbortController());
  const kind = opts.link?.dataset.calLink ?? "day";
  if (kind === "day" && opts.link) {
    // Mark the chosen day at once, before its records arrive.
    const date = opts.link.dataset.calDate;
    for (const a of $$("[data-cal-link=day][aria-current]", root)) a.removeAttribute("aria-current");
    (date ? root.querySelector(`[data-cal-grid] [data-cal-date="${date}"]`) : opts.link)?.setAttribute("aria-current", "date");
  }
  const busy = setTimeout(() => root.setAttribute("aria-busy", "true"), 120);
  try {
    const res = await fetch(url, { signal: own.signal, headers: { accept: "text/html" } });
    if (!res.ok || res.redirected) throw new Error("reload");
    const next = new DOMParser().parseFromString(await res.text(), "text/html").querySelector<HTMLElement>(ROOT);
    if (!next) throw new Error("reload");
    clearTimeout(busy);
    if (opts.push) history.pushState(null, "", url.split("#")[0]);
    const swap = () => root.replaceWith(next);
    const html = document.documentElement;
    html.dataset.calNav = kind;
    const vt = (document as Transitions).startViewTransition;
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
      // Bring the day's card to the top when it is not what the screen shows: under the calendar that chose it (one column),
      // scrolled past, or when the day was chosen elsewhere on the page.
      if (outside || top < 0 || top > innerHeight / 2) card?.scrollIntoView({ behavior: reduce.matches ? "auto" : "smooth", block: "start" });
    }
  } catch (e) {
    clearTimeout(busy);
    if ((e as Error)?.name !== "AbortError") location.assign(url);
  } finally {
    if (ctrl === own) {
      ctrl = undefined;
      if (unread) void revalidate();
    }
  }
}

function arrive(root: HTMLElement) {
  const day = root.querySelector("[data-cal-day]");
  if (!day) return;
  popMarks(day);
  rise($$("[data-cal-body] [data-slot=stack-list] > li, [data-cal-body] tbody > tr", day).slice(0, 14), 0.05);
}

// ---------------------------------------------------------------- the header

/** The header's height: the page has to be scrolled further than this before the header leaves. */
const BAR = 56;
/** How far the scroll has to turn before the header follows: a resting thumb does not move it. */
const BAR_SLACK = 8;
/** Where the page was when the header last moved, or the furthest it has gone that way since. */
let barY = Math.max(0, scrollY);

/** The header is back: a new page starts with it, wherever it is scrolled to. */
function showBar() {
  delete document.documentElement.dataset.bar;
  barY = Math.max(0, scrollY);
}

addEventListener(
  "scroll",
  () => {
    const y = Math.max(0, scrollY);
    const html = document.documentElement;
    const away = html.dataset.bar === "away";
    if (y <= BAR) return showBar();
    if (Math.abs(y - barY) < BAR_SLACK) {
      // Still going the way that moved the header: a turn is measured from the furthest point.
      if (away ? y > barY : y < barY) barY = y;
      return;
    }
    if (y > barY) html.dataset.bar = "away";
    else delete html.dataset.bar;
    barY = y;
  },
  { passive: true },
);

// ---------------------------------------------------------------- pages

type Transitions = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };

/** The page an address shows, as its query names it. */
const viewOf = (url: string) => {
  const q = new URL(url, location.href).searchParams;
  return q.get("view") ?? (q.has("date") || q.has("month") ? "records" : "today");
};

let turns = 0;

/** Swap to another page of the report. `y`: where it was scrolled to, when going back to it. */
async function turn(url: string, opts: { push?: boolean; y?: number } = {}) {
  const now = document.querySelector<HTMLElement>(REPORT);
  if (!now || outdated) return location.assign(url);
  ctrl?.abort();
  const own = (ctrl = new AbortController());
  try {
    const res = await fetch(url, { signal: own.signal, headers: { accept: "text/html" } });
    if (!res.ok || res.redirected) throw new Error("reload");
    const next = new DOMParser().parseFromString(await res.text(), "text/html").querySelector<HTMLElement>(REPORT);
    if (!next) throw new Error("reload");
    if (opts.push) {
      history.replaceState({ y: scrollY }, "");
      history.pushState(null, "", url);
    }
    const html = document.documentElement;
    const dir = Number(next.dataset.order) < Number(now.dataset.order) ? "prev" : "next";
    const tab = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-tab][aria-current]");
    const swap = () => {
      const from = tab(now)?.dataset.tab;
      now.replaceWith(next);
      scrollTo(0, opts.y ?? 0);
      showBar();
      // A link to a place in the page (a day of the diary) opens there, as a plain page load would.
      const mark = opts.y == null ? new URL(url, location.href).hash.slice(1) : "";
      if (mark) document.getElementById(mark)?.scrollIntoView();
      tick();
      beat(next);
      live(next);
      draw(next, 0.18);
      // The icon of a tab just chosen lands with a small bounce.
      const icon = tab(next)?.dataset.tab !== from ? tab(next)?.querySelector("svg") : null;
      if (icon && !reduce.matches) animate(icon, { scale: [0.7, 1] }, SPRING);
    };
    const vt = (document as Transitions).startViewTransition;
    if (vt && !reduce.matches) {
      const mine = ++turns;
      html.dataset.pageNav = dir;
      // The page that leaves does so from where it was scrolled to.
      html.style.setProperty("--page-left-at", `${(opts.y ?? 0) - scrollY}px`);
      const t = vt.call(document, swap);
      setTimeout(() => popMarks(next), 120);
      await t.finished.catch(() => {});
      // A page turned while this one still slid has set its own direction.
      if (mine === turns) delete html.dataset.pageNav;
    } else {
      swap();
      popMarks(next);
    }
  } catch (e) {
    if ((e as Error)?.name !== "AbortError") location.assign(url);
  } finally {
    if (ctrl === own) {
      ctrl = undefined;
      if (unread) void revalidate();
    }
  }
}

/** A plain click, which the page may handle itself. */
const plain = (e: MouseEvent) => !e.defaultPrevented && !e.button && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

document.addEventListener("click", (e) => {
  const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[data-nav]");
  if (!a || !plain(e)) return;
  e.preventDefault();
  if (a.href.split("#")[0] !== location.href.split("#")[0]) void turn(a.href, { push: true });
  else scrollTo({ top: 0, behavior: reduce.matches ? "auto" : "smooth" });
});
document.addEventListener("click", (e) => {
  const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[data-cal-link]");
  if (!a || !plain(e)) return;
  e.preventDefault();
  void go(a.href, { push: true, link: a });
});
/** A tap on the baby's figure: it hops and laughs once. */
document.addEventListener("click", (e) => {
  const fig = (e.target as Element).closest?.("[data-fig-tickle]")?.closest<HTMLElement>("[data-baby-figure]");
  if (fig) giggle(fig);
});
addEventListener("popstate", (e) => {
  const view = document.querySelector<HTMLElement>(REPORT)?.dataset.view;
  if (!view) return;
  if (viewOf(location.href) === view && document.querySelector(ROOT)) void go(location.href);
  else void turn(location.href, { y: (e.state as { y?: number } | null)?.y });
});

// ---------------------------------------------------------------- pull to refresh

/** How far (px) the indicator must be pulled for a release to refresh, and the furthest it goes. */
const PULL_AT = 64;
const PULL_MAX = 96;
/** Movement (px) still taken for a tap. */
const SLOP = 4;
const REFRESH_TIMEOUT = 15_000;

const PULL_TEXT = {
  pull: "당겨서 새로고침",
  release: "놓으면 새로고침",
  busy: "불러오는 중",
  done: "새로고침했어요",
  error: "불러오지 못했어요. 다시 당겨 주세요.",
} as const;

/** The current address, asking for a sync first. */
function syncHref(): string {
  const url = new URL(location.href);
  url.searchParams.set("sync", "1");
  return url.href;
}

/**
 * How the records on the device stand with the server, when not simply read from it: "off" when the last reading
 * could not reach it, "out" when the login had ended. Shown in the line under the baby's name (SyncLine), which a
 * swap of the report draws anew.
 */
let syncState: "off" | "out" | undefined;

function showSync(state: "off" | "out" | "busy" | undefined = syncState) {
  for (const line of $$("[data-sync]")) {
    if (state) line.dataset.state = state;
    else delete line.dataset.state;
  }
}

/**
 * Load the current address again and swap the report: with new records from the server (`sync`), or
 * from those on the device. False when it could not be loaded; null when a calendar move or another page took over.
 * `quiet`: nobody asked (the app came into view), so a login that has ended does not take the page away.
 */
async function refresh(sync = true, quiet = false): Promise<boolean | null> {
  const own = (ctrl = new AbortController());
  const timeout = setTimeout(() => own.abort(), REFRESH_TIMEOUT);
  const url = sync ? syncHref() : location.href;
  try {
    // A redirect means signed out. It is not followed: it leads to the login server, which the CSP keeps fetch from.
    const res = await fetch(url, { signal: own.signal, redirect: "manual", headers: { accept: "text/html" } });
    const next = res.ok ? new DOMParser().parseFromString(await res.text(), "text/html").querySelector(REPORT) : null;
    if (ctrl !== own) return null;
    if (!next || outdated) {
      const out = res.type === "opaqueredirect";
      if (sync) syncState = out ? "out" : "off";
      // Signed out, no longer the report, or a newer build: let the browser go where the server sends it.
      if (res.ok || (out && !quiet)) location.replace(url);
      return false;
    }
    if (sync) syncState = undefined;
    document.querySelector(REPORT)?.replaceWith(next);
    tick();
    beat(next);
    live(next);
    return true;
  } catch {
    if (ctrl !== own) return null;
    if (sync) syncState = "off";
    return false;
  } finally {
    clearTimeout(timeout);
    if (ctrl === own) ctrl = undefined;
    showSync();
    // The report was being drawn again for a new day when the app came into view: read the records now.
    if (!sync && unread) void revalidate();
  }
}

/** Records read longer ago than this are read again when the app comes into view. */
const STALE = 60_000;
/** A reading that a tapped page or day cut short: it is taken up again when that has arrived. */
let unread = false;

/**
 * The app has come into view: opened, come back to from another app, or the connection has returned. What is on the
 * screen is the records on the device, which another member of the family may have added to since. Read them again,
 * once, when they are more than a minute old. Never on a timer: a page left open does not ask the server anything.
 */
async function revalidate() {
  unread = false;
  const report = document.querySelector<HTMLElement>(REPORT);
  if (!report?.dataset.synced || document.visibilityState !== "visible" || outdated) return;
  if (Date.now() - new Date(report.dataset.synced).getTime() < STALE) return;
  if (ctrl) return void (unread = true);
  if (!navigator.onLine) {
    syncState = "off";
    return showSync();
  }
  showSync("busy");
  unread = (await refresh(true, true)) === null;
}

/** Past midnight "today" on the page is yesterday: draw it again, from the records on the device. */
function newDay() {
  const report = document.querySelector<HTMLElement>(REPORT);
  if (!report || ctrl || !navigator.serviceWorker?.controller) return;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: report.dataset.tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  if (today !== report.dataset.today) void refresh(false);
}

function pullToRefresh(pill: HTMLElement) {
  const label = pill.querySelector<HTMLElement>("[data-pull-label]")!;
  const icon = pill.querySelector<SVGElement>("svg")!;
  let start: { x: number; y: number } | null = null;
  let pulled = 0;
  let hide: ReturnType<typeof setTimeout> | undefined;

  const show = (state: keyof typeof PULL_TEXT) => {
    pill.dataset.pull = state;
    if (label.textContent !== PULL_TEXT[state]) label.textContent = PULL_TEXT[state];
  };
  /** Place the pill `px` below the header; 0 puts it away. */
  const place = (px: number) => {
    pulled = px;
    pill.style.transform = px ? `translate(-50%, ${px - 44}px)` : "";
    pill.style.opacity = String(Math.min(1, px / 40));
  };
  const settle = () => {
    start = null;
    icon.style.transform = "";
    delete pill.dataset.dragging;
    place(0);
  };

  document.addEventListener(
    "touchstart",
    (e) => {
      if (start) return settle(); // a second finger: not a pull
      if (e.touches.length > 1 || scrollY > 0 || ctrl || (visualViewport?.scale ?? 1) > 1.01) return;
      start = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY };
    },
    { passive: true },
  );
  document.addEventListener(
    "touchmove",
    (e) => {
      if (!start) return;
      const dx = e.touches[0]!.clientX - start.x;
      const dy = e.touches[0]!.clientY - start.y;
      if (!pulled) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
        // Sideways, upward, or already scrolling: leave the touch to the browser.
        if (dy <= Math.abs(dx) || scrollY > 0 || !e.cancelable) return void (start = null);
        clearTimeout(hide);
        pill.dataset.dragging = "";
      }
      if (e.cancelable) e.preventDefault();
      // Resists more the further it goes; never 0 while the finger is down, so the pull stays ours.
      const px = Math.max(1, PULL_MAX * (1 - Math.exp(-Math.max(0, dy) / 130)));
      place(px);
      icon.style.transform = `rotate(${(px / PULL_AT) * 270}deg)`;
      show(px >= PULL_AT ? "release" : "pull");
    },
    { passive: false },
  );
  document.addEventListener("touchcancel", () => start && settle());
  const run = async () => {
    clearTimeout(hide);
    place(PULL_AT);
    show("busy");
    const ok = await refresh();
    if (ok === null) return place(0);
    show(ok ? "done" : "error");
    hide = setTimeout(() => place(0), ok ? 900 : 3000);
  };
  document.addEventListener("touchend", () => {
    if (!start) return;
    const far = pulled >= PULL_AT;
    settle();
    if (far) void run();
  });
  // The button shown where there is no touch.
  document.addEventListener("click", (e) => {
    if (!(e.target as Element).closest?.("a[data-refresh]") || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (!ctrl) void run();
  });
  // This replaces the browser's own pull to refresh, which reloads the whole page.
  document.documentElement.classList.add("pull-on");
}

// ---------------------------------------------------------------- light / dark

// Switch in place, so it works without a connection. The server sets the lasting cookie (a script's is cut to a week in Safari).
document.addEventListener("click", (e) => {
  const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[href^='/theme?']");
  if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  const mode = new URL(a.href).searchParams.get("mode") === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = mode;
  document.cookie = `theme=${mode}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  fetch(a.href, { redirect: "manual" }).catch(() => {});
});

// ---------------------------------------------------------------- start

{
  // The sync flag has done its work: without it, reopening this address does not sync again.
  const url = new URL(location.href);
  if (url.searchParams.has("sync")) {
    url.searchParams.delete("sync");
    history.replaceState(history.state, "", url);
  }
}
if ("serviceWorker" in navigator) {
  const had = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => (outdated = had));
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
}
const wake = () => {
  tick();
  newDay();
};
tick();
// Every half minute the figures on the page move on (elapsed times, the rings, a new day). No request is made.
setInterval(wake, 30_000);
// Coming into view is when the records are read again: once, and only when they are more than a minute old.
const seen = () => {
  // First the reading: when it starts, a new day is drawn with it.
  void revalidate();
  wake();
};
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && seen());
addEventListener("pageshow", (e) => e.persisted && seen());
addEventListener("online", () => void revalidate());
addEventListener("offline", () => {
  // Said at once only when what is on the screen is not fresh; a later reading that fails says it otherwise.
  const at = document.querySelector<HTMLElement>(REPORT)?.dataset.synced;
  if (at && Date.now() - new Date(at).getTime() >= STALE) {
    syncState = "off";
    showSync();
  }
});
intro();
void revalidate();
const pill = document.querySelector<HTMLElement>("[data-pull]");
if (pill) pullToRefresh(pill);
