"""
Build the temple-garden kit for the first jetski course (after the user's Byodo-In photos) and
export it as one GLB of named meshes, in metres:

  Temple     the phoenix hall: a stone plinth, red lacquered pillars, white plaster walls, a lower
             skirt roof and a hip-and-gable main roof with swept-up corners, two-storey wings with
             galleries and railings, and raised corner towers; gold ridge ornaments
  Bridge     a red arched footbridge (44 m span, 8 m clear at the crown)
  Lantern    a stone toro lantern
  Pine       a tall, columnar Cook pine (tiers of drooping branch pads)
  Broadleaf  a round, lush broadleaf tree
  Shrub      a clipped round shrub
  Rock       a mossy bank boulder

Each mesh carries a COLOR_0 attribute (shading and colour variation) and plain PBR materials named
lacquer, plaster, roof, stone, wood, gold, foliage, bark; the game swaps in its own tile texture
for `roof`. usage: python build_temple_garden.py <out.glb> [preview.png]
"""
import bpy, bmesh, sys, math, random
from mathutils import Vector, Matrix, noise

OUT = sys.argv[1]
PREVIEW = sys.argv[2] if len(sys.argv) > 2 else None
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

MATS = {}
def mat(name, rgb, rough=0.7, metal=0.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    MATS[name] = m
    return m

LACQUER = ('lacquer', (0.55, 0.045, 0.03), 0.45)
PLASTER = ('plaster', (0.86, 0.84, 0.79), 0.85)
ROOF = ('roof', (0.09, 0.095, 0.11), 0.6)
STONE = ('stone', (0.42, 0.41, 0.38), 0.9)
WOOD = ('wood', (0.18, 0.06, 0.04), 0.6)
GOLD = ('gold', (0.75, 0.52, 0.16), 0.35, 0.9)
FOLIAGE = ('foliage', (1, 1, 1), 0.8)
BARK = ('bark', (0.22, 0.15, 0.1), 0.95)

class Builder:
    """Collects parts (bmesh + material + per-vertex colour function) into one object."""
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []
        self.col = self.bm.loops.layers.color.new('Col')
    def mat_index(self, spec):
        m = mat(*spec)
        if m not in self.mats: self.mats.append(m)
        return self.mats.index(m)
    def add(self, src_bm, spec, color=(1, 1, 1), jitter=0.0, colfn=None):
        """merge src_bm into the builder with material `spec` and vertex colours"""
        mi = self.mat_index(spec)
        vmap = {}
        for v in src_bm.verts:
            vmap[v] = self.bm.verts.new(v.co)
        for f in src_bm.faces:
            try:
                nf = self.bm.faces.new([vmap[v] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = mi
            nf.smooth = f.smooth
            for l in nf.loops:
                if colfn: c = colfn(l.vert.co)
                else:
                    k = 1 + (random.random() - 0.5) * jitter
                    c = tuple(min(1, x * k) for x in color)
                l[self.col] = (*c, 1)
        src_bm.free()
    def finish(self):
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats: me.materials.append(m)
        if me.color_attributes:
            me.color_attributes.active_color = me.color_attributes[0]
            me.color_attributes.render_color_index = 0
        ob = bpy.data.objects.new(self.name, me)
        sc.collection.objects.link(ob)
        return ob

def box(cx, cy, z0, sx, sy, sz):
    b = bmesh.new()
    bmesh.ops.create_cube(b, size=1)
    bmesh.ops.scale(b, vec=(sx, sy, sz), verts=b.verts)
    bmesh.ops.translate(b, vec=(cx, cy, z0 + sz / 2), verts=b.verts)
    return b

def cyl(cx, cy, z0, r, h, seg=10, r2=None):
    b = bmesh.new()
    bmesh.ops.create_cone(b, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    bmesh.ops.translate(b, vec=(cx, cy, z0 + h / 2), verts=b.verts)
    for f in b.faces: f.smooth = True
    return b

def ico(c, r, sub=2, scale=(1, 1, 1), rough=0.25, seed=0):
    b = bmesh.new()
    bmesh.ops.create_icosphere(b, subdivisions=sub, radius=r)
    for v in b.verts:
        n = v.co.normalized()
        d = noise.noise(n * 2.3 + Vector((seed, seed * 0.7, seed * 1.3)))
        v.co = n * r * (1 + d * rough)
        v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2])) + Vector(c)
    for f in b.faces: f.smooth = True
    return b

def roof(cx, cy, z, w, d, rise, over=1.6, lift=0.9, gable=0.35, n=28, thick=0.35):
    """A hip-and-gable roof over w x d (x long side) with eaves `over` out, curving up to a ridge,
    corners swept up by `lift`. Returns a solid shell (top and underside)."""
    b = bmesh.new()
    W, D = w / 2 + over, d / 2 + over
    rows = []
    for j in range(n + 1):
        row = []
        for i in range(n + 1):
            u = -1 + 2 * i / n
            v = -1 + 2 * j / n
            x, y = u * W, v * D
            # distance in from the eaves, 0 at the edge .. 1 at the ridge (the ridge runs along x)
            tv = 1 - abs(v)
            tu = (1 - abs(u)) * (W / D) * (1 + gable)
            t = max(0.0, min(1.0, min(tv, tu)))
            h = rise * (1 - (1 - t) ** 1.7)
            corner = (max(0, abs(u) - 0.55) / 0.45) ** 2 * (max(0, abs(v) - 0.55) / 0.45) ** 2
            edge = max(0, abs(u) - 0.8) / 0.2 * 0.3 + max(0, abs(v) - 0.8) / 0.2 * 0.3
            h += lift * (corner * 2.2 + edge * 0.25)
            row.append(b.verts.new((cx + x, cy + y, z + h)))
        rows.append(row)
    under = [[b.verts.new(v.co - Vector((0, 0, thick))) for v in row] for row in rows]
    for j in range(n):
        for i in range(n):
            f = b.faces.new([rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]])
            f.smooth = True
            g = b.faces.new([under[j][i], under[j + 1][i], under[j + 1][i + 1], under[j][i + 1]])
    # rim
    ring = [(j, 0) for j in range(n)] + [(n, i) for i in range(n)] + [(j, n) for j in range(n, 0, -1)] + [(0, i) for i in range(n, 0, -1)]
    for k in range(len(ring)):
        a, c = ring[k], ring[(k + 1) % len(ring)]
        try: b.faces.new([rows[a[0]][a[1]], rows[c[0]][c[1]], under[c[0]][c[1]], under[a[0]][a[1]]])
        except ValueError: pass
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    return b

