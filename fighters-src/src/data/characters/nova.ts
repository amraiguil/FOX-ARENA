import type { CharacterDef } from '../../combat/types';
import { activeBox, box, projectile, special } from '../moves/builders';
import { buildNormals, buildThrow } from '../moves/normals';
import { CLIMAX_COST } from '../moves/universal';
import { COMMON_MISSING } from './common';

const ID = 'nova';
const H = 1.68;
const COLOR = '#b9c7d6';

/** Gale Crescent: the move frame the crescent of wind leaves the kick. */
export const GALE_FRAME = 31;

/** Supernova Talon: the move frame of each hit (y / d: where the victim is held from that hit on).
 * The straight sends them up; NOVA follows them into the sky, and the comet dive brings them down. */
export const SUPERNOVA_HITS: Array<{ at: number; y?: number; d?: number }> = [
  { at: 19 }, // front kick
  { at: 32 }, // jab
  { at: 44 }, // hook
  { at: 56, y: 3.2, d: 1.6 }, // straight: launched skyward
  { at: 76, y: 6.4 }, // NOVA catches up: strikes on the way up
  { at: 96, y: 9.2 },
  { at: 112 }, // above the clouds: the owl constellation's stars strike
  { at: 128 },
  { at: 150 }, // the comet hits them at the top
  { at: 158, y: 0, d: 1.5 }, // and drives them down
  { at: 176 }, // crater impact
];

/**
 * NOVA, the night owl: a boxer-kicker in black tactical gear. Her punches, kicks, super, climax,
 * match intro, win and loss all play the animations from her own rigged FBX (NOVA.zip).
 */
