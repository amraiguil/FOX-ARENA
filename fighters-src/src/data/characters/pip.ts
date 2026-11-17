import type { CharacterDef } from '../../combat/types';
import { activeBox, box, projectile, special } from '../moves/builders';
import { buildNormals, buildThrow } from '../moves/normals';
import { CLIMAX_COST } from '../moves/universal';
import { COMMON_MISSING } from './common';

const ID = 'pip';
const H = 1.6;
const COLOR = '#6dff9e';

/** Prism Piercer: the move frame the big lance is loosed. */
export const PRISM_LANCE_FRAME = 40;

/** Prism Bloom: the frames the ten unseen arrows strike. */
export const BLOOM_ARROWS = [36, 44, 52, 60, 68, 76, 84, 92, 100, 108];

/** Prism Bloom: the move frame of each hit (y / d: where the victim is held from that hit on). */
export const BLOOM_HITS: Array<{ at: number; y?: number; d?: number }> = [
  { at: 11 }, // tail lash
  ...BLOOM_ARROWS.map((at) => ({ at })), // unseen arrows from every side, each one stays stuck
  { at: 140 }, // PIP reappears: the last arrow
  { at: 152 }, // the stuck arrows bloom, a few at a time
  { at: 160 },
  { at: 168 },
  { at: 180 }, // the last, biggest bloom
];

