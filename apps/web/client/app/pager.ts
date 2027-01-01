/**
 * Two pages side by side, while one gives way to the other: the page on the screen and the one coming in, which
 * lies beside it on the side it comes from. They move together, by a finger (swipe.ts) or on their own (a tapped
 * tab), under the header and the tabs, which stay. Then the one that came in is the page (`land`), or it is put
 * away again (`drop`).
 *
 * The page that comes in is laid over the report (site.css: [data-incoming]) at the height the screen is at, so it
 * shows from its top however far the page before was scrolled.
 */
import { PAGE, pane, reduce, report } from "./dom";
import { beat, draw, EASE, live, popMarks } from "./motion";
import { tick } from "./live";

/** Room between the two pages while they move (px). */
const GUTTER = 16;

interface Stage {
  out: HTMLElement;
  page: HTMLElement;
  /** 1: the page comes in from the right (it lies after the one shown); -1: from the left. */
  dir: 1 | -1;
  /** How far the two have moved (px): 0 at rest, -dir × width when the new page is in. */
  x: number;
  width: number;
  /** The baby's row of the page shown, when the page coming in has one in the same place: it stays where it is. */
  head?: HTMLElement;
  /** Or, when that one is scrolled away: the row of the page coming in, which is where it will be from the start. */
  next?: HTMLElement;
  /** End the move under way at once, where it was going. */
  skip?: () => void;
}
let stage: Stage | null = null;

/** The page waiting beside the one shown, if any. */
export const incoming = () => stage?.page ?? null;
/** How far across the screen the pages have moved, 0 to 1. */
export const moved = () => (stage ? Math.abs(stage.x) / stage.width : 0);

const at = (x: number) => `translate3d(${x}px, 0, 0)`;

function place(x: number) {
  if (!stage) return;
  stage.x = x;
  stage.out.style.transform = at(x);
  // Moved back as far as its page has moved: it stays on the screen.
  if (stage.head) stage.head.style.transform = at(-x);
  if (stage.next) stage.next.style.transform = at(-x - stage.dir * stage.width);
  stage.page.style.transform = at(x + stage.dir * stage.width);
}

const HEAD = ":scope > [data-baby-row]";

/** Take from a baby's row what held it in place while the pages moved. */
function bare(head: HTMLElement | null) {
  for (const p of ["opacity", "transform", "position", "z-index", "background"]) head?.style.removeProperty(p);
}

const sideBySide = matchMedia("(min-width: 64rem)");

/** The room the page's frame leaves above a page: it depends on what the page holds (site.css). */
function roomAbove(main: HTMLElement | null) {
  return main ? parseFloat(getComputedStyle(main).paddingTop) : 0;
}

/** Lay a page beside the one shown. `y`: where it is to show from (going back to a page that was scrolled). */
export function peek(page: HTMLElement, dir: 1 | -1, y = 0): boolean {
  drop();
  const root = report();
  const out = root?.querySelector<HTMLElement>(PAGE);
  if (!root || !out) return false;
  const html = document.documentElement;
  const main = root.closest("main");
  // Where it will lie once it is the page: the frame may keep another margin above it than above this one
  // (site.css: only where the cards stand side by side; a phone is spared measuring the page twice).
  let lift = 0;
  if (sideBySide.matches) {
    const above = roomAbove(main);
    out.dataset.incoming = "";
    root.append(page);
    lift = roomAbove(main) - above;
    delete out.dataset.incoming;
  } else root.append(page);
  page.dataset.incoming = "";
  const own = pane(page);
  if (own) {
    own.scrollTop = y;
    y = 0;
  }
  page.style.top = `${scrollY - y + lift}px`;
  html.dataset.pageNav = dir > 0 ? "next" : "prev";
  stage = { out, page, dir, x: 0, width: html.clientWidth + GUTTER };
  // Two tabs: the row of the baby (name, settings) is the same on both, and does not slide. The one shown stays,
  // the one coming in is not seen until it is the page. Where the one shown is scrolled away (or lies elsewhere),
  // it is the other way round: the row of the page coming in is in its place at once, over the page that leaves.
  // (Not seen by `opacity`, not `visibility`: its buttons take their time over that, as over everything they change.)
  const [head, next] = [out, page].map((el) => el.querySelector<HTMLElement>(HEAD));
  if (head && next) {
    if (Math.abs(head.getBoundingClientRect().top - next.getBoundingClientRect().top) < 1) {
      stage.head = head;
      next.style.opacity = "0";
    } else {
      stage.next = next;
      head.style.opacity = "0";
      Object.assign(next.style, { position: "relative", zIndex: "1", background: "var(--background)" });
    }
  }
  place(0);
  // It comes in as a page that opens: drawn, and alive.
  tick();
  // (The heartbeat of a row that stays goes on beating: the page that comes in takes it over as it lands.)
  if (!stage.head) beat(page);
  live(page);
  draw(page, 0.12);
  popMarks(page, 0.12);
  return true;
}

