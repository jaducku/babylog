/**
 * What is so, and the actions that change it (see flux.ts for the way round).
 *
 * - pageStore: the page of the report on the screen, how it came to be there, and the request under way.
 * - syncStore: how the records on the device stand with the server.
 * - quickStore: a record being made with a button of the home, and what came of it.
 * - frameStore: what is around the page: the header (a phone puts it away while the page is read), light or dark.
 */
import { PAGE } from "./dom";
import { Dispatcher, Store } from "./flux";

/**
 * A page of the report as it was drawn (by the service worker from the records on the device, or by the server):
 * its markup, and what that says of itself. A view moves the markup into the document, once.
 */
export interface Rendered {
  /** Its address: path, query and the place in the page, without the sync flag. */
  url: string;
  /** The report as drawn: its frame (the tabs) around its page. */
  el: HTMLElement;
  /** The page in it: what slides in. It stays this page's own also once it has been taken out of `el` to be shown. */
  page: HTMLElement;
  view: string;
  /** Pages of one group are the same screen with another part chosen: the move between them changes that part alone. */
  group: string;
  /** Where it lies among the pages: the side it slides in from. */
  order: number;
  today: string;
  tz: string;
  /** When its records were read from the server (ISO). */
  synced: string;
}

export function rendered(el: HTMLElement, url: string): Rendered {
  const d = el.dataset;
  const at = new URL(url, location.href);
  at.searchParams.delete("sync");
  return { url: at.pathname + at.search + at.hash, el, page: el.querySelector<HTMLElement>(PAGE)!, view: d.view ?? "", group: d.group ?? d.view ?? "", order: Number(d.order), today: d.today ?? "", tz: d.tz ?? "", synced: d.synced ?? "" };
}

/** How a page comes onto the screen. `y`: where it was scrolled to, when going back to it. */
export type Arrival =
  /** Another page: it slides in from the side it lies on. */
  | { by: "slide"; y?: number }
  /** The same screen with another part chosen (a measurement of the baby, another baby): only what differs changes. */
  | { by: "part"; y?: number }
  /** Another day or month of the calendar. `outside`: chosen elsewhere than in the calendar. */
  | { by: "calendar"; nav: "day" | "prev" | "next"; outside: boolean }
  /** The same page, read again. */
  | { by: "refresh" }
  /** The page the document came with. */
  | { by: "load" };

/** Who asked for the records to be read again: a pull (or the button), the app coming into view, or a new day (from the device, not the server). */
export type Reader = "pull" | "view" | "day";

export type Request = { id: number } & ({ kind: "page" } | { kind: "calendar"; nav: "day" | "prev" | "next"; date?: string } | { kind: "refresh"; by: Reader });

export type Action =
  /** A page was asked for. What was under way before is given up. */
  | { type: "page/asked"; request: Request }
  | { type: "page/arrived"; id: number; page: Rendered; how: Arrival }
  /** It could not be had. `why`, of a reading from the server: no connection, or the login has ended. */
  | { type: "page/failed"; id: number; why?: "off" | "out" }
  /** A newer build took over while this page was open: the next page is loaded whole, with its own scripts and styles. */
  | { type: "build/outdated" }
  /** The connection went while the records on the screen were no longer fresh. */
  | { type: "sync/offline" }
  /** A reading is due that cannot start yet (a page is on its way), or is no longer. */
  | { type: "sync/unread"; unread: boolean }
  /** A button of the home was pressed: a record is on its way to the server. */
  | { type: "quick/asked" }
  /** It is written. The records on the device are now behind the server's. */
  | { type: "quick/saved"; text: string }
  /** It is not, or (`unsure`) no answer came: then the server may still have it. */
  | { type: "quick/failed"; text: string; unsure: boolean }
  /** The page has been brought up to date: the buttons may be pressed again. */
  | { type: "quick/ended" }
  /** What was said has been up long enough. */
  | { type: "quick/quiet"; text: string }
  | { type: "frame/scrolled"; y: number }
  | { type: "frame/theme"; mode: "light" | "dark" };

export const dispatcher = new Dispatcher<Action>();
export const dispatch = (action: Action) => dispatcher.dispatch(action);

// ---------------------------------------------------------------- the page

export interface PageState {
  shown: Rendered;
  how: Arrival;
  /** The request under way, if any. */
  pending: Request | null;
  outdated: boolean;
}

export function createPageStore(first: Rendered) {
  return new Store<PageState, Action>(dispatcher, { shown: first, how: { by: "load" }, pending: null, outdated: false }, (s, a) => {
    switch (a.type) {
      case "page/asked":
        return { ...s, pending: a.request };
      case "page/arrived":
        return { ...s, shown: a.page, how: a.how, pending: s.pending?.id === a.id ? null : s.pending };
      case "page/failed":
        return s.pending?.id === a.id ? { ...s, pending: null } : s;
      case "build/outdated":
        return { ...s, outdated: true };
      default:
        return s;
    }
  });
}

// ---------------------------------------------------------------- the records and the server

