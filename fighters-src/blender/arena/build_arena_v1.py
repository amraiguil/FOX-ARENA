"""Builds the FOX Fighters 360 arena as real 3D geometry and exports it for Three.js.

Run headless with the bpy module (Blender 5.3):
    python3 blender/arena/make_textures.py
    python3 blender/arena/build_arena.py
Output: public/assets/arenas/fox_arena/fox_arena.glb (+ blender/arena/fox_arena.blend)

Blender is Z-up; the glTF export converts to Y-up (Blender +Y becomes three.js -Z).
The castle side is Blender +Y, so it is three.js -Z ("north").

Node naming contract with src/arena3d/arena-world.ts:
  COL_walk            walkable floor (flat disc, top at FLOOR_Z)
  COL_cam_*           invisible proxies the camera must not pass through
  OBST_*              empties: round obstacles inside the arena, extras {r, breakable}
  BREAK_*             visible breakable props, paired by suffix with OBST_*
  SPAWN_P1 / SPAWN_P2 empties: fighter start points
  CROWD               empty: extras.seats = flat [x,y,z,...] spectator positions (three.js axes)
  Waterfall*, Water*  surfaces animated by a shader in three.js
  materials neon*/crystal* are emissive and drive the bloom
"""
import math
import os
import random

import bpy  # noqa: E402  (bpy must be imported before bmesh/mathutils)
import bmesh
from mathutils import Vector
from shapely.geometry import Polygon

ROOT = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(ROOT, 'tex')
GAME = os.path.normpath(os.path.join(ROOT, '..', '..'))
OUT_DIR = os.path.join(GAME, 'public', 'assets', 'arenas', 'fox_arena')
FOX_GLB = os.path.join(GAME, 'public', 'assets', 'characters', 'fox', 'fox.glb')
os.makedirs(OUT_DIR, exist_ok=True)

random.seed(11)
FLOOR_Z = 0.065
ARENA_R = 14.0          # inner edge of the metal band = the fighters' boundary
BAND_R = 15.2           # outer edge of the stone platform
TAU = math.pi * 2

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'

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
        if alpha_tex is False and emis_tex:
            pass
    return m


NEON = (0.62, 1.0, 0.08)
M = {
    'grout': material('stone_grout', (0.09, 0.085, 0.08), rough=0.95),
    'paver': material('stone_paver', tex='stone_paver.png', rough=0.9),
    'dark': material('stone_dark', tex='stone_dark.png', rough=0.8),
    'band': material('metal_band', tex='metal.png', rough=0.45, metal=0.7),
    'neon': material('neon_green', (0.3, 0.5, 0.04), rough=0.4, emis=NEON, emis_strength=3.0),
    'neon_dim': material('neon_dash', (0.3, 0.45, 0.05), rough=0.4, emis=(0.85, 0.95, 0.15), emis_strength=2.0),
    'emblem': material('neon_emblem', (0.05, 0.05, 0.05), tex='emblem.png', emis_tex='emblem.png', emis_strength=3.0, alpha_tex=True),
    'grass': material('grass', tex='grass.png', rough=1.0),
    'rock': material('rock_moss', tex='rock_moss.png', rough=0.95),
    'wall': material('stone_wall', tex='stone_wall.png', rough=0.9),
    'slate': material('roof_slate', (0.16, 0.18, 0.24), rough=0.7),
    'roof': material('roof_green', tex='roof.png', rough=0.8),
    'wood': material('wood', tex='wood.png', rough=0.85),
    'bark': material('bark', tex='bark.png', rough=1.0),
    'blossom': material('blossom', tex='blossom.png', rough=0.9),
    'banner': material('banner_fox', tex='banner.png', rough=0.8, emis_tex='banner.png', emis_strength=0.6, alpha_tex=True),
    'screen': material('screen_fox', (0.05, 0.05, 0.05), tex='screen.png', emis_tex='screen.png', emis_strength=1.6),
    'sign': material('sign_fox', tex='sign_fox.png', emis_tex='sign_fox.png', emis_strength=1.2),
    'frame': material('metal_frame', (0.06, 0.06, 0.07), rough=0.4, metal=0.8),
    'crystal': material('crystal_green', (0.25, 0.75, 0.12), rough=0.15, emis=(0.45, 1.0, 0.1), emis_strength=2.5),
    'water': material('Water_pool', (0.25, 0.55, 0.75), tex='water.png', rough=0.1),
    'fall': material('Waterfall_mat', (0.85, 0.93, 1.0), tex='water.png', rough=0.2),
    'mountain': material('mountain_far', (0.32, 0.42, 0.58), rough=1.0),
    'proxy': material('collision_proxy', (1, 0, 1), rough=1.0),
}


# ----------------------------------------------------------------- mesh helpers
def link(ob, collection='Scenery'):
    coll(collection).objects.link(ob)
    return ob


