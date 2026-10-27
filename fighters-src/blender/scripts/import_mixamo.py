"""Bring a character that already has a Mixamo skeleton (e.g. rigged on mixamo.com) into FOX FIGHTERS.

Keeps the supplied skeleton and skin weights exactly as they are (including finger and toe
bones) and only renames the core bones to the names the game's animation system drives:
  Hips, Spine, Chest, Neck, Head, Shoulder_*, UpperArm_*, LowerArm_*, Hand_*, UpperLeg_*, LowerLeg_*, Foot_*
Bones without a game name (Spine1, fingers, toes, end bones) keep following their parent.

Usage:
  python -I import_mixamo.py <src.fbx> <out.glb> <portrait.png> [portrait_focus_z]
The source FBX is only read.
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


def main(src, out_glb, portrait, focus_z=0.8):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=src, automatic_bone_orientation=False)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    # renaming a bone also renames the matching vertex group, so the skin stays bound
    for b in arm.data.bones:
        short = b.name.split(":")[-1]
        if short in RENAME:
            b.name = RENAME[short]
        else:
            b.name = short
    missing = [n for n in RENAME.values() if n not in arm.data.bones]
    prep_textures(1024)
    # lowest point and height of the posed mesh (Blender units, Z up)
    zs = [(o.matrix_world @ v.co).z for o in meshes for v in o.data.vertices]
    height = max(zs) - min(zs)
    for o in meshes:
        o.name = "orin_Mesh"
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
    print("MIXAMO_REPORT", {"bones": len(arm.data.bones), "missing": missing, "verts": sum(len(o.data.vertices) for o in meshes), "height": round(height, 3)})
    if portrait:
        render_portrait(portrait, height, focus_z)


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0], a[1], a[2] if len(a) > 2 else "", float(a[3]) if len(a) > 3 else 0.8)