def roof_colour(z_top):
    def f(co):
        k = 0.85 + 0.25 * noise.noise(co * 0.9)
        return (k, k, k * 1.05)
    return f

def pillars(B, xs, ys, z0, h, r=0.32):
    for x in xs:
        for y in ys:
            B.add(cyl(x, y, z0, r, h, 12), LACQUER, (1, 1, 1), 0.08)
            B.add(box(x, y, z0, r * 2.6, r * 2.6, 0.35), STONE, (1, 1, 1), 0.1)

def railing(B, x0, x1, y, z, along_x=True):
    L = abs(x1 - x0)
    c = (x0 + x1) / 2
    if along_x:
        B.add(box(c, y, z + 0.95, L, 0.14, 0.14), LACQUER)
        B.add(box(c, y, z + 0.45, L, 0.1, 0.1), LACQUER)
        for k in range(int(L / 1.6) + 1):
            B.add(box(x0 + k * (x1 - x0) / max(1, int(L / 1.6)), y, z, 0.16, 0.16, 1.1), LACQUER)
    else:
        B.add(box(y, c, z + 0.95, 0.14, L, 0.14), LACQUER)
        B.add(box(y, c, z + 0.45, 0.1, L, 0.1), LACQUER)
        for k in range(int(L / 1.6) + 1):
            B.add(box(y, x0 + k * (x1 - x0) / max(1, int(L / 1.6)), z, 0.16, 0.16, 1.1), LACQUER)

