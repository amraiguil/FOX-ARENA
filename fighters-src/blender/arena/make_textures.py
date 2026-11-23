"""Procedural textures for the FOX Fighters 3D arena (no external downloads).

Usage: python3 blender/arena/make_textures.py
Writes PNGs into blender/arena/tex/. Brand images are read from public/assets/ui (never modified).
"""
import os
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'tex')
UI = os.path.join(ROOT, '..', '..', 'public', 'assets', 'ui')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)

# The FOX head symbol, frontal, x right / y up, width 2 (traced from the arena banners).
FOX_HEAD_R = [(0.0, 0.30), (0.27, 0.43), (0.62, 0.98), (0.70, 0.36), (1.0, 0.06), (0.56, -0.20), (0.13, -0.62), (0.0, -0.74)]
FOX_EYE_R = [(0.17, -0.02), (0.56, 0.13), (0.50, -0.06), (0.27, -0.13)]
FOX_NOSE = [(-0.09, -0.40), (0.09, -0.40), (0.0, -0.52)]


def head_poly():
    right = FOX_HEAD_R
    left = [(-x, y) for x, y in reversed(right[1:-1])]
    return right + left


def periodic_noise(size, cells, octaves=5, persistence=0.55):
    """Tileable value noise in [0,1]."""
    out = np.zeros((size, size))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        c = cells * (2 ** o)
        g = rng.random((c, c))
        img = Image.fromarray((g * 255).astype(np.uint8)).resize((size, size), Image.BICUBIC)
        # tile-safe: resize a 3x3 tiling and crop the middle
        big = np.tile(g, (3, 3))
        img = Image.fromarray((big * 255).astype(np.uint8)).resize((size * 3, size * 3), Image.BICUBIC)
        arr = np.asarray(img, dtype=np.float64)[size:2 * size, size:2 * size] / 255.0
        out += arr * amp
        tot += amp
        amp *= persistence
    out /= tot
    return (out - out.min()) / (out.max() - out.min() + 1e-9)


def to_img(arr):
    return Image.fromarray(np.clip(arr * 255, 0, 255).astype(np.uint8))


def colorize(n, lo, hi):
    lo = np.array(lo, dtype=np.float64) / 255
    hi = np.array(hi, dtype=np.float64) / 255
    return lo[None, None, :] * (1 - n[..., None]) + hi[None, None, :] * n[..., None]


def save(img, name):
    img.save(os.path.join(OUT, name))
    print('wrote', name, img.size)


def stone(name, lo, hi, cells=6, size=1024, cracks=40):
    n = periodic_noise(size, cells)
    fine = periodic_noise(size, cells * 8, 3)
    v = 0.65 * n + 0.35 * fine
    rgb = colorize(v, lo, hi)
    img = to_img(rgb)
    d = ImageDraw.Draw(img)
    for _ in range(cracks):
        x, y = rng.random(2) * size
        pts = [(x, y)]
        for _ in range(6):
            x += rng.normal(0, 18)
            y += rng.normal(0, 18)
            pts.append((x, y))
        c = tuple(int(a * 0.55) for a in lo)
        d.line(pts, fill=c, width=1)
    save(img, name)


def bricks(name, size=1024, rows=16, cols=8, lo=(92, 92, 98), hi=(150, 148, 150), mortar=(58, 58, 64)):
    n = periodic_noise(size, 8)
    img = Image.new('RGB', (size, size), mortar)
    d = ImageDraw.Draw(img)
    bh = size / rows
    for r in range(rows):
        bw = size / cols
        off = (bw / 2) if r % 2 else 0
        for c in range(-1, cols + 1):
            x0 = c * bw + off + 2
            y0 = r * bh + 2
            s = 0.75 + rng.random() * 0.35
            col = tuple(int((lo[i] + (hi[i] - lo[i]) * rng.random()) * s) for i in range(3))
            d.rectangle([x0, y0, x0 + bw - 4, y0 + bh - 4], fill=col)
    arr = np.asarray(img, dtype=np.float64) / 255 * (0.8 + 0.4 * n[..., None])
    save(to_img(arr), name)


