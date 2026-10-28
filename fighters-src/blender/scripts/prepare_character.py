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
  python -I prepare_character.py <src.fbx|src.glb> <landmarks.json> <out.glb> <portrait.png> [target_tris]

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
    ("Hand_L", "LowerArm_L", "wrist_L", "hand_end_L"),
    ("UpperLeg_L", "Hips", "hip_L", "knee_L"),
    ("LowerLeg_L", "UpperLeg_L", "knee_L", "ankle_L"),
    ("Foot_L", "LowerLeg_L", "ankle_L", "toe_L"),
]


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
    if key in lm:
        return Vector(lm[key])
    if key.endswith("_R"):
        x, y, z = lm[key[:-2] + "_L"]
        return Vector((-x, y, z))
    return Vector(lm[key])


def decimate(ob, target_tris: int, weld: bool = True) -> None:
    me = ob.data
    me.calc_loop_triangles()
    tris = len(me.loop_triangles)
    if tris > target_tris:
        mod = ob.modifiers.new("decimate", "DECIMATE")
        mod.ratio = target_tris / tris
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if not weld:
        return  # region-split models keep their joint cuts open (welding would re-join the blocks)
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


def arms_down(ob, lm) -> int:
    """Reshape a T-pose model so its arms hang at its sides (a one-off edit of the mesh, not a rig):
    every face of the arms (sideways past the shoulders, below the head) is detached and swung 90
    degrees down around the underside of the shoulder, then lifted to tuck under the head."""
    import math as _m
    from mathutils import Matrix
    cfg = lm["arms_down"]
    sh_x = Vector(lm["shoulder_L"]).x
    head_z = Vector(lm["head"]).z
    pivot_z = cfg.get("pivot_z", Vector(lm["shoulder_L"]).z - 0.05)
    lift = cfg.get("lift", 0.0)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    # cut exactly at the shoulder lines so no face straddles arm and body
    for x in (sh_x, -sh_x):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(x, 0, 0), plane_no=(1, 0, 0))
    arm_faces = {"L": set(), "R": set()}
    # half-width of the head, measured just above its lower edge: anything under the head that is no
    # wider than it belongs to the head
    head_hw = max((abs(v.co.x) for v in bm.verts if head_z + 0.01 < v.co.z < head_z + 0.08), default=0.0) + 0.003
    # front-to-back depth of the arms, measured out past the head
    arm_ys = [v.co.y for v in bm.verts if abs(v.co.x) > head_hw + 0.01 and v.co.z < head_z]
    arm_y = (min(arm_ys), max(arm_ys)) if arm_ys else (-1.0, 1.0)
    for f in bm.faces:
        c = f.calc_center_median()
        # (downward faces above the shoulder, and thin side strips at the head's lower edge, belong to
        # the head, not the arm)
        sh_z = Vector(lm["shoulder_L"]).z
        head_rim = abs(c.x) <= head_hw and (
            (f.normal.z < -0.9 and c.z > sh_z)
            or (abs(f.normal.z) < 0.5 and c.z > head_z - 0.015)
            or not (arm_y[0] - 0.004 <= c.y <= arm_y[1] + 0.004)
        )
        if abs(c.x) >= sh_x and c.z < head_z - 0.004 and not head_rim:
            arm_faces["L" if c.x > 0 else "R"].add(f)
    moved = 0
    for side, faces in arm_faces.items():
        if not faces:
            continue
        edges = {e for f in faces for e in f.edges if any(lf not in faces for lf in e.link_faces)}
        bmesh.ops.split_edges(bm, edges=list(edges))
        verts = {v for f in faces for v in f.verts}
        sx = sh_x if side == "L" else -sh_x
        ang = _m.radians(90 if side == "L" else -90)
        rot = Matrix.Translation((sx, 0, pivot_z + lift)) @ Matrix.Rotation(ang, 4, "Y") @ Matrix.Translation((-sx, 0, -pivot_z))
        for v in verts:
            v.co = rot @ v.co
        moved += len(verts)
    bm.to_mesh(ob.data)
    bm.free()
    return moved


def _region_of(p, lm) -> str:
    """Body region (= bone name) of a point, for blocky T-pose models (see split_into_regions)."""
    L = lambda k: Vector(lm[k])  # noqa: E731
    side = "L" if p.x >= 0 else "R"
    ax = abs(p.x)
    if ax >= L("shoulder_L").x and p.z < L("head").z:
        return ("UpperArm_" if ax < L("elbow_L").x else "LowerArm_" if ax < L("wrist_L").x else "Hand_") + side
    if p.z >= L("head").z - 0.01:
        return "Head"
    if p.z < L("hip_L").z:
        return ("UpperLeg_" if p.z >= L("knee_L").z else "LowerLeg_" if p.z >= L("ankle_L").z else "Foot_") + side
    return "Hips" if p.z < L("spine").z else "Spine" if p.z < L("chest").z else "Chest"


