/**
 * Brand assets from tools/brand/source.png (the coral "Babylog" monogram logo on a light page).
 *
 *     npm run brand        (from the repo root)
 *
 * The ink is lifted off the background by how red it is (the page is near-white), so edges keep
 * their anti-aliasing, and recoloured to the brand coral. The monogram is the logo without the
 * "Babylog" wordmark under it.
 *
 * Writes:
 *   packages/web-kit/public/brand/  logo.png (monogram + wordmark, transparent), mark.png (monogram, transparent),
 *                              icon-512.png, icon-192.png, apple-touch-icon.png (white monogram on coral),
 *                              icon-maskable-512.png (the same with room around it, for launchers that crop icons to a shape),
 *                              favicon.svg, favicon.ico (a plain white "b" on coral: the monogram is unreadable at 16px)
 *   apps/keycloak/theme/baby-log/login/resources/img/  mark.png, favicon.svg, favicon.ico
 *   apps/mcp/ui/src/mark.png (small monogram, inlined into the MCP App bundle)
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp, { type Sharp } from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const BRAND: [number, number, number] = [255, 56, 92]; // Rausch, theme.css --brand
const HEX = "#" + BRAND.map((v) => v.toString(16).padStart(2, "0")).join("");
// The wordmark sits in this band under the monogram (source pixels); the monogram's tail on the right does not.
const WORDMARK_BOX = { x0: 560, y0: 520, x1: 838, y1: 605 };

/** A single-channel alpha layer, values 0..1. */
type Layer = { w: number; h: number; a: Float32Array };

async function inkAlpha(): Promise<Layer> {
  const { data, info } = await sharp(path.join(ROOT, "tools/brand/source.png"))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const a = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const redness = data[i * 3] - (data[i * 3 + 1] + data[i * 3 + 2]) / 2;
    a[i] = Math.min(1, Math.max(0, (redness - 15) / 100));
  }
  return { w, h, a };
}

/** 8-connected components of the pixels where `on` is true, as lists of pixel indices. */
function components(w: number, h: number, on: (i: number) => boolean): Int32Array[] {
  const label = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  const out: Int32Array[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!on(start) || label[start]) continue;
    const id = out.length + 1;
    label[start] = id;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    while (head < tail) {
      const p = queue[head++];
      const cy = Math.floor(p / w);
      const cx = p % w;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ny = cy + dy;
          const nx = cx + dx;
          if (ny < 0 || ny >= h || nx < 0 || nx >= w) continue;
          const n = ny * w + nx;
          if (!label[n] && on(n)) {
            label[n] = id;
            queue[tail++] = n;
          }
        }
      }
    }
    out.push(queue.slice(0, tail));
  }
  return out;
}

/** Alpha of the whole logo and of the monogram alone. */
async function layers(): Promise<{ whole: Layer; mono: Layer }> {
  const ink = await inkAlpha();
  const { w, h, a } = ink;
  const whole = new Float32Array(w * h);
  const mono = new Float32Array(w * h);
  // Group pixels by the strokes they belong to (including their soft edges), drop specks.
  for (const comp of components(w, h, (i) => a[i] > 0.02)) {
    if (comp.length < 40) continue;
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const p of comp) {
      const x = p % w;
      const y = Math.floor(p / w);
      xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
      yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
      whole[p] = a[p];
    }
    const { x0, y0, x1, y1 } = WORDMARK_BOX;
    const inWordmark = xMin >= x0 && xMax <= x1 && yMin >= y0 && yMax <= y1;
    if (!inWordmark) for (const p of comp) mono[p] = a[p];
  }
  return { whole: { w, h, a: whole }, mono: { w, h, a: mono } };
}

/** The layer painted in one colour, cropped to its ink. */
function paint(layer: Layer, color: [number, number, number] = BRAND): Sharp {
  const { w, h, a } = layer;
  let xMin = w, xMax = -1, yMin = h, yMax = -1;
  for (let i = 0; i < w * h; i++) {
    if (Math.round(a[i] * 255) === 0) continue;
    const x = i % w;
    const y = Math.floor(i / w);
    xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
    yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
  }
  const cw = xMax - xMin + 1;
  const ch = yMax - yMin + 1;
  const px = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const o = (y * cw + x) * 4;
      px[o] = color[0];
      px[o + 1] = color[1];
      px[o + 2] = color[2];
      px[o + 3] = Math.round(a[(y + yMin) * w + x + xMin] * 255);
    }
  }
  return sharp(px, { raw: { width: cw, height: ch, channels: 4 } });
}

const png = (img: Sharp) => img.png({ compressionLevel: 9 }).toBuffer();

