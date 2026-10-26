import type { Box, HitboxSpec, MoveData, ProjectileSpec } from '../../combat/types';

export const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });

/** Hitbox live for the whole active window of a move */
export const activeBox = (startup: number, active: number, b: Box): HitboxSpec => ({ from: startup + 1, to: startup + active, box: b });

type Req = Pick<MoveData, 'name' | 'description' | 'category' | 'motion' | 'button' | 'startup' | 'active' | 'recovery' | 'anim'>;

/** Special / super move with sensible defaults; anything can be overridden. */
export function special(charId: string, key: string, m: Req & Partial<MoveData>): MoveData {
  const isSuper = m.category === 'super';
  return {
    id: `${charId}.${key}`,
    damage: 0,
    chip: 0,
    hitstun: 20,
    blockstun: 16,
    hitstop: 11,
    knockback: { x: 0.07, y: 0.12 },
    pushback: 0.07,
    guard: 'mid',
    hitboxes: [],
    juggle: isSuper ? 0 : 2,
    meterGain: isSuper ? 0 : 70,
    meterCost: isSuper ? 1000 : 0,
    cancels: isSuper ? {} : { super: true },
    strengthScaled: !isSuper,
    sfx: isSuper ? 'super' : 'special',
    ...m,
  };
}

export function projectile(p: Partial<ProjectileSpec> & Pick<ProjectileSpec, 'spawnFrame' | 'vx' | 'damage' | 'visual' | 'color'>): ProjectileSpec {
  return {
    offset: { x: 0.6, y: 1.0 },
    vy: 0,
    gravity: 0,
    lifetime: 150,
    w: 0.55,
    h: 0.45,
    chip: Math.round(p.damage * 0.15),
    hitstun: 19,
    blockstun: 15,
    hitstop: 9,
    knockback: { x: 0.06, y: 0.12 },
    guard: 'mid',
    hits: 1,
    hitInterval: 8,
    durability: 1,
    ...p,
  };
}