def hall_walls(B, cx, cy, z0, w, d, h, bays_x, bays_y):
    """white plaster walls between red posts and beams, with red lattice doors in the front bays"""
    B.add(box(cx, cy, z0, w - 0.3, d - 0.3, h), PLASTER, (1, 1, 1), 0.05)
    # red beams at the top and a dado band
    B.add(box(cx, cy, z0 + h - 0.55, w + 0.1, d + 0.1, 0.55), LACQUER)
    B.add(box(cx, cy, z0, w + 0.1, d + 0.1, 0.35), LACQUER)
    # lattice doors on the front and back faces
    bw = w / bays_x
    for i in range(bays_x):
        x = cx - w / 2 + bw * (i + 0.5)
        for s in (-1, 1):
            B.add(box(x, cy + s * (d / 2), z0 + 0.35, bw * 0.62, 0.12, h - 1.3), LACQUER, (0.8, 0.8, 0.8))
            B.add(box(x, cy + s * (d / 2 + 0.07), z0 + h - 1.6, bw * 0.7, 0.06, 0.6), PLASTER)
    # corner and bay posts proud of the wall
    for i in range(bays_x + 1):
        for s in (-1, 1):
            B.add(box(cx - w / 2 + bw * i, cy + s * d / 2, z0, 0.36, 0.36, h), LACQUER)

def bracket_band(B, cx, cy, z, w, d):
    """the dense band of brackets and beam ends under the eaves (dark red with white gaps)"""
    B.add(box(cx, cy, z, w + 0.8, d + 0.8, 0.45), WOOD)
    n = int((w + 0.8) / 0.9)
    for i in range(n + 1):
        x = cx - (w + 0.8) / 2 + i * (w + 0.8) / n
        for s in (-1, 1):
            B.add(box(x, cy + s * (d / 2 + 0.45), z + 0.05, 0.28, 0.5, 0.35), LACQUER)

def ornament(B, x, y, z, s=1.0):
    B.add(cyl(x, y, z, 0.18 * s, 0.6 * s, 8, 0.05 * s), GOLD)
    B.add(ico((x, y, z + 0.9 * s), 0.35 * s, 1, (0.6, 1.4, 1.0), 0.1), GOLD)

def tower(B, cx, cy, z0, s):
    """the small raised tower at the end of a wing"""
    pillars(B, [cx - s / 2, cx + s / 2], [cy - s / 2, cy + s / 2], z0, 4.4)
    B.add(box(cx, cy, z0 + 4.4, s + 1.2, s + 1.2, 0.35), WOOD)
    railing(B, cx - s / 2 - 0.5, cx + s / 2 + 0.5, cy - s / 2 - 0.55, z0 + 4.75)
    hall_walls(B, cx, cy, z0 + 4.75, s - 0.8, s - 0.8, 2.6, 2, 2)
    bracket_band(B, cx, cy, z0 + 7.3, s - 0.8, s - 0.8)
    B.add(roof(cx, cy, z0 + 7.9, s - 0.8, s - 0.8, 2.6, over=1.5, lift=0.7, gable=0.0, n=16), ROOF, colfn=roof_colour(0))
    ornament(B, cx, cy, z0 + 10.3, 0.7)

