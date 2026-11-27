import type { CharacterDef } from '../../combat/types';
import { activeBox, box, projectile, special } from '../moves/builders';
import { buildNormals, buildThrow } from '../moves/normals';
import { CLIMAX_COST } from '../moves/universal';
import { COMMON_MISSING } from './common';

const ID = 'null';
const H = 1.9;
const COLOR = '#ff2b4a';

/**
 * Blood Moon: NULL's scripted, cinematic climax (after the user's reference animation).
 * He seizes the opponent, works the body, then charges his right fist until it blazes like a
 * rocket, lunges and sends them flying the length of the world into a stone wall, and looks back.
 * `at` = move frame of each hit (60 Hz); the clip's contact frames (24 fps, `hitAt` below) are
 * matched to these. The lunge, the wall and the last hit leave the victim held where they stand in
 * the simulation: the flight and the wall are staged by the climax's visuals only.
 */
export const BLOOD_MOON_HITS: Array<{ at: number; y?: number; d?: number }> = [
  { at: 16, d: 0.75 }, // seize
  { at: 34 }, // body hook
  { at: 54 }, // body hook
  { at: 98 }, // overhand
  { at: 120 }, // flurry
  { at: 152 },
  { at: 172, d: 1.0 },
  { at: 296 }, // the rocket fist
  { at: 352 }, // the wall
  { at: 470 }, // it is over
];
/** frames of the staging (BloodMoonFx) */
export const BLOOD_MOON = { lunge: 296, wall: 352, end: 470, total: 495, blackout: [264, 280] as [number, number] };

