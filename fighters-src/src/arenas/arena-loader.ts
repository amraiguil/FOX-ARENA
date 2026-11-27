import * as THREE from 'three';
import type { ArenaDef } from '../data/arenas/arenas';
import type { AssetLoader } from '../engine/asset-loader';
import { buildCastleArena, type BuiltArena } from './castle-arena';
import { buildPaintedArena } from './painted-arena';
import { withAtmosphere } from './arena-atmosphere';

/** Builds any arena kind into a scene group. Combat code never depends on the arena. */
export async function loadArena(def: ArenaDef, loader: AssetLoader, quality: 'low' | 'high'): Promise<BuiltArena> {
  if (def.kind === 'painted' && def.imagePath && def.painting) {
    const tex = await loader.texture(def.imagePath);
    const built = buildPaintedArena(tex.image as HTMLImageElement, def.painting, def.stageHalfWidth, quality);
    // the stone floor runs from the backdrop to 8 m in front of it (see painted-arena.ts)
    const depth = def.painting.backdropDistance + 8;
    return withAtmosphere(built, def.painting.day ? 'day' : 'night', quality, def.stageHalfWidth, { depth, centerZ: -def.painting.backdropDistance + depth / 2 });
  }
  if (def.kind === 'gltf' && def.modelPath) {
    const base = buildCastleArena({ time: 'night', stageHalfWidth: def.stageHalfWidth, quality });
    const g = await loader.loadGLTF(def.modelPath);
    base.group.clear();
    base.group.add(base.sunLight, base.sunLight.target, new THREE.HemisphereLight(0xffffff, 0x333333, 1.0));
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.receiveShadow = true;
    });
    base.group.add(g.scene);
    return base;
  }
  return buildCastleArena({ time: def.procedural?.time ?? 'night', stageHalfWidth: def.stageHalfWidth, quality });
}
