"""Retarget animation clips between the roster's Mixamo-rigged GLB characters (Blender 5.3, bpy).

Each target bone is turned so it points the way the same-named source bone points in the world,
after removing the difference between the two rest poses; the hips' travel is scaled by the ratio
of hip heights. The target's own clips are kept; new clips are added under new names. The inputs
are only read: the result is written to a NEW file.

Usage:
  python3 share_clips_glb.py <target.glb> <out.glb> <source.glb>:<clip>:<new_name> [...]
"""
import sys

import bpy  # noqa: E402
from mathutils import Quaternion, Vector

BODY = [
    "Hips", "Spine", "Spine1", "Chest", "Neck", "Head",
    "Shoulder_L", "UpperArm_L", "LowerArm_L", "Hand_L", "Shoulder_R", "UpperArm_R", "LowerArm_R", "Hand_R",
    "UpperLeg_L", "LowerLeg_L", "Foot_L", "LeftToeBase", "UpperLeg_R", "LowerLeg_R", "Foot_R", "RightToeBase",
]


def import_glb(path):
    before = set(bpy.data.objects)
    acts = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    arm = next(o for o in new if o.type == "ARMATURE")
    return arm, new, [a for a in bpy.data.actions if a not in acts]


def main(target, out, jobs, anim_only=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 24
    tgt, _tgt_objs, tgt_actions = import_glb(target)
    ad = tgt.animation_data or tgt.animation_data_create()
    # keep the target's own clips as NLA tracks so they are exported again
    for a in tgt_actions:
        a.use_fake_user = True
    existing = {t.name for t in ad.nla_tracks}
    for a in tgt_actions:
        if a.name not in existing:
            tr = ad.nla_tracks.new()
            tr.name = a.name
            st = tr.strips.new(a.name, int(a.frame_range[0]), a)
            if getattr(a, "slots", None):
                st.action_slot = a.slots[0]
            tr.mute = True
    ad.action = None
    tgt_world_q = tgt.matrix_world.to_quaternion()
    made = []
    cache = {}
    for src_path, clip, new_name in jobs:
        if src_path not in cache:
            cache[src_path] = import_glb(src_path)
        src, src_objs, src_actions = cache[src_path]
        for o in src_objs:
            if o.type == "MESH":
                o.hide_viewport = True
        act_src = next((a for a in src_actions if a.name == clip or a.name.startswith(clip)), None)
        if act_src is None:
            print("MISSING", src_path, clip)
            continue
        order = [n for n in BODY if n in tgt.data.bones and n in src.data.bones]
        order.sort(key=lambda n: len(tgt.data.bones[n].parent_recursive))

        def rest_q(obj, b):
            return (obj.matrix_world @ b.matrix_local).to_quaternion()

        def rest_dir(obj, b):
            return ((obj.matrix_world @ b.tail_local) - (obj.matrix_world @ b.head_local)).normalized()

        align = {n: rest_dir(tgt, tgt.data.bones[n]).rotation_difference(rest_dir(src, src.data.bones[n])) for n in order}
        src_rest = {n: rest_q(src, src.data.bones[n]) for n in order}
        tgt_rest = {n: rest_q(tgt, tgt.data.bones[n]) for n in order}
        src_hip = src.matrix_world @ src.data.bones["Hips"].head_local
        tgt_hip = tgt.matrix_world @ tgt.data.bones["Hips"].head_local
        k = tgt_hip.z / max(1e-6, src_hip.z)
        sad = src.animation_data or src.animation_data_create()
        sad.action = act_src
        if getattr(act_src, "slots", None):
            sad.action_slot = act_src.slots[0]
        act = bpy.data.actions.new(new_name)
        act.use_fake_user = True
        ad.action = act
        f0, f1 = (int(round(x)) for x in act_src.frame_range)
        for f in range(f0, f1 + 1):
            scene.frame_set(f)
            arm_q = {}
            for n in order:
                posed = (src.matrix_world @ src.pose.bones[n].matrix).to_quaternion()
                world = posed @ src_rest[n].inverted() @ align[n] @ tgt_rest[n]
                arm_q[n] = tgt_world_q.inverted() @ world
                tb = tgt.data.bones[n]
                rest = tb.matrix_local.to_quaternion()
                if tb.parent and tb.parent.name in arm_q:
                    rel = tb.parent.matrix_local.to_quaternion().inverted() @ rest
                    basis = rel.inverted() @ arm_q[tb.parent.name].inverted() @ arm_q[n]
                else:
                    basis = rest.inverted() @ arm_q[n]
                pb = tgt.pose.bones[n]
                pb.rotation_mode = "QUATERNION"
                pb.rotation_quaternion = basis
                pb.keyframe_insert("rotation_quaternion", frame=f, group=n)
            hip_now = src.matrix_world @ src.pose.bones["Hips"].head
            d_arm = tgt.matrix_world.to_3x3().inverted() @ ((hip_now - src_hip) * k)
            hb = tgt.data.bones["Hips"]
            ph = tgt.pose.bones["Hips"]
            ph.location = hb.matrix_local.to_3x3().inverted() @ d_arm
            ph.keyframe_insert("location", frame=f, group="Hips")
        tr = ad.nla_tracks.new()
        tr.name = new_name
        st = tr.strips.new(new_name, f0, act)
        if getattr(act, "slots", None):
            st.action_slot = act.slots[0]
        tr.mute = True
        ad.action = None
        made.append((new_name, f0, f1))
    for pb in tgt.pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()
    for src, objs, acts in cache.values():
        for o in objs:
            bpy.data.objects.remove(o, do_unlink=True)
    if anim_only:
        # a small clips-only file: the skeleton and the new clips (the model itself is not copied)
        for o in list(bpy.data.objects):
            if o.type != "ARMATURE":
                bpy.data.objects.remove(o, do_unlink=True)
        new_names = {m[0] for m in made}
        for t in list(ad.nla_tracks):
            if t.name not in new_names:
                ad.nla_tracks.remove(t)
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_image_format="JPEG",
        export_image_quality=90,
    )
    print("SHARE_REPORT", made)


if __name__ == "__main__":
    a = sys.argv[1:]
    only = "--anim-only" in a
    a = [x for x in a if x != "--anim-only"]
    main(a[0], a[1], [tuple(j.split(":", 2)) for j in a[2:]], only)
