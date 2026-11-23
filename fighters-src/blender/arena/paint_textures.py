"""Hand-painted style textures for the FOX arena (v2): flat anime colour regions with lit top
edges, shaded bottom edges, moss and wear, instead of plain noise.

Usage: python3 blender/arena/paint_textures.py  (writes into blender/arena/tex/)
"""
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'tex')
os.makedirs(OUT, exist_ok=True)
R = np.random.default_rng(42)


def save(im, name):
    im.save(os.path.join(OUT, name))
    print('painted', name, im.size)


def blotch(size, cells, octaves=3):
    out = np.zeros((size, size))
    amp = 1.0
    for o in range(octaves):
        c = cells * 2 ** o
        g = R.random((c, c))
        big = np.tile(g, (3, 3))
        im = Image.fromarray((big * 255).astype(np.uint8)).resize((size * 3, size * 3), Image.BICUBIC)
        out += np.asarray(im, dtype=float)[size:2 * size, size:2 * size] / 255 * amp
        amp *= 0.5
    out -= out.min()
    return out / out.max()


def mix(a, b, t):
    return a * (1 - t) + b * t


def C(hexs):
    h = hexs.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=float)


def posterize(arr, levels=5):
    return np.round(arr * (levels - 1)) / (levels - 1)


def ashlar(name, size=1024, rows=8, cols=4, base='#a39a8c', dark='#6f685f', light='#cfc6b4', mortar='#4b463f', moss=True):
    """Big cut-stone blocks: each block a flat painted colour with a lit top-left bevel and a shaded bottom-right bevel."""
    img = Image.new('RGB', (size, size), mortar)
    d = ImageDraw.Draw(img)
    bh = size / rows
    b, dk, li = C(base), C(dark), C(light)
    for r in range(rows):
        cols_r = cols + (1 if r % 3 == 1 else 0)
        bw = size / cols_r
        off = (bw * 0.5) if r % 2 else 0
        for c in range(-1, cols_r + 1):
            x0 = c * bw + off + 3
            y0 = r * bh + 3
            x1, y1 = x0 + bw - 6, y0 + bh - 6
            t = R.random()
            col = mix(mix(b, dk, 0.35 * t), li, 0.25 * R.random())
            d.rectangle([x0, y0, x1, y1], fill=tuple(col.astype(int)))
            e = max(4, int(bh * 0.09))
            d.polygon([(x0, y0), (x1, y0), (x1 - e, y0 + e), (x0 + e, y0 + e)], fill=tuple(mix(col, li, 0.55).astype(int)))
            d.polygon([(x0, y0), (x0 + e, y0 + e), (x0 + e, y1 - e), (x0, y1)], fill=tuple(mix(col, li, 0.3).astype(int)))
            d.polygon([(x0, y1), (x1, y1), (x1 - e, y1 - e), (x0 + e, y1 - e)], fill=tuple(mix(col, dk, 0.6).astype(int)))
            d.polygon([(x1, y0), (x1, y1), (x1 - e, y1 - e), (x1 - e, y0 + e)], fill=tuple(mix(col, dk, 0.4).astype(int)))
            # a few chips and cracks
            for _ in range(int(R.random() * 3)):
                cx, cy = x0 + R.random() * (x1 - x0), y0 + R.random() * (y1 - y0)
                pts = [(cx, cy)]
                for _ in range(4):
                    cx += R.normal(0, bh * 0.12)
                    cy += R.normal(0, bh * 0.12)
                    pts.append((cx, cy))
                d.line(pts, fill=tuple(mix(col, dk, 0.8).astype(int)), width=2)
    arr = np.asarray(img, dtype=float)
    n = blotch(size, 4)[..., None]
    arr *= 0.86 + 0.24 * n
    if moss:
        m = blotch(size, 6)
        y = np.linspace(0, 1, size)[:, None]
        k = np.clip((m - 0.62) * 4 + (y - 0.75) * 2.5, 0, 1)[..., None]
        arr = mix(arr, C('#5e8a3a') * (0.8 + 0.3 * n), k * 0.85)
    save(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)), name)