def obj_from_bm(name, bm, mat, collection='Scenery', smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if isinstance(mat, (list, tuple)):
        for m in mat:
            me.materials.append(m)
    elif mat is not None:
        me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = smooth
    ob = bpy.data.objects.new(name, me)
    return link(ob, collection)


def box_uv(bm, scale=0.5, offset=(0.0, 0.0)):
    """World-space box projection UVs (texture repeats every 1/scale metres)."""
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            c = l.vert.co
            if ax == 2:
                u, v = c.x, c.y
            elif ax == 0:
                u, v = c.y, c.z
            else:
                u, v = c.x, c.z
            l[uv].uv = (u * scale + offset[0], v * scale + offset[1])


def add_box(bm, cx, cy, cz, sx, sy, sz, rot=0.0):
    r = bmesh.ops.create_cube(bm, size=1.0)
    vs = r['verts']
    for v in vs:
        x, y, z = v.co.x * sx, v.co.y * sy, v.co.z * sz
        c, s = math.cos(rot), math.sin(rot)
        v.co = Vector((cx + x * c - y * s, cy + x * s + y * c, cz + z))
    return vs


def add_cyl(bm, cx, cy, z0, r1, r2, h, seg=16, cap=True):
    r = bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h)
    for v in r['verts']:
        v.co.x += cx
        v.co.y += cy
        v.co.z += z0 + h / 2
    return r['verts']


def annulus(bm, r0, r1, z0, z1, seg=128, a0=0.0, a1=TAU):
    """Solid ring sector from radius r0 to r1, bottom z0, top z1."""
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
            if r0 == 0 and i in (3,):
                continue
            bm.faces.new((A[i], B[i], B[j], A[j]))
    if not full:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])


def disc(bm, r, z, seg=96):
    vs = [bm.verts.new((r * math.cos(TAU * k / seg), r * math.sin(TAU * k / seg), z)) for k in range(seg)]
    bm.faces.new(vs)


def poly_extrude(bm, poly, z0, z1, map_xy=lambda x, y: (x, y)):
    """Extrude a shapely polygon (with holes) between z0 and z1, triangulated."""
    from shapely import constrained_delaunay_triangles
    tris = constrained_delaunay_triangles(poly)
    for t in tris.geoms:
        pts = list(t.exterior.coords)[:3]
        top = [bm.verts.new((*map_xy(x, y), z1)) for x, y in pts]
        bot = [bm.verts.new((*map_xy(x, y), z0)) for x, y in reversed(pts)]
        try:
            bm.faces.new(top)
            bm.faces.new(bot)
        except ValueError:
            pass
    rings = [poly.exterior] + list(poly.interiors)
    for ring in rings:
        cs = list(ring.coords)
        for (x0, y0), (x1, y1) in zip(cs[:-1], cs[1:]):
            a, b = map_xy(x0, y0), map_xy(x1, y1)
            bm.faces.new((bm.verts.new((*a, z0)), bm.verts.new((*b, z0)), bm.verts.new((*b, z1)), bm.verts.new((*a, z1))))


def empty(name, loc, extras=None, collection='Gameplay'):
    ob = bpy.data.objects.new(name, None)
    ob.location = loc
    ob.empty_display_size = 0.5
    for k, v in (extras or {}).items():
        ob[k] = v
    return link(ob, collection)


def polar(r, a):
    return r * math.cos(a), r * math.sin(a)


# angle convention: +Y (castle) is a = 90 degrees
NORTH = math.pi / 2


def facing_center(x, y):
    """Z rotation so an object's local -Y axis points at the arena centre."""
    return math.atan2(-y, -x) - (-math.pi / 2)