export interface SyncState {
  /** The last reading from the server failed: no connection ("off"), or the login had ended ("out"). */
  fault?: "off" | "out";
  /** The reading under way, and who asked for it. */
  reading: { id: number; by: Reader; /** It began before the last record was made, so it may lack it. */ early?: boolean } | null;
  /** How the last reading ended. `ok` null: a tapped page or day took over. */
  last: { id: number; by: Reader; ok: boolean | null } | null;
  /** A reading that a tapped page or day cut short, or that could not start: taken up again when that has arrived. */
  unread: boolean;
  /** A record was made here that the records on the device do not hold yet: read them again, however fresh they are. */
  behind: boolean;
}

export function createSyncStore() {
  return new Store<SyncState, Action>(dispatcher, { reading: null, last: null, unread: false, behind: false }, (s, a) => {
    const ended = (id: number) => (s.reading?.id === id ? s.reading : null);
    switch (a.type) {
      case "page/asked": {
        // Whatever was being read gives way. The app's own reading is taken up again later; a pull is simply over.
        const cut = s.reading;
        const reading = a.request.kind === "refresh" ? { id: a.request.id, by: a.request.by } : null;
        if (!cut) return reading ? { ...s, reading } : s;
        return { ...s, reading, last: { ...cut, ok: null }, unread: s.unread || cut.by === "view" };
      }
      case "page/arrived": {
        const read = ended(a.id);
        if (!read) return s;
        return { ...s, reading: null, last: { ...read, ok: true }, fault: read.by === "day" ? s.fault : undefined, behind: read.by === "day" || read.early ? s.behind : false };
      }
      case "page/failed": {
        const read = ended(a.id);
        if (!read) return s;
        return { ...s, reading: null, last: { ...read, ok: false }, fault: read.by === "day" ? s.fault : (a.why ?? "off") };
      }
      case "quick/failed":
        if (!a.unsure) return s;
      // falls through: it may have been written
      case "quick/saved":
        return { ...s, behind: true, reading: s.reading && { ...s.reading, early: true } };
      case "sync/offline":
        return { ...s, fault: "off" };
      case "sync/unread":
        return s.unread === a.unread ? s : { ...s, unread: a.unread };
      default:
        return s;
    }
  });
}

// ---------------------------------------------------------------- a record made with a button

export interface QuickState {
  /** From the tap until the page shows the record: the buttons wait, so that a second tap does not record twice. */
  busy: boolean;
  /** What came of the last one, for as long as it is said. */
  said: string | null;
}

export function createQuickStore() {
  return new Store<QuickState, Action>(dispatcher, { busy: false, said: null }, (s, a) => {
    switch (a.type) {
      case "quick/asked":
        return { busy: true, said: null };
      case "quick/saved":
        return { ...s, said: a.text };
      case "quick/failed":
        return { busy: false, said: a.text };
      case "quick/ended":
        return { ...s, busy: false };
      case "quick/quiet":
        return s.said === a.text ? { ...s, said: null } : s;
      default:
        return s;
    }
  });
}

// ---------------------------------------------------------------- around the page

/** The header's height: the page has to be scrolled further than this before the header leaves. */
const BAR = 56;
/** How far the scroll has to turn before the header follows: a resting thumb does not move it. */
const BAR_SLACK = 8;

export interface FrameState {
  /** The header: in its place, or put away while the page is read downward (site.css decides where that shows: a phone). */
  bar: "shown" | "away";
  /** Where the page was when the header last moved, or the furthest it has gone that way since. Null: not known yet (a new page). */
  barY: number | null;
  /** Light or dark, once chosen here. */
  theme?: "light" | "dark";
}

export function createFrameStore(y: number) {
  return new Store<FrameState, Action>(dispatcher, { bar: "shown", barY: Math.max(0, y) }, (s, a) => {
    switch (a.type) {
      case "frame/scrolled": {
        const y = Math.max(0, a.y);
        if (y <= BAR) return s.bar === "shown" && s.barY === y ? s : { ...s, bar: "shown", barY: y };
        if (s.barY == null) return { ...s, barY: y };
        if (Math.abs(y - s.barY) < BAR_SLACK) {
          // Still going the way that moved the header: a turn is measured from the furthest point.
          return (s.bar === "away" ? y > s.barY : y < s.barY) ? { ...s, barY: y } : s;
        }
        return { ...s, bar: y > s.barY ? "away" : "shown", barY: y };
      }
      case "page/arrived":
        // A new page starts with the header, wherever it is scrolled to. The same page read again leaves it be.
        return a.how.by === "slide" || a.how.by === "part" ? { ...s, bar: "shown", barY: null } : s;
      case "frame/theme":
        return s.theme === a.mode ? s : { ...s, theme: a.mode };
      default:
        return s;
    }
  });
}

/** The stores of this page. Made once, by report.ts, when the document has a report. */
export interface Stores {
  page: ReturnType<typeof createPageStore>;
  sync: ReturnType<typeof createSyncStore>;
  quick: ReturnType<typeof createQuickStore>;
  frame: ReturnType<typeof createFrameStore>;
}
export let stores: Stores;

export function createStores(first: Rendered): Stores {
  return (stores = { page: createPageStore(first), sync: createSyncStore(), quick: createQuickStore(), frame: createFrameStore(scrollY) });
}
