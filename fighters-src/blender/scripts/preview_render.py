"""Decimate a copy of a source FBX in memory and render front/side preview images.

Usage: python -I preview_render.py <file.fbx> <out_prefix>
The source is never written back.
"""
import math
import sys

import bpy


def main(src: str, out: str) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=src)
    mesh = [o for o in bpy.data.objects if o.type == "MESH"][0]
    mod = mesh.modifiers.new("dec", "DECIMATE")
    mod.ratio = 60000 / max(1, len(mesh.data.polygons))
    scn = bpy.context.scene
    scn.render.engine = "CYCLES"
    scn.cycles.samples = 12
    scn.cycles.device = "CPU"
    scn.render.resolution_x = 360
    scn.render.resolution_y = 480
    world = bpy.data.worlds.new("w")
    scn.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[1].default_value = 1.6
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 1.15
    cam = bpy.data.objects.new("cam", cam_data)
    scn.collection.objects.link(cam)
    scn.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    scn.collection.objects.link(sun)
    views = {"front_negY": (0, -3, 0.5, 90, 0, 0), "side_posX": (3, 0, 0.5, 90, 0, 90),
             "back_posY": (0, 3, 0.5, 90, 0, 180)}
    for name, (x, y, z, rx, ry, rz) in views.items():
        cam.location = (x, y, z)
        cam.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
        scn.render.filepath = f"{out}_{name}.png"
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(argv[0], argv[1])
