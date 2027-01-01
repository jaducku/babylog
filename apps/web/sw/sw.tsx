/**
 * Service worker of the user web app (bundled to dist/sw.js, served as /sw.js).
 *
 * It keeps one snapshot of the family's records on the device and draws every report page
 * (/app, any month or day) from it with the same components as the server: at once, and with
 * no connection. The server is asked for records only when an address carries the sync flag, or
 * when the device has no snapshot yet. The page (client/app/actions.ts) asks with that flag when the
 * app comes into view and the snapshot is more than a minute old, on a pull to refresh, and
 * right after a login. Moving through the tabs and the calendar uses no network for records,
 * and nothing asks on a timer.
 *
 * The snapshot is deleted on logout.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { SNAPSHOT_SCHEMA, SNAPSHOT_URL, SnapshotReport, SYNC, withBaby, type Snapshot } from "../src/snapshot.js";

declare const self: ServiceWorkerGlobalScope & {
  /** Put in front of this script by the server (src/pwa.tsx). */
  __APP: { build: string; version: string; urls: string[] };
};

const { build, version, urls } = self.__APP;
const ASSETS = `babylog-assets-${build}`;
const DATA = "babylog-data";
const SHELL = "/static/app/shell";
const OFFLINE = "/static/app/offline";
/** Shorter than the page's own limit (client/app/actions.ts), so the page hears of the failure. */
const SYNC_TIMEOUT = 12_000;

// ---------------------------------------------------------------- snapshot

let current: Snapshot | null = null;
/** Counts logouts, so a sync still on its way does not bring the records back. */
let logouts = 0;

async function stored(): Promise<Snapshot | null> {
  if (current) return current;
  const res = await (await caches.open(DATA)).match(SNAPSHOT_URL);
  const s = res ? ((await res.json()) as Snapshot) : null;
  return (current = s?.schema === SNAPSHOT_SCHEMA ? s : null);
}

/** The baby looked at last, kept with the records: an address that names no baby means that one (snapshot.tsx). */
const LAST_BABY = "/app/last-baby";
let lastBaby: string | null | undefined;

async function remembered(): Promise<string | null> {
  if (lastBaby !== undefined) return lastBaby;
  const res = await (await caches.open(DATA)).match(LAST_BABY);
  return (lastBaby ??= res ? await res.text() : null);
}

async function remember(id: string) {
  if (lastBaby === id) return;
  lastBaby = id;
  await (await caches.open(DATA)).put(LAST_BABY, new Response(id));
}

async function forget() {
  logouts++;
  current = null;
  lastBaby = null;
  await caches.delete(DATA);
}

/** Fetch the snapshot and keep it. "server": there is none to have (signed out, or no family yet), and the server has a page for that. */
async function sync(): Promise<"ok" | "server" | "failed"> {
  const before = logouts;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SYNC_TIMEOUT);
  try {
    const res = await fetch(SNAPSHOT_URL, { signal: ctrl.signal, cache: "no-store" });
    if (res.status === 401) return "server";
    if (res.status === 404) {
      await forget(); // left the family
      return "server";
    }
    if (!res.ok) return "failed";
    const text = await res.text();
    const next = JSON.parse(text) as Snapshot;
    if (before !== logouts) return "server";
    // Deployed since this worker was installed: it cannot draw this one, the server can.
    if (next.schema !== SNAPSHOT_SCHEMA) return "server";
    await (await caches.open(DATA)).put(SNAPSHOT_URL, new Response(text, { headers: { "content-type": "application/json" } }));
    current = next;
    return "ok";
  } catch {
    return "failed";
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- pages

async function page(path: string): Promise<Response> {
  return (await (await caches.open(ASSETS)).match(path)) ?? fetch(path);
}

async function draw(snapshot: Snapshot, url: URL): Promise<Response> {
  const shell = await page(SHELL);
  const { query, chose } = withBaby(Object.fromEntries(url.searchParams), snapshot.babies, await remembered());
  if (chose) await remember(chose);
  const report = renderToStaticMarkup(<SnapshotReport snapshot={snapshot} query={query} version={version} />);
  const headers = new Headers({ "content-type": "text/html; charset=utf-8" });
  for (const h of ["content-security-policy", "x-content-type-options", "referrer-policy"]) {
    const v = shell.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response((await shell.text()).split("%REPORT%").join(report), { headers });
}

async function network(req: Request): Promise<Response> {
  try {
    return await fetch(req);
  } catch (e) {
    if (req.mode === "navigate") return page(OFFLINE);
    throw e;
  }
}

async function report(req: Request, url: URL): Promise<Response> {
  let snapshot = await stored();
  if (!snapshot || url.searchParams.has(SYNC)) {
    const result = await sync();
    if (result === "server") return network(req);
    if (result === "failed") return req.mode === "navigate" ? page(OFFLINE) : new Response(null, { status: 503 });
    snapshot = current;
  }
  return snapshot ? draw(snapshot, url) : network(req);
}

// ---------------------------------------------------------------- events

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(ASSETS)
      .then((c) => c.addAll([SHELL, OFFLINE, ...urls]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("babylog-assets-") && key !== ASSETS) await caches.delete(key);
      await self.clients.claim();
      // First visit: have the records on the device from now on.
      if (!(await stored())) await sync();
    })(),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/logout" && req.method === "POST") {
    return e.respondWith(forget().then(() => network(req)));
  }
  if (req.method !== "GET") return;
  if (url.pathname === "/app") return e.respondWith(report(req, url));
  if (urls.includes(url.pathname + url.search)) {
    return e.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
  }
  if (req.mode === "navigate") e.respondWith(network(req));
});
