"""Bring a character that already has a Mixamo skeleton (e.g. rigged on mixamo.com) into FOX FIGHTERS.

Keeps the supplied skeleton and skin weights exactly as they are (including finger and toe
bones) and only renames the core bones to the names the game's animation system drives:
  Hips, Spine, Chest, Neck, Head, Shoulder_*, UpperArm_*, LowerArm_*, Hand_*, UpperLeg_*, LowerLeg_*, Foot_*
Bones without a game name (Spine1, fingers, toes, end bones) keep following their parent.

Usage:
  python -I import_mixamo.py <src.fbx> <out.glb> <portrait.png> [portrait_focus_z] [anim] [drop]
anim = a number N: the FBX's active animation (frames 0..N) is kept in the GLB as one clip "baked".
anim = all: every action is kept as its own clip, named without the "Armature|" prefix;
  drop = comma-separated action names to leave out.
The game cuts clips into moves by frame range (CharacterDef.bakedAnims). The source FBX is only read.
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prepare_character import prep_textures, render_portrait  # noqa: E402

RENAME = {
    "Hips": "Hips",
    "Spine": "Spine",
    "Spine2": "Chest",
    "Neck": "Neck",
    "Head": "Head",
    "LeftShoulder": "Shoulder_L",
    "LeftArm": "UpperArm_L",
    "LeftForeArm": "LowerArm_L",
    "LeftHand": "Hand_L",
    "RightShoulder": "Shoulder_R",
    "RightArm": "UpperArm_R",
    "RightForeArm": "LowerArm_R",
    "RightHand": "Hand_R",
    "LeftUpLeg": "UpperLeg_L",
    "LeftLeg": "LowerLeg_L",
    "LeftFoot": "Foot_L",
    "RightUpLeg": "UpperLeg_R",
    "RightLeg": "LowerLeg_R",
    "RightFoot": "Foot_R",
}


def all_fcurves(a):
    """Channels of an action, for both legacy and layered (4.4+) actions."""
    out = list(getattr(a, "fcurves", []) or [])
    for layer in getattr(a, "layers", []):
        for strip in layer.strips:
            for bag in getattr(strip, "channelbags", []):
                out.extend(bag.fcurves)
    return out


def all_groups(a):
    out = list(getattr(a, "groups", []) or [])
    for layer in getattr(a, "layers", []):
        for strip in layer.strips:
            for bag in getattr(strip, "channelbags", []):
                out.extend(bag.groups)
    return out


def opaque_materials():
    """Plain opaque, non-metal PBR: drop metallic, alpha and specular-texture links (they export as BLEND /
    KHR_materials_specular, which the game renders without depth and can hide the model)."""
    for m in bpy.data.materials:
        if hasattr(m, "blend_method"):
            m.blend_method = "OPAQUE"
        if hasattr(m, "surface_render_method"):
            m.surface_render_method = "DITHERED"
        if not m.use_nodes:
            continue
        nt = m.node_tree
        for n in nt.nodes:
            if n.type != "BSDF_PRINCIPLED":
                continue
            for sock in ("Alpha", "Specular IOR Level", "Specular Tint", "Specular"):
                if sock in n.inputs:
                    for link in list(n.inputs[sock].links):
                        nt.links.remove(link)
            # Tripo's metallic map reads as almost fully metal in the game's lighting (near-black fur)
            for link in list(n.inputs["Metallic"].links):
                nt.links.remove(link)
            n.inputs["Metallic"].default_value = 0.0
            n.inputs["Alpha"].default_value = 1.0
            if "Specular IOR Level" in n.inputs:
                n.inputs["Specular IOR Level"].default_value = 0.5


def main(src, out_glb, portrait, focus_z=0.8, anim="0", drop=""):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=src, automatic_bone_orientation=False)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    # renaming a bone also renames the matching vertex group, so the skin stays bound
    renamed = {}
    for b in arm.data.bones:
        old = b.name
        short = old.split(":")[-1]
        b.name = RENAME.get(short, short)
        renamed[old] = b.name
    # Blender only rewrites the active action's channel paths; fix every other action too
    for a in bpy.data.actions:
        for fc in all_fcurves(a):
            for old, new in renamed.items():
                key = f'pose.bones["{old}"]'
                if key in fc.data_path:
                    fc.data_path = fc.data_path.replace(key, f'pose.bones["{new}"]')
                    break
        for grp in all_groups(a):
            if grp.name in renamed:
                grp.name = renamed[grp.name]
    missing = [n for n in RENAME.values() if n not in arm.data.bones]
    prep_textures(1024)
    opaque_materials()
    sc = bpy.context.scene
    keep_all = anim == "all"
    anim_end = 0 if keep_all else int(anim)
    act = arm.animation_data.action if (anim_end and arm.animation_data) else None
    if act:
        act.name = "baked"
        sc.frame_start, sc.frame_end = 0, anim_end
    elif arm.animation_data:
        arm.animation_data.action = None
    if keep_all:
        dropped = {d.strip() for d in drop.split(",") if d.strip()}
        for a in list(bpy.data.actions):
            short = a.name.split("|")[1] if "|" in a.name else a.name
            if short in dropped:
                bpy.data.actions.remove(a)
            else:
                a.name = short
                a.use_fake_user = True
        # one NLA track per action: exporting by NLA track samples every clip correctly
        # (the "ACTIONS" mode only sampled the active action on layered/slotted actions)
        ad = arm.animation_data or arm.animation_data_create()
        ad.action = None
        for a in bpy.data.actions:
            tr = ad.nla_tracks.new()
            tr.name = a.name
            st = tr.strips.new(a.name, int(a.frame_range[0]), a)
            if hasattr(st, "action_slot") and getattr(a, "slots", None):
                st.action_slot = a.slots[0]
            tr.mute = True
        print("ACTIONS", [a.name for a in bpy.data.actions])
    sc.frame_set(0)
    # lowest point and height of the posed mesh (Blender units, Z up)
    zs = [(o.matrix_world @ v.co).z for o in meshes for v in o.data.vertices]
    height = max(zs) - min(zs)
    for o in meshes:
        o.name = os.path.basename(out_glb).split(".")[0] + "_Mesh"
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_skins=True,
        export_animations=bool(act) or keep_all,
        export_animation_mode="NLA_TRACKS" if keep_all else "ACTIVE_ACTIONS",
        export_frame_range=not keep_all,
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_image_format="JPEG",
        export_jpeg_quality=85,
        export_apply=False,
    )
    print("MIXAMO_REPORT", {"bones": len(arm.data.bones), "missing": missing, "verts": sum(len(o.data.vertices) for o in meshes), "height": round(height, 3)})
    if portrait:
        # portrait in the rest pose, not whatever pose the last evaluated clip left behind
        if arm.animation_data:
            arm.animation_data.action = None
            for tr in arm.animation_data.nla_tracks:
                tr.mute = True
        for pbone in arm.pose.bones:
            pbone.location = (0, 0, 0)
            pbone.rotation_quaternion = (1, 0, 0, 0)
            pbone.rotation_euler = (0, 0, 0)
            pbone.scale = (1, 1, 1)
        bpy.context.view_layer.update()
        render_portrait(portrait, height, focus_z)


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0], a[1], a[2] if len(a) > 2 else "", float(a[3]) if len(a) > 3 else 0.8, a[4] if len(a) > 4 else "0", a[5] if len(a) > 5 else "")
