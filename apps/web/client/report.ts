/**
 * Page script of the report (bundled to dist/client/report.js, served as /static/client/report.js).
 * The page works without it: every link is a plain page load and every figure is
 * already drawn by the server.
 *
 * It is built as Flux (app/flux.ts): what happens here (a tap, a swipe, the app coming into view) becomes an action,
 * the stores take the actions in and hold what is so, and the views bring the document in line with the stores.
 * This file is where it starts: it makes the stores, mounts the views, and turns what happens into actions.
 *
 * - Pages: a tapped tab or line (a[data-nav]) is read and slides in from the side it lies on, the whole width of
 *   the screen, under the header and the tabs; going back returns to where the page was scrolled to. On a tab's
 *   own page a swipe does the same, the page following the finger (app/swipe.ts, app/pager.ts).
 * - Parts: where the screen stays and only a part of it is chosen anew (a measurement beside the baby's figure,
 *   another baby, a day of the calendar), only what differs changes (app/patch.ts). So does a page read again.
 * - Live: elapsed times, the rings and the "now" line on today's track move on in the browser, with no request
 *   (app/live.ts); the heartbeat and the baby's figure keep moving (app/motion.ts).
 * - The header: on a phone it slides away while the page is scrolled down and is back as soon as it is
 *   scrolled up (site.css decides where: a tablet or a PC keeps it).
 * - Records: the page is drawn at once from the records on the device (the service worker, sw/sw.tsx), also
 *   with no connection. When the app comes into view (opened, come back to, the connection returns) and those
 *   records were read more than a minute ago, they are read again once and the page changes in place.
 *   Not on a timer. When that cannot be done, the records stay and the line under the baby's name says so.
 * - Pull to refresh: pulling down from the top of the page (touch) reads the records again, at any time (app/pull.ts).
 * - A new day: the report is drawn again from the records on the device.
 */
import { chooseTheme, newDay, open, openDay, outdated, record, revalidate, scrolled, went, wentOffline } from "./app/actions";
import { CAL, pane, reduce, report } from "./app/dom";
import { blink, tick } from "./app/live";
import { beat, figureChanged, giggle, intro, live } from "./app/motion";
import { mountPull } from "./app/pull";
import { createStores, rendered } from "./app/stores";
import { mountSwipe } from "./app/swipe";
import { mountViews } from "./app/views";

/** A plain click, which the page may handle itself. */
const plain = (e: MouseEvent) => !e.defaultPrevented && !e.button && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
const link = (e: MouseEvent, sel: string) => (plain(e) ? ((e.target as Element).closest?.<HTMLAnchorElement>(sel) ?? null) : null);

// Light or dark, on any page with the header.
document.addEventListener("click", (e) => {
  const a = link(e, "a[href^='/theme?']");
  if (!a) return;
  e.preventDefault();
  chooseTheme(a.href);
});

const first = report();
if (first) {
  {
    // The sync flag has done its work: without it, reopening this address does not sync again.
    // An address that named no baby, in a family with more than one, was drawn with the baby looked at last
    // (snapshot.tsx): it names that baby from here on, so that the way back to it leads to the same baby.
    const url = new URL(location.href);
    const baby = first.dataset.baby;
    if (url.searchParams.has("sync") || (baby && !url.searchParams.has("baby"))) {
      url.searchParams.delete("sync");
      if (baby) url.searchParams.set("baby", baby);
      history.replaceState(history.state, "", url);
    }
  }
  createStores(rendered(first, location.href));
  mountViews();

  // ---------------------------------------------------------------- what happens → actions

  // A tab, a line that opens a page, the way back, another baby.
  document.addEventListener("click", (e) => {
    const a = link(e, "a[data-nav]");
    if (!a) return;
    e.preventDefault();
    if (a.href.split("#")[0] !== location.href.split("#")[0]) void open(a.href, { push: true });
    else (pane(report()) ?? window).scrollTo({ top: 0, behavior: reduce.matches ? "auto" : "smooth" });
  });
  // A day or a month of the calendar.
  document.addEventListener("click", (e) => {
    const a = link(e, "a[data-cal-link]");
    if (!a) return;
    e.preventDefault();
    const nav = a.dataset.calLink === "prev" || a.dataset.calLink === "next" ? a.dataset.calLink : "day";
    void openDay(a.href, { push: true, nav, date: a.dataset.calDate, outside: !a.closest(CAL) });
  });
  // A feeding or a diaper recorded in one tap. (Without the script the form is sent as it is.)
  document.addEventListener("submit", (e) => {
    const form = (e.target as Element).closest<HTMLFormElement>("form[data-quick]");
    if (!form) return;
    e.preventDefault();
    void record(form, e.submitter);
  });
  // Going back, the page that comes in is laid where it was scrolled to (pager.ts). The browser's own way would first
  // scroll the page that leaves there. It keeps that for a page loaded whole (a reload, coming back from another site).
  const restoring = (by: ScrollRestoration) => () => void (history.scrollRestoration = by);
  restoring("manual")();
  addEventListener("pagehide", restoring("auto"));
  addEventListener("pageshow", restoring("manual"));
  addEventListener("popstate", (e) => went(location.href, (e.state as { y?: number } | null)?.y));
  addEventListener("scroll", () => scrolled(scrollY), { passive: true });

  if ("serviceWorker" in navigator) {
    const had = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => had && outdated());
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
  }

  // Every half minute the figures on the page move on (elapsed times, the rings, a new day). No request is made.
  const wake = () => {
    tick();
    newDay();
  };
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
  addEventListener("offline", wentOffline);

  // ---------------------------------------------------------------- what moves on its own

  /** A tap on the baby's figure: it hops and laughs once. */
  document.addEventListener("click", (e) => {
    const fig = (e.target as Element).closest?.("[data-fig-tickle]")?.closest<HTMLElement>("[data-baby-figure]");
    if (fig) giggle(fig);
  });
  // Whether the figure is shown can change with the screen (a phone turned on its side).
  let turned = 0;
  addEventListener("resize", () => {
    clearTimeout(turned);
    turned = window.setTimeout(() => figureChanged() && live(), 200);
  });
  // These run for as long as the page is open, so they follow the setting when that changes meanwhile.
  reduce.addEventListener("change", () => {
    beat();
    blink();
    live();
  });

  tick();
  intro();
  void revalidate();
  mountSwipe();
  const pill = document.querySelector<HTMLElement>("[data-pull]");
  if (pill) mountPull(pill);
}
