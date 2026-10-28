"""Copy animation clips from a Mixamo-rigged FBX onto a FOX FIGHTERS character rig.

The target is a rigged GLB made by prepare_character.py (game bone names). For every frame, each
target bone is turned so it points the way the matching source bone points in the world (the
difference between the two rest poses, e.g. A-pose vs T-pose, is removed first). The hips' motion
is scaled by the ratio of hip heights. Clips are exported as one glTF animation each (NLA tracks).

Usage:
  python -I retarget_clips.py <target.glb> <source.fbx> <out.glb> <clip>[,<clip>...]
Clip names are the source action names without the "Armature|" prefix; a name may be a prefix of a
longer action name. The inputs are only read.
"""
import sys

import bpy
from mathutils import Quaternion, Vector

# target (game) bone -> Mixamo bone
MAP = {
    "Hips": "Hips", "Spine": "Spine", "Chest": "Spine2", "Neck": "Neck", "Head": "Head",
    "Shoulder_L": "LeftShoulder", "UpperArm_L": "LeftArm", "LowerArm_L": "LeftForeArm", "Hand_L": "LeftHand",
    "Shoulder_R": "RightShoulder", "UpperArm_R": "RightArm", "LowerArm_R": "RightForeArm", "Hand_R": "RightHand",
    "UpperLeg_L": "LeftUpLeg", "LowerLeg_L": "LeftLeg", "Foot_L": "LeftFoot",
    "UpperLeg_R": "RightUpLeg", "LowerLeg_R": "RightLeg", "Foot_R": "RightFoot",
}


def short(n: str) -> str:
    return n.split(":")[-1]


def main(target, source, out, clips):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 24
    bpy.ops.import_scene.gltf(filepath=target)
    tgt = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    before = set(bpy.data.objects)
    keep_actions = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=source, automatic_bone_orientation=False)
    src = next(o for o in bpy.data.objects if o.type == "ARMATURE" and o not in before)
    for o in bpy.data.objects:
        if o not in before and o.type == "MESH":
            bpy.data.objects.remove(o)
    src_bones = {short(b.name): b for b in src.pose.bones}
    src_actions = [a for a in bpy.data.actions if a not in keep_actions]

    def want(a):
        name = a.name.split("|")[1] if "|" in a.name else a.name
        for c in clips:
            if name == c or name.startswith(c):
                return name
        return None

    # rest data (world space)
    def rest_q(obj, bone):
        return (obj.matrix_world @ bone.matrix_local).to_quaternion()

    def rest_dir(obj, bone):
        return ((obj.matrix_world @ bone.tail_local) - (obj.matrix_world @ bone.head_local)).normalized()

    order = [b.name for b in tgt.data.bones if b.name in MAP]
    order.sort(key=lambda n: len(tgt.data.bones[n].parent_recursive))
    align = {}
    for n in order:
        sb = src.data.bones[src_bones[MAP[n]].name]
        tb = tgt.data.bones[n]
        align[n] = rest_dir(tgt, tb).rotation_difference(rest_dir(src, sb))
    src_rest_q = {n: rest_q(src, src.data.bones[src_bones[MAP[n]].name]) for n in order}
    tgt_rest_q = {n: rest_q(tgt, tgt.data.bones[n]) for n in order}
    tgt_world_q = tgt.matrix_world.to_quaternion()
    hips_src = src.data.bones[src_bones["Hips"].name]
    src_hip_rest = src.matrix_world @ hips_src.head_local
    tgt_hip_rest = tgt.matrix_world @ tgt.data.bones["Hips"].head_local
    k = tgt_hip_rest.z / max(1e-6, src_hip_rest.z)

    ad = tgt.animation_data or tgt.animation_data_create()
    made = []
    for a in src_actions:
        name = want(a)
        if not name:
            continue
        src.animation_data.action = a
        if hasattr(src.animation_data, "action_slot") and getattr(a, "slots", None):
            src.animation_data.action_slot = a.slots[0]
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        ad.action = act
        f0, f1 = (int(round(x)) for x in a.frame_range)
        for f in range(f0, f1 + 1):
            bpy.context.scene.frame_set(f)
            arm_q = {}
            for n in order:
                sp = src_bones[MAP[n]]
                posed = (src.matrix_world @ sp.matrix).to_quaternion()
                delta = posed @ src_rest_q[n].inverted()
                world = delta @ align[n] @ tgt_rest_q[n]
                arm_q[n] = tgt_world_q.inverted() @ world
                tb = tgt.data.bones[n]
                # armature space: P_bone = P_parent @ (rest_parent^-1 @ rest_bone) @ basis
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
            hip_now = src.matrix_world @ sp_head(src, src_bones["Hips"])
            d_world = (hip_now - src_hip_rest) * k
            d_arm = tgt.matrix_world.to_3x3().inverted() @ d_world
            hb = tgt.data.bones["Hips"]
            ph = tgt.pose.bones["Hips"]
            ph.location = hb.matrix_local.to_3x3().inverted() @ d_arm
            ph.keyframe_insert("location", frame=f, group="Hips")
        tr = ad.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, f0, act)
        if hasattr(st, "action_slot") and getattr(act, "slots", None):
            st.action_slot = act.slots[0]
        tr.mute = True
        ad.action = None
        made.append((name, f0, f1))
    # back to rest for export, drop the source rig
    for pb in tgt.pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()
    bpy.data.objects.remove(src)
    for a in src_actions:
        bpy.data.actions.remove(a)
    bpy.ops.object.select_all(action="SELECT")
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
        export_jpeg_quality=85,
    )
    print("RETARGET_REPORT", made, "hip_scale", round(k, 3))


def sp_head(obj, pbone):
    return pbone.head


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0], a[1], a[2], [c for c in a[3].split(",") if c])