def moss_rock(name, size=1024):
    n = periodic_noise(size, 5)
    m = periodic_noise(size, 10, 4)
    rock = colorize(n, (70, 70, 76), (150, 146, 140))
    moss = colorize(m, (52, 92, 38), (110, 150, 60))
    k = np.clip((m - 0.55) * 4, 0, 1)[..., None]
    save(to_img(rock * (1 - k) + moss * k), name)


def grass(name, size=512):
    n = periodic_noise(size, 6)
    f = periodic_noise(size, 48, 2)
    v = 0.6 * n + 0.4 * f
    save(to_img(colorize(v, (60, 112, 36), (128, 176, 64))), name)


def roof(name, size=512):
    """Green tiled pagoda roof with moss."""
    img = Image.new('RGB', (size, size), (40, 70, 30))
    d = ImageDraw.Draw(img)
    rows = 12
    for r in range(rows):
        y = r * size / rows
        for c in range(16):
            x = c * size / 16 + (size / 32 if r % 2 else 0)
            g = 90 + int(rng.random() * 60)
            d.rounded_rectangle([x + 1, y + 1, x + size / 16 - 2, y + size / rows - 2], 6, fill=(int(g * 0.75), g + 40, int(g * 0.25)))
    save(img, name)


def wood(name, size=512):
    n = periodic_noise(size, 4)
    stripes = (np.sin(np.linspace(0, 60, size))[None, :] * 0.5 + 0.5) * 0.25
    v = np.clip(0.55 * n + stripes, 0, 1)
    save(to_img(colorize(v, (70, 40, 24), (140, 92, 54))), name)


def bark(name, size=512):
    n = periodic_noise(size, 4)
    stripes = (np.sin(np.linspace(0, 90, size))[None, :] * 0.5 + 0.5)
    v = np.clip(0.5 * n + 0.5 * stripes * n, 0, 1)
    save(to_img(colorize(v, (48, 30, 24), (110, 78, 60))), name)


def blossom(name, size=512):
    n = periodic_noise(size, 12, 3)
    base = colorize(n, (226, 120, 170), (255, 205, 228))
    img = to_img(base)
    d = ImageDraw.Draw(img)
    for _ in range(900):
        x, y = rng.random(2) * size
        r = 2 + rng.random() * 4
        c = (255, int(170 + rng.random() * 70), int(200 + rng.random() * 50))
        d.ellipse([x - r, y - r, x + r, y + r], fill=c)
    save(img, name)


def emblem_layer(size, fill, outline, eye, stroke):
    """The FOX head drawn frontally on a transparent square canvas."""
    ss = 4
    S = size * ss
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    tx = lambda p: (S / 2 + p[0] * S * 0.42, S * 0.53 - p[1] * S * 0.42)
    hp = [tx(p) for p in head_poly()]
    if outline:
        d.polygon(hp, fill=outline)
        # shrink for the fill: draw a smaller copy
        from shapely.geometry import Polygon
        ins = Polygon(head_poly()).buffer(-stroke, join_style=2)
        d.polygon([tx(p) for p in ins.exterior.coords], fill=fill)
    else:
        d.polygon(hp, fill=fill)
    for sgn in (1, -1):
        d.polygon([tx((x * sgn, y)) for x, y in FOX_EYE_R], fill=eye)
    d.polygon([tx(p) for p in FOX_NOSE], fill=eye)
    return im.resize((size, size), Image.LANCZOS)


def banner(name, w=512, h=1024):
    """Dark banner, neon border, filled neon FOX head, V-cut tail (alpha)."""
    ss = 2
    W, H = w * ss, h * ss
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    shape = [(0, 0), (W, 0), (W, H * 0.80), (W / 2, H), (0, H * 0.80)]
    d.polygon(shape, fill=(198, 255, 40, 255))
    b = W * 0.06
    inner = [(b, b * 0.6), (W - b, b * 0.6), (W - b, H * 0.80 - b * 0.4), (W / 2, H - b * 2.2), (b, H * 0.80 - b * 0.4)]
    d.polygon(inner, fill=(14, 22, 12, 255))
    em = emblem_layer(int(W * 0.78), (190, 255, 45, 255), None, (14, 22, 12, 255), 0)
    im.alpha_composite(em, (int(W * 0.11), int(H * 0.22)))
    # cloth folds
    arr = np.asarray(im).astype(np.float64)
    folds = 0.85 + 0.15 * np.sin(np.linspace(0, 9 * math.pi, W))[None, :]
    arr[..., :3] *= folds[..., None]
    im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)
    save(im, name)


