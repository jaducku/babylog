/**
 * Action creators: what a tap, a swipe or the app coming into view sets going. They do what takes time or reaches
 * outside the page (reading a page, writing the history, the cookie of light or dark) and say what came of it as
 * actions. They read the stores and never the document's state; the views do the rest.
 *
 * A page is always asked of its address. The service worker (sw/sw.tsx) answers from the records on the device;
 * only an address with the sync flag reads the records from the server.
 */
import { CAL, PAGE, readTo, REPORT } from "./dom";
import { dispatch, rendered, stores, type Arrival, type Reader, type Rendered, type Request } from "./stores";

/** Records read longer ago than this are read again when the app comes into view. */
const STALE = 60_000;
const REFRESH_TIMEOUT = 15_000;

// ---------------------------------------------------------------- reading a page

/** The request under way: a newer one takes its place. */
let flight: { id: number; ctrl: AbortController } | undefined;
let requests = 0;

/** Start a request, giving up the one under way. */
function ask(request: { kind: "page" } | { kind: "calendar"; nav: "day" | "prev" | "next"; date?: string } | { kind: "refresh"; by: Reader }) {
  flight?.ctrl.abort();
  const own = (flight = { id: ++requests, ctrl: new AbortController() });
  dispatch({ type: "page/asked", request: { id: own.id, ...request } as Request });
  return own;
}

/** The request has ended, one way or the other: a reading that had to wait for it is taken up. */
function ended(own: { id: number }) {
  if (flight?.id !== own.id) return;
  flight = undefined;
  if (stores.sync.get().unread) void revalidate();
}

class Leave extends Error {}

/** Read the page at an address. Throws Leave when what came is not a page of the report (signed out, an error). */
async function read(url: string, signal?: AbortSignal): Promise<Rendered> {
  const res = await fetch(url, { signal, headers: { accept: "text/html" } });
  if (!res.ok || res.redirected) throw new Leave();
  const el = new DOMParser().parseFromString(await res.text(), "text/html").querySelector<HTMLElement>(REPORT);
  if (!el?.querySelector(PAGE)) throw new Leave();
  return rendered(el, url);
}

/** What went wrong was only that a newer request took over. */
const gaveWay = (e: unknown) => (e as Error)?.name === "AbortError";

// ---------------------------------------------------------------- pages

/** Pages of one group are the same screen with another part chosen; any other page slides in. */
const arrival = (from: Rendered, to: Rendered, y?: number): Arrival => ({ by: from.group === to.group ? "part" : "slide", y });

function arrive(id: number, page: Rendered, opts: { push?: boolean; y?: number }) {
  if (opts.push) {
    history.replaceState({ y: readTo() }, "");
    history.pushState(null, "", page.url);
  }
  peeks.clear();
  dispatch({ type: "page/arrived", id, page, how: arrival(stores.page.get().shown, page, opts.y) });
}

/** Open another page of the report. `y`: where it was scrolled to, when going back to it. */
export async function open(url: string, opts: { push?: boolean; y?: number } = {}) {
  if (stores.page.get().outdated) return location.assign(url);
  const own = ask({ kind: "page" });
  try {
    arrive(own.id, await read(url, own.ctrl.signal), opts);
  } catch (e) {
    if (!gaveWay(e)) return location.assign(url);
  }
  ended(own);
}

/** Another day or month of the calendar. `date`: the day chosen, marked at once. `outside`: chosen elsewhere than in the calendar. */
export async function openDay(url: string, opts: { push?: boolean; nav?: "day" | "prev" | "next"; date?: string; outside?: boolean } = {}) {
  if (!document.querySelector(CAL) || stores.page.get().outdated) return location.assign(url);
  const nav = opts.nav ?? "day";
  const own = ask({ kind: "calendar", nav, date: opts.date });
  try {
    const page = await read(url, own.ctrl.signal);
    if (opts.push) history.pushState(null, "", url.split("#")[0]);
    peeks.clear();
    dispatch({ type: "page/arrived", id: own.id, page, how: { by: "calendar", nav, outside: Boolean(opts.outside) } });
  } catch (e) {
    if (!gaveWay(e)) return location.assign(url);
  }
  ended(own);
}