/** Move the two with a finger. Only toward the page that waits: the other way there is nothing. */
export function drag(dx: number) {
  if (!stage) return;
  stage.skip?.();
  place(stage.dir > 0 ? Math.max(-stage.width, Math.min(0, dx)) : Math.min(stage.width, Math.max(0, dx)));
}

/** Let the two come to rest: the new page in (`commit`), or back as they were. */
export function settle(commit: boolean): Promise<void> {
  const s = stage;
  if (!s) return Promise.resolve();
  s.skip?.();
  const to = commit ? -s.dir * s.width : 0;
  const left = Math.abs(to - s.x);
  if (reduce.matches || left < 1) {
    place(to);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    // The browser moves the two itself (off the page script's thread), and starts once the page that comes in has
    // been laid out and painted: the move is whole and even, however long that first frame took and whatever else
    // the page plays in meanwhile. 260ms for the whole way, less for what is left of it after a swipe.
    const timing = { duration: Math.max(140, 260 * (left / s.width)), easing: `cubic-bezier(${EASE.join()})`, fill: "both" as const };
    const far = s.dir * s.width;
    const runs = [s.out.animate({ transform: [at(s.x), at(to)] }, timing), s.page.animate({ transform: [at(s.x + far), at(to + far)] }, timing)];
    if (s.head) runs.push(s.head.animate({ transform: [at(-s.x), at(-to)] }, timing));
    if (s.next) runs.push(s.next.animate({ transform: [at(-s.x - far), at(-to - far)] }, timing));
    const skip = () => {
      if (s.skip !== skip) return;
      s.skip = undefined;
      if (stage === s) place(to);
      for (const run of runs) run.cancel();
      resolve();
    };
    s.skip = skip;
    runs[0]!.finished.then(skip, () => {});
  });
}

/** Let the two go back as they were, and put the page that waited away. */
export async function back() {
  const s = stage;
  await settle(false);
  if (stage === s) drop();
}

/** The page that came in is the page now. */
export function land(y = 0) {
  const s = stage;
  if (!s) return;
  s.skip?.();
  stage = null;
  if (s.head) {
    const [runs, still] = [s.head, s.page].map((el) => el.querySelector("[data-heartbeat]"));
    if (runs && still) still.replaceWith(runs);
  }
  s.out.remove();
  s.page.removeAttribute("data-incoming");
  for (const p of ["top", "transform"]) s.page.style.removeProperty(p);
  bare(s.page.querySelector<HTMLElement>(HEAD));
  delete document.documentElement.dataset.pageNav;
  scrollTo(0, pane(s.page) ? 0 : y);
}

/** Put the page that waited away: the one shown stays. */
export function drop() {
  const s = stage;
  if (!s) return;
  s.skip?.();
  stage = null;
  s.page.remove();
  s.page.removeAttribute("data-incoming");
  for (const p of ["top", "transform"]) s.page.style.removeProperty(p);
  bare(s.page.querySelector<HTMLElement>(HEAD));
  bare(s.out.querySelector<HTMLElement>(HEAD));
  s.out.style.removeProperty("transform");
  delete document.documentElement.dataset.pageNav;
  beat();
  live();
}
