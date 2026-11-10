import type { CharacterDef } from '../../combat/types';
import { activeBox, box, projectile, special } from '../moves/builders';
import { buildNormals, buildThrow } from '../moves/normals';
import { CLIMAX_COST } from '../moves/universal';
import { COMMON_MISSING } from './common';

const ID = 'fox';
const H = 1.8;
const COLOR = '#b6ff3b';

/** Nine-Tail Eclipse: the move frame of each of its 19 hits (the rising fist lifts the victim off the ground). */
export const ECLIPSE_HITS: Array<{ at: number; y?: number; d?: number }> = [
  { at: 16 }, // front kick
  { at: 34 }, // jab
  { at: 46 }, // hook
  { at: 60 }, // straight
  { at: 82 }, // high spinning kick
  { at: 108 }, // ice arm
  { at: 118 },
  { at: 142 }, // fire arm
  { at: 172, y: 1.15, d: 1.5 }, // rising fire fist
  { at: 262 }, // after the cut-in: the two giant fists crush
  { at: 276 },
  { at: 290 },
  { at: 302 },
  { at: 314 },
  { at: 326, y: 0.35, d: 2.9 }, // knocked back and down, into the path of the beam
  { at: 356 }, // spirit beam
  { at: 366 },
  { at: 376 },
  { at: 392 }, // final burst
];