def split_into_regions(ob, lm) -> dict:
    """Blocky (voxel) models built as ONE connected mesh in a T-pose: cut the mesh at every joint
    (shoulder, elbow, wrist, neck, waist, hips, knees, ankles) and bind each block rigidly to its bone with a vertex group. Must run BEFORE decimation so no triangle can
    span two blocks. Returns vertex counts per region."""
    L = lambda k: Vector(lm[k])  # noqa: E731
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    # weld texture-seam duplicates first: only real joint cuts may stay open (UVs live on loops, so
    # the texture is unaffected)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    planes = []
    for x in (L("shoulder_L").x, L("elbow_L").x, L("wrist_L").x):
        planes += [((x, 0, 0), (1, 0, 0)), ((-x, 0, 0), (1, 0, 0))]
    for z in (L("head").z - 0.01, L("hip_L").z, L("knee_L").z, L("ankle_L").z, L("spine").z, L("chest").z):
        planes.append(((0, 0, z), (0, 0, 1)))
    planes.append(((0, 0, 0), (1, 0, 0)))  # left / right legs
    for co, no in planes:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)
    region = {f: _region_of(f.calc_center_median(), lm) for f in bm.faces}
    cut = [e for e in bm.edges if len(e.link_faces) == 2 and region[e.link_faces[0]] != region[e.link_faces[1]]]
    bmesh.ops.split_edges(bm, edges=cut)
    # (no caps: most cuts lie on block faces, where caps would z-fight with the surface)
    bm.faces.ensure_lookup_table()
    vreg = {}
    for f in bm.faces:
        r = region.get(f) or _region_of(f.calc_center_median(), lm)
        for v in f.verts:
            vreg[v.index] = r
    bm.to_mesh(ob.data)
    bm.free()
    for g in list(ob.vertex_groups):
        ob.vertex_groups.remove(g)
    buckets = {}
    for i, r in vreg.items():
        buckets.setdefault(r, []).append(i)
    for r, idx in buckets.items():
        ob.vertex_groups.new(name=r).add(idx, 1.0, "REPLACE")
    return {r: len(i) for r, i in buckets.items()}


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


ARM_CHAIN = ("UpperArm", "LowerArm", "Hand")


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
    radii = [r * lm.get("arm_radius_scale", 1.0) * height for r in lm.get("arm_radius", DEFAULT_ARM_RADIUS)]
    ratio = lm.get("arm_ratio", 0.8)
    shoulder_t = lm.get("arm_shoulder_blend", 0.3)
    segs = bone_segments(arm)
    arm_segs = [(f"{p}_{s}", radii[i]) for s in ("L", "R") for i, p in enumerate(ARM_CHAIN)]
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
    side_groups = {s: {gidx[f"{p}_{s}"] for p in ARM_CHAIN} for s in ("L", "R")}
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


def render_portrait(path: str, height: float, focus_z: float, scale: float = 0.62) -> None:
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
    cam_data.ortho_scale = scale * height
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
    if src.lower().endswith((".glb", ".gltf")):
        bpy.ops.import_scene.gltf(filepath=src)
    else:
        bpy.ops.import_scene.fbx(filepath=src)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    ob = meshes[0]
    # glTF imports parent the mesh under empties; keep its world transform and drop the parents
    if ob.parent is not None:
        mw = ob.matrix_world.copy()
        ob.parent = None
        ob.matrix_world = mw
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    if lm.get("yaw_deg"):
        # sources modelled turned to one side: turn them to face -Y (the game's forward) first
        ob.rotation_euler.z += math.radians(lm["yaw_deg"])
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if lm.get("yaw_deg"):
        # re-centre on the ground under the body after the turn
        vs = [v.co for v in ob.data.vertices]
        cx = (min(v.x for v in vs) + max(v.x for v in vs)) / 2
        cy = (min(v.y for v in vs) + max(v.y for v in vs)) / 2
        for v in ob.data.vertices:
            v.co.x -= cx
            v.co.y -= cy
    if lm.get("arms_down"):
        print("ARMS_DOWN moved", arms_down(ob, lm))
    height = max((ob.matrix_world @ Vector(c)).z for c in ob.bound_box)
    regions = split_into_regions(ob, lm) if lm.get("weighting") == "regions" else None
    decimate(ob, int(target_tris), weld=regions is None)
    prep_textures(1024)

    arm = build_armature(lm, 1.0)  # landmarks are already in source units (height ~1)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    status = "auto"
    if lm.get("weighting") == "rigid":
        # a single solid object (e.g. a cube character): the whole mesh follows the hips bone and
        # nothing bends; the skeleton only exists so the game can move and tilt the body
        status = "rigid"
        bpy.ops.object.parent_set(type="ARMATURE_NAME")
        for g in list(ob.vertex_groups):
            ob.vertex_groups.remove(g)
        ob.vertex_groups.new(name="Hips").add([v.index for v in ob.data.vertices], 1.0, "REPLACE")
        fixed = 0
    elif lm.get("weighting") == "regions":
        status = "regions"
        bpy.ops.object.parent_set(type="ARMATURE_NAME")  # keeps the region vertex groups
        fixed = 0
    elif lm.get("weighting") == "islands":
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
        "fallback_weighted_verts": fixed,
        "arm_isolation": arm_stats,
    }
    print("PREP_REPORT " + json.dumps(report))
    if portrait:
        render_portrait(portrait, height, lm.get("portrait_focus_z", 0.8), lm.get("portrait_scale", 0.62))


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(a[0], a[1], a[2], a[3] if len(a) > 3 else "", int(a[4]) if len(a) > 4 else 45000)