# ================================================================= 1. battlefield
def build_battlefield():
    # grout base slab under the pavers (the dark lines between stones)
    bm = bmesh.new()
    annulus(bm, 0.0001, BAND_R, -0.6, 0.0, seg=128)
    box_uv(bm, 0.4)
    obj_from_bm('Floor_base', bm, M['grout'])

    # concentric rings of real stone pavers, each a separate raised block with its own UV patch
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    r = 4.35
    count = 0
    while r < ARENA_R - 0.05:
        w = min(0.72, ARENA_R - 0.05 - r)
        mid = r + w / 2
        n = max(8, int(round(TAU * mid / 0.78)))
        off = random.random() * TAU
        for k in range(n):
            a0 = off + TAU * k / n + 0.035 / mid
            a1 = off + TAU * (k + 1) / n - 0.035 / mid
            top = FLOOR_Z - 0.004 + random.random() * 0.01
            r0, r1 = r + 0.03, r + w - 0.03
            pts = []
            for rr, aa in ((r0, a0), (r1, a0), (r1, a1), (r0, a1)):
                pts.append((rr * math.cos(aa), rr * math.sin(aa)))
            # slightly bevelled top: inset ring
            cx = sum(p[0] for p in pts) / 4
            cy = sum(p[1] for p in pts) / 4
            inner = [(cx + (x - cx) * 0.94, cy + (y - cy) * 0.94) for x, y in pts]
            bot = [bm.verts.new((x, y, 0.0)) for x, y in pts]
            edge = [bm.verts.new((x, y, top - 0.012)) for x, y in pts]
            tv = [bm.verts.new((x, y, top)) for x, y in inner]
            for i in range(4):
                j = (i + 1) % 4
                bm.faces.new((bot[i], bot[j], edge[j], edge[i]))
                bm.faces.new((edge[i], edge[j], tv[j], tv[i]))
            f = bm.faces.new(tv)
            # random patch of the stone texture per paver (natural colour variation)
            ou, ov, rot = random.random() * 4, random.random() * 4, random.random() * TAU
            c, s = math.cos(rot), math.sin(rot)
            for l in f.loops:
                x, y = l.vert.co.x - cx, l.vert.co.y - cy
                l[uv].uv = (ou + (x * c - y * s) * 0.45, ov + (x * s + y * c) * 0.45)
            count += 1
        r += w
    # UVs for the side faces
    for f in bm.faces:
        if abs(f.normal.z) < 0.5:
            for l in f.loops:
                l[uv].uv = (l.vert.co.x * 0.45 + l.vert.co.z, l.vert.co.y * 0.45)
    obj_from_bm('Floor_pavers', bm, M['paver'])
    print('pavers', count)

    # centre: dark slate disc with the FOX emblem decal and neon rings
    bm = bmesh.new()
    annulus(bm, 0.0001, 4.35, 0.0, FLOOR_Z - 0.002, seg=96)
    box_uv(bm, 0.35)
    obj_from_bm('Floor_center', bm, M['dark'])

    bm = bmesh.new()
    s = 2.75  # emblem half-size (the emblem texture spans 0.84 of its square)
    vs = [bm.verts.new((x * s, y * s, FLOOR_Z + 0.003)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.verify()
    for l, (u, v) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        l[uv].uv = (u, v)
    obj_from_bm('Floor_emblem', bm, M['emblem'])

    bm = bmesh.new()
    annulus(bm, 3.35, 3.5, FLOOR_Z - 0.01, FLOOR_Z + 0.008, seg=128)  # inner neon ring
    annulus(bm, 13.86, 13.98, FLOOR_Z - 0.01, FLOOR_Z + 0.008, seg=192)  # outer neon ring
    obj_from_bm('Neon_rings', bm, M['neon'])

    # dashed light ring around the emblem (as in the reference)
    bm = bmesh.new()
    for k in range(24):
        a = TAU * k / 24
        annulus(bm, 3.72, 4.05, FLOOR_Z - 0.01, FLOOR_Z + 0.006, seg=192, a0=a + 0.04, a1=a + TAU / 24 - 0.06)
    obj_from_bm('Neon_dashes', bm, M['neon_dim'])

    # metal band with marker lights around the battlefield edge (the boundary)
    bm = bmesh.new()
    annulus(bm, ARENA_R, BAND_R, -0.2, FLOOR_Z + 0.025, seg=192)
    box_uv(bm, 0.5)
    obj_from_bm('Arena_band', bm, M['band'])
    bm = bmesh.new()
    for k in range(64):
        a = TAU * k / 64
        annulus(bm, 14.35, 14.85, FLOOR_Z + 0.02, FLOOR_Z + 0.03, seg=640, a0=a, a1=a + 0.025)
    obj_from_bm('Neon_markers', bm, M['neon_dim'])

    # walkable collision floor + boundary data
    bm = bmesh.new()
    disc(bm, ARENA_R + 0.4, FLOOR_Z, seg=64)
    ob = obj_from_bm('COL_walk', bm, M['proxy'], collection='Collision')
    ob['boundary_r'] = ARENA_R - 0.45
    ob['floor_y'] = FLOOR_Z


# ================================================================= 2. grounds
def noise2(x, y, seed=0):
    return (math.sin(x * 0.37 + seed) * math.cos(y * 0.29 - seed * 0.7) + math.sin(x * 0.11 + y * 0.13 + seed * 1.3)) * 0.5


def build_grounds():
    # grass terrain ring with gentle mounds, sloping down to the stone platform edge
    bm = bmesh.new()
    rings, seg = 26, 120
    rr = [BAND_R + (90 - BAND_R) * (i / (rings - 1)) ** 1.8 for i in range(rings)]
    grid = []
    for i, r in enumerate(rr):
        row = []
        for k in range(seg):
            a = TAU * k / seg
            x, y = polar(r, a)
            z = -0.04 if i == 0 else 0.05 + max(0.0, noise2(x, y, 3)) * min(1.0, (r - BAND_R) / 12) * 1.4
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    for i in range(rings - 1):
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new((grid[i][k], grid[i][j], grid[i + 1][j], grid[i + 1][k]))
    bm.normal_update()
    box_uv(bm, 0.25)
    obj_from_bm('Ground_grass', bm, M['grass'], smooth=True)

    # scattered rocks (low-poly, jittered icospheres) on the grass, never on the battlefield
    bm = bmesh.new()
    placed = 0
    while placed < 46:
        r = BAND_R + 1.0 + random.random() * 14
        a = random.random() * TAU
        if abs(((a - NORTH + math.pi) % TAU) - math.pi) < 0.5 and r > 22:
            continue
        x, y = polar(r, a)
        res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.35 + random.random() * 0.8)
        sx, sy, sz = 1 + random.random() * 0.6, 1 + random.random() * 0.6, 0.45 + random.random() * 0.4
        for v in res['verts']:
            j = 1 + (random.random() - 0.5) * 0.35
            v.co = Vector((x + v.co.x * sx * j, y + v.co.y * sy * j, 0.05 + max(-0.1, v.co.z) * sz * j))
        placed += 1
    box_uv(bm, 0.6)
    obj_from_bm('Rocks', bm, M['rock'])

    # distant mountain ring (horizon silhouette)
    bm = bmesh.new()
    seg = 64
    base, peak = [], []
    for k in range(seg):
        a = TAU * k / seg
        h = 18 + 22 * (0.5 + 0.5 * noise2(math.cos(a) * 9, math.sin(a) * 9, 5)) + random.random() * 8
        base.append(bm.verts.new((*polar(170, a), -2)))
        peak.append(bm.verts.new((*polar(185, a + 0.02), h)))
    for k in range(seg):
        j = (k + 1) % seg
        bm.faces.new((base[k], base[j], peak[j], peak[k]))
    obj_from_bm('Mountains_far', bm, M['mountain'])


# ================================================================= 3. castle, cliff, waterfalls
def tower(bm_wall, bm_roof, x, y, z0, r, h, roof_h, seg=12, crenel=False):
    add_cyl(bm_wall, x, y, z0, r, r * 0.96, h, seg)
    if crenel:
        add_cyl(bm_wall, x, y, z0 + h, r * 1.12, r * 1.12, 0.5, seg)
        for k in range(seg):
            a = TAU * k / seg
            add_box(bm_wall, x + r * 1.08 * math.cos(a), y + r * 1.08 * math.sin(a), z0 + h + 0.75, 0.35, 0.35, 0.5, a)
    else:
        add_cyl(bm_roof, x, y, z0 + h, r * 1.18, 0.02, roof_h, seg)


def build_castle():
    # ---- cliff: a displaced wall of rock the castle stands on
    bm = bmesh.new()
    nx, nz = 56, 18
    W, Hc = 96.0, 23.0
    verts = []
    for j in range(nz + 1):
        row = []
        for i in range(nx + 1):
            u, v = i / nx, j / nz
            x = -W / 2 + u * W
            z = -1 + v * Hc
            bulge = (math.sin(x * 0.45) * 0.8 + math.sin(x * 1.7 + z * 0.9) * 0.45 + math.cos(z * 1.3 + x * 0.3) * 0.5)
            y = 40 + bulge + (1 - v) * 3.5 + abs(x) * 0.12
            row.append(bm.verts.new((x, y, z)))
        verts.append(row)
    for j in range(nz):
        for i in range(nx):
            bm.faces.new((verts[j][i], verts[j][i + 1], verts[j + 1][i + 1], verts[j + 1][i]))
    # flat mossy top going back
    back = [bm.verts.new((-W / 2 + i / nx * W, 70, Hc - 1)) for i in range(nx + 1)]
    for i in range(nx):
        bm.faces.new((verts[nz][i], back[i], back[i + 1], verts[nz][i + 1]))
    bm.normal_update()
    box_uv(bm, 0.12)
    obj_from_bm('Cliff', bm, M['rock'], smooth=True)

    zt = Hc - 1  # castle base height on the plateau
    bw, br = bmesh.new(), bmesh.new()
    # main keep on the plateau
    add_box(bw, 0, 52, zt + 6, 12, 10, 12)
    tower(bw, br, 0, 52, zt + 12, 3.0, 10, 7)
    tower(bw, br, -5, 48, zt, 1.8, 20, 5)
    tower(bw, br, 5, 48, zt, 1.8, 20, 5)
    tower(bw, br, -7.5, 56, zt, 1.5, 16, 4.5)
    tower(bw, br, 7.5, 56, zt, 1.5, 16, 4.5)
    # wings of towers left and right along the cliff top
    for sgn in (-1, 1):
        for k in range(7):
            x = sgn * (12 + k * 5.2)
            y = 47 + (k % 2) * 4 + random.random() * 2
            h = 8 + random.random() * 9 - k * 0.6
            tower(bw, br, x, y, zt, 1.1 + random.random() * 0.7, h, 3 + random.random() * 2)
            add_box(bw, x - sgn * 2.6, y, zt + 3, 5.2, 1.2, 6)  # curtain wall
    box_uv(bw, 0.25)
    obj_from_bm('Castle_walls', bw, M['wall'])
    box_uv(br, 0.3)
    obj_from_bm('Castle_roofs', br, M['slate'])

    # ---- central gate tower in front of the cliff, between the waterfalls (carries the big banner)
    bm = bmesh.new()
    add_box(bm, 0, 37.5, (zt + 5) / 2, 9, 7, zt + 5)
    for i in range(5):
        add_box(bm, -3.6 + i * 1.8, 34.2, zt + 5.6, 0.9, 0.7, 1.2)
    box_uv(bm, 0.25)
    obj_from_bm('Gate_tower', bm, M['wall'])
    banner_plane('Banner_tower', 0, 33.85, zt - 1, 6.0, 10.5)

    # ---- waterfalls (animated in three.js) and the pools under them
    for name, x in (('Waterfall_L', -13.5), ('Waterfall_R', 13.5)):
        bm = bmesh.new()
        segs = 10
        rows = []
        for j in range(segs + 1):
            v = j / segs
            z = zt + 0.5 - v * (zt + 1.2)
            y = 38.6 - math.sin(v * math.pi * 0.5) * 2.2 - v * 0.6
            rows.append([bm.verts.new((x + dx, y, z)) for dx in (-3.4, 3.4)])
        for j in range(segs):
            bm.faces.new((rows[j][0], rows[j][1], rows[j + 1][1], rows[j + 1][0]))
        uv = bm.loops.layers.uv.verify()
        for f in bm.faces:
            for l in f.loops:
                l[uv].uv = ((l.vert.co.x - x) / 6.8 + 0.5, (l.vert.co.z) / zt)
        obj_from_bm(name, bm, M['fall'])
    bm = bmesh.new()
    for x in (-13.5, 13.5):
        vs = [bm.verts.new((x + 7 * math.cos(TAU * k / 32), 35.5 + 3.2 * math.sin(TAU * k / 32), 0.0)) for k in range(32)]
        bm.faces.new(vs)
    box_uv(bm, 0.2)
    obj_from_bm('Water_pools', bm, M['water'])

    # glowing crystal crowning the keep
    crystal_cluster(0, 52, zt + 22, 2.6, 1)
    crystal_cluster(0, 34.0, zt + 6.3, 1.4, 3)


def banner_plane(name, x, y, z_top, w, h, rot=0.0, coll_name='Scenery'):
    """Cloth banner (subdivided, gently waved), faces -Y (toward the arena) before rotation."""
    bm = bmesh.new()
    nx, ny = 6, 10
    rows = []
    for j in range(ny + 1):
        v = j / ny
        row = []
        for i in range(nx + 1):
            u = i / nx
            lx = (u - 0.5) * w
            wave = math.sin(u * math.pi * 2 + v * 2.0) * 0.05 * v
            c, s = math.cos(rot), math.sin(rot)
            ly = -0.02 + wave
            row.append(bm.verts.new((x + lx * c - ly * s, y + lx * s + ly * c, z_top - v * h)))
        rows.append(row)
    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1], rows[j][i]))
    uv = bm.loops.layers.uv.verify()
    for j in range(ny + 1):
        pass
    for f in bm.faces:
        for l in f.loops:
            # recover grid coords from the vertex index layout
            idx = l.vert.index
            j, i = divmod(idx, nx + 1)
            l[uv].uv = (i / nx, 1 - j / ny)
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
        tilt_x = 0 if k == 0 else (random.random() - 0.5) * 0.6
        tilt_y = 0 if k == 0 else (random.random() - 0.5) * 0.6
        for v in res['verts']:
            v.co.z += h / 2
        for v in tip['verts']:
            v.co.z += h + h * 0.175 - 0.001
        for v in res['verts'] + tip['verts']:
            zz = v.co.z
            v.co.x += zz * tilt_x
            v.co.y += zz * tilt_y
            v.co.x += cx
            v.co.y += cy
            v.co.z += z
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.001)
    return obj_from_bm(f'{name}_{len(bpy.data.objects)}', bm, M['crystal'], collection)


