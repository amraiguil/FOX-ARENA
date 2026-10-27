"""FOX FIGHTERS character preparation pipeline (Blender 5.x / bpy module).

Takes ONE original FBX (read-only), and produces a browser-ready, rigged GLB copy:
  1. import the original mesh + textures (unchanged appearance)
  2. decimate a working copy to a real-time triangle budget
  3. build a humanoid armature from the character's landmark file
  4. skin the mesh with Blender automatic (bone-heat) weights, with a
     nearest-bone fallback for any vertex the heat solver leaves unweighted
  5. downscale textures to 1024px and export a GLB (Y-up, +Z forward)
  6. render a portrait PNG

Usage:
  python -I prepare_character.py <src.fbx> <landmarks.json> <out.glb> <portrait.png> [target_tris]

The original FBX and textures are never written.
"""
import json
import math
import sys

import bpy  # noqa: I001  (bpy must be imported before bmesh/mathutils in the bpy module build)
import bmesh
from mathutils import Vector

# Bone hierarchy: name -> (parent, head landmark, tail landmark)
# Landmarks are in the normalised source space (Z up, model faces -Y, height ~1,
# character's LEFT is +X).  "_L" landmarks are mirrored to "_R".
BONES = [
    ("Hips", None, "hips", "spine"),
    ("Spine", "Hips", "spine", "chest"),
    ("Chest", "Spine", "chest", "neck"),
    ("Neck", "Chest", "neck", "head"),
    ("Head", "Neck", "head", "head_top"),
    ("Shoulder_L", "Chest", "clavicle_L", "shoulder_L"),
    ("UpperArm_L", "Shoulder_L", "shoulder_L", "elbow_L"),
    ("LowerArm_L", "UpperArm_L", "elbow_L", "wrist_L"),
    ("Hand_L", "LowerArm_L", "wrist_L", "palm_L"),
    ("Fingers_L", "Hand_L", "palm_L", "finger_tip_L"),
    ("UpperLeg_L", "Hips", "hip_L", "knee_L"),
    ("LowerLeg_L", "UpperLeg_L", "knee_L", "ankle_L"),
    ("Foot_L", "LowerLeg_L", "ankle_L", "ball_L"),
    ("Toe_L", "Foot_L", "ball_L", "toe_tip_L"),
]
# bones left out when a landmark file sets "digits": false (blocky / voxel hands and feet)
DIGIT_BONES = {"Fingers_L", "Fingers_R", "Toe_L", "Toe_R"}
# derived landmarks: palm = where the fingers start, ball = where the toes start
DERIVED = {
    "palm": ("wrist", "hand_end", 0.45),
    "finger_tip": ("wrist", "hand_end", 1.12),
    "ball": ("ankle", "toe", 0.58),
    "toe_tip": ("ankle", "toe", 1.1),
}


def mirror_name(n: str) -> str:
    return n[:-2] + "_R" if n.endswith("_L") else n


def full_bone_list():
    out = []
    for name, parent, h, t in BONES:
        out.append((name, parent, h, t))
        if name.endswith("_L"):
            out.append((mirror_name(name), mirror_name(parent) if parent else None, mirror_name(h), mirror_name(t)))
    return out


def landmark(lm: dict, key: str) -> Vector:
    base = key[:-2] if key[-2:] in ("_L", "_R") else key
    if base in DERIVED and key not in lm:
        a, b, f = DERIVED[base]
        side = key[-2:]
        pa, pb = landmark(lm, a + side), landmark(lm, b + side)
        if not lm.get("digits", True) and base in ("palm", "ball"):
            f = 1.0  # no fingers / toes: the hand and foot bones run the whole length
        return pa + (pb - pa) * f
    if key in lm:
        return Vector(lm[key])
    if key.endswith("_R"):
        x, y, z = lm[key[:-2] + "_L"]
        return Vector((-x, y, z))
    return Vector(lm[key])