def temple():
    B = Builder('Temple')
    # plinth and steps (front faces -Y)
    B.add(box(0, 0, 0, 62, 20, 0.9), STONE, (1, 1, 1), 0.12)
    B.add(box(0, -11.2, 0, 8, 2.4, 0.45), STONE, (0.95, 0.95, 0.95))
    # the central hall: ground floor of red pillars round white walls
    pillars(B, [-9 + 3.6 * i for i in range(6)], [-6.5, 6.5], 0.9, 5.2)
    pillars(B, [-9, 9], [-2.2, 2.2], 0.9, 5.2)
    hall_walls(B, 0, 0, 0.9, 14, 9, 5.2, 4, 3)
    # skirt roof (mokoshi) round the ground floor
    bracket_band(B, 0, 0, 6.0, 18, 13)
    B.add(roof(0, 0, 6.7, 18, 13, 1.6, over=1.4, lift=0.45, gable=1.4, n=30), ROOF, colfn=roof_colour(0))
    # upper storey and the main roof, swept up at the corners
    hall_walls(B, 0, 0, 7.6, 13, 8, 3.4, 4, 3)
    bracket_band(B, 0, 0, 10.9, 13, 8)
    B.add(roof(0, 0, 11.7, 13, 8, 4.6, over=2.6, lift=1.3, gable=0.5, n=36), ROOF, colfn=roof_colour(0))
    ornament(B, -6.0, 0, 16.0, 1.2)
    ornament(B, 6.0, 0, 16.0, 1.2)
    # the two wings: two-storey galleries running out to the sides
    for s in (-1, 1):
        x0, x1 = s * 10.5, s * 26
        cx = (x0 + x1) / 2
        L = abs(x1 - x0)
        xs = [x0 + (x1 - x0) * k / 5 for k in range(6)]
        pillars(B, xs, [-2.2, 2.2], 0.9, 4.0)
        B.add(box(cx, 0, 0.9, L, 3.2, 3.0), PLASTER, (0.96, 0.96, 0.96), 0.04)
        for x in xs[:-1]:
            B.add(box(x + (x1 - x0) / 10, -1.62, 1.25, abs(x1 - x0) / 5 * 0.6, 0.1, 2.2), LACQUER, (0.8, 0.8, 0.8))
        B.add(box(cx, 0, 4.9, L + 1.0, 6.2, 0.35), WOOD)
        railing(B, x0, x1, -3.0, 5.25)
        pillars(B, xs, [-2.2, 2.2], 5.25, 2.6, 0.22)
        B.add(box(cx, 0, 5.25, L, 2.6, 2.4), PLASTER, (0.96, 0.96, 0.96), 0.04)
        B.add(box(cx, 0, 7.85, L + 0.6, 5.4, 0.4), WOOD)
        B.add(roof(cx, 0, 8.6, L, 4.4, 1.9, over=1.3, lift=0.35, gable=3.0, n=30), ROOF, colfn=roof_colour(0))
        # the lower roof over the ground-floor gallery
        B.add(roof(cx, 0, 4.7, L, 5.0, 0.6, over=0.9, lift=0.15, gable=4.0, n=24), ROOF, colfn=roof_colour(0))
        tower(B, s * 29, 0, 0.9, 5.0)
    # stone lanterns on the plinth, before the steps
    for x in (-6, 6):
        lantern_parts(B, x, -12.5, 0)
    return B.finish()

def lantern_parts(B, x, y, z):
    B.add(box(x, y, z, 1.4, 1.4, 0.4), STONE, (1, 1, 1), 0.1)
    B.add(cyl(x, y, z + 0.4, 0.28, 1.3, 8), STONE, (1, 1, 1), 0.1)
    B.add(box(x, y, z + 1.7, 1.2, 1.2, 0.25), STONE, (1, 1, 1), 0.1)
    B.add(box(x, y, z + 1.95, 0.85, 0.85, 0.75), STONE, (0.8, 0.8, 0.8), 0.1)
    B.add(cyl(x, y, z + 2.7, 1.0, 0.5, 6, 0.15), STONE, (1, 1, 1), 0.1)
    B.add(ico((x, y, z + 3.35), 0.22, 1), STONE)

def lantern():
    B = Builder('Lantern')
    lantern_parts(B, 0, 0, 0)
    return B.finish()