export const FOX: CharacterDef = {
  id: ID,
  displayName: 'FOX',
  title: 'Neon Tactician',
  style: 'Balanced all-rounder: fireball, rush, invincible anti-air and a teleport.',
  bio: 'Leader of the FOX crew. Wields a cyber-suit tuned to the Robinhood Chain grid and fights with precise, tech-assisted kung-fu.',
  modelPath: 'assets/characters/fox/fox.glb',
  portraitPath: 'assets/ui/portraits/fox.png',
  scale: 1,
  facingYawOffset: 0,
  color: COLOR,
  accent: '#ff7a1a',
  stats: {
    health: 1000,
    walkSpeed: 0.046,
    backWalkSpeed: 0.036,
    dashSpeed: 0.13,
    dashFrames: 14,
    backdashSpeed: 0.11,
    backdashFrames: 12,
    jumpVelocity: 0.2,
    superJumpVelocity: 0.25,
    jumpForwardSpeed: 0.06,
    gravity: 0.0105,
    defense: 1,
    attack: 1,
    width: 0.3,
    height: H,
  },
  normals: buildNormals({ charId: ID, height: H, reach: 1, power: 1, speed: 0, chain: 'standard', color: COLOR, names: { '6MP': 'Tail Hammer', '2HP': 'Kit Launcher' } }),
  throwMove: buildThrow(ID, 'Grid Lock', 120, COLOR),
  specials: [
    special(ID, 'rising_tail', {
      name: 'Rising Tail',
      description: 'Invincible spinning tail kick that rises into the air. FOX\'s answer to jump-ins.',
      category: 'antiair',
      motion: '623',
      button: 'P',
      startup: 4,
      active: 12,
      recovery: 40,
      damage: 62,
      hitstun: 26,
      invuln: [{ from: 1, to: 8, kind: 'strike' }],
      movement: [{ from: 4, to: 4, vx: 0.035, vy: 0.17 }],
      hitboxes: [
        { from: 5, to: 9, box: box(0.45, 1.2, 0.8, 1.1) },
        { from: 10, to: 16, box: box(0.35, 1.8, 0.85, 1.0) },
      ],
      hits: 2,
      hitInterval: 5,
      launch: true,
      knockdown: true,
      airUnblockable: true,
      endsOnLanding: true,
      knockback: { x: 0.03, y: 0.2 },
      anim: 'sp_rising_kick',
      vfx: 'arc',
      color: COLOR,
      ai: { role: 'antiair', minRange: 0, maxRange: 2.2, weight: 3 },
    }),
    special(ID, 'neon_bolt', {
      name: 'Neon Bolt',
      description: 'Fires a bolt of compressed grid energy. LP/MP/HP control the speed.',
      category: 'projectile',
      motion: '236',
      button: 'P',
      startup: 12,
      active: 2,
      recovery: 30,
      projectiles: [projectile({ spawnFrame: 13, offset: { x: 0.75, y: 1.05 }, vx: 0.13, w: 0.6, h: 0.42, damage: 70, visual: 'bolt', color: COLOR, lifetime: 120 })],
      anim: 'sp_palms',
      vfx: 'charge',
      color: COLOR,
      ai: { role: 'zoning', minRange: 2.5, maxRange: 7, weight: 3 },
    }),
    special(ID, 'phase_rush', {
      name: 'Phase Rush',
      description: 'Phases through projectiles while dashing forward with a two-hit strike.',
      category: 'advancing',
      motion: '236',
      button: 'K',
      startup: 9,
      active: 14,
      recovery: 18,
      damage: 48,
      movement: [{ from: 6, to: 22, vx: 0.2 }],
      hitboxes: [activeBox(9, 14, box(0.55, 1.0, 0.8, 0.9))],
      hits: 2,
      hitInterval: 7,
      invuln: [{ from: 5, to: 20, kind: 'projectile' }],
      knockback: { x: 0.09, y: 0.14 },
      pushback: 0.1,
      anim: 'sp_rush',
      vfx: 'trail',
      color: COLOR,
      ai: { role: 'approach', minRange: 1.5, maxRange: 4.5, weight: 2 },
    }),
    special(ID, 'holo_decoy', {
      name: 'Holo Decoy',
      description: 'Leaves a hologram behind and blinks 2.4 m forward, fully invincible. Passes through opponents.',
      category: 'defensive',
      motion: '214',
      button: 'K',
      startup: 5,
      active: 1,
      recovery: 18,
      invuln: [{ from: 1, to: 16, kind: 'full' }],
      teleport: { frame: 8, dx: 2.4 },
      strengthScaled: false,
      anim: 'sp_vanish',
      vfx: 'afterimage',
      color: COLOR,
      ai: { role: 'defensive', minRange: 0, maxRange: 2.5, weight: 1 },
    }),
  ],
  supers: [
    special(ID, 'kitsune_overdrive', {
      name: 'Kitsune Overdrive',
      description: 'SUPER (1 bar): an invincible neon rush that unleashes a seven-hit flurry.',
      category: 'super',
      motion: '236236',
      button: 'P',
      startup: 6,
      active: 32,
      recovery: 26,
      damage: 44,
      chip: 8,
      hitstun: 22,
      invuln: [{ from: 1, to: 14, kind: 'full' }],
      movement: [
        { from: 5, to: 20, vx: 0.22 },
        { from: 21, to: 38, vx: 0.02 },
      ],
      hitboxes: [activeBox(6, 32, box(0.6, 1.0, 0.95, 1.2))],
      hits: 7,
      hitInterval: 4,
      knockdown: true,
      knockback: { x: 0.03, y: 0.06 },
      anim: 'sp_flurry',
      vfx: 'kitsune',
      color: COLOR,
      ai: { role: 'finisher', minRange: 0, maxRange: 3.2, weight: 2 },
    }),
  ],
  // Nine-Tail Eclipse: a scripted, cinematic climax. Opening combo (front kick, three punches, high
  // kick), then FOX's phantom arms take over: an ice arm, a fire arm and a rising fire fist that lifts
  // the opponent; darkness and a cut-in; the two giant fists crush and pummel; a spirit beam ends it.
  climax: special(ID, 'nine_tail_eclipse_climax', {
    name: 'Nine-Tail Eclipse',
    description: 'CLIMAX (2 bars): a kick-and-punch combo, phantom ice and fire arms, then a spirit beam. If the first kick lands, the rest cannot be escaped.',
    category: 'super',
    motion: '236236',
    button: 'K',
    startup: 15,
    active: 380,
    recovery: 36,
    meterCost: CLIMAX_COST,
    damage: 30,
    chip: 12,
    hitstun: 40,
    hitstop: 12,
    invuln: [{ from: 1, to: 396, kind: 'full' }],
    movement: [{ from: 4, to: 15, vx: 0.09 }],
    hitboxes: [activeBox(16, 6, box(0.7, 1.0, 1.25, 1.5))],
    hits: ECLIPSE_HITS.length,
    hitInterval: 12,
    script: { hold: 1.0, hits: ECLIPSE_HITS },
    knockback: { x: 0, y: 0 },
    pushback: 0.05,
    finish: { knockback: { x: 0.2, y: 0.24 }, launch: true },
    hidden: true,
    anim: 'baked_eclipse',
    vfx: 'eclipse',
    color: COLOR,
    ai: { role: 'finisher', minRange: 0, maxRange: 1.9, weight: 2 },
  }),
  animations: { baked_eclipse: 'sp_flurry' },
  // clips from FOX's own FBX (Mixamo-rigged Tripo model, 24 fps). hitAt = the frame the fist or foot is fully out.
  bakedAnims: {
    // boxing from box_02: jab (f21), hook (f30), straight (f43)
    lp: { clip: 'box_02', from: 13, to: 27, fps: 24, hitAt: [21], inPlace: true },
    mp: { clip: 'box_02', from: 23, to: 38, fps: 24, hitAt: [30], inPlace: true },
    hp: { clip: 'box_02', from: 36, to: 56, fps: 24, hitAt: [43], inPlace: true },
    // every kick is the front kick (foot highest at f19)
    lk: { clip: 'front_kick_02', from: 8, to: 30, fps: 24, hitAt: [19], inPlace: true },
    mk: { clip: 'front_kick_02', from: 6, to: 32, fps: 24, hitAt: [19], inPlace: true },
    hk: { clip: 'front_kick_02', from: 0, to: 33, fps: 24, hitAt: [19], inPlace: true },
    hit_body: { clip: 'hit_to_stomach', from: 0, to: 37, fps: 24, speed: 1.8, inPlace: true },
    // start of every match: kung fu moves
    intro: { clip: 'kung fu moves', from: 10, to: 110, fps: 24, speed: 1.3, inPlace: true },
    // knocked out: the defeat fall
    defeat: { clip: 'defeat_03', from: 48, to: 133, fps: 24, speed: 1.3, inPlace: true },
    // the round that wins the match: dance_04
    victory_match: { clip: 'dance_04', from: 20, to: 259, fps: 24, speed: 1.2, inPlace: true },
    // climax: front kick, jab-hook-straight, high spinning kick, two palm thrusts (ice arm), a third
    // (fire arm), arms raised (rising fist), guard (cut-in), two rounds of punches (giant fists), then
    // the straight punch held out for the beam. hitAt counts frames along the joined sequence.
    baked_eclipse: {
      parts: [
        { clip: 'front_kick_02', from: 8, to: 30 },
        { clip: 'box_02', from: 13, to: 56 },
        { clip: 'make him do spinning bird kicks', from: 10, to: 34 },
        { clip: 'kung fu moves', from: 20, to: 46 },
        { clip: 'kung fu moves', from: 76, to: 93 },
        { clip: 'box_02', from: 0, to: 13 },
        { clip: 'box_02', from: 13, to: 56 },
        { clip: 'box_02', from: 13, to: 56 },
        { clip: 'box_02', from: 36, to: 47 },
      ],
      from: 0,
      to: 0,
      fps: 24,
      hitAt: [11, 31, 40, 53, 76, 99, 101, 113, 133, 159, 168, 181, 203, 212, 225, 246, 247, 248, 249],
      inPlace: true,
    },
  },
  cpu: { preferredRange: 2.6, aggression: 0.55, zoning: 0.45, jumpiness: 0.25 },
  missingAssets: [...COMMON_MISSING],
  sourceAsset: 'tripo_convert_06882ded (FOX, Mixamo-rigged Tripo FBX with 9 animations)',
};
