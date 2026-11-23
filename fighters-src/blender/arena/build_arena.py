"""FOX Fighters 360 arena, version 2: detailed stylised architecture for an anime look.

Run headless with the bpy module (Blender 5.3):
    python3 blender/arena/make_textures.py     # brand textures (banner, emblem, screens, signs)
    python3 blender/arena/paint_textures.py    # painted stone, slate, wood, rock, grass, blossom cards
    python3 blender/arena/build_arena.py
Output: public/assets/arenas/fox_arena/fox_arena.glb (+ blender/arena/fox_arena.blend)

Blender is Z-up; the glTF export makes it Y-up (Blender +Y = three.js -Z, the castle side).
Node naming contract with src/arena3d/world.ts:
  COL_walk (extras boundary_r, floor_y), COL_cam_* camera proxies, OBST_* obstacles (extras r,
  breakable, hp), BREAK_* breakable meshes, SPAWN_P1/P2, CROWD (extras seats), Waterfall*/Water*,
  Statue_[LR]_LOD0/1, materials neon*/crystal*/window_glow are emissive.
"""
import json
import math
import os
import random

import bpy  # noqa: E402  (bpy must be imported before bmesh/mathutils)
import bmesh
from mathutils import Vector, noise
from shapely.geometry import Polygon

ROOT = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(ROOT, 'tex')
GAME = os.path.normpath(os.path.join(ROOT, '..', '..'))
OUT_DIR = os.path.join(GAME, 'public', 'assets', 'arenas', 'fox_arena')
FOX_GLB = os.path.join(GAME, 'public', 'assets', 'characters', 'fox', 'fox.glb')
os.makedirs(OUT_DIR, exist_ok=True)

random.seed(11)
FLOOR_Z = 0.065
ARENA_R = 14.0
BAND_R = 15.2
PLAT_R = 16.4          # outer edge of the raised platform (steps down to the grass)
GROUND_Z = -0.55       # grass level around the platform
TAU = math.pi * 2
NORTH = math.pi / 2

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = {}


def coll(name):
    if name not in COLL:
        c = bpy.data.collections.new(name)
        scene.collection.children.link(c)
        COLL[name] = c
    return COLL[name]


# ----------------------------------------------------------------- materials
IMAGES = {}


def image(name):
    if name not in IMAGES:
        IMAGES[name] = bpy.data.images.load(os.path.join(TEX, name))
    return IMAGES[name]


def material(name, color=(0.8, 0.8, 0.8), tex=None, rough=0.85, metal=0.0, emis=None, emis_strength=1.0, emis_tex=None, alpha_tex=False):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if tex:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image(tex)
        nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
        if alpha_tex:
            nt.links.new(t.outputs['Alpha'], bsdf.inputs['Alpha'])
            m.surface_render_method = 'BLENDED'
    if emis is not None:
        bsdf.inputs['Emission Color'].default_value = (*emis, 1)
        bsdf.inputs['Emission Strength'].default_value = emis_strength
    if emis_tex:
        t2 = nt.nodes.new('ShaderNodeTexImage')
        t2.image = image(emis_tex)
        nt.links.new(t2.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = emis_strength
    return m


NEON = (0.62, 1.0, 0.06)
M = {
    'grout': material('stone_grout_moss', (0.16, 0.22, 0.1), rough=0.95),
    'paver': material('stone_paver', tex='stone_paver.png', rough=0.9),
    'dark': material('stone_dark', tex='stone_dark.png', rough=0.8),
    'band': material('metal_band', tex='metal.png', rough=0.45, metal=0.6),
    'neon': material('neon_green', (0.3, 0.5, 0.04), rough=0.4, emis=NEON, emis_strength=3.0),
    'neon_dim': material('neon_dash', (0.3, 0.5, 0.04), rough=0.4, emis=(0.7, 1.0, 0.08), emis_strength=2.0),
    'emblem': material('neon_emblem', (0.05, 0.05, 0.05), tex='emblem.png', emis_tex='emblem.png', emis_strength=3.0, alpha_tex=True),
    'grass': material('grass_ground', tex='grass_paint.png', rough=1.0),
    'cliff': material('cliff_rock', tex='cliff_rock.png', rough=0.95),
    'wall': material('stone_wall', tex='wall_ashlar.png', rough=0.9),
    'wall_light': material('stone_wall_light', tex='wall_light.png', rough=0.9),
    'slate': material('roof_slate', tex='roof_slate.png', rough=0.6),
    'roof_green': material('roof_green', tex='roof_green.png', rough=0.7),
    'wood': material('wood_planks', tex='wood_planks.png', rough=0.85),
    'lacquer': material('lacquer_red', tex='lacquer_red.png', rough=0.4),
    'gold': material('trim_gold', (0.95, 0.72, 0.25), rough=0.35, metal=0.8),
    'bark': material('bark', tex='bark_paint.png', rough=1.0),
    'blossom': material('blossom_card', tex='blossom_card.png', rough=0.9, alpha_tex=True),
    'blossom_core': material('blossom_core', (0.93, 0.55, 0.72), rough=0.9),
    'banner': material('banner_fox', tex='banner.png', rough=0.8, emis_tex='banner.png', emis_strength=0.6, alpha_tex=True),
    'screen': material('screen_fox', (0.05, 0.05, 0.05), tex='screen.png', emis_tex='screen.png', emis_strength=1.6),
    'sign': material('sign_fox', tex='sign_fox.png', emis_tex='sign_fox.png', emis_strength=1.2),
    'frame': material('metal_frame', (0.08, 0.08, 0.09), rough=0.4, metal=0.8),
    'crystal': material('crystal_green', (0.25, 0.75, 0.12), rough=0.15, emis=(0.45, 1.0, 0.1), emis_strength=2.5),
    'window': material('window_glow', (0.1, 0.08, 0.06), tex='window_glow.png', emis_tex='window_glow.png', emis_strength=1.4),
    'window_dark': material('window_dark', (0.05, 0.05, 0.08), rough=0.9),
    'lantern': material('lantern_glow', (1.0, 0.8, 0.5), emis=(1.0, 0.7, 0.35), emis_strength=2.2),
    'water': material('Water_pool', (0.25, 0.55, 0.75), tex='water.png', rough=0.1),
    'fall': material('Waterfall_mat', (0.85, 0.93, 1.0), tex='water.png', rough=0.2),
    'mountain': material('mountain_far', (0.32, 0.42, 0.58), rough=1.0),
    'mountain2': material('mountain_mid', (0.36, 0.52, 0.5), rough=1.0),
    'forest': material('forest_far', (0.2, 0.42, 0.25), rough=1.0),
    'proxy': material('collision_proxy', (1, 0, 1), rough=1.0),
}


# ----------------------------------------------------------------- helpers
def link(ob, collection='Scenery'):
    coll(collection).objects.link(ob)
    return ob


def obj_from_bm(name, bm, mat, collection='Scenery', smooth=False, vcol=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in (mat if isinstance(mat, (list, tuple)) else [mat]):
        if m is not None:
            me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = smooth
    if vcol is not None:
        attr = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
        for i, v in enumerate(me.vertices):
            attr.data[i].color = vcol(v.co, v.normal)
    return link(bpy.data.objects.new(name, me), collection)


def box_uv(bm, scale=0.5):
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            c = l.vert.co
            u, v = (c.x, c.y) if ax == 2 else (c.y, c.z) if ax == 0 else (c.x, c.z)
            l[uv].uv = (u * scale, v * scale)


def cyl_uv(bm, scale_v=0.35, around=6.0):
    """Cylindrical UVs around each face's own vertical axis estimate (roof cones)."""
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        c = f.calc_center_median()
        n = f.normal
        a = math.atan2(n.y, n.x)
        for l in f.loops:
            d = l.vert.co - c
            u = (d.x * -math.sin(a) + d.y * math.cos(a)) * 0.5 + a / TAU * around
            l[uv].uv = (u, l.vert.co.z * scale_v)


def add_box(bm, cx, cy, cz, sx, sy, sz, rot=0.0, bevel=0.0):
    r = bmesh.ops.create_cube(bm, size=1.0)
    vs = r['verts']
    c, s = math.cos(rot), math.sin(rot)
    for v in vs:
        x, y, z = v.co.x * sx, v.co.y * sy, v.co.z * sz
        v.co = Vector((cx + x * c - y * s, cy + x * s + y * c, cz + z))
    if bevel > 0:
        edges = list({e for v in vs for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges + vs, offset=min(bevel, sx * 0.45, sy * 0.45, sz * 0.45), offset_type='OFFSET', segments=1, profile=0.5, affect='EDGES')
    return vs


def add_cyl(bm, cx, cy, z0, r1, r2, h, seg=16, cap=True):
    r = bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h)
    for v in r['verts']:
        v.co.x += cx
        v.co.y += cy
        v.co.z += z0 + h / 2
    return r['verts']


def annulus(bm, r0, r1, z0, z1, seg=128, a0=0.0, a1=TAU):
    full = abs(a1 - a0 - TAU) < 1e-6
    n = seg if full else max(2, int(seg * (a1 - a0) / TAU))
    rings = []
    for k in range(n + (0 if full else 1)):
        a = a0 + (a1 - a0) * k / n
        c, s = math.cos(a), math.sin(a)
        rings.append([bm.verts.new((r * c, r * s, z)) for r, z in ((r0, z0), (r1, z0), (r1, z1), (r0, z1))])
    m = len(rings)
    for k in range(m if full else m - 1):
        A, B = rings[k], rings[(k + 1) % m]
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((A[i], B[i], B[j], A[j]))
    if not full:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])