/** The browser went back or forward: show what that address holds. */
export function went(url: string, y?: number) {
  const { shown } = stores.page.get();
  const q = new URL(url, location.href).searchParams;
  // (An address with only a day or a month is the calendar's, from before there were pages.)
  const view = q.get("view") ?? (q.has("date") || q.has("month") ? "records" : "today");
  if (view === shown.view && document.querySelector(CAL)) void openDay(url);
  else void open(url, { y });
}

// ---------------------------------------------------------------- the page beside this one (a swipe)

/** How long a page read ahead for a swipe may be kept. */
const PEEK_FRESH = 15_000;
const peeks = new Map<string, { at: number; page: Promise<Rendered | null> }>();

/**
 * The page at an address, read ahead so it can follow a finger (swipe.ts). Nothing on the screen changes by it.
 * Kept for a moment: a swipe that starts and is let go asks once.
 */
export function peek(url: string): Promise<Rendered | null> {
  const hit = peeks.get(url);
  if (hit && Date.now() - hit.at < PEEK_FRESH) return hit.page;
  const page = stores.page.get().outdated ? Promise.resolve(null) : read(url).catch(() => null);
  peeks.set(url, { at: Date.now(), page });
  return page;
}

/** The page read ahead was swiped in: it is the page now. */
export function swiped(page: Rendered) {
  const own = ask({ kind: "page" });
  arrive(own.id, page, { push: true });
  ended(own);
}

// ---------------------------------------------------------------- reading the records again

/** The address on the screen, asking for the records to be read from the server first. */
function syncHref(): string {
  const url = new URL(location.href);
  url.searchParams.set("sync", "1");
  return url.href;
}

/**
 * Read the page on the screen again: with new records from the server, or (a new day) from those on the device.
 * `view`: nobody asked (the app came into view), so a login that has ended does not take the page away.
 */
export async function refresh(by: Reader) {
  const sync = by !== "day";
  const own = ask({ kind: "refresh", by });
  const timeout = setTimeout(() => own.ctrl.abort(), REFRESH_TIMEOUT);
  const url = sync ? syncHref() : location.href;
  try {
    // A redirect means signed out. It is not followed: it leads to the login server, which the CSP keeps fetch from.
    const res = await fetch(url, { signal: own.ctrl.signal, redirect: "manual", headers: { accept: "text/html" } });
    const el = res.ok ? new DOMParser().parseFromString(await res.text(), "text/html").querySelector<HTMLElement>(REPORT) : null;
    if (flight?.id !== own.id) return;
    if (!el?.querySelector(PAGE) || stores.page.get().outdated) {
      const out = res.type === "opaqueredirect";
      dispatch({ type: "page/failed", id: own.id, why: out ? "out" : "off" });
      // Signed out, no longer the report, or a newer build: let the browser go where the server sends it.
      if (res.ok || (out && by !== "view")) location.replace(url);
    } else {
      peeks.clear();
      dispatch({ type: "page/arrived", id: own.id, page: rendered(el, location.href), how: { by: "refresh" } });
    }
  } catch {
    if (flight?.id === own.id) dispatch({ type: "page/failed", id: own.id, why: "off" });
  } finally {
    clearTimeout(timeout);
  }
  ended(own);
}

/**
 * The app has come into view: opened, come back to from another app, or the connection has returned. What is on the
 * screen is the records on the device, which another member of the family may have added to since. Read them again,
 * once, when they are more than a minute old (or lack a record just made here). Never on a timer: a page left open does not ask the server anything.
 */