def paver(name, size=1024):
    """Flagstone surface: warm grey-tan with painted tonal patches, speckles and fine cracks."""
    n = blotch(size, 3)
    f = blotch(size, 24, 2)
    tone = posterize(np.clip(0.65 * n + 0.35 * f, 0, 1), 6)
    arr = mix(C('#6e665c'), C('#a89a86'), tone[..., None])
    img = Image.fromarray(arr.astype(np.uint8))
    d = ImageDraw.Draw(img)
    for _ in range(2600):
        x, y = R.random(2) * size
        r = 1 + R.random() * 2
        v = 0.75 + R.random() * 0.4
        d.ellipse([x - r, y - r, x + r, y + r], fill=tuple((arr[int(y) % size, int(x) % size] * v).astype(int)))
    for _ in range(45):
        x, y = R.random(2) * size
        pts = [(x, y)]
        for _ in range(7):
            x += R.normal(0, 22)
            y += R.normal(0, 22)
            pts.append((x, y))
        d.line(pts, fill=(84, 76, 68), width=2)
    save(img.filter(ImageFilter.SMOOTH), name)


def slate(name, size=1024, rows=16, cols=10):
    """Scalloped roof slates, dark blue-grey, lit lower lips."""
    img = Image.new('RGB', (size, size), (34, 38, 52))
    d = ImageDraw.Draw(img)
    h = size / rows
    w = size / cols
    for r in range(rows + 1):
        off = (w / 2) if r % 2 else 0
        for c in range(-1, cols + 1):
            x0 = c * w + off
            y0 = r * h - h * 0.4
            t = R.random()
            base = mix(C('#3f4a66'), C('#5c6a8c'), t)
            d.rounded_rectangle([x0 + 2, y0, x0 + w - 2, y0 + h * 1.4], radius=int(w * 0.45), fill=tuple(base.astype(int)))
            d.arc([x0 + 2, y0 + h * 0.3, x0 + w - 2, y0 + h * 1.4], 20, 160, fill=tuple(mix(base, C('#9fb0d0'), 0.6).astype(int)), width=3)
    save(img, name)


def green_tiles(name, size=512):
    """Pagoda roof: rows of round green tiles with highlights."""
    img = Image.new('RGB', (size, size), (30, 60, 26))
    d = ImageDraw.Draw(img)
    cols = 10
    w = size / cols
    for c in range(cols):
        x = c * w
        col = mix(C('#4f8f2e'), C('#7cc043'), R.random())
        d.rectangle([x + 3, 0, x + w - 3, size], fill=tuple(col.astype(int)))
        d.rectangle([x + w * 0.25, 0, x + w * 0.4, size], fill=tuple(mix(col, C('#e3ff9a'), 0.45).astype(int)))
        for r in range(12):
            y = r * size / 12
            d.line([(x + 3, y), (x + w - 3, y)], fill=(26, 52, 22), width=3)
    save(img, name)


def wood(name, size=512, base='#7a3b22', light='#b8643a'):
    img = Image.new('RGB', (size, size))
    arr = np.zeros((size, size, 3))
    n = blotch(size, 4)
    planks = 6
    for p in range(planks):
        y0, y1 = int(p * size / planks), int((p + 1) * size / planks)
        t = R.random()
        col = mix(C(base), C(light), 0.3 + 0.4 * t)
        grain = (np.sin(np.linspace(0, 40 + R.random() * 20, size) + R.random() * 6)[None, :] * 0.5 + 0.5) * 0.18
        arr[y0:y1] = col * (0.86 + grain[..., None] + 0.12 * n[y0:y1, :, None])
        arr[y0:y0 + 3] = col * 1.25
        arr[y1 - 3:y1] = col * 0.55
    save(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)), name)


def lacquer(name, size=256):
    n = blotch(size, 3)
    arr = mix(C('#9e1f1a'), C('#d1392b'), posterize(n, 4)[..., None])
    arr[:, :size // 10] *= 1.25
    save(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)), name)


def cliff(name, size=1024):
    """Layered rock strata: horizontal bands, vertical cracks, painted light and shade."""
    n = blotch(size, 4)
    y = np.linspace(0, 1, size)[:, None]
    bands = (np.sin((y * 9 + n * 0.6) * math.pi * 2) * 0.5 + 0.5)
    tone = posterize(np.clip(0.55 * bands + 0.45 * n, 0, 1), 5)
    arr = mix(C('#5d5a63'), C('#b0a99f'), tone[..., None])
    img = Image.fromarray(arr.astype(np.uint8))
    d = ImageDraw.Draw(img)
    for _ in range(80):
        x = R.random() * size
        yy = R.random() * size
        pts = [(x, yy)]
        for _ in range(6):
            x += R.normal(0, 6)
            yy += 14 + R.random() * 20
            pts.append((x, yy))
        d.line(pts, fill=(52, 50, 58), width=3)
        d.line([(p[0] + 3, p[1]) for p in pts], fill=(190, 184, 172), width=1)
    save(img, name)