def decimate(ob, target_tris: int) -> None:
    me = ob.data
    me.calc_loop_triangles()
    tris = len(me.loop_triangles)
    if tris > target_tris:
        mod = ob.modifiers.new("decimate", "DECIMATE")
        mod.ratio = target_tris / tris
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier=mod.name)
    # weld vertices split by the decimator / UV seams so skin weights stay continuous
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(me)
    bm.free()


def build_armature(lm: dict, height: float):
    arm_data = bpy.data.armatures.new("FoxRig")
    arm = bpy.data.objects.new("FoxRig", arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    for name, parent, h, t in full_bone_list():
        if name in DIGIT_BONES and not lm.get("digits", True):
            continue
        b = eb.new(name)
        b.head = landmark(lm, h) * height
        b.tail = landmark(lm, t) * height
        if (b.tail - b.head).length < 1e-4:
            b.tail = b.head + Vector((0, 0, 0.02 * height))
        b.roll = 0.0
        if parent:
            b.parent = eb[parent]
            b.use_connect = False
    # optional extra bones (tails, wings) - {"name","parent","head","tail","mirror"}
    for spec in lm.get("extra_bones", []):
        variants = [(spec["name"], spec["parent"], spec["head"], spec["tail"])]
        if spec.get("mirror"):
            mx = lambda v: [-v[0], v[1], v[2]]
            variants.append((mirror_name(spec["name"]), mirror_name(spec["parent"]), mx(spec["head"]), mx(spec["tail"])))
        for name, parent, h, t in variants:
            b = eb.new(name)
            b.head = Vector(h) * height
            b.tail = Vector(t) * height
            b.roll = 0.0
            b.parent = eb[parent]
            b.use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def nearest_bone_fill(ob, arm) -> int:
    """Give every unweighted vertex a weight of 1.0 on the nearest bone segment."""
    groups = {g.name: g for g in ob.vertex_groups}
    segs = []
    for b in arm.data.bones:
        if b.name not in groups:
            groups[b.name] = ob.vertex_groups.new(name=b.name)
        segs.append((b.name, arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local))
    fixed = 0
    for v in ob.data.vertices:
        if sum(g.weight for g in v.groups) > 1e-4:
            continue
        p = ob.matrix_world @ v.co
        best, bd = None, 1e9
        for name, a, c in segs:
            ab = c - a
            t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
            d = (a + ab * t - p).length
            if d < bd:
                best, bd = name, d
        groups[best].add([v.index], 1.0, "REPLACE")
        fixed += 1
    return fixed


def island_rigid_weights(ob, arm) -> int:
    """Voxel / kit-bashed models made of separate box parts: bind every loose part rigidly to the
    bone nearest its centre, so parts move as solid blocks (no stretching between boxes)."""
    groups = {g.name: g for g in ob.vertex_groups}
    for g in list(ob.vertex_groups):
        ob.vertex_groups.remove(g)
    groups = {}
    segs = []
    for b in arm.data.bones:
        groups[b.name] = ob.vertex_groups.new(name=b.name)
        segs.append((b.name, arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local))
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    seen = set()
    count = 0
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, comp = [v], []
        seen.add(v.index)
        while stack:
            x = stack.pop()
            comp.append(x.index)
            for e in x.link_edges:
                o = e.other_vert(x)
                if o.index not in seen:
                    seen.add(o.index)
                    stack.append(o)
        c = Vector((0.0, 0.0, 0.0))
        for i in comp:
            c += ob.matrix_world @ bm.verts[i].co
        c /= len(comp)
        best, bd = None, 1e9
        for name, a, t in segs:
            d, _ = _seg_dist(c, a, t)
            if d < bd:
                best, bd = name, d
        groups[best].add(comp, 1.0, "REPLACE")
        count += 1
    bm.free()
    return count


def _smooth(e0: float, e1: float, x: float) -> float:
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def sharpen_limbs(ob, arm, blend: float = 0.03) -> int:
    """Give arms and legs real 'bones'.

    Bone-heat weights spread each limb bone's influence along the whole limb and leave part
    of the upper arm / thigh on the body, so elbows and knees bend like rubber hoses. Here:
      1. inside every limb chain (upper arm > forearm > hand > fingers, thigh > shin > foot > toes)
         each vertex is re-weighted rigidly to the segment it lies on, with a short linear blend
         only within `blend` (fraction of height) of the elbow / knee / wrist / ankle, and a
         tighter one at the knuckles and toes;
      2. vertices that clearly belong to the limb (much closer to it than to the body or the
         other limb) are handed to the limb entirely past the first third of the upper arm /
         thigh, so the limb moves as a solid piece instead of being dragged by the chest / hips.
    The shoulder and hip keep the heat solver's soft blend into the body.
    """
    height = max((ob.matrix_world @ Vector(c)).z for c in ob.bound_box)
    r = blend * height
    lm_digit_r = 0.035 * height
    segs = bone_segments(arm)
    groups = {g.name: g for g in ob.vertex_groups}
    idx_name = {g.index: g.name for g in ob.vertex_groups}
    chains = []
    for side in ("L", "R"):
        for ch in (("UpperArm", "LowerArm", "Hand", "Fingers"), ("UpperLeg", "LowerLeg", "Foot", "Toe")):
            names = [f"{c}_{side}" for c in ch if f"{c}_{side}" in segs and f"{c}_{side}" in groups]
            if len(names) >= 3:
                chains.append(names)
    changed = 0
    for chain in chains:
        chain_set = set(chain)
        others = [n for n in segs if n not in chain_set]
        dirs = [(segs[n][1] - segs[n][0]).normalized() for n in chain]
        joints = []  # (point, plane normal, half width)
        for k in range(1, len(chain)):
            m = dirs[k - 1] + dirs[k]
            nrm = m.normalized() if m.length > 1e-6 else dirs[k]
            joints.append((segs[chain[k]][0], nrm, r * (0.5 if k == 3 else 1.0)))
        a0, a1 = segs[chain[0]]
        for v in ob.data.vertices:
            w = {idx_name[g.group]: g.weight for g in v.groups if g.weight > 0}
            total = sum(w.get(n, 0.0) for n in chain)
            if total < 1e-4:
                continue
            p = ob.matrix_world @ v.co
            ts = [min(1.0, max(0.0, 0.5 + (p - jp).dot(jn) / (2 * jr))) for jp, jn, jr in joints]
            new = []
            acc = 1.0
            for k in range(len(chain)):
                if k < len(ts):
                    new.append(acc * (1.0 - ts[k]))
                    acc *= ts[k]
                else:
                    new.append(acc)
            # fingers / toes take only what is really on them: feathers, capes or sleeves hanging
            # past the hand stay with the hand instead of flapping when the fist closes
            if len(chain) == 4 and new[3] > 0:
                dd, tt = _seg_dist(p, *segs[chain[3]])
                if dd > lm_digit_r or tt >= 0.999:
                    new[2] += new[3]
                    new[3] = 0.0
            # how firmly does this vertex belong to the limb?
            d_chain = min(_seg_dist(p, *segs[n])[0] for n in chain)
            d_other = min(_seg_dist(p, *segs[n])[0] for n in others) if others else 1e9
            _, u = _seg_dist(p, a0, a1)
            along = 1.0 if ts and ts[0] > 0.5 else _smooth(0.2, 0.45, u)
            firm = along * (1.0 - _smooth(0.55, 0.8, d_chain / max(d_other, 1e-9)))
            share = total + (1.0 - total) * firm
            if share > total + 1e-4 and total < 0.9999:
                scale = (1.0 - share) / (1.0 - total)
                for g in v.groups:
                    n = idx_name[g.group]
                    if n not in chain_set and g.weight > 0:
                        g.weight = g.weight * scale
            for k, n in enumerate(chain):
                groups[n].add([v.index], new[k] * share, "REPLACE")
            changed += 1
    return changed


ARM_CHAIN = ("UpperArm", "LowerArm", "Hand", "Fingers")


def _seg_dist(p, a, c):
    ab = c - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-12)))
    return (a + ab * t - p).length, t


