"""Optimise a heavy static prop (e.g. the jetski) for the browser, on a copy: the source is only read.

Usage: python -I prepare_prop.py <src.fbx> <out.glb> <target_faces> <texture_px> [preview.png]
Decimates the mesh to about target_faces triangles (UVs kept), resizes its colour / normal /
roughness / metallic maps to texture_px, rests it on z = 0 centred on the origin, and exports a GLB.
"""
import math
import sys

import bpy
from mathutils import Vector


def main(src, out, faces, px, preview=""):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=src)
    ob = next(o for o in bpy.data.objects if o.type == "MESH")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    n = len(ob.data.polygons)
    mod = ob.modifiers.new("dec", "DECIMATE")
    mod.ratio = min(1.0, faces / max(1, n))
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.shade_smooth()
    zs = [v.co.z for v in ob.data.vertices]
    xs = [v.co.x for v in ob.data.vertices]
    ys = [v.co.y for v in ob.data.vertices]
    off = Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs)))
    for v in ob.data.vertices:
        v.co -= off
    for img in bpy.data.images:
        if img.size[0] > px:
            img.scale(px, px)
    print("PROP", n, "->", len(ob.data.polygons), "faces; size", [round(max(c) - min(c), 3) for c in (xs, ys, zs)])
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_image_format="JPEG", export_jpeg_quality=85, export_apply=True, export_yup=True)
    if preview:
        sc = bpy.context.scene
        sc.render.engine = "BLENDER_WORKBENCH"
        sc.display.shading.light = "STUDIO"
        sc.display.shading.color_type = "TEXTURE"
        sc.render.resolution_x, sc.render.resolution_y = 520, 400
        cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
        sc.collection.objects.link(cam)
        sc.camera = cam
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = 1.25
        views = {"side": ((2, 0, 0.18), (math.radians(90), 0, math.radians(90))), "top": ((0, 0, 2), (0, 0, 0)), "front34": ((1.3, -1.3, 0.9), (math.radians(62), 0, math.radians(45)))}
        for name, (loc, rot) in views.items():
            cam.location, cam.rotation_euler = loc, rot
            sc.render.filepath = preview.replace(".png", f"_{name}.png")
            bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0], a[1], int(a[2]), int(a[3]), a[4] if len(a) > 4 else "")