# ================================================================= 4. bridge with arches
def build_bridge():
    """Arched stone bridge-wall between the arena and the waterfalls, with towers and the FOX gate."""
    y0 = 27.0
    L, H, T = 44.0, 7.5, 2.2
    outer = Polygon([(-L / 2, 0), (L / 2, 0), (L / 2, H), (-L / 2, H)])
    holes = []
    n = 8
    span = L / n
    for i in range(n):
        cx = -L / 2 + span * (i + 0.5)
        w = span * 0.62
        hh = 3.6 if i not in (3, 4) else 4.4
        arch = Polygon([(cx - w / 2, 0)] + [(cx + w / 2 * math.cos(math.pi * k / 12), hh + w / 2 * math.sin(math.pi * k / 12)) for k in range(13)] + [(cx - w / 2, 0)])
        holes.append(arch)
    shape = outer
    for hpoly in holes:
        shape = shape.difference(hpoly)
    bm = bmesh.new()
    geoms = shape.geoms if hasattr(shape, 'geoms') else [shape]
    for g in geoms:
        # wall in the XZ plane at depth y0..y0+T
        poly_extrude(bm, g, y0, y0 + T, map_xy=lambda x, z: (x, z))
    # poly_extrude builds in (x, y) with height in z; swap y/z for a vertical wall
    for v in bm.verts:
        x, yy, zz = v.co.x, v.co.y, v.co.z
        v.co = Vector((x, zz, yy))
    # parapet blocks and towers
    for i in range(23):
        add_box(bm, -L / 2 + 1 + i * 1.9, y0 + T / 2, H + 0.45, 0.9, T, 0.9)
    for x in (-L / 2 - 1.5, -11, 11, L / 2 + 1.5):
        add_box(bm, x, y0 + T / 2, (H + 3.5) / 2, 3.2, 3.2, H + 3.5)
        for k in range(4):
            add_box(bm, x - 1.2 + k * 0.8, y0 - 0.3 + T / 2 - 1.6 + 0.2, H + 4.0, 0.5, 0.5, 0.9)
    bm.normal_update()
    box_uv(bm, 0.3)
    obj_from_bm('Bridge', bm, M['wall'])
    # the FOX plate over the central arches
    sign_plate('Gate_sign', 0, y0 - 0.06, H - 0.6, 4.2, 1.3)
    for x in (-11, 11):
        crystal_cluster(x, y0 + 1.1, H + 3.5, 1.1, 3)