def emblem_glow(name, size=1024):
    """Floor emblem: neon outline + eyes (emissive map), transparent elsewhere."""
    em = emblem_layer(size, (0, 0, 0, 0), (200, 255, 40, 255), (200, 255, 40, 255), 0.12)
    save(em, name)


def screen(name, w=1024, h=512):
    """Stadium screen: purple-black glow with the FOX FIGHTERS logo."""
    y, x = np.mgrid[0:h, 0:w]
    r = np.sqrt(((x - w * 0.5) / w) ** 2 + ((y - h * 0.5) / h) ** 2)
    base = np.stack([0.10 + 0.25 * np.exp(-r * 4), 0.03 + 0.05 * np.exp(-r * 6), 0.16 + 0.35 * np.exp(-r * 4)], -1)
    stars = (rng.random((h, w)) > 0.9985).astype(np.float64)
    base += stars[..., None] * 0.7
    im = to_img(base).convert('RGBA')
    logo = Image.open(os.path.join(UI, 'fox-fighters-logo-v3.webp')).convert('RGBA')
    lw = int(w * 0.62)
    lh = int(logo.height * lw / logo.width)
    logo = logo.resize((lw, lh), Image.LANCZOS)
    im.alpha_composite(logo, ((w - lw) // 2, (h - lh) // 2))
    d = ImageDraw.Draw(im)
    d.rectangle([2, 2, w - 3, h - 3], outline=(120, 70, 200, 255), width=4)
    save(im.convert('RGB'), name)


def fox_sign(name, w=512, h=160):
    """'FOX' word from the brand logo, on a dark plate (for the stand roofs and the gate)."""
    logo = Image.open(os.path.join(UI, 'fox-fighters-logo-v3.webp')).convert('RGBA')
    word = logo.crop((172, 22, 770, 262))  # the green FOX lettering
    im = Image.new('RGBA', (w, h), (16, 26, 14, 255))
    ww = int(w * 0.8)
    wh = int(word.height * ww / word.width)
    if wh > h * 0.9:
        wh = int(h * 0.9)
        ww = int(word.width * wh / word.height)
    word = word.resize((ww, wh), Image.LANCZOS)
    im.alpha_composite(word, ((w - ww) // 2, (h - wh) // 2))
    d = ImageDraw.Draw(im)
    d.rectangle([1, 1, w - 2, h - 2], outline=(190, 255, 40, 255), width=5)
    save(im.convert('RGB'), name)


def water(name, size=256):
    n = periodic_noise(size, 4, 3)
    streaks = periodic_noise(size, 16, 2)
    v = np.clip(0.4 * n + 0.6 * np.repeat(streaks[:1], size, 0), 0, 1)
    save(to_img(colorize(v, (120, 180, 230), (240, 250, 255))), name)


def metal(name, size=512):
    n = periodic_noise(size, 8, 4)
    save(to_img(colorize(n, (22, 24, 26), (54, 58, 60))), name)


if __name__ == '__main__':
    stone('stone_paver.png', (96, 84, 72), (172, 158, 136), cells=5)
    stone('stone_dark.png', (34, 34, 38), (76, 76, 80), cells=6, cracks=60)
    bricks('stone_wall.png')
    moss_rock('rock_moss.png')
    grass('grass.png')
    roof('roof.png')
    wood('wood.png')
    bark('bark.png')
    blossom('blossom.png')
    banner('banner.png')
    emblem_glow('emblem.png')
    screen('screen.png')
    fox_sign('sign_fox.png')
    water('water.png')
    metal('metal.png')
