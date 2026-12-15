"""Make the 'original drawings' gallery for the About page.

Crops each photo of a hand-drawn card to the paper (plus a little table), drops all
photo metadata, and writes assets/drawings/CODE.webp and js/drawings.js.

    python3 tools/build_drawings.py /path/to/stat-attack-cards
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

# photo -> card code (IMG_2086 and IMG_2087 are photos of the first print, not drawings)
PHOTOS = {
    2045: "B1", 2046: "B5", 2047: "E1", 2048: "F1", 2049: "F2", 2050: "C3", 2051: "C2",
    2052: "C1", 2053: "A1", 2054: "G2", 2055: "D1", 2056: "B2", 2057: "A6", 2058: "D4",
    2059: "A5", 2060: "G3", 2061: "B6", 2062: "C5", 2063: "E2", 2064: "H1", 2065: "D2",
    2066: "A4", 2067: "E3", 2068: "E4", 2069: "B3", 2070: "G6", 2071: "G1", 2072: "D3",
    2073: "H3", 2074: "A3", 2075: "C4", 2076: "B4", 2077: "H2", 2078: "H6", 2079: "F4",
    2080: "H4", 2081: "F3", 2082: "G5", 2083: "H5", 2084: "A2", 2085: "G4", 2118: "C9",
    2119: "C8",
}
MAX_SIDE = 900


def largest_blob(a):
    """Bounding box (x0, y0, x1, y1) of the biggest 4-connected True area of a 2-D array."""
    from collections import deque
    seen = np.zeros_like(a, dtype=bool)
    h, w = a.shape
    best, best_box = 0, None
    for y0, x0 in zip(*np.nonzero(a)):
        if seen[y0, x0]:
            continue
        q = deque([(y0, x0)])
        seen[y0, x0] = True
        n, box = 0, [x0, y0, x0, y0]
        while q:
            y, x = q.popleft()
            n += 1
            box = [min(box[0], x), min(box[1], y), max(box[2], x), max(box[3], y)]
            for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= yy < h and 0 <= xx < w and a[yy, xx] and not seen[yy, xx]:
                    seen[yy, xx] = True
                    q.append((yy, xx))
        if n > best:
            best, best_box = n, box
    return best_box


def paper_box(im):
    """Box around the white paper (bright, low-colour pixels), with a little table around it."""
    small = im.copy()
    small.thumbnail((360, 360))
    hsv = np.asarray(small.convert("HSV")).astype(int)
    v, s = hsv[..., 2], hsv[..., 1]
    border = np.concatenate([hsv[:8].reshape(-1, 3), hsv[-8:].reshape(-1, 3),
                             hsv[:, :8].reshape(-1, 3), hsv[:, -8:].reshape(-1, 3)])
    if np.median(border[:, 1]) > 60:   # coloured table: paper is the only pale thing
        mask = (s < 60) & (v > 90)
    else:                              # grey carpet: paper is the bright thing
        mask = (s < 60) & (v > (np.percentile(v, 99) + np.median(border[:, 2])) / 2)
    m = Image.fromarray((mask * 255).astype("uint8"))
    m = m.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))  # fill pen lines
    m = m.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))  # drop specks
    x0, y0, x1, y1 = largest_blob(np.asarray(m) > 0)
    k = im.width / small.width
    x0, y0, x1, y1 = x0 * k, y0 * k, (x1 + 1) * k, (y1 + 1) * k
    pad = 0.06 * max(x1 - x0, y1 - y0)
    return (max(0, int(x0 - pad)), max(0, int(y0 - pad)),
            min(im.width, int(x1 + pad)), min(im.height, int(y1 + pad)))


def main(cards_repo):
    src = Path(cards_repo) / "source-photos"
    root = Path(__file__).resolve().parent.parent
    out = root / "assets" / "drawings"
    out.mkdir(parents=True, exist_ok=True)
    sizes = {}
    for num, code in PHOTOS.items():
        im = ImageOps.exif_transpose(Image.open(src / f"IMG_{num}.jpg")).convert("RGB")
        im = im.crop(paper_box(im))
        im.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
        im.save(out / f"{code}.webp", "WEBP", quality=74, method=6)  # no EXIF is written
        sizes[code] = im.size
    order = sorted(sizes, key=lambda c: (c[0], int(c[1:])))
    lines = ",\n".join(f"  ['{c}', {sizes[c][0]}, {sizes[c][1]}]" for c in order)
    (root / "js" / "drawings.js").write_text(
        "// Made by tools/build_drawings.py: [card code, width, height] of each original drawing.\n"
        f"export const DRAWINGS = [\n{lines},\n];\n")
    total = sum(f.stat().st_size for f in out.glob("*.webp"))
    print(f"{len(sizes)} drawings, {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "../stat-attack-cards")
