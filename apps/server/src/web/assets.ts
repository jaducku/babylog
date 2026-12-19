import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Brand images (brand/make-assets.py). <server>/public works from dist/ and from src/ (tsx). */
export const BRAND_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "brand");

const versions = new Map<string, string>();

/**
 * URL of a brand image with its content hash, e.g. "/static/brand/mark.png?v=1a2b3c4d".
 * The images are cached by browsers, so a changed image needs a new URL to show up.
 */
export function brandUrl(file: string, publicPath = `/static/brand/${file}`): string {
  let v = versions.get(file);
  if (!v) {
    v = createHash("sha256").update(readFileSync(path.join(BRAND_DIR, file))).digest("hex").slice(0, 10);
    versions.set(file, v);
  }
  return `${publicPath}?v=${v}`;
}