def bridge():
    """red arched footbridge along x, 44 m span, deck rising from 1.6 m at the banks to 8 m"""
    B = Builder('Bridge')
    span, rise, w = 44.0, 6.4, 3.4
    n = 30
    def zat(x): return 1.6 + rise * (1 - (2 * x / span) ** 2)
    for i in range(n):
        xa = -span / 2 + span * i / n
        xb = -span / 2 + span * (i + 1) / n
        za, zb = zat(xa), zat(xb)
        ang = math.atan2(zb - za, xb - xa)
        L = math.hypot(xb - xa, zb - za)
        part = box((xa + xb) / 2, 0, (za + zb) / 2 - 0.25, L + 0.05, w, 0.5)
        bmesh.ops.rotate(part, cent=((xa + xb) / 2, 0, (za + zb) / 2), matrix=Matrix.Rotation(-ang, 3, 'Y'), verts=part.verts)
        B.add(part, WOOD)
        for s in (-1, 1):
            rail = box((xa + xb) / 2, s * w / 2, (za + zb) / 2 + 0.95, L + 0.05, 0.16, 0.16)
            bmesh.ops.rotate(rail, cent=((xa + xb) / 2, s * w / 2, (za + zb) / 2 + 1.0), matrix=Matrix.Rotation(-ang, 3, 'Y'), verts=rail.verts)
            B.add(rail, LACQUER)
            if i % 2 == 0: B.add(box(xa, s * w / 2, za - 0.1, 0.2, 0.2, 1.2), LACQUER)
    # arch ribs underneath, and stone footings on the banks
    for s in (-1, 1):
        for i in range(n):
            xa = -span / 2 + span * i / n
            xb = -span / 2 + span * (i + 1) / n
            za, zb = zat(xa) - 0.9, zat(xb) - 0.9
            ang = math.atan2(zb - za, xb - xa)
            rib = box((xa + xb) / 2, s * (w / 2 - 0.2), (za + zb) / 2 - 0.3, math.hypot(xb - xa, zb - za) + 0.05, 0.35, 0.6)
            bmesh.ops.rotate(rib, cent=((xa + xb) / 2, 0, (za + zb) / 2), matrix=Matrix.Rotation(-ang, 3, 'Y'), verts=rib.verts)
            B.add(rib, LACQUER)
        B.add(box(s * (span / 2 - 1), 0, -2.5, 3, w + 1.2, 4.2), STONE, (1, 1, 1), 0.1)
    # gold caps on the end posts
    for sx in (-1, 1):
        for sy in (-1, 1):
            B.add(cyl(sx * span / 2, sy * w / 2, 1.5, 0.16, 1.4, 8), LACQUER)
            B.add(ico((sx * span / 2, sy * w / 2, 3.05), 0.2, 1, (1, 1, 1.4)), GOLD)
    return B.finish()

def foliage_colour(base, var=0.18, light_up=0.25, h=10.0):
    def f(co):
        n = noise.noise(co * 0.8)
        k = 1 + n * var + (co.z / h) * light_up
        return tuple(min(1, c * k) for c in base)
    return f

def pine():
    """Cook pine: a straight trunk, tiers of short drooping branch pads, a narrow spire top"""
    B = Builder('Pine')
    H = 24.0
    B.add(cyl(0, 0, 0, 0.45, H, 10, 0.08), BARK, (1, 1, 1), 0.1)
    z = 3.0
    tier = 0
    while z < H - 0.5:
        u = (z - 3) / (H - 3)
        rad = 2.3 * (1 - u) ** 0.8 + 0.45
        nb = 6 if u < 0.7 else 5
        a0 = random.random() * 6.3
        for k in range(nb):
            a = a0 + k * 2 * math.pi / nb + (random.random() - 0.5) * 0.4
            d = Vector((math.cos(a), math.sin(a), 0))
            c = d * rad * 0.55 + Vector((0, 0, z - 0.15 * rad))
            pad = ico((0, 0, 0), 1.0, 1, (rad * 0.6, 0.5, 0.3), 0.45, seed=tier * 7 + k)
            # droop out from the trunk, the tips turning up a little
            for v in pad.verts:
                t = max(0.0, v.co.x / (rad * 0.6))
                v.co.z += -0.35 * t * rad * 0.5 + 0.25 * t ** 3 * rad * 0.5
            bmesh.ops.rotate(pad, cent=(0, 0, 0), matrix=Matrix.Rotation(a, 3, 'Z'), verts=pad.verts)
            bmesh.ops.translate(pad, vec=c, verts=pad.verts)
            B.add(pad, FOLIAGE, colfn=foliage_colour((0.11, 0.24, 0.12), 0.25, 0.35, H))
        z += 0.95 + random.random() * 0.2
        tier += 1
    B.add(ico((0, 0, H), 0.6, 1, (0.8, 0.8, 1.8), 0.2), FOLIAGE, colfn=foliage_colour((0.13, 0.28, 0.13), 0.2, 0.3, H))
    return B.finish()

