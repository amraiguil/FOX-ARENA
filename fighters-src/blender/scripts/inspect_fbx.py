"""Inspect a source FBX (read-only) and print a JSON inventory.

Usage:  python -I inspect_fbx.py <file.fbx> <out.json>
(Runs with the `bpy` module, Blender 5.x.)  The source file is never modified.
"""
import json
import sys

import bpy
from mathutils import Vector


def main(src: str, out: str) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=src, automatic_bone_orientation=False)
    info = {"source": src, "objects": [], "armatures": [], "actions": [], "materials": [], "images": []}
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    total_tris = 0
    for ob in bpy.data.objects:
        entry = {"name": ob.name, "type": ob.type, "parent": ob.parent.name if ob.parent else None,
                 "scale": list(ob.scale), "rotation": list(ob.rotation_euler)}
        if ob.type == "MESH":
            me = ob.data
            me.calc_loop_triangles()
            tris = len(me.loop_triangles)
            total_tris += tris
            entry.update(verts=len(me.vertices), tris=tris,
                         vgroups=len(ob.vertex_groups),
                         shape_keys=len(me.shape_keys.key_blocks) if me.shape_keys else 0,
                         materials=[m.name for m in me.materials if m])
            for c in ob.bound_box:
                w = ob.matrix_world @ Vector(c)
                mins = Vector(map(min, mins, w))
                maxs = Vector(map(max, maxs, w))
        if ob.type == "ARMATURE":
            bones = [b.name for b in ob.data.bones]
            info["armatures"].append({"name": ob.name, "bone_count": len(bones), "bones": bones})
        info["objects"].append(entry)
    for act in bpy.data.actions:
        fr = act.frame_range
        info["actions"].append({"name": act.name, "frame_start": fr[0], "frame_end": fr[1]})
    for m in bpy.data.materials:
        texs = []
        if m.use_nodes:
            for n in m.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image:
                    texs.append(n.image.name)
        info["materials"].append({"name": m.name, "textures": texs})
    for im in bpy.data.images:
        info["images"].append({"name": im.name, "size": list(im.size), "filepath": im.filepath})
    info["bounds_min"] = list(mins)
    info["bounds_max"] = list(maxs)
    info["total_tris"] = total_tris
    info["fps"] = bpy.context.scene.render.fps
    with open(out, "w") as f:
        json.dump(info, f, indent=1)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(argv[0], argv[1])
