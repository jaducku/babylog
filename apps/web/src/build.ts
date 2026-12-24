import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_JS } from "@babylog/web-kit/layout";

/** What `npm run build` makes for the browser: <app>/dist, from dist/ and from src/ (tsx). */
export const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
/** Tailwind build of site.css. */
export const CSS_FILE = path.join(DIST, "site.css");
/** Page scripts (client/*.ts). */
export const CLIENT_DIR = path.join(DIST, "client");
/** Service worker (sw/sw.tsx). */
export const SW_FILE = path.join(DIST, "sw.js");

/** Hash of the files browsers get. Part of their URLs, and names the service worker's cache. */
export const version = (() => {
  const hash = createHash("sha256").update(SITE_JS);
  const scripts = existsSync(CLIENT_DIR) ? readdirSync(CLIENT_DIR).sort().map((f) => path.join(CLIENT_DIR, f)) : [];
  for (const f of [CSS_FILE, SW_FILE, ...scripts]) if (existsSync(f)) hash.update(readFileSync(f));
  return hash.digest("hex").slice(0, 10);
})();
