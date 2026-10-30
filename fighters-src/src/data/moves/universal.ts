import type { CharacterDef, MoveData } from '../../combat/types';

/**
 * KOF-style system moves every fighter shares, built from each fighter's own data so
 * they use that fighter's animations, reach and colour.
 *  - Shatter Strike (HP+HK, 1 bar): absorbs one hit, crumples the opponent; usable while blocking
 *  - Dodge roll (LK+MK; hold back to roll away): brief strike/projectile invincibility
 *  - Climax super (super motion + two buttons, 3 bars): a stronger version of the fighter's super
 */
export const CLIMAX_NAMES: Record<string, string> = {
  fox: 'Nine-Tail Eclipse',
  nyx: 'Night Without Dawn',
  orin: 'The Last Forge',
  bastion: 'Seawall Cataclysm',
  mira: 'Code Blue',
  null: 'Blood Moon',
  pip: 'Sherwood Rain',
  owl: 'Final Chapter',
  nova: 'Talon Dive',
  vibe: 'Mic Drop',
};

export const SHATTER_COST = 1000;
export const GUARD_CANCEL_COST = 1000;
export const MAX_MODE_COST = 1000;
export const MAX_MODE_FRAMES = 600;
export const EX_COST = 500;
export const CLIMAX_COST = 3000;

function baseHeavy(def: CharacterDef): MoveData {
  return def.normals.find((m) => m.id.endsWith('.5HP')) ?? def.normals.find((m) => m.button === 'HP') ?? def.normals[0];
}

export function buildShatter(def: CharacterDef): MoveData {
  const b = baseHeavy(def);
  return {
    ...b,
    id: `${def.id}.shatter`,
    name: 'Shatter Strike',
    description: 'Absorbs one hit, then crumples the opponent. Works while blocking. Costs 1 bar.',
    category: 'advancing',
    motion: 'none',
    button: 'HP',
    dir: undefined,
    stance: 'stand',
    startup: 14,
    active: 4,
    recovery: 26,
    damage: Math.round(b.damage * 1.1),
    chip: 0,
    hitstun: 30,
    blockstun: 20,
    hitstop: 18,
    knockback: { x: 0.07, y: 0.2 },
    pushback: 0.12,
    guard: 'mid',
    launch: true,
    knockdown: true,
    juggle: 1,
    meterGain: 0,
    meterCost: SHATTER_COST,
    cancels: {},
    armor: { from: 1, to: 14, hits: 1 },
    invuln: undefined,
    movement: [{ from: 1, to: 12, vx: 0.04 }],
    hits: 1,
    hidden: true,
    vfx: 'aura',
    sfx: 'special',
    color: '#8fe6ff',
    ai: undefined,
  };
}

export function buildRoll(def: CharacterDef, back: boolean): MoveData {
  const b = def.normals[0];
  const speed = back ? -0.1 : 0.13;
  return {
    ...b,
    id: `${def.id}.${back ? 'roll_back' : 'roll'}`,
    name: back ? 'Back Roll' : 'Dodge Roll',
    description: 'Roll through attacks and projectiles.',
    category: 'utility',
    motion: 'none',
    button: 'LK',
    dir: undefined,
    stance: 'stand',
    startup: 1,
    active: 0,
    recovery: 22,
    damage: 0,
    chip: 0,
    hitboxes: [],
    hits: 0,
    juggle: 0,
    meterGain: 0,
    meterCost: 0,
    cancels: {},
    invuln: [
      { from: 1, to: 14, kind: 'strike' },
      { from: 1, to: 14, kind: 'projectile' },
    ],
    armor: undefined,
    movement: [{ from: 1, to: 16, vx: speed }],
    projectiles: undefined,
    anim: 'dodge_roll',
    hidden: true,
    vfx: undefined,
    sfx: undefined,
    ai: undefined,
  };
}

export function buildClimax(def: CharacterDef, s: MoveData): MoveData {
  return {
    ...s,
    id: `${s.id}_climax`,
    name: CLIMAX_NAMES[def.id] ?? `${s.name} Climax`,
    description: `CLIMAX (3 bars): ${s.name} at full power. Same motion as the super, with two buttons.`,
    damage: Math.round(s.damage * 1.6),
    projectiles: s.projectiles?.map((p) => ({ ...p, damage: Math.round(p.damage * 1.6) })),
    meterCost: CLIMAX_COST,
    invuln: [{ from: 1, to: s.startup + 2, kind: 'full' }],
    hidden: true,
  };
}