export async function revalidate() {
  dispatch({ type: "sync/unread", unread: false });
  const { shown, pending, outdated } = stores.page.get();
  if (!shown.synced || document.visibilityState !== "visible" || outdated) return;
  if (Date.now() - new Date(shown.synced).getTime() < STALE && !stores.sync.get().behind) return;
  if (pending) return dispatch({ type: "sync/unread", unread: true });
  if (!navigator.onLine) return dispatch({ type: "sync/offline" });
  await refresh("view");
}

// ---------------------------------------------------------------- a record in one tap

const SAVE_TIMEOUT = 15_000;
/** How long what came of it is said. */
const SAID_MS = 4_000;
let hush: ReturnType<typeof setTimeout> | undefined;

/** A button of the home (src/quick-buttons.tsx): make the record its form holds, and read the records again. */
export async function record(form: HTMLFormElement, button: HTMLElement | null) {
  if (stores.quick.get().busy) return;
  const body = new URLSearchParams(new FormData(form, button) as unknown as Record<string, string>);
  dispatch({ type: "quick/asked" });
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), SAVE_TIMEOUT);
  let text: string;
  let unsure = false;
  try {
    // Known before anything is sent: nothing was recorded. Once it is on its way, a lost connection does not say that.
    if (!navigator.onLine) throw new Error("offline");
    unsure = true;
    // A redirect means signed out (see refresh()).
    const res = await fetch(form.action, { method: "POST", body, signal: ctrl.signal, redirect: "manual", headers: { accept: "application/json" } });
    if (res.ok) {
      text = ((await res.json()) as { said: string }).said;
      dispatch({ type: "quick/saved", text });
    } else {
      text = res.type === "opaqueredirect" ? "로그인이 끝나 기록하지 못했어요. 다시 로그인해 주세요." : "기록하지 못했어요. 잠시 뒤 다시 눌러 주세요.";
      dispatch({ type: "quick/failed", text, unsure: false });
    }
  } catch {
    text = unsure ? "응답을 받지 못했어요. 새로고침해 기록을 확인해 주세요." : "연결이 없어 기록하지 못했어요.";
    dispatch({ type: "quick/failed", text, unsure });
  } finally {
    clearTimeout(timeout);
  }
  clearTimeout(hush);
  hush = setTimeout(() => dispatch({ type: "quick/quiet", text }), SAID_MS);
  // It may have been written after all: the records on the server say so (now, or once the connection is back).
  if (stores.sync.get().behind && !stores.quick.get().busy) return void revalidate();
  if (!stores.quick.get().busy) return;
  // A newer build took over: the page is loaded whole, with the record.
  if (stores.page.get().outdated) return location.assign(syncHref());
  await revalidate();
  dispatch({ type: "quick/ended" });
}

/** Past midnight "today" on the page is yesterday: draw it again, from the records on the device. */
export function newDay() {
  const { shown, pending } = stores.page.get();
  if (pending || !navigator.serviceWorker?.controller) return;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: shown.tz || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  if (today !== shown.today) void refresh("day");
}

/** The connection went: said at once only when what is on the screen is not fresh; a later reading that fails says it otherwise. */
export function wentOffline() {
  const { synced } = stores.page.get().shown;
  if (synced && Date.now() - new Date(synced).getTime() >= STALE) dispatch({ type: "sync/offline" });
}

// ---------------------------------------------------------------- around the page

export const scrolled = (y: number) => dispatch({ type: "frame/scrolled", y });

export const outdated = () => dispatch({ type: "build/outdated" });

/** Light or dark, switched in place so it works without a connection. The server sets the lasting cookie (a script's is cut to a week in Safari). */
export function chooseTheme(href: string) {
  const mode = new URL(href).searchParams.get("mode") === "dark" ? "dark" : "light";
  document.cookie = `theme=${mode}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  fetch(href, { redirect: "manual" }).catch(() => {});
  dispatch({ type: "frame/theme", mode });
}