DEFAULT_ARM_RADIUS = (0.05, 0.045, 0.055)  # upper arm, forearm, hand; fraction of height


def bone_segments(arm) -> dict:
    return {b.name: (arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local) for b in arm.data.bones}


def classify_arms(ob, arm, lm) -> list:
    """Per vertex: 'L'/'R' (belongs to that arm), 'S' (shoulder blend zone) or 'B' (body).

    A vertex is arm when it lies inside a capsule around its arm chain (radius per segment,
    a fraction of the character height, scaled per character by "arm_radius_scale") AND is
    clearly closer to the arm than to any body bone ("arm_ratio")."""
    height = max((ob.matrix_world @ Vector(c)).z for c in ob.bound_box)
    base_r = list(lm.get("arm_radius", DEFAULT_ARM_RADIUS))
    base_r += [base_r[-1]] * (len(ARM_CHAIN) - len(base_r))  # fingers share the hand's radius
    radii = [r * lm.get("arm_radius_scale", 1.0) * height for r in base_r]
    ratio = lm.get("arm_ratio", 0.8)
    shoulder_t = lm.get("arm_shoulder_blend", 0.3)
    segs = bone_segments(arm)
    arm_segs = [(f"{p}_{s}", radii[i]) for s in ("L", "R") for i, p in enumerate(ARM_CHAIN) if f"{p}_{s}" in segs]
    body = [n for n in segs if n not in {n for n, _ in arm_segs}]
    out = []
    for v in ob.data.vertices:
        p = ob.matrix_world @ v.co
        best, bn, bd, bt = None, 1e9, 1e9, 0.0
        for n, r in arm_segs:
            d, t = _seg_dist(p, *segs[n])
            if d / r < bn:
                best, bn, bd, bt = n, d / r, d, t
        if bn >= 1.0:
            out.append("B")
            continue
        db = min(_seg_dist(p, *segs[n])[0] for n in body)
        if bd >= ratio * db:
            out.append("B")
        elif best.startswith("UpperArm") and bt < shoulder_t:
            out.append("S")
        else:
            out.append(best[-1])
    return out


