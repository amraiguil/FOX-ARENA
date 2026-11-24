"""Prepare the supplied FOX arena model (Tripo FBX, 1.9M triangles, 4K PBR maps) for the browser game.

Works on a copy: the zip in raw_assets/arena_tripo is unpacked to a temporary folder and only read.
  python3 blender/arena/import_arena_tripo.py
Output: public/assets/arenas/fox_arena/fox_arena.glb

Steps: scale to metres (battle floor about 31 m across) with the FOX emblem at the origin and the
floor at y = 0; a decimated copy for rendering; a very light copy as the camera collision proxy;
the walkable floor is measured by ray casts and stored as a boundary polygon (plus round
obstacles for posts and trees standing on the floor); grass, distant mountains and forest are added
around it. Node contract with src/arena3d/world.ts as in build_arena.py.
"""
import json
import math
import os
import random
import tempfile
import zipfile

import bpy  # noqa: E402
import bmesh
import numpy as np
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

ROOT = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.normpath(os.path.join(ROOT, '..', '..'))
ZIP = os.path.join(GAME, 'raw_assets', 'arena_tripo', 'tripo_convert_1a6b4d6b-c015-4330-be9a-1507ce6c5a8a.zip')
OUT = os.path.join(GAME, 'public', 'assets', 'arenas', 'fox_arena', 'fox_arena.glb')
SCALE = 37.5            # model units -> metres
CENTER = (-0.00044, -0.035)  # emblem centre in model units (measured from a height map)
FLOOR_MODEL_Z = 0.035   # battle floor height in model units
RATIO = 0.13            # decimation for the visible mesh (about 250k triangles)
TAU = math.pi * 2
random.seed(5)

tmp = tempfile.mkdtemp(prefix='arena_tripo_')
with zipfile.ZipFile(ZIP) as z:
    z.extractall(tmp)
fbx = next(os.path.join(tmp, f) for f in os.listdir(tmp) if f.endswith('.fbx'))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.fbx(filepath=fbx)
src = next(o for o in bpy.data.objects if o.type == 'MESH')

# ---------------------------------------------------------------- place and scale (baked into the mesh)
mw = src.matrix_world.copy()
src.data.transform(mw)
src.matrix_world.identity()
for v in src.data.vertices:
    v.co.x = (v.co.x - CENTER[0]) * SCALE
    v.co.y = (v.co.y - CENTER[1]) * SCALE
    v.co.z = (v.co.z - FLOOR_MODEL_Z) * SCALE
src.data.update()


def decimated(name, ratio):
    ob = src.copy()
    ob.data = src.data.copy()
    scene.collection.objects.link(ob)
    ob.modifiers.new('dec', 'DECIMATE').ratio = ratio
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    bpy.data.objects.remove(ob, do_unlink=True)
    me.name = name
    out = bpy.data.objects.new(name, me)
    scene.collection.objects.link(out)
    return out


main = decimated('Arena_main', RATIO)
cam = decimated('COL_cam_arena', 0.004)
print('visible tris', sum(len(p.vertices) - 2 for p in main.data.polygons), 'camera proxy tris', sum(len(p.vertices) - 2 for p in cam.data.polygons))

# textures: keep the colour map at 4K and the normal map at 2K; roughness / metal become constants
mat = main.data.materials[0]
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
for sock in ('Roughness', 'Metallic'):
    for l in list(bsdf.inputs[sock].links):
        nt.links.remove(l)
bsdf.inputs['Roughness'].default_value = 0.8
bsdf.inputs['Metallic'].default_value = 0.0
for n in nt.nodes:
    if n.type == 'TEX_IMAGE' and n.image and 'normal' in n.image.name.lower() and n.image.size[0] > 2048:
        n.image.scale(2048, 2048)
mat.name = 'arena_tripo'

# ---------------------------------------------------------------- walkable floor -> boundary polygon
dg = bpy.context.evaluated_depsgraph_get()
bvh = BVHTree.FromObject(main, dg)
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

col = bpy.data.objects.new('COL_walk', None)
scene.collection.objects.link(col)
col['floor_y'] = floor_y
col['boundary_r'] = max_r
col['boundary'] = json.dumps(poly3)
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
col['hgrid'] = json.dumps({'origin': -R, 'step': G, 'n': gn, 'h': hg})
for k, (x, y, r) in enumerate(obstacles):
    e = bpy.data.objects.new(f'OBST_post{k}', None)
    e.location = (x, y, floor_y)
    e['r'] = r
    e['breakable'] = 0
    e['hp'] = 1
    scene.collection.objects.link(e)