def sign_plate(name, x, y, z, w, h, rot=0.0):
    bm = bmesh.new()
    c, s = math.cos(rot), math.sin(rot)
    pts = [(-w / 2, z - h / 2), (w / 2, z - h / 2), (w / 2, z + h / 2), (-w / 2, z + h / 2)]
    vs = [bm.verts.new((x + px * c, y + px * s, pz)) for px, pz in pts]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.verify()
    for l, q in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        l[uv].uv = q
    return obj_from_bm(name, bm, M['sign'])


# ================================================================= 5. stands, screens, banners
SEATS = []


def build_stands():
    """Pagoda-roofed spectator stands all around the arena (except the castle side)."""
    angles = [math.radians(a) for a in (30, 150, 195, 240, 300, 345)]
    for si, a in enumerate(angles):
        R = 23.5
        cx, cy = polar(R, a)
        rot = a + math.pi / 2  # stand's local X runs along the circle
        W, D = 14.0, 6.0
        bm_w, bm_r, bm_s = bmesh.new(), bmesh.new(), bmesh.new()

        def L(lx, ly):
            # local (along, outward) -> world
            ox, oy = math.cos(a), math.sin(a)
            tx, ty = -oy, ox
            return cx + tx * lx + ox * ly, cy + ty * lx + oy * ly

        # three tiers of seating rising outward
        for t in range(4):
            px, py = L(0, -D / 2 + 0.75 + t * 1.5)
            add_box(bm_w, px, py, 0.55 + t * 0.55, W, 1.5, 1.1 + t * 1.1, rot)
            for k in range(14):
                sx, sy = L(-W / 2 + 0.5 + k * (W - 1) / 13, -D / 2 + 0.75 + t * 1.5)
                # three.js axes: (x, z_up, -y)
                SEATS.extend([round(sx, 2), round(1.1 + t * 1.1, 2), round(-sy, 2)])
        # back wall, posts and roof
        px, py = L(0, D / 2 + 0.2)
        add_box(bm_w, px, py, 3.2, W + 0.6, 0.4, 6.4, rot)
        for lx in (-W / 2, -W / 4, 0, W / 4, W / 2):
            qx, qy = L(lx, -D / 2 - 0.2)
            add_box(bm_w, qx, qy, 3.4, 0.35, 0.35, 6.8, rot)
        # sloped pagoda roof (two pitched slabs with up-turned eaves)
        rx, ry = L(0, -D / 2 - 1.2)
        bx, by = L(0, D / 2 + 0.8)
        hw = W / 2 + 1.4
        e = [(-hw, -D / 2 - 1.6, 6.6), (hw, -D / 2 - 1.6, 6.6), (hw * 0.86, D / 2 + 0.9, 8.4), (-hw * 0.86, D / 2 + 0.9, 8.4)]
        vs = [bm_r.verts.new((*L(lx, ly), z)) for lx, ly, z in e]
        vs2 = [bm_r.verts.new((*L(lx, ly), z + 0.25)) for lx, ly, z in e]
        bm_r.faces.new(vs2)
        bm_r.faces.new(list(reversed(vs)))
        for i in range(4):
            j = (i + 1) % 4
            bm_r.faces.new((vs[i], vs[j], vs2[j], vs2[i]))
        box_uv(bm_r, 0.35)
        bm_w.normal_update()
        box_uv(bm_w, 0.4)
        obj_from_bm(f'Stand_{si}', bm_w, M['wood'])
        obj_from_bm(f'Stand_roof_{si}', bm_r, M['roof'])
        # FOX sign on the roof eave
        sx, sy = L(0, -D / 2 - 1.75)
        sign_plate(f'Stand_sign_{si}', sx, sy, 6.35, 3.6, 1.1, rot)
        # camera proxy (the camera must not enter the stands)
        bm = bmesh.new()
        add_box(bm, cx, cy, 4.3, W + 2, D + 3, 8.6, rot)
        obj_from_bm(f'COL_cam_stand_{si}', bm, M['proxy'], 'Collision')


