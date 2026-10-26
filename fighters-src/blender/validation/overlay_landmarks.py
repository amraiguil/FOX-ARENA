"""Draw a character's rig landmarks over its front/side preview renders (PIL only).

Usage: python3 overlay_landmarks.py <landmarks.json> <preview_prefix> <out.png>
Preview renders come from blender/scripts/preview_render.py (ortho 1.15, 360x480, centre z=0.5).
A 0.1-unit grid is drawn so landmark coordinates can be read off the image.
"""
import json
import sys

from PIL import Image, ImageDraw

PX = 480 / 1.15
CX, CY = 180, 240
LINKS = [("hips", "spine"), ("spine", "chest"), ("chest", "neck"), ("neck", "head"), ("head", "head_top"),
         ("clavicle_L", "shoulder_L"), ("shoulder_L", "elbow_L"), ("elbow_L", "wrist_L"), ("wrist_L", "hand_end_L"),
         ("hip_L", "knee_L"), ("knee_L", "ankle_L"), ("ankle_L", "toe_L"), ("hips", "hip_L")]


def pts(lm):
    out = {}
    for k, v in lm.items():
        if isinstance(v, list) and len(v) == 3 and all(isinstance(c, (int, float)) for c in v):
            out[k] = v
    for k, v in list(out.items()):
        if k.endswith("_L") and k[:-2] + "_R" not in out:
            out[k[:-2] + "_R"] = [-v[0], v[1], v[2]]
    for eb in lm.get("extra_bones", []):
        for key in ("head", "tail"):
            out[f"{eb['name']}.{key}"] = eb[key]
            if eb.get("mirror"):
                v = eb[key]
                out[f"{eb['name'][:-2]}_R.{key}"] = [-v[0], v[1], v[2]]
    return out


def main(lm_path, prefix, out):
    lm = json.load(open(lm_path))
    p = pts(lm)
    front = Image.open(prefix + "_front_negY.png").convert("RGB")
    side = Image.open(prefix + "_side_posX.png").convert("RGB")
    links = LINKS + [(a.replace("_L", "_R"), b.replace("_L", "_R")) for a, b in LINKS if "_L" in a + b]
    for eb in lm.get("extra_bones", []):
        links.append((f"{eb['name']}.head", f"{eb['name']}.tail"))
        if eb.get("mirror"):
            links.append((f"{eb['name'][:-2]}_R.head", f"{eb['name'][:-2]}_R.tail"))
    for im, proj, hk in ((front, lambda v: (CX + v[0] * PX, CY - (v[2] - 0.5) * PX), 0),
                         (side, lambda v: (CX + v[1] * PX, CY - (v[2] - 0.5) * PX), 1)):
        d = ImageDraw.Draw(im)
        for i in range(-6, 7):
            gx = CX + i * 0.1 * PX
            d.line([(gx, 0), (gx, 480)], fill=(90, 90, 120) if i else (140, 140, 200), width=1)
            d.text((gx + 2, 2), f"{i / 10:+.1f}", fill=(200, 200, 255))
        for j in range(0, 12):
            gy = CY - (j * 0.1 - 0.5) * PX
            d.line([(0, gy), (360, gy)], fill=(90, 90, 120), width=1)
            d.text((2, gy - 10), f"{j / 10:.1f}", fill=(200, 200, 255))
        for a, b in links:
            if a in p and b in p:
                d.line([proj(p[a]), proj(p[b])], fill=(0, 255, 255), width=2)
        for k, v in p.items():
            x, y = proj(v)
            col = (255, 60, 60) if "_R" in k else (255, 255, 0)
            d.ellipse([x - 3, y - 3, x + 3, y + 3], fill=col)
    sheet = Image.new("RGB", (720, 480))
    sheet.paste(front, (0, 0))
    sheet.paste(side, (360, 0))
    sheet.save(out)


if __name__ == "__main__":
    main(*sys.argv[1:4])
