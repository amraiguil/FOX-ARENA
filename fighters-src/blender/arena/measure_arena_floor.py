"""Measure the walkable floor of the supplied FOX arena (full model, nothing changed or exported).

Writes public/assets/arenas/fox_arena/fox_arena_floor.json: how the game places the model
(scale and offset only), the floor outline the fighters stay inside, round obstacles standing on
the floor, a ground-height grid and the start positions. All in three.js metres (x, z).
  python3 blender/arena/measure_arena_floor.py <fbx>
"""
import json
import math
import os
import sys
import tempfile
from collections import deque

import bpy  # noqa: E402
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

ROOT = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.normpath(os.path.join(ROOT, '..', '..'))
OUT = os.path.join(GAME, 'public', 'assets', 'arenas', 'fox_arena', 'fox_arena_floor.json')
SCALE = 37.5
CENTER = (-0.00044, -0.035)
FLOOR_MODEL_Z = 0.035

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=sys.argv[1])
src = next(o for o in bpy.data.objects if o.type == 'MESH')
# measure in game metres on a scratch copy of the vertices (the exported model is untouched)
src.data.transform(src.matrix_world)
src.matrix_world.identity()
for v in src.data.vertices:
    v.co.x = (v.co.x - CENTER[0]) * SCALE
    v.co.y = (v.co.y - CENTER[1]) * SCALE
    v.co.z = (v.co.z - FLOOR_MODEL_Z) * SCALE
src.data.update()
# ---------------------------------------------------------------- walkable floor -> boundary polygon
dg = bpy.context.evaluated_depsgraph_get()
bvh = BVHTree.FromObject(src, dg)
STEP = 0.2
R = 17.0
n = int(2 * R / STEP) + 1
xs = np.linspace(-R, R, n)
H = np.full((n, n), np.nan)
for j, y in enumerate(xs):
    for i, x in enumerate(xs):
        hit = bvh.ray_cast(Vector((x, y, 30.0)), Vector((0, 0, -1)))
        if hit[0] is not None:
            H[j, i] = hit[0].z
floor_vals = H[np.abs(np.nan_to_num(H, nan=99)) < 0.6]
floor_y = float(np.median(floor_vals))
np.save(os.path.join(tempfile.gettempdir(), 'arena_hmap.npy'), H)
# the battle floor is gently domed, so walkable = connected cells without a steep step between them
from collections import deque
ok = ~np.isnan(H)
seen = np.zeros_like(ok)
idx = np.argwhere(ok & (np.abs(np.nan_to_num(H, nan=99) - floor_y) < 0.3))
c = n // 2
sj, si = idx[np.argmin((idx[:, 0] - c) ** 2 + (idx[:, 1] - c) ** 2)]
q = deque([(sj, si)])
seen[sj, si] = True
MAX_STEP = 0.2  # metres per 0.2 m cell: steps over the emblem's raised lines, not walls
while q:
    j, i = q.popleft()
    for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        jj, ii = j + dj, i + di
        if 0 <= jj < n and 0 <= ii < n and ok[jj, ii] and not seen[jj, ii] and abs(H[jj, ii] - H[j, i]) < MAX_STEP:
            seen[jj, ii] = True
            q.append((jj, ii))
cells = [box(xs[i] - STEP * 0.52, xs[j] - STEP * 0.52, xs[i] + STEP * 0.52, xs[j] + STEP * 0.52) for j in range(n) for i in range(n) if seen[j, i]]
area = unary_union(cells)
if area.geom_type == 'MultiPolygon':
    area = max(area.geoms, key=lambda g: g.area)
# small holes (posts, lanterns, trees on the floor) become round obstacles; the outline is smoothed
holes = [Polygon(h) for h in area.interiors]
outline = Polygon(area.exterior).buffer(0.3).buffer(-0.3).simplify(0.18)
# the fighters' feet stay this far inside the edge (their body radius is handled in the game)
inner = outline.buffer(-0.35).simplify(0.12)
if inner.geom_type == 'MultiPolygon':
    inner = max(inner.geoms, key=lambda g: g.area)
obstacles = []
for hp in holes:
    if hp.area < 0.08:
        continue
    cen = hp.centroid
    r = math.sqrt(hp.area / math.pi) + 0.1
    obstacles.append((cen.x, cen.y, r))
# Blender (x, y) -> three.js (x, z = -y)
poly3 = [[round(x, 3), round(-y, 3)] for x, y in list(inner.exterior.coords)[:-1]]
max_r = max(math.hypot(x, z) for x, z in poly3)
print('floor_y', round(floor_y, 3), 'walk area m2', round(inner.area, 1), 'boundary points', len(poly3), 'max r', round(max_r, 2), 'obstacles', len(obstacles))

# ground height grid (0.4 m cells, three.js x / z) so the fighters follow the domed floor
G = 0.4
gn = int(2 * R / G) + 1
hg = []
for gj in range(gn):
    z3 = -R + gj * G          # three.js z
    yb = -z3                  # Blender y
    row = []
    for gi in range(gn):
        xb = -R + gi * G
        j = int(round((yb + R) / STEP))
        i = int(round((xb + R) / STEP))
        v = H[j, i] if 0 <= j < n and 0 <= i < n and seen[j, i] else np.nan
        row.append(round(float(v), 2) if not np.isnan(v) else None)
    hg.append(row)

tops = []
for gj in range(gn):
    yb = -(-R + gj * G)
    row = []
    for gi in range(gn):
        xb = -R + gi * G
        j = int(round((yb + R) / STEP))
        i = int(round((xb + R) / STEP))
        win = H[max(0, j - 1):j + 2, max(0, i - 1):i + 2]
        v = np.nanmax(win) if 0 <= j < n and 0 <= i < n and not np.all(np.isnan(win)) else np.nan
        row.append(round(float(v), 2) if not np.isnan(v) else None)
    tops.append(row)
poly3 = [[round(x, 3), round(-y, 3)] for x, y in list(inner.exterior.coords)[:-1]]
data = {
    # model (glTF, Y up) -> game: scale, then translate. Blender (x, y, z) = glTF (x, -z, y).
    'scale': SCALE,
    'offset': [round(-CENTER[0] * SCALE, 4), round(-FLOOR_MODEL_Z * SCALE, 4), round(CENTER[1] * SCALE, 4)],
    'floor_y': round(floor_y, 3),
    'boundary_r': round(max(math.hypot(x, z) for x, z in poly3), 3),
    'boundary': poly3,
    'obstacles': [{'x': round(x, 3), 'z': round(-y, 3), 'r': round(r, 3)} for x, y, r in obstacles],
    'spawns': [[0, floor_y, 5.5], [0, floor_y, -3.0]],
    'hgrid': {'origin': -R, 'step': G, 'n': gn, 'h': hg},
    # top of everything (walls, statues, stands) for the camera: it never goes inside the arena
    'tops': {'origin': -R, 'step': G, 'n': gn, 'h': tops},
}
json.dump(data, open(OUT, 'w'), separators=(',', ':'))
print('floor_y', round(floor_y, 3), 'walk area', round(inner.area, 1), 'points', len(poly3), 'obstacles', len(obstacles), 'bytes', os.path.getsize(OUT))
