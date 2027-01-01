/**
 * The views: they bring the document in line with the stores, and do nothing else. Told of a change, each looks
 * at what is so now and what was so before, and changes only what that asks for.
 *
 * - The page: another page slides in from the side it lies on (pager.ts) while the icon of the tab chosen lands
 *   with a small bounce; the same screen with another part chosen, or read again, changes only where it differs
 *   (patch.ts); another day of the calendar comes in inside a view transition, where the browser has one.
 * - The line under the baby's name: how the records stand with the server.
 * - Around the page: the header a phone puts away while the page is read, light or dark.
 */
import { animate } from "motion";
import { $$, CAL, pane, reduce, report, type Transitions } from "./dom";
import { tick } from "./live";
import { beat, draw, live, popMarks, rise, SPRING } from "./motion";
import * as pager from "./pager";
import { attributes, patch } from "./patch";
import { stores, type Arrival, type FrameState, type Rendered, type Request } from "./stores";

export function mountViews() {
  stores.page.subscribe((s, before) => {
    if (s.shown !== before.shown) show(s.shown, s.how, before.shown);
    if (s.pending !== before.pending) waiting(s.pending);
  });
  stores.sync.subscribe(renderSync);
  stores.quick.subscribe(renderQuick);
  stores.frame.subscribe(renderFrame);
}

// ---------------------------------------------------------------- the page

/** Ends, at once, what the page view is in the middle of: the next page does not wait for the one before to come to rest. */
let finish: (() => void) | null = null;

function show(next: Rendered, how: Arrival, from: Rendered) {
  const root = report();
  if (!root) return;
  const ending = finish;
  finish = null;
  ending?.();
  switch (how.by) {
    case "slide":
      return void slide(root, next, next.order < from.order ? -1 : 1, how.y);
    case "part":
      return part(root, next, how.y);
    case "calendar":
      return void calendar(root, next, how);
    default:
      pager.drop();
      patch(root, next.el);
      settled();
  }
}

/** What runs on its own is brought in line with the page that is there now. Each leaves alone what already runs. */
function settled() {
  renderSync();
  renderQuick();
  tick();
  beat();
  live();
}

const tabOpen = (root: HTMLElement) => root.querySelector<HTMLElement>("[data-tabbar] [data-tab][aria-current]");

/** Another page: it slides in beside the one shown, which leaves. The tabs change at once. */
async function slide(root: HTMLElement, next: Rendered, dir: 1 | -1, y: number | undefined) {
  // A swipe has it waiting beside the page already; a tap lays it there now.
  if (pager.incoming() !== next.page && !pager.peek(next.page, dir, y ?? 0)) return;
  const was = tabOpen(root)?.dataset.tab;
  attributes(root, next.el);
  const [bar, barNext] = [root, next.el].map((el) => el.querySelector(":scope > [data-tabbar]"));
  if (bar && barNext) patch(bar, barNext);
  renderSync();
  // The icon of a tab just chosen lands with a small bounce.
  const icon = tabOpen(root)?.dataset.tab !== was ? tabOpen(root)?.querySelector("svg") : null;
  if (icon && !reduce.matches) animate(icon, { scale: [0.7, 1] }, SPRING);
  let landed = false;
  const land = () => {
    if (landed) return;
    landed = true;
    if (finish === land) finish = null;
    pager.land(y ?? 0);
    // A link to a place in the page (a day of the diary) opens there, as a plain page load would.
    const mark = y == null ? new URL(next.url, location.href).hash.slice(1) : "";
    if (mark) document.getElementById(mark)?.scrollIntoView();
    settled();
  };
  finish = land;
  await pager.settle(true);
  land();
}

/**
 * The same screen with another part chosen: a measurement beside the baby's figure, another baby. What does not
 * differ stays as it is (the figure goes on moving); what is new rises in, and is brought into view where it is
 * not (one column: it lies under the figure).
 */
function part(root: HTMLElement, next: Rendered, y: number | undefined) {
  pager.drop();
  const entered: Element[] = [];
  patch(root, next.el, entered);
  // A baby chosen from the list under the name: the list has done its work (a fold that is open stays so through a patch).
  for (const list of $$<HTMLDetailsElement>("details[data-baby-pick][open]", root)) list.open = false;
  // What is read now starts at its top, or where it was read to (where it scrolls on its own, beside the figure).
  const own = pane(root);
  if (own) own.scrollTop = y ?? 0;
  settled();
  rise(entered.filter((e) => e instanceof HTMLElement).slice(0, 14));
  for (const e of entered) {
    draw(e, 0.1);
    popMarks(e, 0.1);
  }
  if (y != null) return scrollTo(0, own ? 0 : y);
  const behavior = reduce.matches ? "auto" : "smooth";
  const mark = new URL(next.url, location.href).hash.slice(1);
  const focus = (mark && document.getElementById(mark)) || root.querySelector("[data-focus]");
  if (!focus) return scrollTo({ top: 0, behavior });
  const top = focus.getBoundingClientRect().top;
  if (top < 0 || top > innerHeight / 2) focus.scrollIntoView({ behavior, block: "start" });
}