export const NULL_CHAR: CharacterDef = {
  id: ID,
  displayName: 'NULL',
  title: 'The Crimson Fang',
  style: 'Blade rushdown: long-reach slashes, a ground wave and a cross-up shadow step.',
  bio: 'A wolf who erased his own name from the Chain ledger. Hunts alone with a crimson blade and answers to no house.',
  modelPath: 'assets/characters/null/null.glb',
  portraitPath: 'assets/ui/portraits/null.png',
  scale: 1,
  facingYawOffset: 0,
  color: COLOR,
  accent: '#2a0a10',
  stats: {
    health: 980,
    walkSpeed: 0.05,
    backWalkSpeed: 0.038,
    dashSpeed: 0.14,
    dashFrames: 13,
    backdashSpeed: 0.11,
    backdashFrames: 12,
    jumpVelocity: 0.2,
    superJumpVelocity: 0.25,
    jumpForwardSpeed: 0.064,
    gravity: 0.0108,
    defense: 1.0,
    attack: 1.02,
    width: 0.31,
    height: H,
  },
  normals: buildNormals({ charId: ID, height: H, reach: 1.12, power: 1.02, speed: 0, chain: 'rushdown', color: COLOR, names: { '5LP': 'Jab', '5MP': 'Fang Hook', '5HP': 'Crimson Straight', '5LK': 'Snap Front Kick', '5MK': 'Front Kick', '5HK': 'Crimson Front Kick', '6MP': 'Executioner', '2HP': 'Rising Fang' } }),
  throwMove: buildThrow(ID, 'Pack Toss', 120, COLOR),
  specials: [
    special(ID, 'moon_claw', {
      name: 'Moon Claw',
      description: 'Invincible rising crescent slash. Two hits.',
      category: 'antiair',
      motion: '623',
      button: 'P',
      startup: 5,
      active: 10,
      recovery: 36,
      damage: 55,
      invuln: [{ from: 1, to: 6, kind: 'strike' }],
      movement: [{ from: 5, to: 5, vx: 0.03, vy: 0.17 }],
      hitboxes: [
        { from: 6, to: 10, box: box(0.55, 1.3, 0.9, 1.1) },
        { from: 11, to: 15, box: box(0.4, 2.0, 0.9, 1.0) },
      ],
      hits: 2,
      hitInterval: 5,
      launch: true,
      knockdown: true,
      airUnblockable: true,
      endsOnLanding: true,
      knockback: { x: 0.03, y: 0.2 },
      anim: 'sp_slash_rise',
      vfx: 'arc',
      color: COLOR,
      ai: { role: 'antiair', minRange: 0, maxRange: 2.2, weight: 3 },
    }),
    special(ID, 'howl_wave', {
      name: 'Howl Wave',
      description: 'Strikes the ground to send a crimson shockwave along the floor. Two hits.',
      category: 'projectile',
      motion: '236',
      button: 'P',
      startup: 14,
      active: 2,
      recovery: 28,
      projectiles: [projectile({ spawnFrame: 15, offset: { x: 0.8, y: 0.35 }, vx: 0.11, w: 0.7, h: 0.6, hits: 2, hitInterval: 10, damage: 40, visual: 'wave_red', color: COLOR, lifetime: 110 })],
      anim: 'sp_slam',
      color: COLOR,
      ai: { role: 'zoning', minRange: 2.5, maxRange: 6.5, weight: 2 },
    }),
    special(ID, 'lunar_fang', {
      name: 'Lunar Fang',
      description: 'Lightning-fast lunging slash that covers half the screen.',
      category: 'advancing',
      motion: '236',
      button: 'K',
      startup: 7,
      active: 8,
      recovery: 20,
      damage: 85,
      movement: [{ from: 5, to: 14, vx: 0.26 }],
      hitboxes: [activeBox(7, 8, box(0.65, 1.0, 1.05, 0.85))],
      knockback: { x: 0.1, y: 0.15 },
      anim: 'sp_slash',
      vfx: 'trail',
      color: COLOR,
      ai: { role: 'approach', minRange: 1.5, maxRange: 4.2, weight: 3 },
    }),
    special(ID, 'feral_step', {
      name: 'Feral Step',
      description: 'Vanishes and reappears behind the opponent (fully invincible). Sets up cross-ups.',
      category: 'defensive',
      motion: '214',
      button: 'K',
      startup: 8,
      active: 1,
      recovery: 14,
      strengthScaled: false,
      invuln: [{ from: 1, to: 14, kind: 'full' }],
      teleport: { frame: 10, dx: 0, behindOpponent: true },
      anim: 'sp_vanish',
      vfx: 'afterimage',
      color: COLOR,
      ai: { role: 'defensive', minRange: 0, maxRange: 4, weight: 1 },
    }),
  ],
  supers: [
    special(ID, 'eclipse_frenzy', {
      name: 'Eclipse Frenzy',
      description: 'SUPER (1 bar): blood-moon blade storm, seven invincible slashes.',
      category: 'super',
      motion: '236236',
      button: 'P',
      startup: 6,
      active: 30,
      recovery: 26,
      damage: 46,
      chip: 8,
      hitstun: 22,
      invuln: [{ from: 1, to: 12, kind: 'full' }],
      movement: [
        { from: 5, to: 16, vx: 0.26 },
        { from: 17, to: 36, vx: 0.03 },
      ],
      hitboxes: [activeBox(6, 30, box(0.7, 1.0, 1.15, 1.3))],
      hits: 7,
      hitInterval: 4,
      knockdown: true,
      knockback: { x: 0.03, y: 0.06 },
      anim: 'sp_slash_frenzy',
      vfx: 'moon',
      color: COLOR,
      ai: { role: 'finisher', minRange: 0, maxRange: 3.4, weight: 2 },
    }),
  ],
  climax: special(ID, 'blood_moon_climax', {
    name: 'Blood Moon',
    description: 'CLIMAX (2 bars): seizes the opponent, a storm of body blows, then a charged rocket fist that sends them flying into a wall. If the seize lands, the rest cannot be escaped.',
    category: 'super',
    motion: '236236',
    button: 'K',
    startup: 15,
    active: 460,
    recovery: 20,
    meterCost: CLIMAX_COST,
    damage: 52,
    chip: 12,
    hitstun: 40,
    hitstop: 10,
    invuln: [{ from: 1, to: 495, kind: 'full' }],
    movement: [{ from: 3, to: 15, vx: 0.1 }],
    hitboxes: [activeBox(16, 6, box(0.6, 1.1, 1.1, 1.4))],
    hits: BLOOD_MOON_HITS.length,
    hitInterval: 12,
    script: { hold: 0.75, hits: BLOOD_MOON_HITS },
    knockback: { x: 0, y: 0 },
    pushback: 0.05,
    finish: { knockback: { x: 0.06, y: 0.1 }, launch: true },
    hidden: true,
    anim: 'baked_blood_moon',
    vfx: 'bloodmoon',
    color: COLOR,
    ai: { role: 'finisher', minRange: 0, maxRange: 1.7, weight: 2 },
  }),
  animations: { baked_blood_moon: 'sp_slash_frenzy' },
  // clips from NULL's own FBX (Mixamo-rigged Tripo model, 24 fps). hitAt = the frame the fist or foot is fully out.
  bakedAnims: {
    // his normal pose during the fight: the on-the-spot jump, looped
    idle: { clip: 'jump', from: 0, to: 53, fps: 24, repeat: true, inPlace: true },
    // boxing style from box_02: jab (f22), hook (f43), straight (f54)
    lp: { clip: 'box_02', from: 14, to: 32, fps: 24, hitAt: [22], inPlace: true },
    mp: { clip: 'box_02', from: 34, to: 50, fps: 24, hitAt: [43], inPlace: true },
    hp: { clip: 'box_02', from: 46, to: 67, fps: 24, hitAt: [54], inPlace: true },
    // every kick is the front kick (foot highest at f19)
    lk: { clip: 'front_kick_02', from: 8, to: 30, fps: 24, hitAt: [19], inPlace: true },
    mk: { clip: 'front_kick_02', from: 6, to: 32, fps: 24, hitAt: [19], inPlace: true },
    hk: { clip: 'front_kick_02', from: 0, to: 33, fps: 24, hitAt: [19], inPlace: true },
    // getting hit
    hit_body: { clip: 'hit_to_body_01', from: 0, to: 31, fps: 24, speed: 1.6, inPlace: true },
    hit_high: { clip: 'hit_to_body_02', from: 0, to: 41, fps: 24, speed: 2, inPlace: true },
    // start of every match: kung fu moves
    intro: { clip: 'kung fu moves', from: 10, to: 110, fps: 24, speed: 1.3, inPlace: true },
    // when he loses the match (and each lost round)
    lose: { clip: 'angry_01', from: 0, to: 84, fps: 24, speed: 1.1, inPlace: true },
    // Blood Moon: authored in Blender from his own clips (blender/scripts/build_blood_moon.py):
    // seize, body blows, flurry, wind-up, rocket lunge held through the flight, look back
    baked_blood_moon: { clip: 'blood_moon', from: 0, to: 236, fps: 24, hitAt: [6, 16, 27, 49, 60, 76, 86, 148, 176, 235], inPlace: true },
  },
  cpu: { preferredRange: 2.0, aggression: 0.75, zoning: 0.25, jumpiness: 0.3 },
  missingAssets: [...COMMON_MISSING, 'The crimson blade is part of the sculpted mesh (skinned to the right hand).'],
  sourceAsset: 'tripo_convert_3b63962e (NULL, Mixamo-rigged Tripo FBX with 11 animations; coat weights unstuck from the hands on import)',
};
