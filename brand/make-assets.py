"""Brand assets from brand/source.png (the coral "Babylog" monogram logo on a light page).

    python3 brand/make-assets.py      (needs Pillow and numpy)

The ink is lifted off the background by how red it is (the page is near-white), so edges keep
their anti-aliasing, and recoloured to the brand coral. The monogram is the logo without the
"Babylog" wordmark under it.

Writes:
  server/public/brand/   logo.png (monogram + wordmark, transparent), mark.png (monogram, transparent),
                         icon-512.png, icon-192.png, apple-touch-icon.png (white monogram on coral),
                         favicon.svg, favicon.ico (a plain white "b" on coral: the monogram is unreadable at 16px)
  keycloak/theme/baby-log/login/resources/img/   mark.png, favicon.svg, favicon.ico
  server/ui/src/mark.png (small monogram, inlined into the MCP App bundle)
"""
import hashlib
import re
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


# The favicon "b" on a 64-unit grid: a stem with a round top and a ring (stroke 8), centred on a coral tile.
B_STROKE, B_STEM_X, B_STEM_TOP, B_RING = 8, 21.5, 16, (32, 37, 10.5)

FAVICON_SVG = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">\
<rect width="64" height="64" rx="14" fill="#{BRAND[0]:02x}{BRAND[1]:02x}{BRAND[2]:02x}"/>\
<g fill="none" stroke="#fff" stroke-width="{B_STROKE}">\
<path d="M{B_STEM_X} {B_STEM_TOP}V{B_RING[1]}" stroke-linecap="round"/>\
<circle cx="{B_RING[0]}" cy="{B_RING[1]}" r="{B_RING[2]}"/></g></svg>
"""


def favicon_b(size, ss=8):
    """The favicon "b" drawn as pixels (same geometry as FAVICON_SVG), for favicon.ico."""
    k = size * ss / 64
    im = Image.new("RGBA", (size * ss, size * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, size * ss - 1, size * ss - 1), 14 * k, fill=(*BRAND, 255))
    w = B_STROKE * k
    cx, cy, r = (v * k for v in B_RING)
    d.ellipse((cx - r - w / 2, cy - r - w / 2, cx + r + w / 2, cy + r + w / 2), outline="white", width=round(w))
    x = B_STEM_X * k
    d.rectangle((x - w / 2, B_STEM_TOP * k, x + w / 2, cy), fill="white")
    d.ellipse((x - w / 2, B_STEM_TOP * k - w / 2, x + w / 2, B_STEM_TOP * k + w / 2), fill="white")
    return im.resize((size, size), Image.LANCZOS)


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
    icon(mono, 180, opaque=True).convert("RGB").save(pub / "apple-touch-icon.png", optimize=True)
    for d in (pub, kc):
        (d / "favicon.svg").write_text(FAVICON_SVG)
        # each size drawn on its own pixel grid rather than scaled down from one image
        favicon_b(48).save(d / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)],
                           append_images=[favicon_b(16), favicon_b(32)])
    version_login_images(kc)
    print("logo", Image.open(pub / "logo.png").size, "mark", header.size)


def version_login_images(kc):
    """Keycloak serves theme files under a fixed path with a long cache: add each image's content hash to its URL."""
    ftl = ROOT / "keycloak/theme/baby-log/login/template.ftl"

    def versioned(m):
        digest = hashlib.sha256((kc / m.group(1)).read_bytes()).hexdigest()[:10]
        return f"img/{m.group(1)}?v={digest}"

    text = re.sub(r"img/(mark\.png|favicon\.svg|favicon\.ico)(\?v=[0-9a-f]+)?", versioned, ftl.read_text())
    ftl.write_text(text)


if __name__ == "__main__":
    main()