def build_screens_and_banners():
    """Two giant stadium screens beside the castle (as in the reference) and two facing them across the arena."""
    for i, a_deg in enumerate((62, 118, 242, 298)):
        a = math.radians(a_deg)
        R = 21.0
        cx, cy = polar(R, a)
        rot = a + math.pi / 2
        W, H = 9.0, 4.6
        bm = bmesh.new()
        add_box(bm, cx, cy, 4.2 + H / 2, W + 0.5, 0.5, H + 0.5, rot)  # frame
        ox, oy = math.cos(a), math.sin(a)
        for lx in (-W / 3, W / 3):
            tx, ty = -oy * lx, ox * lx
            add_box(bm, cx + tx + ox * 0.3, cy + ty + oy * 0.3, 2.2, 0.5, 0.5, 4.4, rot)
        obj_from_bm(f'Screen_frame_{i}', bm, M['frame'])
        # screen face, toward the centre
        bm = bmesh.new()
        tx, ty = -oy, ox
        fx, fy = cx - ox * 0.27, cy - oy * 0.27
        pts = [(-W / 2, 4.2), (W / 2, 4.2), (W / 2, 4.2 + H), (-W / 2, 4.2 + H)]
        # local X along the tangent, flipped so the logo reads correctly from the centre
        vs = [bm.verts.new((fx - tx * px, fy - ty * px, pz)) for px, pz in pts]
        f = bm.faces.new(vs)
        uv = bm.loops.layers.uv.verify()
        for l, q in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            l[uv].uv = q
        f.normal_update()
        obj_from_bm(f'Screen_{i}', bm, M['screen'])
        # banners on poles either side of the screen
        for side in (-1, 1):
            lx = side * (W / 2 + 1.6)
            bx, by = fx - tx * lx, fy - ty * lx
            bmp = bmesh.new()
            add_cyl(bmp, bx + ox * 0.15, by + oy * 0.15, 0, 0.09, 0.09, 9.2, 8)
            add_box(bmp, bx, by, 9.1, 0.12, 0.12, 0.12)
            bar = bmesh.new()
            obj_from_bm(f'Banner_pole_{i}_{side}', bmp, M['frame'])
            bar.free()
            banner_plane(f'Banner_{i}_{side}', bx, by, 8.9, 1.8, 3.6, rot=a + math.pi / 2 + math.pi)