def grass(name, size=512):
    n = blotch(size, 4)
    f = blotch(size, 32, 2)
    tone = posterize(np.clip(0.6 * n + 0.4 * f, 0, 1), 5)
    arr = mix(C('#4f8f2c'), C('#9fcf4f'), tone[..., None])
    img = Image.fromarray(arr.astype(np.uint8))
    d = ImageDraw.Draw(img)
    for _ in range(1800):
        x, y = R.random(2) * size
        c = tuple(mix(C('#3d7a24'), C('#c4ea6c'), R.random()).astype(int))
        d.line([(x, y), (x + R.normal(0, 2), y - 4 - R.random() * 6)], fill=c, width=1)
    save(img, name)


def blossom_card(name, size=512):
    """Alpha card of cherry blossom clusters (leaf cards for the tree canopies)."""
    S = size * 2
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for _ in range(170):
        a = R.random() * math.tau
        rr = math.sqrt(R.random()) * S * 0.42
        cx, cy = S / 2 + math.cos(a) * rr, S / 2 + math.sin(a) * rr * 0.85
        rad = S * (0.025 + R.random() * 0.03)
        shade = R.random()
        base = mix(C('#f28ab8'), C('#ffe1ef'), shade)
        for k in range(5):
            ang = k * math.tau / 5 + R.random()
            px, py = cx + math.cos(ang) * rad * 0.6, cy + math.sin(ang) * rad * 0.6
            d.ellipse([px - rad * 0.55, py - rad * 0.55, px + rad * 0.55, py + rad * 0.55], fill=tuple(base.astype(int)) + (255,))
        d.ellipse([cx - rad * 0.2, cy - rad * 0.2, cx + rad * 0.2, cy + rad * 0.2], fill=(255, 220, 110, 255))
    save(img.resize((size, size), Image.LANCZOS), name)


def leaves_card(name, size=256):
    S = size * 2
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for _ in range(120):
        a = R.random() * math.tau
        rr = math.sqrt(R.random()) * S * 0.42
        cx, cy = S / 2 + math.cos(a) * rr, S / 2 + math.sin(a) * rr
        col = mix(C('#3c7a2a'), C('#8fd24a'), R.random())
        ang = R.random() * math.tau
        L = S * 0.06
        d.polygon([(cx, cy), (cx + math.cos(ang) * L, cy + math.sin(ang) * L), (cx + math.cos(ang + 0.6) * L * 0.5, cy + math.sin(ang + 0.6) * L * 0.5)], fill=tuple(col.astype(int)) + (255,))
    save(img.resize((size, size), Image.LANCZOS), name)


def bark(name, size=512):
    n = blotch(size, 3)
    x = np.linspace(0, 1, size)[None, :]
    stripes = np.sin((x * 14 + n * 0.8) * math.pi * 2) * 0.5 + 0.5
    tone = posterize(np.clip(0.6 * stripes + 0.4 * n, 0, 1), 4)
    arr = mix(C('#3b2621'), C('#7c5446'), tone[..., None])
    save(Image.fromarray(arr.astype(np.uint8)), name)


def window_glow(name, size=128):
    """Lit castle window (arched)."""
    img = Image.new('RGB', (size, size * 2), (18, 16, 24))
    d = ImageDraw.Draw(img)
    d.rectangle([size * 0.2, size * 0.6, size * 0.8, size * 1.9], fill=(255, 196, 96))
    d.ellipse([size * 0.2, size * 0.3, size * 0.8, size * 0.9], fill=(255, 196, 96))
    d.line([(size * 0.5, size * 0.3), (size * 0.5, size * 1.9)], fill=(60, 40, 30), width=4)
    save(img, name)


if __name__ == '__main__':
    ashlar('wall_ashlar.png')
    ashlar('wall_light.png', base='#c7c0b2', dark='#8d877c', light='#ece6d6', mortar='#6c675e', moss=False)
    paver('stone_paver.png')
    slate('roof_slate.png')
    green_tiles('roof_green.png')
    wood('wood_planks.png')
    lacquer('lacquer_red.png')
    cliff('cliff_rock.png')
    grass('grass_paint.png')
    blossom_card('blossom_card.png')
    leaves_card('leaves_card.png')
    bark('bark_paint.png')
    window_glow('window_glow.png')