def disc(bm, r, z, seg=96):
    bm.faces.new([bm.verts.new((r * math.cos(TAU * k / seg), r * math.sin(TAU * k / seg), z)) for k in range(seg)])


def poly_extrude(bm, poly, z0, z1):
    from shapely import constrained_delaunay_triangles
    for t in constrained_delaunay_triangles(poly).geoms:
        pts = list(t.exterior.coords)[:3]
        try:
            bm.faces.new([bm.verts.new((x, y, z1)) for x, y in pts])
            bm.faces.new([bm.verts.new((x, y, z0)) for x, y in reversed(pts)])
        except ValueError:
            pass
    for ring in [poly.exterior] + list(poly.interiors):
        cs = list(ring.coords)
        for (x0, y0), (x1, y1) in zip(cs[:-1], cs[1:]):
            bm.faces.new((bm.verts.new((x0, y0, z0)), bm.verts.new((x1, y1, z0)), bm.verts.new((x1, y1, z1)), bm.verts.new((x0, y0, z1))))


def wall_with_holes(shape, depth, place):
    """Extrude a 2D (x, z) shape with holes into a wall, then map each vertex with place(x, z, d)."""
    sub = bmesh.new()
    for g in (shape.geoms if hasattr(shape, 'geoms') else [shape]):
        poly_extrude(sub, g, 0.0, depth)
    for v in sub.verts:
        v.co = Vector(place(v.co.x, v.co.y, v.co.z))
    return sub


def merge_into(dst, src):
    me = bpy.data.meshes.new('tmp')
    src.to_mesh(me)
    src.free()
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)


def empty(name, loc, extras=None, collection='Gameplay'):
    ob = bpy.data.objects.new(name, None)
    ob.location = loc
    for k, v in (extras or {}).items():
        ob[k] = v
    return link(ob, collection)


def polar(r, a):
    return r * math.cos(a), r * math.sin(a)


def fbm(x, y, z=0.0, octaves=4):
    return noise.fractal(Vector((x, y, z)), 0.5, 2.0, octaves, noise_basis='PERLIN_NEW')


def quad_uv_face(bm, pts, mat_uv=((0, 0), (1, 0), (1, 1), (0, 1))):
    f = bm.faces.new([bm.verts.new(p) for p in pts])
    uv = bm.loops.layers.uv.verify()
    for l, q in zip(f.loops, mat_uv):
        l[uv].uv = q
    return f