export const NOVA: CharacterDef = {
  id: ID,
  displayName: 'NOVA',
  title: 'The Night Owl',
  style: 'Striker: boxing combos, a spinning front kick super and a diving climax.',
  bio: 'A silent sentinel of the Robinhood night watch. She studies every opponent from the rooftops, then drops in and ends it with her fists.',
  modelPath: 'assets/characters/nova/nova.glb',
  portraitPath: 'assets/ui/portraits/nova.png',
  scale: 1,
  facingYawOffset: 0,
  color: COLOR,
  accent: '#c9a84a',
  stats: {
    health: 980,
    walkSpeed: 0.045,
    backWalkSpeed: 0.037,
    dashSpeed: 0.13,
    dashFrames: 13,
    backdashSpeed: 0.115,
    backdashFrames: 13,
    jumpVelocity: 0.19,
    superJumpVelocity: 0.24,
    jumpForwardSpeed: 0.06,
    gravity: 0.0105,
    defense: 1,
    attack: 1.02,
    width: 0.3,
    height: H,
  },
  normals: buildNormals({
    charId: ID,
    height: H,
    reach: 1.0,
    power: 1,
    speed: 0,
    chain: 'standard',
    color: COLOR,
    names: { '5LP': 'Jab', '5MP': 'Hook', '5HP': 'Night Straight', '5LK': 'Snap Front Kick', '5MK': 'Front Kick', '5HK': 'Spinning Front Kick', '6MP': 'Talon Drop', '2HP': 'Rising Palm' },
  }),
  throwMove: buildThrow(ID, 'Night Toss', 120, COLOR),
  specials: [
    special(ID, 'moon_feather', {
      name: 'Moon Feather',
      description: 'Throws a gleaming feather blade. Light, medium or heavy punch sets the speed.',
      category: 'projectile',
      motion: '236',
      button: 'P',
      startup: 12,
      active: 2,
      recovery: 28,
      projectiles: [projectile({ spawnFrame: 13, offset: { x: 0.6, y: 1.15 }, vx: 0.13, w: 0.5, h: 0.35, damage: 64, visual: 'feather', color: COLOR, lifetime: 120 })],
      anim: 'sp_palms',
      color: COLOR,
      ai: { role: 'zoning', minRange: 2.5, maxRange: 7, weight: 3 },
    }),
    special(ID, 'rising_talon', {
      name: 'Rising Talon',
      description: 'Invincible rising uppercut that knocks jumpers out of the air.',
      category: 'antiair',
      motion: '623',
      button: 'P',
      startup: 5,
      active: 8,
      recovery: 34,
      damage: 110,
      invuln: [{ from: 1, to: 8, kind: 'strike' }],
      movement: [{ from: 5, to: 5, vx: 0.03, vy: 0.15 }],
      hitboxes: [activeBox(5, 8, box(0.45, 1.3, 0.75, 1.2))],
      launch: true,
      knockdown: true,
      airUnblockable: true,
      endsOnLanding: true,
      knockback: { x: 0.04, y: 0.2 },
      anim: 'sp_uppercut',
      vfx: 'arc',
      color: COLOR,
      ai: { role: 'antiair', minRange: 0, maxRange: 2, weight: 3 },
    }),
    special(ID, 'night_rush', {
      name: 'Night Rush',
      description: 'Dashes in low and hits twice. Passes through projectiles.',
      category: 'advancing',
      motion: '236',
      button: 'K',
      startup: 9,
      active: 12,
      recovery: 20,
      damage: 52,
      hits: 2,
      hitInterval: 6,
      movement: [{ from: 6, to: 20, vx: 0.19 }],
      hitboxes: [activeBox(9, 12, box(0.5, 0.9, 0.75, 0.9))],
      invuln: [{ from: 4, to: 16, kind: 'projectile' }],
      knockback: { x: 0.08, y: 0.12 },
      anim: 'sp_rush',
      vfx: 'trail',
      color: COLOR,
      ai: { role: 'approach', minRange: 1.5, maxRange: 4.5, weight: 2 },
    }),
    special(ID, 'silent_step', {
      name: 'Silent Step',
      description: 'Fully invincible blink 2 m backwards.',
      category: 'defensive',
      motion: '214',
      button: 'K',
      startup: 4,
      active: 1,
      recovery: 16,
      invuln: [{ from: 1, to: 15, kind: 'full' }],
      teleport: { frame: 7, dx: -2 },
      strengthScaled: false,
      anim: 'sp_vanish',
      vfx: 'afterimage',
      color: COLOR,
      ai: { role: 'defensive', minRange: 0, maxRange: 2.2, weight: 1 },
    }),
  ],
  supers: [
    // Gale Crescent: jab, hook, straight and a front kick that throws a crescent of wind across the screen
    special(ID, 'gale_crescent', {
      name: 'Gale Crescent',
      description: 'SUPER (1 bar): an invincible jab, hook and straight, then a front kick that throws a crescent of wind across the screen.',
      category: 'super',
      motion: '236236',
      button: 'P',
      startup: 8,
      active: 26,
      recovery: 30,
      damage: 44,
      chip: 8,
      hitstun: 24,
      invuln: [{ from: 1, to: 14, kind: 'full' }],
      movement: [
        { from: 3, to: 10, vx: 0.14 },
        { from: 11, to: 30, vx: 0.012 },
      ],
      hitboxes: [activeBox(8, 26, box(0.6, 1.15, 1.05, 1.0))],
      hits: 4,
      hitInterval: 7,
      knockback: { x: 0.02, y: 0.03 },
      finish: { knockback: { x: 0.1, y: 0.14 } },
      projectiles: [projectile({ spawnFrame: GALE_FRAME, offset: { x: 0.9, y: 1.15 }, vx: 0.3, w: 0.9, h: 1.7, damage: 70, chip: 14, hitstun: 26, knockback: { x: 0.12, y: 0.16 }, durability: 4, lifetime: 60, visual: 'sig_crescent', color: '#c9f3ff' })],
      anim: 'baked_gale',
      vfx: 'sparks',
      color: '#9fe4ff',
      ai: { role: 'finisher', minRange: 0, maxRange: 6, weight: 2 },
    }),
  ],
  // Supernova Talon: a scripted climax. A front kick; if it lands, a jab-hook-straight that launches the
  // opponent into the sky. The camera follows them up above the clouds, NOVA flies after them, the
  // stars join into an owl constellation, and she dives back down as a comet into a crater impact.
  climax: special(ID, 'supernova_talon_climax', {
    name: 'Supernova Talon',
    description: 'CLIMAX (2 bars): a front kick and three punches launch the opponent into the sky; NOVA follows them above the clouds, an owl constellation lights up, and she dives back down as a comet. If the kick lands, the rest cannot be escaped.',
    category: 'super',
    motion: '236236',
    button: 'K',
    startup: 18,
    active: 162,
    recovery: 40,
    meterCost: CLIMAX_COST,
    damage: 34,
    chip: 10,
    hitstun: 40,
    hitstop: 10,
    invuln: [{ from: 1, to: 220, kind: 'full' }],
    movement: [{ from: 5, to: 18, vx: 0.09 }],
    hitboxes: [activeBox(18, 6, box(0.75, 1.1, 1.2, 1.0))],
    hits: SUPERNOVA_HITS.length,
    hitInterval: 10,
    script: { hold: 1.2, hits: SUPERNOVA_HITS },
    knockback: { x: 0, y: 0 },
    pushback: 0.03,
    finish: { knockback: { x: 0.16, y: 0.3 }, launch: true },
    hidden: true,
    anim: 'baked_supernova',
    vfx: 'sig',
    color: '#ffd36a',
    ai: { role: 'finisher', minRange: 0, maxRange: 2.2, weight: 2 },
  }),
  // procedural fallbacks, used only if the GLB is missing its animation clips
  animations: { baked_gale: 'sp_flurry', baked_supernova: 'sp_kick_flurry' },
  // clips from NOVA's own FBX (NOVA.zip, 24 fps). hitAt = the frame where the fist or foot is fully out.
  bakedAnims: {
    // boxing: box_02 is jab (f21), hook (f42), straight (f54)
    lp: { clip: 'box_02', from: 14, to: 32, fps: 24, hitAt: [21], inPlace: true },
    mp: { clip: 'box_02', from: 34, to: 50, fps: 24, hitAt: [42], inPlace: true },
    hp: { clip: 'box_02', from: 46, to: 67, fps: 24, hitAt: [54], inPlace: true },
    // kicking: front_kick_01
    lk: { clip: 'front_kick_01', from: 8, to: 40, fps: 24, hitAt: [20], inPlace: true },
    mk: { clip: 'front_kick_01', from: 6, to: 44, fps: 24, hitAt: [20], inPlace: true },
    hk: { clip: 'front_kick_01', from: 0, to: 54, fps: 24, hitAt: [20], inPlace: true },
    // super: box_02's jab, hook and straight, then the front kick (the crescent leaves the foot)
    baked_gale: {
      parts: [
        { clip: 'box_02', from: 14, to: 67 },
        { clip: 'front_kick_01', from: 4, to: 54 },
      ],
      from: 0,
      to: 0,
      fps: 24,
      hitAt: [7, 28, 40, 70],
      inPlace: true,
    },
    // climax: front kick, jab-hook-straight, angry_03 (rising into the sky, strikes on the way up and
    // the constellation), the dive (contact at f27, the crater) and the cheer
    baked_supernova: {
      parts: [
        { clip: 'front_kick_01', from: 0, to: 40 },
        { clip: 'box_02', from: 14, to: 67 },
        { clip: 'angry_03', from: 0, to: 86 },
        { clip: 'dive', from: 0, to: 55 },
        { clip: 'cheer', from: 0, to: 80 },
      ],
      from: 0,
      to: 0,
      fps: 24,
      hitAt: [20, 48, 69, 81, 105, 125, 145, 165, 190, 200, 209],
      inPlace: true,
    },
    hit_body: { clip: 'hit_to_body_02', from: 0, to: 41, fps: 24, speed: 2, inPlace: true },
    hit_high: { clip: 'hit_to_body_02', from: 0, to: 41, fps: 24, speed: 2, inPlace: true },
    // start of every match (round 1 intro), win and loss
    intro: { clip: 'angry_03', from: 0, to: 86, fps: 24, speed: 1.45, inPlace: true },
    victory: { clip: 'cheer', from: 0, to: 290, fps: 24, speed: 1.4, inPlace: true },
    lose: { clip: 'angry_01', from: 0, to: 84, fps: 24, speed: 1.1, inPlace: true },
  },
  cpu: { preferredRange: 1.8, aggression: 0.6, zoning: 0.3, jumpiness: 0.2 },
  missingAssets: [...COMMON_MISSING],
  sourceAsset: 'NOVA.zip (Mixamo-rigged Tripo FBX with 7 animations)',
};
