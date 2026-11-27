import bpy, sys
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='/home/claude/FF2/public/assets/characters/jetski/jetski.glb')
pts=[]
for o in bpy.data.objects:
    if o.type=='MESH':
        M=o.matrix_world
        pts += [M @ v.co for v in o.data.vertices]
# Blender Z-up; glTF +Z forward -> Blender -Y forward
xs=[p.x for p in pts]; ys=[p.y for p in pts]; zs=[p.z for p in pts]
print('bbox', min(xs),max(xs), min(ys),max(ys), min(zs),max(zs), len(pts))
# slice the hull along its length: highest point and widest at height per slice
import collections
L=max(ys)-min(ys)
for i in range(20):
    y0=min(ys)+L*i/20; y1=y0+L/20
    s=[p for p in pts if y0<=p.y<y1]
    if not s: continue
    top=max(s,key=lambda p:p.z)
    hi=[p for p in s if p.z>top.z-0.03]
    print(f'{i:2d} y[{y0:.3f},{y1:.3f}] topz={top.z:.3f} x-span at top={min(p.x for p in hi):.3f}..{max(p.x for p in hi):.3f}')
