"""
Build NULL's Blood Moon climax action in Blender, from his own mocap clips plus keyed layers.

Sequence (24 fps): grab (kung fu reach) -> body blows (combo) -> flurry (combo) -> wind-up
(box_02 chamber + twist, pulled-back arm, trembling hold) -> rocket lunge (box_02 straight + deep
lunge layer, held through the flight) -> recover -> look back over the shoulder (calm stand + turn).
Layers are rotations about armature-space axes at each bone's head (forward is -Y, up is +Z), so
they do not depend on the rig's local bone axes. Writes the action into a GLB holding only the
armature and this action; merge_anim.mjs copies it into null.glb.

usage: python bl_build_climax.py <in.glb> <out.glb> [preview_dir]
"""
import bpy, sys, math, os, json
from mathutils import Matrix, Vector, Quaternion

src_glb, out_glb = sys.argv[1], sys.argv[2]
preview = sys.argv[3] if len(sys.argv) > 3 else None
P = json.loads(os.environ.get('BM_PARAMS', '{}'))
def p(k, v): return P.get(k, v)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src_glb)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
sc = bpy.context.scene
A = bpy.data.actions
COMBO = 'make him do a combination moves using kicks and boxing skills a'

# segments: (action, from, to, speed, layer name)  hold segments: ('HOLD', frames, layer)
SEG = [
    ('kung fu moves', 22, 33, 1.25, None),        # reach in and seize
    (COMBO, 44, 100, 1.3, None),                  # body blows: R 52, R 66, L 95
    (COMBO, 108, 152, 1.3, None),                 # flurry: R 116, R 136, R 149
    ('box_02', 30, 44, 0.8, 'windup'),            # chamber the right fist, twist away
    ('HOLD', 30, 'windup_hold'),                  # the fist charges (trembling)
    ('box_02', 44, 58, 1.0, 'lunge'),             # rocket straight with a deep lunge
    ('HOLD', 26, 'lunge_hold'),                   # held out while the opponent flies
    ('angry_01', 0, 8, 0.6, 'settle'),            # straightens up
    ('HOLD', 44, 'lookback'),                     # looks back over the shoulder
]
CONTACT_SRC = {'kung fu moves': [29], COMBO: [52, 66, 95, 116, 136, 149], 'box_02': [54]}

bones = [b.name for b in arm.pose.bones]
order = []  # parents before children
def walk(b):
    order.append(b.name)
    for c in b.children: walk(c)
for b in arm.pose.bones:
    if b.parent is None: walk(b)

def sample(action, f):
    arm.animation_data.action = A[action]
    arm.animation_data.action_slot = A[action].slots[0]
    sc.frame_set(int(math.floor(f)), subframe=f - math.floor(f))
    return {n: (arm.pose.bones[n].rotation_quaternion.copy(), arm.pose.bones[n].location.copy()) for n in bones}

def apply(pose):
    for n, (q, l) in pose.items():
        pb = arm.pose.bones[n]; pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = q; pb.location = l

def rot(name, axis, deg):
    """rotate bone `name` about an armature-space axis through its head"""
    pb = arm.pose.bones[name]
    bpy.context.view_layer.update()
    M = pb.matrix.copy(); h = M.to_translation()
    R = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, Vector(axis)) @ Matrix.Translation(-h)
    pb.matrix = R @ M
    bpy.context.view_layer.update()

X, Z = (1, 0, 0), (0, 0, 1)
def layer(name, w, t):
    if w <= 0: return
    if name.startswith('windup'):
        tr = math.sin(t * 2.1) * 1.2 if name == 'windup_hold' else 0  # tremble while charging
        rot('Hips', Z, p('wz', -28) * w)
        rot('Spine1', X, p('wx', -8) * w)
        rot('UpperArm_R', X, (p('ax', -38) + tr) * w)
        rot('LowerArm_R', X, p('fx', -20) * w)
        rot('Head', X, p('hx', 10) * w)
    elif name.startswith('lunge'):
        rot('Hips', X, p('lh', 14) * w)
        rot('UpperLeg_L', X, p('ll', 30) * w)
        rot('LowerLeg_R', X, p('lk', 28) * w)
        rot('UpperLeg_R', X, p('lr', -34) * w)
        rot('Spine', X, p('ls', 10) * w)
    elif name == 'lookback':
        for b, d in (('Spine', 10), ('Spine1', 10), ('Chest', 12), ('Neck', 16), ('Head', 22)):
            rot(b, Z, p('bz', 1) * d * w)