def empty(name, loc, extras=None):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    for k, v in (extras or {}).items():
        e[k] = v
    scene.collection.objects.link(e)


# spawns on the open side of the emblem, facing the statues and screens (+Y)
empty('SPAWN_P1', (0, -5.5, floor_y))
empty('SPAWN_P2', (0, 3.0, floor_y))
empty('CROWD', (0, 0, 0), {'seats': '[]'})

# ---------------------------------------------------------------- surroundings: grass, mountains, forest
def fbm(x, y, z=0.0):
    return noise.fractal(Vector((x, y, z)), 0.5, 2.0, 4, noise_basis='PERLIN_NEW')


def material(name, color, tex=None):
    m = bpy.data.materials.new(name)
    b = next(nn for nn in m.node_tree.nodes if nn.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = 1.0
    if tex:
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(os.path.join(ROOT, 'tex', tex))
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    return m


def link_bm(name, bm, mat):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


GROUND = -1.6
DISC_R = 15.6


def terrain_h(x, y):
    r = math.hypot(x, y)
    k = min(1.0, max(0.0, (r - DISC_R) / 16))
    return GROUND + (0.6 * fbm(x * 0.05, y * 0.05) + 0.25 * fbm(x * 0.2, y * 0.2)) * 2.0 * k + max(0.0, (r - 36) * 0.12)


bm = bmesh.new()
rings, seg = 36, 144
rr = [DISC_R - 0.5 + (120 - DISC_R) * (i / (rings - 1)) ** 1.9 for i in range(rings)]
grid = [[bm.verts.new((r * math.cos(TAU * k / seg), r * math.sin(TAU * k / seg), terrain_h(r * math.cos(TAU * k / seg), r * math.sin(TAU * k / seg)))) for k in range(seg)] for r in rr]
for i in range(rings - 1):
    for k in range(seg):
        j = (k + 1) % seg
        bm.faces.new((grid[i][k], grid[i][j], grid[i + 1][j], grid[i + 1][k]))
uv = bm.loops.layers.uv.verify()
for f in bm.faces:
    for l in f.loops:
        l[uv].uv = (l.vert.co.x * 0.18, l.vert.co.y * 0.18)
link_bm('Ground_grass', bm, material('grass_ground', (1, 1, 1), 'grass_paint.png'))
for name, rad, hmin, hmax, colr, sd in (('Mountains_far', 210, 30, 70, (0.32, 0.42, 0.58), 5.0), ('Mountains_mid', 150, 14, 34, (0.36, 0.52, 0.5), 9.0)):
    bm = bmesh.new()
    base, peak = [], []
    for k in range(72):
        a = TAU * k / 72
        h = hmin + (hmax - hmin) * (0.5 + 0.5 * fbm(math.cos(a) * 3, math.sin(a) * 3, sd))
        base.append(bm.verts.new((rad * math.cos(a), rad * math.sin(a), -3)))
        peak.append(bm.verts.new(((rad + 12) * math.cos(a + 0.03), (rad + 12) * math.sin(a + 0.03), h)))
    for k in range(72):
        j = (k + 1) % 72
        bm.faces.new((base[k], base[j], peak[j], peak[k]))
    link_bm(name, bm, material(name.lower().replace('mountains', 'mountain'), colr))
bm = bmesh.new()
for _ in range(240):
    a = random.random() * TAU
    r = 55 + random.random() * 55
    x, y = r * math.cos(a), r * math.sin(a)
    h = 4 + random.random() * 5
    res = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=h * 0.32, radius2=0.0, depth=h)
    for v in res['verts']:
        v.co += Vector((x, y, terrain_h(x, y) - 0.5 + h / 2))
link_bm('Forest_far', bm, material('forest_far', (0.2, 0.42, 0.25)))

bpy.data.objects.remove(src, do_unlink=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'fox_arena_tripo.blend'))
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format='GLB',
    export_yup=True,
    export_apply=True,
    export_extras=True,
    export_image_format='WEBP',
    export_image_quality=82,
    export_cameras=False,
    export_lights=False,
    export_animations=False,
)
print('exported', os.path.getsize(OUT) // 1024, 'KB')
