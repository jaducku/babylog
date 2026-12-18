"""Brand assets from brand/source.png (the 베이비로그 app icon on a white page).

    python3 brand/make-assets.py      (needs Pillow and numpy)

Writes:
  server/public/brand/   logo.png (icon with wordmark), mark.png (baby + book, transparent),
                         icon-512.png, icon-192.png, apple-touch-icon.png, favicon.ico
  keycloak/theme/baby-log/login/resources/img/   mark.png, favicon.ico, icon-192.png
  server/ui/src/mark.png (small mark, inlined into the MCP App bundle)
"""
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = Image.open(ROOT / "brand/source.png").convert("RGB")
TILE_BOX = (477, 157, 931, 611)  # the rounded-square icon
MARK_BOX = (530, 182, 840, 447)  # baby circle + book, above the wordmark
TILE_BG = (232, 242, 252)


def rounded_mask(size, radius, ss=4):
    w, h = size
    m = Image.new("L", (w * ss, h * ss), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, w * ss - 1, h * ss - 1), radius * ss, fill=255)
    return m.resize((w, h), Image.LANCZOS)


def cut_mark():
    """The mark without the tile: drop the light background reachable from the edges and small specks."""
    crop = SRC.crop(MARK_BOX)
    a = np.asarray(crop).astype(int)
    h, w, _ = a.shape
    light = (a.min(2) > 205) & ((a[:, :, 2] - a[:, :, 0]) < 40)

    def components(mask, seeds=None):
        lab = np.zeros((h, w), int)
        out, n = [], 0
        for y, x in seeds if seeds is not None else zip(*np.where(mask)):
            if not mask[y, x] or lab[y, x]:
                continue
            n += 1
            lab[y, x] = n
            comp, q = [(y, x)], deque([(y, x)])
            while q:
                cy, cx = q.popleft()
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = n
                        q.append((ny, nx))
                        comp.append((ny, nx))
            out.append(comp)
        return out

    edge = [(0, x) for x in range(w)] + [(h - 1, x) for x in range(w)] + [(y, 0) for y in range(h)] + [(y, w - 1) for y in range(h)]
    bg = np.zeros((h, w), bool)
    for comp in components(light, edge):
        ys, xs = zip(*comp)
        bg[list(ys), list(xs)] = True
    keep = np.zeros((h, w), bool)
    for comp in components(~bg):
        if len(comp) > 300:
            ys, xs = zip(*comp)
            keep[list(ys), list(xs)] = True
    alpha = Image.fromarray(np.where(keep, 255, 0).astype("uint8")).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    mark = crop.convert("RGBA")
    mark.putalpha(alpha)
    return mark.crop(mark.getbbox())


def mark_tile(mark, size, opaque=False):
    """The mark on a light rounded tile (favicons and app icons, where the wordmark is too small to read)."""
    s = max(mark.size) + 48
    tile = Image.new("RGBA", (s, s), (*TILE_BG, 255))
    if not opaque:
        tile.putalpha(rounded_mask((s, s), int(s * 0.22)))
    tile.alpha_composite(mark, ((s - mark.width) // 2, (s - mark.height) // 2))
    return tile.resize((size, size), Image.LANCZOS)


def main():
    pub = ROOT / "server/public/brand"
    kc = ROOT / "keycloak/theme/baby-log/login/resources/img"
    pub.mkdir(parents=True, exist_ok=True)
    kc.mkdir(parents=True, exist_ok=True)

    logo = SRC.crop(TILE_BOX).convert("RGBA")
    logo.putalpha(rounded_mask(logo.size, 92))
    logo.resize((360, 360), Image.LANCZOS).save(pub / "logo.png", optimize=True)  # shown up to 180px

    mark = cut_mark()
    header = mark.resize((round(mark.width * 128 / mark.height), 128), Image.LANCZOS)  # shown up to 64px tall
    header.save(pub / "mark.png", optimize=True)
    header.save(kc / "mark.png", optimize=True)
    small = mark.resize((round(mark.width * 96 / mark.height), 96), Image.LANCZOS)
    small.save(ROOT / "server/ui/src/mark.png", optimize=True)

    mark_tile(mark, 512).save(pub / "icon-512.png", optimize=True)
    mark_tile(mark, 192).save(pub / "icon-192.png", optimize=True)
    mark_tile(mark, 192).save(kc / "icon-192.png", optimize=True)
    mark_tile(mark, 180, opaque=True).convert("RGB").save(pub / "apple-touch-icon.png", optimize=True)
    ico = mark_tile(mark, 256)
    ico.save(pub / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    ico.save(kc / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])


if __name__ == "__main__":
    main()