# ================================================================= 1. battlefield (raised platform)
def build_battlefield():
    bm = bmesh.new()
    annulus(bm, BAND_R, BAND_R + 0.55, GROUND_Z + 0.2, FLOOR_Z - 0.04, seg=160)
    annulus(bm, BAND_R + 0.55, PLAT_R, GROUND_Z - 0.25, GROUND_Z + 0.2, seg=160)
    box_uv(bm, 0.5)
    obj_from_bm('Platform_steps', bm, M['wall_light'])
    bm = bmesh.new()
    annulus(bm, 0.0001, BAND_R, -0.6, 0.0, seg=128)
    box_uv(bm, 0.4)
    obj_from_bm('Floor_base', bm, M['grout'])

    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    r = 4.35
    count = 0
    while r < ARENA_R - 0.05:
        w = min(0.74, ARENA_R - 0.05 - r)
        mid = r + w / 2
        n = max(8, int(round(TAU * mid / 0.82)))
        off = random.random() * TAU
        for k in range(n):
            jitter = (random.random() - 0.5) * 0.25 / n
            a0 = off + TAU * k / n + 0.03 / mid + jitter
            a1 = off + TAU * (k + 1) / n - 0.03 / mid + jitter
            top = FLOOR_Z - 0.006 + random.random() * 0.012
            r0, r1 = r + 0.028, r + w - 0.028
            pts = [(rr * math.cos(aa), rr * math.sin(aa)) for rr, aa in ((r0, a0), (r1, a0), (r1, a1), (r0, a1))]
            cx = sum(p[0] for p in pts) / 4
            cy = sum(p[1] for p in pts) / 4
            inner = [(cx + (x - cx) * 0.9, cy + (y - cy) * 0.9) for x, y in pts]
            bot = [bm.verts.new((x, y, 0.0)) for x, y in pts]
            edge = [bm.verts.new((x, y, top - 0.02)) for x, y in pts]
            tv = [bm.verts.new((x, y, top)) for x, y in inner]
            for i in range(4):
                j = (i + 1) % 4
                bm.faces.new((bot[i], bot[j], edge[j], edge[i]))
                bm.faces.new((edge[i], edge[j], tv[j], tv[i]))
            f = bm.faces.new(tv)
            ou, ov, rot = random.random() * 4, random.random() * 4, random.random() * TAU
            c, s = math.cos(rot), math.sin(rot)
            for l in f.loops:
                x, y = l.vert.co.x - cx, l.vert.co.y - cy
                l[uv].uv = (ou + (x * c - y * s) * 0.42, ov + (x * s + y * c) * 0.42)
            count += 1
        r += w
    bm.normal_update()
    for f in bm.faces:
        if f.normal.z < 0.9:
            for l in f.loops:
                l[uv].uv = (l.vert.co.x * 0.42 + l.vert.co.z, l.vert.co.y * 0.42)
    obj_from_bm('Floor_pavers', bm, M['paver'])
    print('pavers', count)

    bm = bmesh.new()
    annulus(bm, 0.0001, 4.35, 0.0, FLOOR_Z - 0.002, seg=96)
    box_uv(bm, 0.35)
    obj_from_bm('Floor_center', bm, M['dark'])
    bm = bmesh.new()
    s = 2.75
    quad_uv_face(bm, [(x * s, y * s, FLOOR_Z + 0.003) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    obj_from_bm('Floor_emblem', bm, M['emblem'])
    bm = bmesh.new()
    annulus(bm, 3.35, 3.5, FLOOR_Z - 0.01, FLOOR_Z + 0.008, seg=128)
    annulus(bm, 13.86, 13.98, FLOOR_Z - 0.01, FLOOR_Z + 0.008, seg=192)
    obj_from_bm('Neon_rings', bm, M['neon'])
    bm = bmesh.new()
    for k in range(24):
        a = TAU * k / 24
        annulus(bm, 3.72, 4.05, FLOOR_Z - 0.01, FLOOR_Z + 0.006, seg=192, a0=a + 0.04, a1=a + TAU / 24 - 0.06)
    obj_from_bm('Neon_dashes', bm, M['neon_dim'])
    bm = bmesh.new()
    annulus(bm, ARENA_R, BAND_R, -0.2, FLOOR_Z + 0.025, seg=192)
    for k in range(96):
        x, y = polar(BAND_R - 0.12, TAU * (k + 0.5) / 96)
        add_cyl(bm, x, y, FLOOR_Z + 0.02, 0.05, 0.04, 0.02, 6)
    box_uv(bm, 0.5)
    obj_from_bm('Arena_band', bm, M['band'])
    bm = bmesh.new()
    for k in range(64):
        a = TAU * k / 64
        annulus(bm, 14.35, 14.85, FLOOR_Z + 0.02, FLOOR_Z + 0.03, seg=640, a0=a, a1=a + 0.025)
    obj_from_bm('Neon_markers', bm, M['neon_dim'])
    bm = bmesh.new()
    disc(bm, ARENA_R + 0.4, FLOOR_Z, seg=64)
    ob = obj_from_bm('COL_walk', bm, M['proxy'], collection='Collision')
    ob['boundary_r'] = ARENA_R - 0.45
    ob['floor_y'] = FLOOR_Z


# ================================================================= 2. terrain, rocks, lanterns, far scenery
def terrain_h(x, y):
    r = math.hypot(x, y)
    if r < PLAT_R + 0.3:
        return GROUND_Z - 0.05
    k = min(1.0, (r - PLAT_R) / 14)
    h = GROUND_Z + (0.6 * fbm(x * 0.05, y * 0.05) + 0.25 * fbm(x * 0.2, y * 0.2)) * 2.2 * k
    h += max(0.0, (r - 34) * 0.12) * (0.6 + 0.4 * fbm(x * 0.02, y * 0.02, 3.0))
    return h


def build_grounds():
    bm = bmesh.new()
    rings, seg = 40, 160
    rr = [PLAT_R + (120 - PLAT_R) * (i / (rings - 1)) ** 1.9 for i in range(rings)]
    grid = [[bm.verts.new((x, y, terrain_h(x, y))) for x, y in (polar(r, TAU * k / seg) for k in range(seg))] for r in rr]
    for i in range(rings - 1):
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new((grid[i][k], grid[i][j], grid[i + 1][j], grid[i + 1][k]))
    bm.normal_update()
    box_uv(bm, 0.18)

    def vc(co, n):
        t = 0.5 + 0.5 * fbm(co.x * 0.07, co.y * 0.07, 7.0)
        far = max(0.0, min(1.0, (math.hypot(co.x, co.y) - 40) / 60))
        return (0.78 + 0.3 * t, 0.9 + 0.12 * t, 0.7 + 0.2 * t - far * 0.2, 1.0)
    obj_from_bm('Ground_grass', bm, M['grass'], smooth=True, vcol=vc)

    bm = bmesh.new()
    placed = 0
    while placed < 60:
        r = PLAT_R + 1.2 + random.random() * 18
        a = random.random() * TAU
        if abs(((a - NORTH + math.pi) % TAU) - math.pi) < 0.45 and r > 22:
            continue
        x, y = polar(r, a)
        size = 0.4 + random.random() ** 2 * 1.6
        res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=size)
        sx, sy, sz = 1 + random.random() * 0.7, 1 + random.random() * 0.7, 0.55 + random.random() * 0.35
        seed = random.random() * 100
        z0 = terrain_h(x, y)
        for v in res['verts']:
            d = 1 + 0.28 * fbm(v.co.x * 1.6 + seed, v.co.y * 1.6, v.co.z * 1.6)
            z = max(-0.15 * size, v.co.z)
            v.co = Vector((x + v.co.x * sx * d, y + v.co.y * sy * d, z0 + z * sz * d))
        placed += 1
    box_uv(bm, 0.5)
    obj_from_bm('Rocks', bm, M['cliff'])

    bm_s, bm_l = bmesh.new(), bmesh.new()
    for k in range(10):
        a = TAU * (k + 0.5) / 10
        if abs(((a - NORTH + math.pi) % TAU) - math.pi) < 0.3:
            continue
        x, y = polar(PLAT_R + 0.9, a)
        z = terrain_h(x, y)
        add_box(bm_s, x, y, z + 0.15, 0.7, 0.7, 0.3, a, bevel=0.05)
        add_cyl(bm_s, x, y, z + 0.3, 0.16, 0.12, 0.9, 8)
        add_box(bm_s, x, y, z + 1.3, 0.62, 0.62, 0.12, a, bevel=0.03)
        c, s = math.cos(a), math.sin(a)
        for dx, dy in ((-0.22, -0.22), (0.22, -0.22), (0.22, 0.22), (-0.22, 0.22)):
            add_box(bm_s, x + dx * c - dy * s, y + dx * s + dy * c, z + 1.62, 0.09, 0.09, 0.5, a)
        add_box(bm_l, x, y, z + 1.62, 0.34, 0.34, 0.42, a)
        add_cyl(bm_s, x, y, z + 1.86, 0.62, 0.08, 0.45, 4)
        add_cyl(bm_s, x, y, z + 2.3, 0.07, 0.07, 0.12, 6)
    box_uv(bm_s, 0.8)
    obj_from_bm('Lanterns', bm_s, M['wall_light'])
    obj_from_bm('Lantern_lights', bm_l, M['lantern'])

    for name, rad, hmin, hmax, mat, seg, seed in (('Mountains_far', 210, 30, 70, 'mountain', 72, 5.0), ('Mountains_mid', 150, 14, 34, 'mountain2', 64, 9.0)):
        bm = bmesh.new()
        base, peak = [], []
        for k in range(seg):
            a = TAU * k / seg
            h = hmin + (hmax - hmin) * (0.5 + 0.5 * fbm(math.cos(a) * 3, math.sin(a) * 3, seed))
            base.append(bm.verts.new((*polar(rad, a), -3)))
            peak.append(bm.verts.new((*polar(rad + 12, a + 0.03), h)))
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new((base[k], base[j], peak[j], peak[k]))
        obj_from_bm(name, bm, M[mat])
    bm = bmesh.new()
    for _ in range(260):
        a = random.random() * TAU
        r = 70 + random.random() * 45
        x, y = polar(r, a)
        h = 4 + random.random() * 5
        add_cyl(bm, x, y, terrain_h(x, y) - 0.5, h * 0.32, 0.0, h, 6)
    obj_from_bm('Forest_far', bm, M['forest'])


# ================================================================= 3. castle architecture
def tower(bw, br, bwin, x, y, z0, r, h, roof_h, seg=16, kind='spire', windows=True, warm=0.3):
    """Round tower: plinth, shaft with string courses, slit and lit windows, corbelled parapet,
    flared conical roof with a finial (or a crenellated top)."""
    add_cyl(bw, x, y, z0, r * 1.16, r * 1.08, 1.4, seg)
    add_cyl(bw, x, y, z0 + 1.4, r, r * 0.95, h - 1.4, seg)
    for zz in range(4, int(h), 5):
        add_cyl(bw, x, y, z0 + zz, r * 1.02, r * 1.02, 0.22, seg)
    if windows:
        for zz in range(3, int(h) - 2, 4):
            for k in range(0, seg, 4):
                a = TAU * (k + (zz % 8) / 4) / seg
                c, s = math.cos(a), math.sin(a)
                wx, wy = x + c * (r * 0.97 + 0.03), y + s * (r * 0.97 + 0.03)
                ww, wh = r * 0.2, 1.1
                tx, ty = -s * ww, c * ww
                pts = [(wx - tx, wy - ty, z0 + zz), (wx + tx, wy + ty, z0 + zz), (wx + tx, wy + ty, z0 + zz + wh), (wx - tx, wy - ty, z0 + zz + wh)]
                quad_uv_face(bwin['glow' if random.random() < warm else 'dark'], pts)
    top = z0 + h
    for k in range(seg):
        a = TAU * (k + 0.5) / seg
        cx, cy = polar(r * 1.04, a)
        add_box(bw, x + cx, y + cy, top - 0.35, 0.28, 0.28, 0.5, a)
    add_cyl(bw, x, y, top, r * 1.14, r * 1.14, 0.55, seg)
    if kind == 'spire':
        add_cyl(br, x, y, top + 0.55, r * 1.26, r * 0.92, roof_h * 0.12, seg)
        add_cyl(br, x, y, top + 0.55 + roof_h * 0.12, r * 0.92, 0.04, roof_h * 0.88, seg)
        add_cyl(bw, x, y, top + 0.55 + roof_h, 0.07, 0.02, 1.3, 6)
    else:
        for k in range(0, seg, 2):
            cx, cy = polar(r * 1.08, TAU * k / seg)
            add_box(bw, x + cx, y + cy, top + 0.85, 0.42, 0.42, 0.6, TAU * k / seg, bevel=0.04)


def keep_block(bw, br, bwin, x, y, z0, sx, sy, h, roof_h):
    """Rectangular keep: plinth, buttresses, lit windows, eave course, hipped slate roof, dormers."""
    add_box(bw, x, y, z0 + 0.6, sx + 0.8, sy + 0.8, 1.2, bevel=0.1)
    add_box(bw, x, y, z0 + h / 2, sx, sy, h, bevel=0.12)
    for i in range(-2, 3):
        for side in (-1, 1):
            add_box(bw, x + i * sx / 5, y + side * (sy / 2 + 0.25), z0 + h * 0.45, 0.6, 0.5, h * 0.9, bevel=0.06)
    for zz in (h * 0.3, h * 0.62):
        for i in range(-2, 2):
            wx = x + (i + 0.5) * sx / 5
            yy = y - sy / 2 - 0.03
            quad_uv_face(bwin['glow' if random.random() < 0.5 else 'dark'], [(wx - 0.4, yy, z0 + zz), (wx + 0.4, yy, z0 + zz), (wx + 0.4, yy, z0 + zz + 1.8), (wx - 0.4, yy, z0 + zz + 1.8)])
    add_box(bw, x, y, z0 + h + 0.2, sx + 0.9, sy + 0.9, 0.4, bevel=0.08)
    base = [(x - sx / 2 - 0.6, y - sy / 2 - 0.6), (x + sx / 2 + 0.6, y - sy / 2 - 0.6), (x + sx / 2 + 0.6, y + sy / 2 + 0.6), (x - sx / 2 - 0.6, y + sy / 2 + 0.6)]
    vb = [br.verts.new((px, py, z0 + h + 0.4)) for px, py in base]
    ridge = [br.verts.new((x - sx * 0.18, y, z0 + h + 0.4 + roof_h)), br.verts.new((x + sx * 0.18, y, z0 + h + 0.4 + roof_h))]
    br.faces.new((vb[0], vb[1], ridge[1], ridge[0]))
    br.faces.new((vb[1], vb[2], ridge[1]))
    br.faces.new((vb[2], vb[3], ridge[0], ridge[1]))
    br.faces.new((vb[3], vb[0], ridge[0]))
    for i in (-1, 1):
        dx = x + i * sx * 0.22
        add_box(bw, dx, y - sy * 0.35, z0 + h + 1.4, 1.2, 1.2, 1.6, bevel=0.05)
        add_cyl(br, dx, y - sy * 0.35, z0 + h + 2.2, 0.95, 0.03, 1.6, 4)


def build_castle():
    bm = bmesh.new()
    nx, nz = 120, 46
    W, Hc = 110.0, 14.0
    verts = []
    for j in range(nz + 1):
        row = []
        for i in range(nx + 1):
            u, v = i / nx, j / nz
            x = -W / 2 + u * W
            z = -1.5 + v * Hc
            strata = math.sin(z * 1.7 + fbm(x * 0.05, z * 0.05) * 2.5) * 0.55
            ridges = abs(fbm(x * 0.12, z * 0.04, 2.0)) * 2.6
            y = 40 + strata - ridges + (1 - v) ** 2 * 4.5 + abs(x) * 0.1 + fbm(x * 0.4, z * 0.4, 5.0) * 0.6
            for wx in (-9.0, 9.0):
                y += 1.6 * math.exp(-((x - wx) / 3.0) ** 2)
            row.append(bm.verts.new((x, y, z)))
        verts.append(row)
    for j in range(nz):
        for i in range(nx):
            bm.faces.new((verts[j][i], verts[j][i + 1], verts[j + 1][i + 1], verts[j + 1][i]))
    back = [bm.verts.new((-W / 2 + i / nx * W, 75, Hc - 1.5)) for i in range(nx + 1)]
    for i in range(nx):
        bm.faces.new((verts[nz][i], back[i], back[i + 1], verts[nz][i + 1]))
    bm.normal_update()
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            l[uv].uv = (l.vert.co.x * 0.09, l.vert.co.z * 0.09 + l.vert.co.y * 0.03)

    def cliff_col(co, n):
        moss = max(0.0, min(1.0, (abs(n.z) - 0.35) * 2.2 + fbm(co.x * 0.2, co.z * 0.2) * 0.6))
        if co.z > Hc - 2.5:
            moss = max(moss, 0.85)
        rock, green = (0.92, 0.9, 0.95), (0.45, 0.78, 0.32)
        return tuple(rock[i] * (1 - moss) + green[i] * moss for i in range(3)) + (1.0,)
    obj_from_bm('Cliff', bm, M['cliff'], smooth=True, vcol=cliff_col)

    zt = Hc - 1.5
    bw, br = bmesh.new(), bmesh.new()
    bwin = {'glow': bmesh.new(), 'dark': bmesh.new()}
    keep_block(bw, br, bwin, 0, 54, zt, 14, 10, 13, 7)
    tower(bw, br, bwin, 0, 50, zt + 13, 3.2, 16, 11, seg=20)
    tower(bw, br, bwin, -7.5, 49, zt, 2.2, 28, 9)
    tower(bw, br, bwin, 7.5, 49, zt, 2.2, 28, 9)
    tower(bw, br, bwin, -9.5, 58, zt, 1.8, 24, 8)
    tower(bw, br, bwin, 9.5, 58, zt, 1.8, 24, 8)
    for sgn in (-1, 1):
        for k in range(9):
            x = sgn * (13 + k * 4.6 + random.random())
            y = 46 + (k % 3) * 3.5 + random.random() * 2
            h = max(9, 25 - k * 1.6 + random.random() * 5)
            r = 1.0 + random.random() * 0.9
            tower(bw, br, bwin, x, y, zt, r, h, 4 + r * 3, seg=14)
            add_box(bw, x - sgn * 2.3, y + 0.5, zt + 3.2, 4.6, 1.4, 6.4, bevel=0.08)
            for m in range(4):
                add_box(bw, x - sgn * (0.8 + m * 1.1), y - 0.1, zt + 6.7, 0.5, 0.45, 0.6, bevel=0.04)
        keep_block(bw, br, bwin, sgn * 26, 55, zt, 8, 6, 8, 4.5)
    cyl_uv(br)
    box_uv(bw, 0.22)
    obj_from_bm('Castle_walls', bw, M['wall'])
    obj_from_bm('Castle_roofs', br, M['slate'])
    obj_from_bm('Castle_windows', bwin['glow'], M['window'])
    obj_from_bm('Castle_windows_dark', bwin['dark'], M['window_dark'])

    bw, br = bmesh.new(), bmesh.new()
    bwin = {'glow': bmesh.new(), 'dark': bmesh.new()}
    add_box(bw, 0, 37.5, (zt + 6) / 2 - 1, 8, 7.5, zt + 6, bevel=0.15)
    for side in (-1, 1):
        add_box(bw, side * 4.6, 36.2, (zt + 3) / 2, 1.2, 2.2, zt + 3, bevel=0.1)
        tower(bw, br, bwin, side * 5.0, 35.0, zt + 2, 1.3, 6, 5, seg=12)
    for zz in range(4, int(zt), 5):
        add_box(bw, 0, 33.7, zz, 8.4, 0.3, 0.3)
    for i in range(5):
        add_box(bw, -3.4 + i * 1.7, 34.0, zt + 5.6, 0.9, 0.8, 1.2, bevel=0.05)
    cyl_uv(br)
    box_uv(bw, 0.22)
    obj_from_bm('Gate_tower', bw, M['wall'])
    obj_from_bm('Gate_roofs', br, M['slate'])
    obj_from_bm('Gate_windows', bwin['glow'], M['window'])
    obj_from_bm('Gate_windows_dark', bwin['dark'], M['window_dark'])
    banner_plane('Banner_tower', 0, 33.6, zt - 0.5, 6.0, 10.5)

    for name, x in (('Waterfall_L', -9.0), ('Waterfall_R', 9.0)):
        for layer, (w, dy) in enumerate(((3.6, 0.0), (2.6, -0.5))):
            bm = bmesh.new()
            segs = 16
            rows = []
            for j in range(segs + 1):
                v = j / segs
                z = zt + 0.6 - v * (zt + 1.6)
                y = 39.0 + dy - math.sin(v * math.pi * 0.5) * 2.4 - v * 0.6
                rows.append([bm.verts.new((x + dx * (1 + v * 0.25), y, z)) for dx in (-w, -w / 3, w / 3, w)])
            for j in range(segs):
                for i in range(3):
                    bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
            uvl = bm.loops.layers.uv.verify()
            for f in bm.faces:
                for l in f.loops:
                    l[uvl].uv = ((l.vert.co.x - x) / (2 * w * 1.25) + 0.5 + layer * 0.37, l.vert.co.z / zt)
            obj_from_bm(f'{name}_{layer}', bm, M['fall'])
    bm = bmesh.new()
    rocks = bmesh.new()
    for x in (-9.0, 9.0):
        bm.faces.new([bm.verts.new((x + 5 * math.cos(TAU * k / 40), 35.2 + 3.4 * math.sin(TAU * k / 40), GROUND_Z + 0.1)) for k in range(40)])
        for k in range(14):
            a = TAU * k / 14
            px, py = x + 5.3 * math.cos(a), 35.2 + 3.7 * math.sin(a)
            res = bmesh.ops.create_icosphere(rocks, subdivisions=1, radius=0.6 + random.random() * 0.7)
            for v in res['verts']:
                v.co = Vector((px + v.co.x, py + v.co.y, GROUND_Z + max(-0.1, v.co.z * 0.7)))
    box_uv(bm, 0.2)
    obj_from_bm('Water_pools', bm, M['water'])
    box_uv(rocks, 0.5)
    obj_from_bm('Pool_rocks', rocks, M['cliff'])
    crystal_cluster(0, 50, zt + 13 + 16 + 11 + 0.6, 2.4, 1)
    crystal_cluster(0, 33.9, zt + 6.2, 1.4, 3)

    # aqueduct on the right (as in the reference): two tiers of arches running away from the arena
    bm = bmesh.new()
    ang = math.radians(28)
    for z0, hh, span in ((zt - 9, 9.0, 6.0), (zt, 5.0, 3.0)):
        L = 42.0
        shape = Polygon([(0, 0), (L, 0), (L, hh), (0, hh)])
        for i in range(int(L / span)):
            cx = span * (i + 0.5)
            w = span * 0.6
            ah = hh * 0.6
            shape = shape.difference(Polygon([(cx - w / 2, -0.1)] + [(cx + w / 2 * math.cos(math.pi * k / 10), ah + w / 2 * math.sin(math.pi * k / 10)) for k in range(11)] + [(cx - w / 2, -0.1)]))
        sub = wall_with_holes(shape, 1.8, lambda px, pz, d, z0=z0: (30 + px * math.cos(ang), 44 + px * math.sin(ang) + d, z0 + pz))
        merge_into(bm, sub)
    bm.normal_update()
    box_uv(bm, 0.25)
    obj_from_bm('Aqueduct', bm, M['wall_light'])


def banner_plane(name, x, y, z_top, w, h, rot=0.0, coll_name='Scenery'):
    bm = bmesh.new()
    nx, ny = 6, 10
    rows = []
    c, s = math.cos(rot), math.sin(rot)
    for j in range(ny + 1):
        v = j / ny
        row = []
        for i in range(nx + 1):
            u = i / nx
            lx = (u - 0.5) * w
            ly = -0.02 + math.sin(u * math.pi * 2 + v * 2.0) * 0.06 * v
            row.append(bm.verts.new((x + lx * c - ly * s, y + lx * s + ly * c, z_top - v * h)))
        rows.append(row)
    for j in range(ny):
        for i in range(nx):
            bm.faces.new((rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1], rows[j][i]))
    bm.verts.index_update()
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            j, i = divmod(l.vert.index, nx + 1)
            l[uv].uv = (i / nx, 1 - j / ny)
    rod = bmesh.new()
    add_box(rod, x, y, z_top + 0.08, w + 0.4, 0.12, 0.12, rot)
    obj_from_bm(name + '_rod', rod, M['gold'], coll_name)
    return obj_from_bm(name, bm, M['banner'], coll_name)