# ================================================================= 6. statues, crystals, trees
def build_statues():
    """Two giant FOX statues: the real FOX model, posed in his boxing guard and turned to stone."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=FOX_GLB)
    imported = [o for o in bpy.data.objects if o not in before]
    arm = next(o for o in imported if o.type == 'ARMATURE')
    mesh = next(o for o in imported if o.type == 'MESH' and o.name.startswith('fox'))
    act = bpy.data.actions.get('box_01')
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = act
    if act.slots:
        arm.animation_data.action_slot = act.slots[0]
    scene.frame_set(4)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = mesh.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, depsgraph=dg)
    me.transform(mesh.matrix_world)
    # stone + glow textures from FOX's own colour map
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
    stone = np.clip(0.28 + lum * 0.55, 0, 1)
    rgb = np.stack([stone * 0.96, stone * 0.97, stone * 1.0], -1)
    Image.fromarray((rgb * 255).astype(np.uint8)).save(os.path.join(TEX, 'statue_stone.png'))
    gl = np.stack([glow * 0.65, glow * 1.0, glow * 0.12], -1)
    Image.fromarray((gl * 255).astype(np.uint8)).save(os.path.join(TEX, 'statue_glow.png'))
    os.remove(tmp)
    mat = material('statue_stone', tex='statue_stone.png', rough=0.92, emis_tex='statue_glow.png', emis_strength=2.2)
    me.materials.clear()
    me.materials.append(mat)
    for o in imported:
        bpy.data.objects.remove(o, do_unlink=True)
    # decimate a copy for the statue (two LODs)
    base = bpy.data.objects.new('statue_src', me)
    scene.collection.objects.link(base)
    lods = {}
    for lod, ratio in (('LOD0', 0.32), ('LOD1', 0.08)):
        ob = base.copy()
        ob.data = me.copy()
        scene.collection.objects.link(ob)
        mod = ob.modifiers.new('dec', 'DECIMATE')
        mod.ratio = ratio
        dg = bpy.context.evaluated_depsgraph_get()
        m2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
        bpy.data.objects.remove(ob, do_unlink=True)
        lods[lod] = m2
    bpy.data.objects.remove(base, do_unlink=True)
    h = max(v.co.z for v in me.vertices) - min(v.co.z for v in me.vertices)
    zmin = min(v.co.z for v in me.vertices)
    scale = 11.0 / h
    for side, x in (('L', -24.0), ('R', 24.0)):
        y = 24.0
        for lod, m2 in lods.items():
            ob = bpy.data.objects.new(f'Statue_{side}_{lod}', m2)
            ob.scale = (scale, scale, scale)
            ob.location = (x, y, 4.0 - zmin * scale)
            # the model faces -Y in Blender after the glTF import; turn it toward the arena centre
            ob.rotation_euler = (0, 0, math.atan2(-y, -x) + math.pi / 2)
            link(ob)
        # pedestal
        bm = bmesh.new()
        add_box(bm, x, y, 2.0, 7, 7, 4.0, math.atan2(-y, -x))
        add_box(bm, x, y, 0.35, 8.5, 8.5, 0.7, math.atan2(-y, -x))
        box_uv(bm, 0.35)
        obj_from_bm(f'Statue_pedestal_{side}', bm, M['wall'])
        crystal_cluster(x + (5 if x < 0 else -5), y - 3, 0, 1.5, 4)
        bm = bmesh.new()
        add_box(bm, x, y, 8, 9, 9, 16)
        obj_from_bm(f'COL_cam_statue_{side}', bm, M['proxy'], 'Collision')
    print('statue tris LOD0', sum(len(p.vertices) - 2 for p in lods['LOD0'].polygons), 'LOD1', sum(len(p.vertices) - 2 for p in lods['LOD1'].polygons))


def build_trees():
    """Cherry blossom trees around the grounds (never inside the battlefield)."""
    spots = [(-150, 19.5), (-120, 20.5), (-60, 19.5), (-30, 20.0), (10, 19.0), (170, 19.0), (130, 26), (48, 27), (-95, 27), (215, 27), (265, 18.5), (320, 18.5)]
    bt, bc = bmesh.new(), bmesh.new()
    col = bmesh.new()
    for i, (adeg, r) in enumerate(spots):
        a = math.radians(adeg)
        x, y = polar(r, a)
        # curved trunk from stacked tapered segments
        px, py, pz = x, y, 0.0
        lean = random.random() * TAU
        rad = 0.42
        segs = 5
        for s in range(segs):
            h = 1.1
            nx = px + math.cos(lean) * 0.25 * s * 0.4
            ny = py + math.sin(lean) * 0.25 * s * 0.4
            add_cyl(bt, nx, ny, pz, rad, rad * 0.82, h, 8)
            px, py, pz = nx, ny, pz + h * 0.98
            rad *= 0.82
        # branches + canopy clusters
        for k in range(7):
            ba = lean + (k - 3) * 0.55 + random.random() * 0.3
            d = 1.2 + random.random() * 1.8
            cx, cy, cz = px + math.cos(ba) * d, py + math.sin(ba) * d, pz + 0.4 + random.random() * 1.6
            res = bmesh.ops.create_icosphere(bc, subdivisions=2, radius=1.3 + random.random() * 0.9)
            for v in res['verts']:
                j = 1 + (random.random() - 0.5) * 0.25
                v.co = Vector((cx + v.co.x * j * 1.15, cy + v.co.y * j * 1.15, cz + v.co.z * j * 0.78))
            # branch
            mx, my = (px + cx) / 2, (py + cy) / 2
            add_box(bt, mx, my, pz + 0.2, d, 0.18, 0.18, ba)
        add_box(col, x, y, 3.5, 1.6, 1.6, 7.0)
    box_uv(bt, 0.7)
    obj_from_bm('Trees_trunks', bt, M['bark'])
    bc.normal_update()
    box_uv(bc, 0.35)
    obj_from_bm('Trees_blossom', bc, M['blossom'], smooth=True)
    obj_from_bm('COL_cam_trees', col, M['proxy'], 'Collision')


# ================================================================= 7. gameplay markers
def build_gameplay():
    empty('SPAWN_P1', (0, -5.5, FLOOR_Z))
    empty('SPAWN_P2', (0, 5.5, FLOOR_Z))
    # breakable crystal pylons at the rim of the battlefield: solid obstacles, shattered by attacks
    for i, adeg in enumerate((45, 135, 225, 315)):
        a = math.radians(adeg)
        x, y = polar(12.2, a)
        crystal_cluster(x, y, FLOOR_Z, 0.75, 4, collection='Gameplay', name=f'BREAK_{i}')
        empty(f'OBST_{i}', (x, y, FLOOR_Z), {'r': 0.95, 'breakable': 1, 'hp': 3})
    import json
    c = empty('CROWD', (0, 0, 0))
    c['seats'] = json.dumps(SEATS)


# ================================================================= run
build_battlefield()
build_grounds()
build_castle()
build_bridge()
build_stands()
build_screens_and_banners()
build_statues()
build_trees()
build_gameplay()

# fix names produced by crystal_cluster for BREAK_* (Blender appends the object count)
for o in list(bpy.data.objects):
    if o.name.startswith('BREAK_'):
        parts = o.name.split('_')
        o.name = f'BREAK_{parts[1]}'

tris = 0
for o in bpy.data.objects:
    if o.type == 'MESH' and not o.name.startswith('COL_'):
        tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
print('objects', len(bpy.data.objects), 'visible triangles', tris, 'materials', len(bpy.data.materials))

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'fox_arena.blend'))
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT_DIR, 'fox_arena.glb'),
    export_format='GLB',
    export_yup=True,
    export_apply=True,
    export_extras=True,
    export_image_format='WEBP',
    export_image_quality=82,
    export_materials='EXPORT',
    export_cameras=False,
    export_lights=False,
    export_animations=False,
)
print('exported', os.path.getsize(os.path.join(OUT_DIR, 'fox_arena.glb')) // 1024, 'KB')
