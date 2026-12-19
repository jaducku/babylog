"""Brand assets from brand/source.png (the coral "Babylog" monogram logo on a light page).

    python3 brand/make-assets.py      (needs Pillow and numpy)

The ink is lifted off the background by how red it is (the page is near-white), so edges keep
their anti-aliasing, and recoloured to the brand coral. The monogram is the logo without the
"Babylog" wordmark under it.

Writes:
  server/public/brand/   logo.png (monogram + wordmark, transparent), mark.png (monogram, transparent),
                         icon-512.png, icon-192.png, apple-touch-icon.png, favicon.ico (white monogram on coral)
  keycloak/theme/baby-log/login/resources/img/   mark.png, favicon.ico, icon-192.png
  server/ui/src/mark.png (small monogram, inlined into the MCP App bundle)
"""
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = np.asarray(Image.open(ROOT / "brand/source.png").convert("RGB")).astype(float)
BRAND = (255, 56, 92)  # Rausch, theme.css --brand
# The wordmark sits in this band under the monogram (source pixels); the monogram's tail on the right does not.
WORDMARK_BOX = (560, 520, 838, 605)


def ink_alpha():
    redness = SRC[:, :, 0] - (SRC[:, :, 1] + SRC[:, :, 2]) / 2
    return np.clip((redness - 15) / 100, 0, 1)


def components(mask):
    h, w = mask.shape
    lab = np.zeros((h, w), int)
    out = []
    for y, x in zip(*np.where(mask)):
        if lab[y, x]:
            continue
        lab[y, x] = len(out) + 1
        comp, q = [(y, x)], deque([(y, x)])
        while q:
            cy, cx = q.popleft()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = lab[y, x]
                        q.append((ny, nx))
                        comp.append((ny, nx))
        out.append(np.array(comp))
    return out


def layers():
    """Alpha of the whole logo and of the monogram alone."""
    alpha = ink_alpha()
    whole = np.zeros_like(alpha)
    mono = np.zeros_like(alpha)
    # Group pixels by the strokes they belong to (including their soft edges), drop specks.
    for comp in components(alpha > 0.02):
        if len(comp) < 40:
            continue
        ys, xs = comp[:, 0], comp[:, 1]
        whole[ys, xs] = alpha[ys, xs]
        x0, y0, x1, y1 = WORDMARK_BOX
        in_wordmark = xs.min() >= x0 and xs.max() <= x1 and ys.min() >= y0 and ys.max() <= y1
        if not in_wordmark:
            mono[ys, xs] = alpha[ys, xs]
    return whole, mono


def paint(alpha, color=BRAND, pad=0):
    img = np.zeros((*alpha.shape, 4), "uint8")
    img[:, :, :3] = color
    img[:, :, 3] = np.round(alpha * 255)
    im = Image.fromarray(img, "RGBA")
    im = im.crop(im.getbbox())
    if pad:
        canvas = Image.new("RGBA", (im.width + 2 * pad, im.height + 2 * pad))
        canvas.alpha_composite(im, (pad, pad))
        im = canvas
    return im


def rounded_mask(size, radius, ss=4):
    m = Image.new("L", (size * ss, size * ss), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size * ss - 1, size * ss - 1), radius * ss, fill=255)
    return m.resize((size, size), Image.LANCZOS)


def icon(mono, size, opaque=False):
    """White monogram on a coral tile: app icons and favicons, where the wordmark is too small to read."""
    mark = paint(mono, (255, 255, 255))
    s = round(max(mark.size) / 0.72)
    tile = Image.new("RGBA", (s, s), (*BRAND, 255))
    tile.alpha_composite(mark, ((s - mark.width) // 2, (s - mark.height) // 2))
    tile = tile.resize((size, size), Image.LANCZOS)
    if not opaque:
        tile.putalpha(rounded_mask(size, round(size * 0.22)))
    return tile


def fit_height(im, h):
    return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)


def main():
    pub = ROOT / "server/public/brand"
    kc = ROOT / "keycloak/theme/baby-log/login/resources/img"
    pub.mkdir(parents=True, exist_ok=True)
    kc.mkdir(parents=True, exist_ok=True)
    whole, mono = layers()

    fit_height(paint(whole), 400).save(pub / "logo.png", optimize=True)  # shown up to 200px tall
    mark = paint(mono)
    header = fit_height(mark, 128)  # shown up to 64px tall
    header.save(pub / "mark.png", optimize=True)
    header.save(kc / "mark.png", optimize=True)
    fit_height(mark, 128).save(ROOT / "server/ui/src/mark.png", optimize=True)

    icon(mono, 512).save(pub / "icon-512.png", optimize=True)
    icon(mono, 192).save(pub / "icon-192.png", optimize=True)
    icon(mono, 192).save(kc / "icon-192.png", optimize=True)
    icon(mono, 180, opaque=True).convert("RGB").save(pub / "apple-touch-icon.png", optimize=True)
    ico = icon(mono, 256)
    ico.save(pub / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    ico.save(kc / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    print("logo", Image.open(pub / "logo.png").size, "mark", header.size)


if __name__ == "__main__":
    main()