def crystal_cluster(x, y, z, size, n, collection='Scenery', name='Crystals'):
    bm = bmesh.new()
    for k in range(n):
        a = random.random() * TAU
        d = 0 if k == 0 else size * (0.35 + random.random() * 0.25)
        cx, cy = x + d * math.cos(a), y + d * math.sin(a)
        h = size * (1.6 if k == 0 else 0.7 + random.random() * 0.6)
        r = size * (0.32 if k == 0 else 0.18 + random.random() * 0.1)
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=r, radius2=r * 0.85, depth=h)
        tip = bmesh.ops.create_cone(bm, cap_ends=False, segments=6, radius1=r * 0.85, radius2=0.0, depth=h * 0.35)
        tx = 0 if k == 0 else (random.random() - 0.5) * 0.6
        ty = 0 if k == 0 else (random.random() - 0.5) * 0.6
        for v in res['verts']:
            v.co.z += h / 2
        for v in tip['verts']:
            v.co.z += h + h * 0.175 - 0.001
        for v in res['verts'] + tip['verts']:
            zz = v.co.z
            v.co.x += zz * tx + cx
            v.co.y += zz * ty + cy
            v.co.z += z
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.001)
    return obj_from_bm(f'{name}_{len(bpy.data.objects)}', bm, M['crystal'], collection)