let turns = 0;

/** Another day or month: the month slides toward the one chosen and the day's card rises in (site.css), then its marks and rows. */
async function calendar(root: HTMLElement, next: Rendered, how: Extract<Arrival, { by: "calendar" }>) {
  pager.drop();
  const html = document.documentElement;
  const mine = ++turns;
  let done = false;
  const swap = () => {
    if (done) return;
    done = true;
    patch(root, next.el);
    // The day's records start at their top (where they scroll on their own).
    const pane = root.querySelector('[data-cal-pane="day"]');
    if (pane) pane.scrollTop = 0;
    settled();
  };
  finish = swap;
  const comeIn = () => {
    const day = root.querySelector("[data-cal-day]");
    if (!day) return;
    popMarks(day);
    rise($$("[data-cal-body] [data-slot=stack-list] > li, [data-cal-body] tbody > tr", day).slice(0, 14), 0.05);
  };
  html.dataset.calNav = how.nav;
  const vt = (document as Transitions).startViewTransition;
  if (vt && !reduce.matches) {
    const t = vt.call(document, swap);
    // The new day's marks and rows come in while the card itself rises.
    setTimeout(comeIn, 120);
    await t.finished.catch(() => {});
  } else {
    swap();
    const card = root.querySelector<HTMLElement>("[data-cal-day]");
    if (card && !reduce.matches) {
      card.classList.remove("cal-day-in");
      void card.offsetWidth;
      card.classList.add("cal-day-in");
    }
    comeIn();
  }
  if (finish === swap) finish = null;
  if (mine !== turns) return;
  delete html.dataset.calNav;
  tick();
  if (how.nav !== "day") return;
  const card = root.querySelector("[data-cal-day]");
  const top = card?.getBoundingClientRect().top ?? 0;
  // Bring the day's card to the top when it is not what the screen shows: under the calendar that chose it (one column),
  // scrolled past, or when the day was chosen elsewhere on the page.
  if (how.outside || top < 0 || top > innerHeight / 2) card?.scrollIntoView({ behavior: reduce.matches ? "auto" : "smooth", block: "start" });
}

let busy: ReturnType<typeof setTimeout> | undefined;

/** A day or month is on its way: the day chosen is marked at once, and the wait shows only if it takes a moment. */
function waiting(pending: Request | null) {
  clearTimeout(busy);
  const root = document.querySelector<HTMLElement>(CAL);
  if (!root) return;
  if (pending?.kind !== "calendar") return root.removeAttribute("aria-busy");
  if (pending.nav === "day" && pending.date) {
    for (const a of $$("[data-cal-link=day][aria-current]", root)) a.removeAttribute("aria-current");
    root.querySelector(`[data-cal-grid] [data-cal-date="${pending.date}"]`)?.setAttribute("aria-current", "date");
  }
  busy = setTimeout(() => root.setAttribute("aria-busy", "true"), 120);
}

// ---------------------------------------------------------------- the line under the baby's name

/**
 * How the records on the device stand with the server, when not simply read from it: being read again ("busy"),
 * no connection at the last reading ("off"), the login ended ("out"). site.css shows the words for each (SyncLine).
 */
export function renderSync() {
  const { reading, fault } = stores.sync.get();
  const state = reading?.by === "view" ? "busy" : fault;
  for (const line of $$("[data-sync]")) {
    if (state) line.dataset.state = state;
    else delete line.dataset.state;
  }
}

// ---------------------------------------------------------------- a record made with a button

/** The buttons of the home wait while a record is on its way, and what came of it is said over the tabs. */
function renderQuick() {
  const { busy, said } = stores.quick.get();
  for (const b of $$<HTMLButtonElement>("form[data-quick] button")) b.disabled = busy;
  const line = document.querySelector<HTMLElement>("[data-said]");
  if (!line) return;
  // The words stay while the line fades out.
  if (said != null && line.textContent !== said) line.textContent = said;
  line.toggleAttribute("data-on", said != null);
}

// ---------------------------------------------------------------- around the page

function renderFrame(s: FrameState, before: FrameState) {
  const html = document.documentElement;
  if (s.bar === "away") html.dataset.bar = "away";
  else delete html.dataset.bar;
  if (s.theme && s.theme !== before.theme) html.dataset.theme = s.theme;
}