frames = []   # list of (pose dict)
contacts = []
segs_meta = []
prev = None
for s in SEG:
    start = len(frames)
    if s[0] == 'HOLD':
        n, lname = s[1], s[2]
        base = prev
        for i in range(n):
            apply(base); layer(lname, 1, i)
            frames.append({k: (arm.pose.bones[k].rotation_quaternion.copy(), arm.pose.bones[k].location.copy()) for k in bones})
        # the hold keeps the layer: later segments start from the held pose
    else:
        act, f0, f1, sp, lname = s
        n = max(2, int(round((f1 - f0) / sp)) + 1)
        for i in range(n):
            f = f0 + (f1 - f0) * i / (n - 1)
            pose = sample(act, f)
            # blend the first frames out of the previous segment's last pose
            if prev is not None and i < 4:
                k = (i + 1) / 5
                pose = {b: (prev[b][0].slerp(q, k), prev[b][1].lerp(l, k)) for b, (q, l) in pose.items()}
            apply(pose)
            if lname:
                w = 1.0 if lname in ('lunge', 'settle') and i > 0 else min(1, i / max(1, n - 1) * 1.4)
                if lname == 'lunge': w = min(1, 0.35 + i / 4)
                if lname == 'settle': w = 1 - i / (n - 1)
                layer('lunge' if lname == 'settle' else lname, w, i)
            frames.append({k: (arm.pose.bones[k].rotation_quaternion.copy(), arm.pose.bones[k].location.copy()) for k in bones})
            for c in CONTACT_SRC.get(act, []):
                if f0 <= c <= f1 and abs(f - c) <= (f1 - f0) / (n - 1) / 2 + 1e-6 and not (contacts and contacts[-1] == len(frames) - 1):
                    contacts.append(len(frames) - 1)
    prev = frames[-1]
    segs_meta.append((s[0] if s[0] != 'HOLD' else 'HOLD', start, len(frames) - 1))

# write the action
act = bpy.data.actions.new('blood_moon')
arm.animation_data.action = act
for i, pose in enumerate(frames):
    apply(pose)
    for n in bones:
        pb = arm.pose.bones[n]
        pb.keyframe_insert('rotation_quaternion', frame=i)
        if n == 'Hips': pb.keyframe_insert('location', frame=i)
sc.frame_start, sc.frame_end = 0, len(frames) - 1
print('BM_FRAMES', len(frames))
print('BM_CONTACTS', contacts)
print('BM_SEGS', segs_meta)

if preview:
    os.makedirs(preview, exist_ok=True)
    sc.render.engine = 'BLENDER_WORKBENCH'
    w = bpy.data.worlds.new('w'); sc.world = w; w.color = (0.85, 0.85, 0.85)
    sc.display.shading.background_type = 'WORLD'; sc.display.shading.light = 'MATCAP'
    sc.render.resolution_x = sc.render.resolution_y = 260
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 1.5
    view = os.environ.get('VIEW', '3q')
    d = {'side': Vector((4, 0, 0)), '3q': Vector((2.8, -2.8, 0.4)), 'back': Vector((1.5, 3.5, 0.6))}[view]
    for i in range(0, len(frames), int(os.environ.get('STEP', '6'))):
        sc.frame_set(i)
        h = arm.matrix_world @ arm.pose.bones['Hips'].head
        tgt = Vector((h.x, h.y, 0.5)); cam.location = tgt + d
        cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = f'{preview}/{i:03d}.png'; bpy.ops.render.render(write_still=True)

# export only the armature and the new action
for o in list(bpy.data.objects):
    o.select_set(o == arm or o.parent == arm)
for a in list(bpy.data.actions):
    if a.name != 'blood_moon': bpy.data.actions.remove(a)
arm.animation_data.action = act
bpy.ops.export_scene.gltf(filepath=out_glb, use_selection=True, export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True, export_image_format='NONE')
print('BM_OK')