def sign_plate(name, x, y, z, w, h, rot=0.0, flip=False):
    bm = bmesh.new()
    c, s = math.cos(rot), math.sin(rot)
    uvs = ((1, 0), (0, 0), (0, 1), (1, 1)) if flip else ((0, 0), (1, 0), (1, 1), (0, 1))
    quad_uv_face(bm, [(x + px * c, y + px * s, pz) for px, pz in ((-w / 2, z - h / 2), (w / 2, z - h / 2), (w / 2, z + h / 2), (-w / 2, z + h / 2))], uvs)
    return obj_from_bm(name, bm, M['sign'])


# ================================================================= 4. bridge
def build_bridge():
    y0 = 27.0
    L, H, T = 46.0, 5.6, 2.2
    n = 8
    span = L / n
    bm = bmesh.new()
    vous = bmesh.new()
    for i in range(n + 1):
        px = -L / 2 + i * span
        pw = span * 0.38
        add_box(bm, px, y0 + T / 2, GROUND_Z + 0.6, pw + 0.6, T + 0.8, 1.2, bevel=0.1)
        add_box(bm, px, y0 + T / 2, (GROUND_Z + H) / 2, pw, T, H - GROUND_Z, bevel=0.08)
    for i in range(n):
        cx = -L / 2 + span * (i + 0.5)
        w = span * 0.62
        spring = 2.4 if i not in (3, 4) else 3.0
        outer = Polygon([(cx - span / 2, spring - 0.2), (cx + span / 2, spring - 0.2), (cx + span / 2, H), (cx - span / 2, H)])
        hole = Polygon([(cx - w / 2, spring - 0.3)] + [(cx + w / 2 * math.cos(math.pi * k / 16), spring + w / 2 * math.sin(math.pi * k / 16)) for k in range(17)])
        merge_into(bm, wall_with_holes(outer.difference(hole), T, lambda px, pz, d: (px, y0 + d, pz)))
        nb = 13
        for k in range(nb):
            a0 = math.pi * k / nb
            a1 = math.pi * (k + 1) / nb
            am = (a0 + a1) / 2
            rin, rout = w / 2, w / 2 + (0.75 if k == nb // 2 else 0.55)
            cxv = cx + math.cos(am) * (rin + rout) / 2
            czv = spring + math.sin(am) * (rin + rout) / 2
            res = bmesh.ops.create_cube(vous, size=1.0)
            ca, sa = math.cos(am), math.sin(am)
            for v in res['verts']:
                lx, ly, lz = v.co.x * (rout - rin), v.co.y * (T + 0.15), v.co.z * (w / 2 * (a1 - a0) * 0.92)
                v.co = Vector((cxv + lx * ca - lz * sa, y0 + T / 2 + ly, czv + lx * sa + lz * ca))
    add_box(bm, 0, y0 + T / 2, H + 0.12, L + 1.2, T + 0.6, 0.25, bevel=0.06)
    for i in range(int(L / 0.6)):
        bx = -L / 2 + 0.3 + i * 0.6
        if abs(bx) < 2.4:
            continue
        for yy in (y0 - 0.1, y0 + T + 0.1):
            add_cyl(bm, bx, yy, H + 0.25, 0.1, 0.13, 0.8, 6)
    for yy in (y0 - 0.1, y0 + T + 0.1):
        add_box(bm, 0, yy, H + 1.12, L, 0.32, 0.18, bevel=0.03)
    bm.normal_update()
    box_uv(bm, 0.28)
    obj_from_bm('Bridge', bm, M['wall_light'])
    box_uv(vous, 0.5)
    obj_from_bm('Bridge_voussoirs', vous, M['wall'])
    bw, br = bmesh.new(), bmesh.new()
    bwin = {'glow': bmesh.new(), 'dark': bmesh.new()}
    for x in (-L / 2 - 1.8, -11.5, 11.5, L / 2 + 1.8):
        tower(bw, br, bwin, x, y0 + T / 2, GROUND_Z, 2.0, H + 4.5 - GROUND_Z, 5.5, seg=14, warm=0.5)
    cyl_uv(br)
    box_uv(bw, 0.22)
    obj_from_bm('Bridge_towers', bw, M['wall'])
    obj_from_bm('Bridge_roofs', br, M['slate'])
    obj_from_bm('Bridge_windows', bwin['glow'], M['window'])
    obj_from_bm('Bridge_windows_dark', bwin['dark'], M['window_dark'])
    sign_plate('Gate_sign', 0, y0 - 0.08, H - 0.9, 4.2, 1.3)
    for x in (-11.5, 11.5):
        crystal_cluster(x, y0 + 1.1, H + 4.5 + 5.6 + 1.3, 0.9, 3)


# ================================================================= 5. pagoda stands, screens, banners
SEATS = []


def curved_roof(bm, L, W, D, z_eave, z_ridge, lift=0.9, nx=14, ny=6):
    """Pagoda roof: two curved slopes that sag in the middle and turn up at the corners."""
    for side in (-1, 1):
        grid = []
        for j in range(ny + 1):
            v = j / ny
            row = []
            for i in range(nx + 1):
                u = i / nx
                lx = (u - 0.5) * W * (1 - 0.12 * v)
                ly = side * (D / 2) * (1 - v)
                corner = (abs(u - 0.5) * 2) ** 3
                z = z_eave + (z_ridge - z_eave) * (v ** 0.7) + lift * corner * (1 - v) ** 2
                row.append(bm.verts.new((*L(lx, ly), z)))
            grid.append(row)
        for j in range(ny):
            for i in range(nx):
                q = (grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i])
                bm.faces.new(q if side > 0 else tuple(reversed(q)))
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            l[uv].uv = (l.vert.co.x * 0.35 + l.vert.co.y * 0.35, l.vert.co.z * 0.6)