async function fitHeight(img: Sharp, h: number): Promise<Buffer> {
  // sharp resizes with Lanczos 3 by default; re-read the buffer so resize applies to the painted pixels.
  return png(sharp(await png(img)).resize({ height: h }));
}

/** White monogram on a coral tile: app icons and favicons, where the wordmark is too small to read. */
async function icon(mono: Layer, size: number, opaque = false, fill = 0.72): Promise<Buffer> {
  const mark = await png(paint(mono, [255, 255, 255]));
  const { width = 0, height = 0 } = await sharp(mark).metadata();
  const s = Math.round(Math.max(width, height) / fill);
  const tile = await sharp({ create: { width: s, height: s, channels: 4, background: { r: BRAND[0], g: BRAND[1], b: BRAND[2], alpha: 1 } } })
    .composite([{ input: mark, left: Math.floor((s - width) / 2), top: Math.floor((s - height) / 2) }])
    .png()
    .toBuffer();
  const resized = sharp(tile).resize(size, size);
  if (opaque) return png(resized.flatten({ background: HEX }).removeAlpha());
  const r = Math.round(size * 0.22);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}" fill="#fff"/></svg>`);
  return png(sharp(await png(resized)).composite([{ input: mask, blend: "dest-in" }]));
}

// The favicon "b" on a 64-unit grid: a stem with a round top and a ring (stroke 8), centred on a coral tile.
const B = { stroke: 8, stemX: 21.5, stemTop: 16, ring: { cx: 32, cy: 37, r: 10.5 } };

const FAVICON_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
  `<rect width="64" height="64" rx="14" fill="${HEX}"/>` +
  `<g fill="none" stroke="#fff" stroke-width="${B.stroke}">` +
  `<path d="M${B.stemX} ${B.stemTop}V${B.ring.cy}" stroke-linecap="round"/>` +
  `<circle cx="${B.ring.cx}" cy="${B.ring.cy}" r="${B.ring.r}"/></g></svg>\n`;

/** The favicon "b" rendered at one size from its own grid (FAVICON_SVG), for favicon.ico. */
function faviconPng(size: number): Promise<Buffer> {
  return png(sharp(Buffer.from(FAVICON_SVG), { density: (72 * size) / 64 }).resize(size, size));
}

/** An .ico holding PNG images (supported by every current browser). */
function ico(images: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt8(0, e + 2);
    header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.data)]);
}

/** Keycloak serves theme files under a fixed path with a long cache: add each image's content hash to its URL. */
function versionLoginImages(kc: string) {
  const ftl = path.join(ROOT, "apps/keycloak/theme/baby-log/login/template.ftl");
  const text = readFileSync(ftl, "utf8").replace(
    /img\/(mark\.png|favicon\.svg|favicon\.ico)(\?v=[0-9a-f]+)?/g,
    (_, name: string) => `img/${name}?v=${createHash("sha256").update(readFileSync(path.join(kc, name))).digest("hex").slice(0, 10)}`,
  );
  writeFileSync(ftl, text);
}

async function main() {
  const pub = path.join(ROOT, "packages/web-kit/public/brand");
  const kc = path.join(ROOT, "apps/keycloak/theme/baby-log/login/resources/img");
  mkdirSync(pub, { recursive: true });
  mkdirSync(kc, { recursive: true });
  const { whole, mono } = await layers();

  writeFileSync(path.join(pub, "logo.png"), await fitHeight(paint(whole), 400)); // shown up to 200px tall
  const header = await fitHeight(paint(mono), 128); // shown up to 64px tall
  writeFileSync(path.join(pub, "mark.png"), header);
  writeFileSync(path.join(kc, "mark.png"), header);
  writeFileSync(path.join(ROOT, "apps/mcp/ui/src/mark.png"), header);

  writeFileSync(path.join(pub, "icon-512.png"), await icon(mono, 512));
  writeFileSync(path.join(pub, "icon-192.png"), await icon(mono, 192));
  // Launchers may crop to a circle 80% wide: the monogram stays inside it.
  writeFileSync(path.join(pub, "icon-maskable-512.png"), await icon(mono, 512, true, 0.58));
  writeFileSync(path.join(pub, "apple-touch-icon.png"), await icon(mono, 180, true));
  // each size drawn on its own pixel grid rather than scaled down from one image
  const favicon = ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await faviconPng(size) }))));
  for (const dir of [pub, kc]) {
    writeFileSync(path.join(dir, "favicon.svg"), FAVICON_SVG);
    writeFileSync(path.join(dir, "favicon.ico"), favicon);
  }
  versionLoginImages(kc);
  const meta = async (f: string) => sharp(path.join(pub, f)).metadata().then((m) => `${m.width}x${m.height}`);
  console.log("logo", await meta("logo.png"), "mark", await meta("mark.png"));
}

await main();
