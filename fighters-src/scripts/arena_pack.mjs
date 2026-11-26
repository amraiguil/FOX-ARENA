// Attach the supplied arena's original texture files (byte for byte) to the exported geometry and
// compress the geometry for the web with meshopt (vertex quantisation + lossless entropy coding).
//   node scripts/arena_pack.mjs <geometry.glb> <textures dir (.fbm)> <out.glb>
// Needs @gltf-transform/core, /extensions, /functions and meshoptimizer (installed outside the game).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { meshopt, reorder, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const [src, texDir, out] = process.argv.slice(2);
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const root = doc.getRoot();
const tex = (name) => doc.createTexture(name).setImage(new Uint8Array(readFileSync(join(texDir, name)))).setMimeType('image/jpeg').setURI(name);
const mat = root.listMaterials()[0] ?? doc.createMaterial();
mat.setName('arena_original')
  .setBaseColorTexture(tex('arena_basecolor.jpg'))
  .setNormalTexture(tex('arena_normal.jpg'))
  .setMetallicRoughnessTexture(tex('arena_rm.jpg'))
  .setMetallicFactor(1)
  .setRoughnessFactor(1);
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) p.setMaterial(mat);
await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(out, doc);
console.log('written', out);