def build_stands():
    for si, adeg in enumerate((30, 150, 195, 240, 300, 345)):
        a = math.radians(adeg)
        R = 24.0
        cx, cy = polar(R, a)
        rot = a + math.pi / 2
        W, D = 15.0, 6.5
        ox, oy = math.cos(a), math.sin(a)
        tx, ty = -oy, ox

        def L(lx, ly, cx=cx, cy=cy, tx=tx, ty=ty, ox=ox, oy=oy):
            return cx + tx * lx + ox * ly, cy + ty * lx + oy * ly
        zb = terrain_h(cx, cy)
        bw, bl, bg = bmesh.new(), bmesh.new(), bmesh.new()
        px, py = L(0, 0)
        add_box(bw, px, py, zb + 0.3, W + 1.2, D + 1.2, 0.9, rot, bevel=0.08)
        for t in range(4):
            px, py = L(0, -D / 2 + 0.8 + t * 1.45)
            add_box(bw, px, py, zb + 0.75 + t * 0.5, W, 1.45, 0.9 + t * 1.0, rot, bevel=0.04)
            for k in range(15):
                sx, sy = L(-W / 2 + 0.5 + k * (W - 1) / 14, -D / 2 + 0.8 + t * 1.45)
                SEATS.extend([round(sx, 2), round(zb + 1.2 + t * 1.0, 2), round(-sy, 2)])
        for lx in (-W / 2, -W / 4, 0, W / 4, W / 2):
            for ly in (-D / 2 - 0.3, D / 2 + 0.2):
                qx, qy = L(lx, ly)
                add_cyl(bl, qx, qy, zb + 0.7, 0.2, 0.18, 6.6, 10)
        for ly, zz in ((-D / 2 - 0.3, 7.1), (D / 2 + 0.2, 7.1), (-D / 2 - 0.3, 6.5)):
            qx, qy = L(0, ly)
            add_box(bl, qx, qy, zb + zz, W + 0.8, 0.32, 0.36, rot, bevel=0.03)
        for k in range(16):
            qx, qy = L(-W / 2 + k * W / 15, -D / 2 - 0.3)
            add_cyl(bl, qx, qy, zb + 0.7, 0.05, 0.05, 0.85, 6)
        qx, qy = L(0, -D / 2 - 0.3)
        add_box(bl, qx, qy, zb + 1.55, W, 0.1, 0.1, rot)
        px, py = L(0, D / 2 + 0.45)
        add_box(bw, px, py, zb + 3.8, W + 0.6, 0.35, 6.2, rot)
        bw.normal_update()
        box_uv(bw, 0.45)
        obj_from_bm(f'Stand_{si}', bw, M['wood'])
        box_uv(bl, 0.6)
        obj_from_bm(f'Stand_pillars_{si}', bl, M['lacquer'])
        br = bmesh.new()
        curved_roof(br, L, W + 3.6, D + 3.6, zb + 7.2, zb + 9.0, lift=1.0)
        curved_roof(br, L, W * 0.55, D * 0.6, zb + 9.4, zb + 10.6, lift=0.6, nx=8, ny=4)
        obj_from_bm(f'Stand_roof_{si}', br, M['roof_green'])
        qx, qy = L(0, 0)
        add_box(bg, qx, qy, zb + 9.05, W * 0.75, 0.3, 0.3, rot, bevel=0.05)
        add_box(bg, qx, qy, zb + 10.65, W * 0.4, 0.24, 0.24, rot, bevel=0.04)
        for side in (-1, 1):
            ex, ey = L(side * W * 0.38, 0)
            add_cyl(bg, ex, ey, zb + 10.6, 0.18, 0.02, 0.9, 6)
        obj_from_bm(f'Stand_ridge_{si}', bg, M['gold'])
        sx, sy = L(0, -D / 2 - 0.5)
        sign_plate(f'Stand_sign_{si}', sx, sy, zb + 6.1, 3.6, 1.0, rot, flip=True)
        bm = bmesh.new()
        add_box(bm, cx, cy, zb + 5, W + 4, D + 4, 10, rot)
        obj_from_bm(f'COL_cam_stand_{si}', bm, M['proxy'], 'Collision')