def isolate_arms(ob, arm, lm) -> dict:
    """Stop arms dragging clothing (and clothing gluing hands to the body).

    Scanned characters often have hands resting on coats, bags or shells, so bone-heat
    skinning gives that cloth arm weights. Every vertex is classified (classify_arms); arm
    vertices keep only their arm's weights, body vertices lose all arm weights, a blend zone
    is kept at the shoulder, and faces where an arm is fused to the body are cut apart.
    """
    cls = classify_arms(ob, arm, lm)
    segs = bone_segments(arm)
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    fcls = {}
    for f in bm.faces:
        cs = [cls[v.index] for v in f.verts]
        if "S" in cs:
            fcls[f] = "S"
        else:
            fcls[f] = max(("L", "R", "B"), key=lambda k: (cs.count(k), k == "B"))
    cut = [e for e in bm.edges if len({fcls[f] for f in e.link_faces} - {"S"}) > 1]
    bmesh.ops.split_edges(bm, edges=cut)

    dl = bm.verts.layers.deform.verify()
    gidx = {g.name: g.index for g in ob.vertex_groups}
    side_groups = {s: {gidx[f"{p}_{s}"] for p in ARM_CHAIN if f"{p}_{s}" in gidx} for s in ("L", "R")}
    all_arm = side_groups["L"] | side_groups["R"]
    stats = {"arm_L": 0, "arm_R": 0, "body": 0, "blend": 0, "cut_edges": len(cut)}
    for v in bm.verts:
        kinds = {fcls[f] for f in v.link_faces}
        dw = v[dl]
        if kinds in ({"L"}, {"R"}):
            s = next(iter(kinds))
            keep = side_groups[s]
            stats[f"arm_{s}"] += 1
        elif kinds == {"B"}:
            keep = None
            stats["body"] += 1
        else:
            stats["blend"] += 1
            continue
        for gi in list(dw.keys()):
            if (keep is not None and gi not in keep) or (keep is None and gi in all_arm):
                del dw[gi]
        if sum(dw.values()) < 1e-4:
            p = ob.matrix_world @ v.co
            cands = [n for n in segs if (gidx[n] in keep if keep is not None else gidx[n] not in all_arm)]
            n = min(cands, key=lambda n: _seg_dist(p, *segs[n])[0])
            dw[gidx[n]] = 1.0
    bm.to_mesh(me)
    bm.free()
    me.update()
    return stats


