import type { ArenaDef } from '../data/arenas/arenas';
import { ARENA_GLB } from './world';

/** The 3D arena as a stage card for the character select (more 3D stages can be added here). */
export const ARENA_360: ArenaDef = {
  id: 'fox_arena_360',
  name: 'FOX Arena 360',
  description: 'The FOX Fighters arena: the neon emblem floor between the wolf statues, screens and crystal walls.',
  kind: 'gltf',
  modelPath: ARENA_GLB,
  stageHalfWidth: 13.5,
  fog: { color: 0xcfe0f2, near: 90, far: 430 },
  swatch: "center / cover no-repeat url('assets/arenas/fox_arena/card.webp')",
};

export const ARENA_STAGES: ArenaDef[] = [ARENA_360];