def build_screens_and_banners():
    for i, a_deg in enumerate((50, 130, 230, 310)):
        a = math.radians(a_deg)
        R = 21.5
        cx, cy = polar(R, a)
        rot = a + math.pi / 2
        W, H = 9.0, 4.6
        ox, oy = math.cos(a), math.sin(a)
        tx, ty = -oy, ox
        zb = terrain_h(cx, cy)
        bm = bmesh.new()
        add_box(bm, cx, cy, zb + 4.4 + H / 2, W + 0.7, 0.6, H + 0.7, rot, bevel=0.12)
        for lx in (-W / 3, W / 3):
            add_box(bm, cx + tx * lx + ox * 0.35, cy + ty * lx + oy * 0.35, zb + 2.3, 0.55, 0.55, 4.6, rot, bevel=0.05)
            add_box(bm, cx + tx * lx + ox * 0.35, cy + ty * lx + oy * 0.35, zb + 0.15, 1.4, 1.4, 0.3, rot, bevel=0.05)
        obj_from_bm(f'Screen_frame_{i}', bm, M['frame'])
        bm = bmesh.new()
        fx, fy = cx - ox * 0.32, cy - oy * 0.32
        quad_uv_face(bm, [(fx - tx * px, fy - ty * px, zb + pz) for px, pz in ((-W / 2, 4.4), (W / 2, 4.4), (W / 2, 4.4 + H), (-W / 2, 4.4 + H))])
        obj_from_bm(f'Screen_{i}', bm, M['screen'])
        for side in (-1, 1):
            lx = side * (W / 2 + 1.7)
            bx, by = fx - tx * lx, fy - ty * lx
            bmp = bmesh.new()
            add_cyl(bmp, bx + ox * 0.15, by + oy * 0.15, zb, 0.1, 0.08, 9.6, 8)
            add_cyl(bmp, bx + ox * 0.15, by + oy * 0.15, zb + 9.6, 0.16, 0.0, 0.4, 8)
            obj_from_bm(f'Banner_pole_{i}_{side}', bmp, M['gold'])
            banner_plane(f'Banner_{i}_{side}', bx, by, zb + 9.1, 1.9, 3.8, rot=a + math.pi / 2 + math.pi)


