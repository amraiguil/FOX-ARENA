"""Export the supplied FOX arena (Tripo FBX) to glTF geometry exactly as supplied.

No decimation, no transform baked in, no material edits: the mesh keeps all of its triangles,
normals and UVs in the model's own units. Textures are attached afterwards by
scripts/arena_pack.mjs using the original JPEG files byte for byte.
  python3 blender/arena/export_arena_original.py <fbx> <out.glb>
"""
import sys
import bpy  # noqa: E402

fbx, out = sys.argv[1], sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)
ob = next(o for o in bpy.data.objects if o.type == 'MESH')
print('triangles', sum(len(p.vertices) - 2 for p in ob.data.polygons), 'vertices', len(ob.data.vertices))
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=False,
                          export_image_format='NONE', export_materials='PLACEHOLDER', export_cameras=False,
                          export_lights=False, export_animations=False)
