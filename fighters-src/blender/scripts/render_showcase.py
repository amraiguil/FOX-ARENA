"""High-quality full-body showcase render for the VS screen (Cycles, transparent background).

Uses the ORIGINAL source model (full mesh + full-size textures, only read). Rigged sources can be
posed from one frame of one of their animations.

Usage: [DETACH_ARMS=1] [HUB_TEX=basecolor.jpg HUB_METAL=0.3] python -I render_showcase.py <src.fbx|glb> <out.png> <height_px> [action_name frame] [yaw_deg]
The character faces the camera in 3/4 view, turned toward screen-right.
"""
import math
import os
import sys

import bpy
from mathutils import Vector


def main(src, out, hpx, action=None, frame=0, yaw=0.0, samples=48, nometal=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if src.lower().endswith((".glb", ".gltf")):
        bpy.ops.import_scene.gltf(filepath=src)
    else:
        bpy.ops.import_scene.fbx(filepath=src)
    if os.environ.get("HUB_TEX"):
        # website (hub) models keep their colour map in a separate image, as on the site
        img = bpy.data.images.load(os.environ["HUB_TEX"])
        metal = float(os.environ.get("HUB_METAL", "0.06"))
        for m in bpy.data.materials:
            if not m.use_nodes:
                continue
            nt = m.node_tree
            bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if not bsdf:
                continue
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
            bsdf.inputs["Metallic"].default_value = metal
            bsdf.inputs["Roughness"].default_value = 0.65
    if os.environ.get("DETACH_ARMS"):
        # same clothing fix as the game model (import_mixamo.py ... detach_arms)
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from import_mixamo import detach_arms, fill_unweighted, fix_strays

        ms = [o for o in bpy.data.objects if o.type == "MESH"]
        detach_arms(ms)
        fix_strays(ms)
        fill_unweighted(ms)
    sc = bpy.context.scene
    if nometal:
        # some sources' metallic maps read as grey metal on fur and cloth
        for m in bpy.data.materials:
            if m.use_nodes:
                for n in m.node_tree.nodes:
                    if n.type == "BSDF_PRINCIPLED":
                        for l in list(n.inputs["Metallic"].links):
                            m.node_tree.links.remove(l)
                        n.inputs["Metallic"].default_value = 0.0
                        bl = list(n.inputs["Base Color"].links)
                        if bl:
                            hs = m.node_tree.nodes.new("ShaderNodeHueSaturation")
                            hs.inputs["Saturation"].default_value = 1.45
                            hs.inputs["Value"].default_value = 0.82
                            m.node_tree.links.new(bl[0].from_socket, hs.inputs["Color"])
                            m.node_tree.links.new(hs.outputs[0], n.inputs["Base Color"])
                        # fur and cloth: keep the roughness map but never let it go glossy
                        rl = list(n.inputs["Roughness"].links)
                        if rl:
                            mx = m.node_tree.nodes.new("ShaderNodeMath")
                            mx.operation = "MAXIMUM"
                            mx.inputs[1].default_value = 0.72
                            m.node_tree.links.new(rl[0].from_socket, mx.inputs[0])
                            m.node_tree.links.new(mx.outputs[0], n.inputs["Roughness"])
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm and action:
        act = next(a for a in bpy.data.actions if action in a.name)
        arm.animation_data_create()
        arm.animation_data.action = act
        if hasattr(arm.animation_data, "action_slot") and getattr(act, "slots", None):
            arm.animation_data.action_slot = act.slots[0]
        sc.frame_set(int(frame))
    lm_path = os.environ.get("SHOW_ARMS_DOWN")
    if lm_path:
        arms_down_bend(lm_path, float(os.environ.get("SHOW_ARMS_ANGLE", "76")))
    roots = [o for o in bpy.data.objects if o.parent is None]
    if yaw:
        for o in roots:
            o.rotation_euler.z += math.radians(yaw)
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    # posed, evaluated bounds
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in meshes:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        step = max(1, len(me.vertices) // 20000)
        pts += [ev.matrix_world @ me.vertices[i].co for i in range(0, len(me.vertices), step)]
        ev.to_mesh_clear()
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    c = (mn + mx) / 2
    h = mx.z - mn.z
    w = max(mx.x - mn.x, mx.y - mn.y)
    # camera: 3/4 view, slightly low (heroic), orthographic so the figure fills the frame
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    sc.render.film_transparent = True
    sc.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    sc.view_settings.exposure = float(__import__("os").environ.get("SHOW_EXPOSURE", "-1.1"))
    try:
        sc.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        sc.view_settings.look = "None"
    aspect = max(0.55, min(1.0, (w * 1.2) / (h * 1.1)))
    sc.render.resolution_y = int(hpx)
    sc.render.resolution_x = int(hpx * aspect)
    sc.render.resolution_percentage = 100
    cd = bpy.data.cameras.new("cam")
    cd.type = "ORTHO"
    cd.ortho_scale = h * 1.1 if aspect < 1.0 else w * 1.2
    cam = bpy.data.objects.new("cam", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    ang = math.radians(28)  # turned toward screen-right
    dist = h * 4
    cam.location = (c.x + math.sin(ang) * dist, c.y - math.cos(ang) * dist, c.z)
    cam.rotation_euler = (math.radians(90), 0, ang)
    # lights: soft key, warm fill, strong cool/warm rims for a dramatic poster look
    def light(name, kind, energy, loc, color, size=1.0):
        ld = bpy.data.lights.new(name, kind)
        ld.energy = energy
        ld.color = color
        if kind == "AREA":
            ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        sc.collection.objects.link(lo)
        d = Vector(c) - lo.location
        lo.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    s = h  # scale lights with the character
    light("key", "AREA", 480 * s * s, (c.x + 1.6 * s, c.y - 2.2 * s, c.z + 1.2 * s), (1.0, 0.95, 0.9), 1.6 * s)
    light("fill", "AREA", 110 * s * s, (c.x - 2.2 * s, c.y - 1.6 * s, c.z + 0.2 * s), (1.0, 0.75, 0.55), 2.0 * s)
    light("rimL", "AREA", 1300 * s * s, (c.x - 1.4 * s, c.y + 2.0 * s, c.z + 0.6 * s), (1.0, 0.45, 0.15), 0.8 * s)
    light("rimR", "AREA", 900 * s * s, (c.x + 1.8 * s, c.y + 1.8 * s, c.z + 0.9 * s), (0.6, 0.8, 1.0), 0.8 * s)
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.04, 0.04, 1)
    sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.35
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print("SHOWCASE", out, sc.render.resolution_x, sc.render.resolution_y)


def arms_down_bend(lm_path, angle_deg):
    """Showcase only: bend a T-pose static mesh's arms down to its sides with a smooth bend at the
    shoulder (the landmark file gives shoulder, head and hip heights in the source's own units)."""
    import json
    import numpy as np
    lm = json.load(open(lm_path))
    sx = lm["shoulder_L"][0]
    sz = lm["shoulder_L"][2]
    head_z = lm["head"][2]
    hip_z = lm["hip_L"][2]
    wx, wz = lm["wrist_L"][0], lm["wrist_L"][2]
    cur = math.degrees(math.atan2(sz - wz, wx - sx))  # how far the arms already point down
    turn = max(0.0, angle_deg - cur)
    for o in [o for o in bpy.data.objects if o.type == "MESH"]:
        bpy.context.view_layer.objects.active = o
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
        o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        me = o.data
        n = len(me.vertices)
        co = np.empty(n * 3, dtype=np.float64)
        me.vertices.foreach_get("co", co)
        co = co.reshape(n, 3)
        x, z = co[:, 0], co[:, 2]
        ax = np.abs(x)
        side = np.sign(x)
        d = ax - sx
        blend = 0.07
        t = np.clip((d + blend * 0.35) / blend, 0, 1)
        t = t * t * (3 - 2 * t)
        # only the arm band (around shoulder height, under the head)
        arm = (z < head_z) & (z > hip_z + float(__import__("os").environ.get("SHOW_ARMS_MINZ", "0.04"))) & (d > -blend * 0.35)
        th = np.radians(turn) * t * side * arm
        px = side * sx
        pz = sz - 0.03
        rx, rz = x - px, z - pz
        c, sn = np.cos(th), np.sin(th)
        co[:, 0] = px + rx * c + rz * sn
        co[:, 2] = pz - rx * sn + rz * c
        # arms hanging down: keep them just outside the body
        me.vertices.foreach_set("co", co.reshape(-1))
        me.update()
    print("ARMS_DOWN bent", round(turn, 1))


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0], a[1], int(a[2]), a[3] if len(a) > 3 and a[3] != "-" else None, int(a[4]) if len(a) > 4 else 0, float(a[5]) if len(a) > 5 else 0.0, int(a[6]) if len(a) > 6 else 48, len(a) > 7 and a[7] == "nometal")