def broadleaf():
    B = Builder('Broadleaf')
    B.add(cyl(0, 0, 0, 0.45, 4.5, 8, 0.3), BARK, (1, 1, 1), 0.1)
    for k in range(3):
        a = k * 2.1
        br = cyl(0, 0, 0, 0.2, 3.2, 6, 0.1)
        bmesh.ops.rotate(br, cent=(0, 0, 0), matrix=Matrix.Rotation(0.6, 3, 'X') @ Matrix.Rotation(a, 3, 'Z'), verts=br.verts)
        bmesh.ops.translate(br, vec=(0, 0, 3.5), verts=br.verts)
        B.add(br, BARK)
    for k in range(18):
        a = random.random() * 6.3
        r = 1.0 + random.random() * 2.8
        c = (math.cos(a) * r, math.sin(a) * r, 5.3 + random.random() * 3.6 - r * 0.2)
        B.add(ico(c, 1.4 + random.random() * 0.9, 2, (1, 1, 0.75), 0.4, seed=k), FOLIAGE, colfn=foliage_colour((0.2, 0.36, 0.09), 0.22, 0.4, 9))
    return B.finish()

def shrub():
    B = Builder('Shrub')
    B.add(ico((0, 0, 0.9), 1.25, 3, (1.2, 1.2, 0.85), 0.12), FOLIAGE, colfn=foliage_colour((0.16, 0.33, 0.1), 0.18, 0.45, 1.8))
    return B.finish()

def rock():
    B = Builder('Rock')
    b = ico((0, 0, 0.25), 0.9, 2, (1.3, 1.0, 0.6), 0.45, seed=3)
    def col(co):
        moss = max(0, min(1, (co.z - 0.25) * 1.4 + noise.noise(co * 2.0) * 0.6))
        n = 0.85 + noise.noise(co * 3.0) * 0.2
        # (relative to the stone material's own grey, 0.42)
        return tuple(min(1, (a * (1 - moss) + m * moss) * n / 0.42) for a, m in zip((0.5, 0.48, 0.44), (0.3, 0.4, 0.17)))
    B.add(b, STONE, colfn=col)
    return B.finish()

def pagoda():
    """a five-storey pagoda: red posts and white walls on each floor, a swept roof per storey, and a
    gold finial spire (sorin) on top; about 30 m tall"""
    B = Builder('Pagoda')
    B.add(box(0, 0, 0, 12, 12, 1.0), STONE, (1, 1, 1), 0.12)
    z = 1.0
    w = 7.2
    for k in range(5):
        h = 3.4 if k == 0 else 2.6
        pillars(B, [-w / 2, -w / 6, w / 6, w / 2], [-w / 2, w / 2], z, h, 0.26)
        pillars(B, [-w / 2, w / 2], [-w / 6, w / 6], z, h, 0.26)
        hall_walls(B, 0, 0, z, w - 0.4, w - 0.4, h, 3, 3)
        bracket_band(B, 0, 0, z + h, w - 0.4, w - 0.4)
        B.add(roof(0, 0, z + h + 0.6, w - 0.4, w - 0.4, 1.3, over=2.0, lift=0.7, gable=0.0, n=18), ROOF, colfn=roof_colour(0))
        if k < 4:
            railing(B, -w / 2 - 0.2, w / 2 + 0.2, -w / 2 - 0.4, z + h + 1.5)
        z += h + 1.5
        w *= 0.85
    B.add(cyl(0, 0, z - 0.2, 0.18, 7.5, 8, 0.08), GOLD)
    for k in range(9):
        B.add(cyl(0, 0, z + 1.2 + k * 0.55, 0.55 - k * 0.03, 0.08, 12), GOLD)
    B.add(ico((0, 0, z + 7.5), 0.35, 1), GOLD)
    return B.finish()