def prep_textures(max_size: int = 1024) -> None:
    for im in bpy.data.images:
        if im.size[0] > max_size:
            im.scale(max_size, max_size)


def render_portrait(path: str, height: float, focus_z: float) -> None:
    scn = bpy.context.scene
    scn.render.engine = "CYCLES"
    scn.cycles.samples = 16
    scn.cycles.device = "CPU"
    scn.render.resolution_x = 256
    scn.render.resolution_y = 320
    scn.render.film_transparent = True
    if scn.world is None:
        scn.world = bpy.data.worlds.new("w")
    scn.world.use_nodes = True
    scn.world.node_tree.nodes["Background"].inputs[1].default_value = 1.4
    cam_data = bpy.data.cameras.new("pcam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 0.62 * height
    cam = bpy.data.objects.new("pcam", cam_data)
    scn.collection.objects.link(cam)
    scn.camera = cam
    ang = math.radians(20)
    cam.location = (math.sin(ang) * 3, -math.cos(ang) * 3, focus_z * height)
    cam.rotation_euler = (math.radians(90), 0, ang)
    sun = bpy.data.objects.new("psun", bpy.data.lights.new("psun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(55), 0, math.radians(-25))
    scn.collection.objects.link(sun)
    scn.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main(src, lm_path, out_glb, portrait, target_tris=45000):
    with open(lm_path) as f:
        lm = json.load(f)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=src)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    ob = meshes[0]
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    height = max((ob.matrix_world @ Vector(c)).z for c in ob.bound_box)
    decimate(ob, int(target_tris))
    prep_textures(1024)

    arm = build_armature(lm, 1.0)  # landmarks are already in source units (height ~1)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    status = "auto"
    if lm.get("weighting") == "islands":
        status = "islands"
        bpy.ops.object.parent_set(type="ARMATURE_NAME")
        fixed = island_rigid_weights(ob, arm)
    else:
        try:
            bpy.ops.object.parent_set(type="ARMATURE_AUTO")
        except Exception as exc:  # heat solver can fail on non-manifold scans
            status = f"auto-failed:{exc}"
            bpy.ops.object.parent_set(type="ARMATURE_NAME")
        fixed = nearest_bone_fill(ob, arm)
    import os
    if os.environ.get("FOX_DUMP_BLEND"):
        bpy.ops.wm.save_as_mainfile(filepath=os.environ["FOX_DUMP_BLEND"])
    arm_stats = None
    if lm.get("isolate_arms", True):
        arm_stats = isolate_arms(ob, arm, lm)
    sharpened = 0
    if lm.get("weighting") != "islands" and lm.get("sharpen_limbs", True):
        sharpened = sharpen_limbs(ob, arm, lm.get("limb_blend", 0.03))
    # limit to 4 influences and normalise (glTF / three.js skinning limit)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    ob.name = lm.get("id", "Character") + "_Mesh"
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_skins=True,
        export_animations=False,
        export_image_format="JPEG",
        export_jpeg_quality=85,
        export_apply=False,
    )
    ob.data.calc_loop_triangles()
    report = {
        "id": lm.get("id"),
        "source": src.split("/")[-1],
        "source_height": height,
        "tris": len(ob.data.loop_triangles),
        "verts": len(ob.data.vertices),
        "bones": [b.name for b in arm.data.bones],
        "weighting": status,
        "sharpened_limb_verts": sharpened,
        "fallback_weighted_verts": fixed,
        "arm_isolation": arm_stats,
    }
    print("PREP_REPORT " + json.dumps(report))
    if portrait:
        render_portrait(portrait, height, lm.get("portrait_focus_z", 0.8))


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(a[0], a[1], a[2], a[3] if len(a) > 3 else "", int(a[4]) if len(a) > 4 else 45000)
