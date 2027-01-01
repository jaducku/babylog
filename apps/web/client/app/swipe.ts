/**
 * Swiping between the tabs: on a tab's own page, a finger moved sideways takes the page with it and brings the
 * tab beside it in from that side (pager.ts). Let go far enough, or with a flick, that tab is the page; else the
 * two go back. At the first and the last tab there is nothing further, and the page stays.
 *
 * Pages opened from a tab (with a way back) do not swipe, and neither do touches that start at the very edge of
 * the screen (the browser's own back and forward), on two fingers, or in something that scrolls sideways.
 */
import { open, peek, swiped } from "./actions";
import { $$ } from "./dom";
import { claim, release } from "./gesture";
import * as pager from "./pager";
import { stores, type Rendered } from "./stores";

/** Touches that start this close to the side of the screen are the browser's (px). */
const EDGE = 24;
/** Movement (px) still taken for a tap. */
const SLOP = 8;
/** Let go this far across the screen, the page turns. */
const FAR = 0.3;
/** Or let go this fast (px/ms), having moved at least a little. */
const FLICK = 0.45;

/** The tabs beside the one that is open, when the page shown is a tab's own. */
function beside(): { prev?: string; next?: string } | null {
  const { view } = stores.page.get().shown;
  const tabs = $$<HTMLAnchorElement>("[data-tabbar] a[data-tab]");
  const i = tabs.findIndex((a) => a.dataset.tab === view);
  return i < 0 ? null : { prev: tabs[i - 1]?.href, next: tabs[i + 1]?.href };
}

/** Something under the finger that moves sideways itself. */
function scrollsSideways(from: Element | null): boolean {
  for (let el = from; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

export function mountSwipe() {
  let touch: {
    x: number;
    y: number;
    tabs: { prev?: string; next?: string };
    locked: boolean;
    /** The side the page is being pulled to: 1 brings in the next tab, -1 the one before. */
    side: 0 | 1 | -1;
    page: Rendered | null;
    dx: number;
    /** The last two places of the finger, for how fast it was let go. */
    at: [number, number];
    was: [number, number];
  } | null = null;

  // On the page, or on the empty room around a short one (the frame the page lies in): not on the header or the tabs.
  const onPage = (el: Element) => !!el.closest?.(`[data-report] > [data-page]`) || !!el.querySelector?.(`[data-report] > [data-page]`) && !el.closest("[data-tabbar], body > header");

  const cancel = () => {
    if (!touch) return;
    const { locked } = touch;
    touch = null;
    if (!locked) return;
    release("swipe");
    void pager.back();
  };

  document.addEventListener(
    "touchstart",
    (e) => {
      if (touch) return cancel(); // a second finger: not a swipe
      const t = e.touches[0]!;
      const target = e.target as Element;
      if (e.touches.length > 1 || pager.incoming() || stores.page.get().pending?.kind === "page" || (visualViewport?.scale ?? 1) > 1.01) return;
      if (t.clientX < EDGE || t.clientX > innerWidth - EDGE || !onPage(target) || scrollsSideways(target)) return;
      const tabs = beside();
      if (!tabs) return;
      touch = { x: t.clientX, y: t.clientY, tabs, locked: false, side: 0, page: null, dx: 0, at: [t.clientX, e.timeStamp], was: [t.clientX, e.timeStamp] };
      // Drawn on the device, the pages beside cost nothing to have ready.
      if (navigator.serviceWorker?.controller) for (const url of [tabs.prev, tabs.next]) if (url) void peek(url);
    },
    { passive: true },
  );

  document.addEventListener(
    "touchmove",
    (e) => {
      if (!touch) return;
      if (e.touches.length > 1) return cancel();
      const t = e.touches[0]!;
      if (!touch.locked) {
        const [dx, dy] = [t.clientX - touch.x, t.clientY - touch.y];
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
        // Up or down: the page scrolls, or is pulled to refresh.
        if (Math.abs(dx) < Math.abs(dy) * 1.5 || !e.cancelable || !claim("swipe")) return void (touch = null);
        touch.locked = true;
        // From here on, so the page does not jump by what it took to tell.
        touch.x = t.clientX;
      }
      if (e.cancelable) e.preventDefault();
      const own = touch;
      own.dx = t.clientX - own.x;
      own.was = own.at;
      own.at = [t.clientX, e.timeStamp];
      const side = own.dx < 0 ? 1 : own.dx > 0 ? -1 : own.side;
      if (side !== 0 && side !== own.side) {
        // The other way now: the page that waited on that side is put away, and the one on this side is asked for.
        own.side = side;
        own.page = null;
        pager.drop();
        const url = side > 0 ? own.tabs.next : own.tabs.prev;
        if (url)
          void peek(url).then((page) => {
            if (touch !== own || own.side !== side || !page || !pager.peek(page.page, side)) return;
            own.page = page;
            pager.drag(own.dx);
          });
      }
      pager.drag(own.dx);
    },
    { passive: false },
  );

  document.addEventListener("touchcancel", cancel);
  document.addEventListener("touchend", () => {
    if (!touch?.locked) return void (touch = null);
    const { page, side, dx, at, was, tabs } = touch;
    touch = null;
    release("swipe");
    const speed = at[1] > was[1] ? (at[0] - was[0]) / (at[1] - was[1]) : 0;
    const flicked = Math.abs(dx) > SLOP * 2 && speed * -side > FLICK;
    // Going back the way it came as it was let go: not meant.
    const back = speed * side > FLICK;
    if (!page || pager.incoming() == null) {
      // Let go before the page beside had been read (no records on the device yet): it is meant all the same.
      pager.drop();
      const url = side > 0 ? tabs.next : side < 0 ? tabs.prev : undefined;
      const far = dx * -side > innerWidth * FAR;
      if (url && (far || flicked) && !back) void open(url, { push: true });
      return;
    }
    if ((pager.moved() > FAR || flicked) && !back) swiped(page);
    else void pager.back();
  });
}