def pavilion():
    """a small open pavilion at the water's edge: red posts, a railing, one swept roof"""
    B = Builder('Pavilion')
    B.add(box(0, 0, 0, 11, 9, 0.7), STONE, (1, 1, 1), 0.12)
    pillars(B, [-4, -1.3, 1.3, 4], [-3.2, 3.2], 0.7, 3.6, 0.24)
    pillars(B, [-4, 4], [0], 0.7, 3.6, 0.24)
    B.add(box(0, 0, 0.7, 8.4, 6.8, 0.25), WOOD)
    railing(B, -4, 4, -3.2, 0.95)
    railing(B, -4, 4, 3.2, 0.95)
    hall_walls(B, 0, 2.2, 0.95, 6, 1.6, 3.35, 3, 1)
    bracket_band(B, 0, 0, 4.3, 8, 6.4)
    B.add(roof(0, 0, 4.9, 8, 6.4, 2.6, over=1.8, lift=0.75, gable=0.6, n=24), ROOF, colfn=roof_colour(0))
    ornament(B, -2.4, 0, 7.4, 0.7)
    ornament(B, 2.4, 0, 7.4, 0.7)
    return B.finish()

def gate():
    """a two-storey temple gate (romon): red posts, a white-walled upper floor with a gallery, two roofs"""
    B = Builder('Gate')
    B.add(box(0, 0, 0, 16, 9, 0.8), STONE, (1, 1, 1), 0.12)
    pillars(B, [-6.5, -2.2, 2.2, 6.5], [-2.8, 2.8], 0.8, 5.4, 0.36)
    for x in (-4.35, 4.35):
        B.add(box(x, 0, 0.8, 3.6, 0.4, 5.4), PLASTER, (0.97, 0.97, 0.97))
    B.add(box(0, 0, 6.0, 15, 7.4, 0.45), WOOD)
    B.add(roof(0, 0, 6.6, 14, 6.4, 0.9, over=1.0, lift=0.25, gable=3.0, n=22), ROOF, colfn=roof_colour(0))
    railing(B, -6.2, 6.2, -3.3, 7.0)
    pillars(B, [-5.5, -1.8, 1.8, 5.5], [-2.2, 2.2], 7.0, 3.0, 0.26)
    hall_walls(B, 0, 0, 7.0, 10.6, 4.0, 3.0, 4, 1)
    bracket_band(B, 0, 0, 10.0, 10.6, 4.0)
    B.add(roof(0, 0, 10.6, 10.6, 4.0, 3.0, over=2.2, lift=1.0, gable=1.4, n=28), ROOF, colfn=roof_colour(0))
    ornament(B, -4.5, 0, 13.2, 0.9)
    ornament(B, 4.5, 0, 13.2, 0.9)
    return B.finish()

objs = [temple(), bridge(), lantern(), pine(), broadleaf(), shrub(), rock(), pagoda(), pavilion(), gate()]
for ob in objs:
    me = ob.data
    print('MESH', ob.name, len(me.polygons), 'faces', [m.name for m in me.materials])

if PREVIEW:
    for i, ob in enumerate(objs): ob.location.x = [0, 0, 40, 50, 60, 70, 78, 95, 115, 135][i]; ob.location.y = [0, 40, 0, 0, 0, 0, 0, 0, 0, 0][i]
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.color_type = 'MATERIAL'
    sc.display.shading.light = 'STUDIO'
    w = bpy.data.worlds.new('w'); sc.world = w; w.color = (0.8, 0.85, 0.9)
    sc.display.shading.background_type = 'WORLD'
    sc.render.resolution_x, sc.render.resolution_y = 1400, 700
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.location = (65, -95, 26)
    cam.rotation_euler = (Vector((65, 5, 8)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 30
    sc.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    for ob in objs: ob.location = (0, 0, 0)

for ob in bpy.data.objects: ob.select_set(ob in objs)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_vertex_color='ACTIVE', export_apply=True, export_animations=False)
print('GARDEN_OK')
