import type { PaintingSpec } from '../../arenas/painted-arena';

/**
 * Arena registry. Add a stage by adding an entry:
 *  - kind 'painted': a 2D illustration used as a deep backdrop behind a real 3D floor (see painted-arena.ts)
 *  - kind 'procedural': built in code
 *  - kind 'gltf': a GLB/glTF model placed behind the fighting plane (fighters stand at z = 0, floor at y = 0)
 * Combat never depends on the arena; only `stageHalfWidth` matters to the simulation.
 */
export interface ArenaDef {
  id: string;
  name: string;
  description: string;
  kind: 'painted' | 'procedural' | 'gltf';
  imagePath?: string;
  painting?: PaintingSpec;
  procedural?: { builder: 'castle'; time: 'night' | 'dusk' };
  modelPath?: string;
  /** half width of the walkable stage (metres) */
  stageHalfWidth: number;
  fog: { color: number; near: number; far: number };
  /** CSS background used for the arena card in menus */
  swatch: string;
}

export const ARENAS: ArenaDef[] = [
  {
    id: 'robinhood_castle',
    name: 'Robinhood Castle',
    description: 'The great gate of the Robinhood castle under a full moon, feather banners glowing over the wet stone terrace.',
    kind: 'painted',
    imagePath: 'assets/arenas/robinhood_castle/robinhood_castle.jpg',
    painting: {
      horizonPx: 545,
      emblem: [590, 560, 200, 130],
      trim: [0, 703, 1365, 49],
      accent: '#b6ff3b',
      warm: '#ffb347',
      backdropHeight: 13.5,
      backdropDistance: 20,
    },
    stageHalfWidth: 8,
    fog: { color: 0x0b1530, near: 30, far: 90 },
    swatch: "center / cover no-repeat url('assets/arenas/robinhood_castle/robinhood_castle.jpg')",
  },
  {
    id: 'castle_night',
    name: 'Inner Courtyard',
    description: 'Behind the gate: torches, crest banners and the Chain city glowing beyond Sherwood.',
    kind: 'procedural',
    procedural: { builder: 'castle', time: 'night' },
    stageHalfWidth: 8,
    fog: { color: 0x0f2421, near: 22, far: 90 },
    swatch: 'linear-gradient(180deg,#050d16,#0f2a32 55%,#2b4a45)',
  },
  {
    id: 'castle_dusk',
    name: 'Courtyard at Dusk',
    description: 'The same courtyard as the sun sets behind the towers.',
    kind: 'procedural',
    procedural: { builder: 'castle', time: 'dusk' },
    stageHalfWidth: 8,
    fog: { color: 0x5a3a44, near: 22, far: 90 },
    swatch: 'linear-gradient(180deg,#1a1638,#7a3c4e 50%,#e0794a 80%,#f6c27a)',
  },
];

export function getArena(id: string): ArenaDef {
  return ARENAS.find((a) => a.id === id) ?? ARENAS[0];
}