export const PIP: CharacterDef = {
  id: ID,
  displayName: 'PIP',
  title: 'Sherwood Ranger',
  style: 'Zoner: fast arrows, an anti-air volley, a low tail slide and camouflage.',
  bio: 'A gecko scout who knows every tunnel under the Robinhood castle. Never misses a shot, rarely stands still.',
  modelPath: 'assets/characters/pip/pip.glb',
  portraitPath: 'assets/ui/portraits/pip.png',
  scale: 1,
  facingYawOffset: 0,
  color: COLOR,
  accent: '#c0252b',
  stats: {
    health: 950,
    walkSpeed: 0.045,
    backWalkSpeed: 0.04,
    dashSpeed: 0.14,
    dashFrames: 12,
    backdashSpeed: 0.13,
    backdashFrames: 12,
    jumpVelocity: 0.2,
    superJumpVelocity: 0.25,
    jumpForwardSpeed: 0.062,
    gravity: 0.0105,
    defense: 1.02,
    attack: 0.98,
    width: 0.28,
    height: H,
  },
  normals: buildNormals({ charId: ID, height: H, reach: 0.95, power: 0.95, speed: 0, chain: 'zoner', color: COLOR, names: { '5HK': 'Tail Lash', '2HK': 'Tail Sweep', '6MP': 'Satchel Swing', '2HP': 'Leap Frog' } }),
  throwMove: buildThrow(ID, 'Sticky Flip', 110, COLOR),
  specials: [
    special(ID, 'rising_arrow', {
      name: 'Rising Arrow',
      description: 'Anti-air volley: fires an arrow steeply upward with brief invincibility.',
      category: 'antiair',
      motion: '623',
      button: 'P',
      startup: 6,
      active: 2,
      recovery: 26,
      invuln: [{ from: 1, to: 5, kind: 'strike' }],
      projectiles: [projectile({ spawnFrame: 7, offset: { x: 0.4, y: 1.4 }, vx: 0.08, vy: 0.14, w: 0.45, h: 0.45, damage: 70, launch: true, knockdown: true, visual: 'arrow_up', color: COLOR, lifetime: 40 })],
      anim: 'sp_bow_up',
      color: COLOR,
      ai: { role: 'antiair', minRange: 0.8, maxRange: 3.2, weight: 3 },
    }),
    special(ID, 'ranger_shot', {
      name: 'Ranger Shot',
      description: 'A very fast arrow straight ahead.',
      category: 'projectile',
      motion: '236',
      button: 'P',
      startup: 12,
      active: 2,
      recovery: 22,
      projectiles: [projectile({ spawnFrame: 13, offset: { x: 0.7, y: 1.0 }, vx: 0.22, w: 0.6, h: 0.18, damage: 55, visual: 'arrow', color: COLOR, lifetime: 80 })],
      anim: 'sp_bow',
      color: COLOR,
      ai: { role: 'zoning', minRange: 2.5, maxRange: 8, weight: 4 },
    }),
    special(ID, 'sky_shot', {
      name: 'Sky Shot',
      description: 'Air only: fires an arrow diagonally downward.',
      category: 'projectile',
      motion: '236',
      button: 'P',
      air: true,
      startup: 8,
      active: 2,
      recovery: 14,
      projectiles: [projectile({ spawnFrame: 9, offset: { x: 0.5, y: 0.6 }, vx: 0.16, vy: -0.12, w: 0.5, h: 0.2, damage: 50, visual: 'arrow', color: COLOR, lifetime: 70, guard: 'overhead' })],
      anim: 'sp_bow_air',
      color: COLOR,
      ai: { role: 'zoning', minRange: 2, maxRange: 6, weight: 1 },
    }),
    special(ID, 'tail_slide', {
      name: 'Tail Slide',
      description: 'Slides under projectiles with a low tail swipe that knocks down.',
      category: 'advancing',
      motion: '236',
      button: 'K',
      startup: 8,
      active: 14,
      recovery: 20,
      damage: 70,
      guard: 'low',
      knockdown: true,
      invuln: [{ from: 6, to: 20, kind: 'projectile' }],
      movement: [{ from: 7, to: 21, vx: 0.17 }],
      hitboxes: [activeBox(8, 14, box(0.55, 0.2, 0.85, 0.4))],
      anim: 'sp_slide',
      vfx: 'dust',
      color: COLOR,
      ai: { role: 'approach', minRange: 1.4, maxRange: 4, weight: 2 },
    }),
    special(ID, 'chameleon_fade', {
      name: 'Chameleon Fade',
      description: 'Turns nearly invisible and slips backward, invincible for 20 frames.',
      category: 'defensive',
      motion: '214',
      button: 'K',
      startup: 2,
      active: 20,
      recovery: 10,
      strengthScaled: false,
      invuln: [{ from: 1, to: 20, kind: 'full' }],
      movement: [{ from: 2, to: 20, vx: -0.09 }],
      anim: 'sp_vanish',
      vfx: 'fade',
      color: COLOR,
      ai: { role: 'defensive', minRange: 0, maxRange: 2, weight: 1 },
    }),
  ],
  supers: [
    // Prism Piercer: three quick prism arrows, then a fully drawn lance of light that pierces
    special(ID, 'prism_piercer', {
      name: 'Prism Piercer',
      description: 'SUPER (1 bar): three rapid prism arrows, then a fully drawn lance of rainbow light that hits three times.',
      category: 'super',
      motion: '236236',
      button: 'P',
      startup: 12,
      active: 34,
      recovery: 26,
      invuln: [{ from: 1, to: 14, kind: 'full' }],
      projectiles: [
        ...[13, 19, 25].map((f, i) =>
          projectile({ spawnFrame: f, offset: { x: 0.7, y: [1.25, 1.05, 1.4][i] }, vx: 0.34, w: 0.6, h: 0.3, damage: 30, chip: 6, hitstun: 22, visual: 'sig_prism', color: ['#ff5f8f', '#ffd84a', '#5fd8ff'][i], lifetime: 50, durability: 2 }),
        ),
        projectile({ spawnFrame: PRISM_LANCE_FRAME, offset: { x: 0.8, y: 1.2 }, vx: 0.42, w: 1.1, h: 0.6, hits: 3, hitInterval: 4, damage: 44, chip: 10, hitstun: 26, knockback: { x: 0.12, y: 0.14 }, visual: 'sig_lance', color: '#ffffff', lifetime: 40, durability: 8 }),
      ],
      anim: 'sp_prism',
      vfx: 'aura',
      color: '#a8ff6a',
      ai: { role: 'finisher', minRange: 0, maxRange: 8, weight: 2 },
    }),
  ],
  // Prism Bloom: a scripted climax. A tail lash; if it lands, PIP vanishes (chameleon) and arrows come
  // from every side, each one staying stuck in the opponent. She reappears, looses one last arrow, and
  // every stuck arrow bursts into a rainbow bloom.
  climax: special(ID, 'prism_bloom_climax', {
    name: 'Prism Bloom',
    description: 'CLIMAX (2 bars): a tail lash, then PIP vanishes and ten arrows strike from every side and stay stuck; one last arrow makes them all burst into rainbow blooms. If the lash lands, the rest cannot be escaped.',
    category: 'super',
    motion: '236236',
    button: 'K',
    startup: 10,
    active: 174,
    recovery: 30,
    meterCost: CLIMAX_COST,
    damage: 30,
    chip: 10,
    hitstun: 40,
    hitstop: 9,
    invuln: [{ from: 1, to: 216, kind: 'full' }],
    movement: [{ from: 2, to: 9, vx: 0.08 }],
    hitboxes: [activeBox(10, 6, box(0.75, 0.9, 1.4, 1.1))],
    hits: BLOOM_HITS.length,
    hitInterval: 8,
    script: { hold: 2.0, hits: BLOOM_HITS },
    knockback: { x: 0, y: 0 },
    pushback: 0.05,
    finish: { knockback: { x: 0.14, y: 0.26 }, launch: true },
    hidden: true,
    anim: 'sp_bloom',
    vfx: 'sig',
    color: '#8dff6a',
    ai: { role: 'finisher', minRange: 0, maxRange: 2.2, weight: 2 },
  }),
  animations: {},
  cpu: { preferredRange: 4.5, aggression: 0.35, zoning: 0.8, jumpiness: 0.25 },
  missingAssets: [...COMMON_MISSING, 'No bow model in the supplied mesh: arrows are visual effects fired from the hands.'],
  sourceAsset: 'pip_3d_model.zip (Tripo FBX, static mesh)',
};