# ================================================================= 6. statues and cherry trees
def build_statues():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=FOX_GLB)
    imported = [o for o in bpy.data.objects if o not in before]
    arm = next(o for o in imported if o.type == 'ARMATURE')
    mesh = max((o for o in imported if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
    act = bpy.data.actions.get('box_01')
    ad = arm.animation_data or arm.animation_data_create()
    ad.action = act
    if act.slots:
        ad.action_slot = act.slots[0]
    scene.frame_set(4)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(mesh.evaluated_get(dg), depsgraph=dg)
    me.transform(mesh.matrix_world)
    src = next(im for im in bpy.data.images if 'BaseColor' in im.name)
    tmp = os.path.join(TEX, '_fox_base.png')
    src.filepath_raw = tmp
    src.file_format = 'PNG'
    src.save()
    from PIL import Image
    import numpy as np
    arr = np.asarray(Image.open(tmp).convert('RGB')).astype(np.float64) / 255
    lum = arr @ np.array([0.3, 0.55, 0.15])
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    glow = ((g > r * 1.25) & (g > b * 1.35) & (g > 0.35)).astype(np.float64)
    stone = np.clip(0.42 + lum * 0.5, 0, 1)
    Image.fromarray((np.stack([stone * 0.95, stone * 0.96, stone * 1.0], -1) * 255).astype(np.uint8)).save(os.path.join(TEX, 'statue_stone.png'))
    Image.fromarray((np.stack([glow * 0.65, glow, glow * 0.12], -1) * 255).astype(np.uint8)).save(os.path.join(TEX, 'statue_glow.png'))
    os.remove(tmp)
    mat = material('statue_stone', tex='statue_stone.png', rough=0.92, emis_tex='statue_glow.png', emis_strength=2.2)
    me.materials.clear()
    me.materials.append(mat)
    for o in imported:
        bpy.data.objects.remove(o, do_unlink=True)
    base = bpy.data.objects.new('statue_src', me)
    scene.collection.objects.link(base)
    lods = {}
    for lod, ratio in (('LOD0', 0.45), ('LOD1', 0.1)):
        ob = base.copy()
        ob.data = me.copy()
        scene.collection.objects.link(ob)
        ob.modifiers.new('dec', 'DECIMATE').ratio = ratio
        dg = bpy.context.evaluated_depsgraph_get()
        lods[lod] = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
        bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.objects.remove(base, do_unlink=True)
    zs = [v.co.z for v in me.vertices]
    scale = 11.0 / (max(zs) - min(zs))
    for side, x in (('L', -24.0), ('R', 24.0)):
        y = 24.0
        zb = terrain_h(x, y)
        for lod, m2 in lods.items():
            ob = bpy.data.objects.new(f'Statue_{side}_{lod}', m2)
            ob.scale = (scale, scale, scale)
            ob.location = (x, y, zb + 4.65 - min(zs) * scale)
            ob.rotation_euler = (0, 0, math.atan2(-y, -x) + math.pi / 2)
            link(ob)
        bm = bmesh.new()
        rz = math.atan2(-y, -x)
        add_box(bm, x, y, zb + 0.4, 9.5, 9.5, 0.8, rz, bevel=0.12)
        add_box(bm, x, y, zb + 1.2, 8.2, 8.2, 0.8, rz, bevel=0.1)
        add_box(bm, x, y, zb + 3.0, 7, 7, 2.8, rz, bevel=0.15)
        add_box(bm, x, y, zb + 4.5, 7.6, 7.6, 0.3, rz, bevel=0.06)
        box_uv(bm, 0.35)
        obj_from_bm(f'Statue_pedestal_{side}', bm, M['wall_light'])
        crystal_cluster(x + (5.5 if x < 0 else -5.5), y - 3, zb, 1.5, 4)
        bm = bmesh.new()
        add_box(bm, x, y, zb + 8, 9.5, 9.5, 16)
        obj_from_bm(f'COL_cam_statue_{side}', bm, M['proxy'], 'Collision')
    print('statue tris LOD0', sum(len(p.vertices) - 2 for p in lods['LOD0'].polygons))


def branch(bm, p0, d, length, r0, depth, tips):
    """Recursive tapered branch; collects the canopy tip positions."""
    p = Vector(p0)
    dirv = Vector(d).normalized()
    r = r0
    for _ in range(4):
        seg_len = length / 4
        nd = (dirv + Vector((random.uniform(-0.25, 0.25), random.uniform(-0.25, 0.25), random.uniform(-0.05, 0.15)))).normalized()
        q = p + nd * seg_len
        res = bmesh.ops.create_cone(bm, cap_ends=False, segments=7, radius1=r, radius2=r * 0.8, depth=seg_len * 1.08)
        rotq = Vector((0, 0, 1)).rotation_difference(nd)
        mid = (p + q) / 2
        for v in res['verts']:
            v.co = mid + rotq @ v.co
        p, dirv, r = q, nd, r * 0.8
    if depth > 0:
        for _ in range(2 + (depth > 1)):
            ang = random.random() * TAU
            nd = (dirv * 0.7 + Vector((math.cos(ang), math.sin(ang), 0.35)) * 0.7).normalized()
            branch(bm, p, nd, length * 0.62, r, depth - 1, tips)
    else:
        tips.append(p.copy())


def build_trees():
    spots = [(-150, 20.0), (-120, 21.0), (-60, 20.0), (-30, 20.5), (10, 19.6), (170, 19.6), (130, 27), (48, 28), (-95, 28), (215, 28), (265, 19.2), (320, 19.2), (75, 33), (-15, 31)]
    bt, cards, cores, col = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    uv = cards.loops.layers.uv.verify()
    for adeg, r in spots:
        a = math.radians(adeg)
        x, y = polar(r, a)
        z = terrain_h(x, y) - 0.1
        tips = []
        scale = 0.85 + random.random() * 0.35
        branch(bt, (x, y, z), Vector((random.uniform(-0.2, 0.2), random.uniform(-0.2, 0.2), 1)), 3.6 * scale, 0.42 * scale, 2, tips)
        for t in tips:
            res = bmesh.ops.create_icosphere(cores, subdivisions=2, radius=0.6 * scale)
            for v in res['verts']:
                v.co = t + Vector((v.co.x * 1.2, v.co.y * 1.2, v.co.z * 0.8))
            for _ in range(14):
                c = t + Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-0.5, 0.8))) * 1.25 * scale
                s = (1.3 + random.random() * 0.8) * scale
                ang = random.random() * math.pi
                for k in range(2):
                    aa = ang + k * math.pi / 2
                    dx, dy = math.cos(aa) * s / 2, math.sin(aa) * s / 2
                    f = cards.faces.new([cards.verts.new(p) for p in ((c.x - dx, c.y - dy, c.z - s / 2), (c.x + dx, c.y + dy, c.z - s / 2), (c.x + dx, c.y + dy, c.z + s / 2), (c.x - dx, c.y - dy, c.z + s / 2))])
                    for l, q in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
                        l[uv].uv = q
                f = cards.faces.new([cards.verts.new((c.x + px * s / 2, c.y + py * s / 2, c.z + 0.2)) for px, py in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
                for l, q in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
                    l[uv].uv = q
        add_box(col, x, y, z + 3.5, 1.6, 1.6, 7.0)
    bt.normal_update()
    uvb = bt.loops.layers.uv.verify()
    for f in bt.faces:
        for l in f.loops:
            l[uvb].uv = (math.atan2(l.vert.co.y, l.vert.co.x) * 2 + l.vert.co.x * 0.5, l.vert.co.z * 0.6)
    obj_from_bm('Trees_trunks', bt, M['bark'], smooth=True)
    obj_from_bm('Trees_blossom_core', cores, M['blossom_core'], smooth=True)
    obj_from_bm('Trees_blossom', cards, M['blossom'])
    obj_from_bm('COL_cam_trees', col, M['proxy'], 'Collision')


# ================================================================= 7. gameplay markers
def build_gameplay():
    empty('SPAWN_P1', (0, -5.5, FLOOR_Z))
    empty('SPAWN_P2', (0, 5.5, FLOOR_Z))
    for i, adeg in enumerate((45, 135, 225, 315)):
        x, y = polar(12.2, math.radians(adeg))
        crystal_cluster(x, y, FLOOR_Z, 0.75, 4, collection='Gameplay', name=f'BREAK_{i}')
        empty(f'OBST_{i}', (x, y, FLOOR_Z), {'r': 0.95, 'breakable': 1, 'hp': 3})
    c = empty('CROWD', (0, 0, 0))
    c['seats'] = json.dumps(SEATS)


build_battlefield()
build_grounds()
build_castle()
build_bridge()
build_stands()
build_screens_and_banners()
build_statues()
build_trees()
build_gameplay()

for o in list(bpy.data.objects):
    if o.name.startswith('BREAK_'):
        o.name = f"BREAK_{o.name.split('_')[1]}"

tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('COL_') and 'LOD1' not in o.name)
print('objects', len(bpy.data.objects), 'visible triangles (LOD0)', tris, 'materials', len(bpy.data.materials))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'fox_arena.blend'))
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT_DIR, 'fox_arena.glb'),
    export_format='GLB',
    export_yup=True,
    export_apply=True,
    export_extras=True,
    export_image_format='WEBP',
    export_image_quality=85,
    export_materials='EXPORT',
    export_vertex_color='ACTIVE',
    export_cameras=False,
    export_lights=False,
    export_animations=False,
)
print('exported', os.path.getsize(os.path.join(OUT_DIR, 'fox_arena.glb')) // 1024, 'KB')
