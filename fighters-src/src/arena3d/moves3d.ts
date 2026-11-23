import type { CharacterDef, MoveData } from '../combat/types';

/**
 * Data-driven 3D move sets. Every fighter's arena moves are built from its own character data
 * (frame data, damage, animation and colour of its normals, specials and super), so each
 * character keeps its identity and only animations it actually has are used.
 * Units: frames at 60 Hz, metres, metres per second.
 */

export type MoveKind = 'light' | 'heavy' | 'finisher' | 'launcher' | 'air' | 'dive' | 'dash' | 'special' | 'ultimate';

export interface Projectile3DSpec {
  frame: number;
  speed: number;
  radius: number;
  damage: number;
  lifetime: number;
  height: number;
  color: string;
  visual: string;
  homing: number;
  hitstun: number;
  knock: number;
}

export interface Move3D {
  id: string;
  name: string;
  kind: MoveKind;
  anim: string;
  startup: number;
  active: number;
  recovery: number;
  damage: number;
  hitstun: number;
  hitstop: number;
  /** victim velocity on hit: pushed away from the attacker, and up */
  knockBack: number;
  knockUp: number;
  /** hit sphere: distance in front of the attacker, height above its feet, radius */
  reach: number;
  height: number;
  radius: number;
  /** forward speed of the attacker while it strikes (m/s) during [lungeFrom, lungeTo] */
  lunge: number;
  lungeFrom: number;
  lungeTo: number;
  /** vertical speed set on the attacker at lungeFrom (dive kicks go down, rising moves go up) */
  rise?: number;
  hits: number;
  hitInterval: number;
  launch: boolean;
  knockdown: boolean;
  unblockable: boolean;
  energyCost: number;
  ultCost: number;
  projectile?: Projectile3DSpec;
  /** moves this one can be cancelled into when it connects (or after its active frames) */
  chain: string[];
  color: string;
  /** ultimate: once the first hit lands the rest cannot miss */
  cinematic?: boolean;
  invulnTo?: number;
}

export interface MoveSet3D {
  light: [Move3D, Move3D, Move3D];
  heavy: Move3D;
  finisher: Move3D;
  launcher: Move3D;
  air: Move3D;
  dive: Move3D;
  dash: Move3D;
  special: Move3D;
  ultimate: Move3D;
  byId: Map<string, Move3D>;
}

const SIM = 60;

function find(def: CharacterDef, key: string): MoveData | undefined {
  return def.normals.find((m) => m.id.endsWith(`.${key}`));
}

function fromNormal(def: CharacterDef, key: string, kind: MoveKind, over: Partial<Move3D> = {}): Move3D {
  const m = find(def, key);
  if (!m) throw new Error(`${def.id}: normal ${key} missing`);
  const box = m.hitboxes[0]?.box ?? { x: 0.6, y: 0.8, w: 0.5, h: 0.3 };
  return {
    id: `${def.id}.a3.${kind}.${key}`,
    name: m.name,
    kind,
    anim: m.anim,
    startup: m.startup,
    active: Math.max(3, m.active),
    recovery: m.recovery,
    damage: m.damage * def.stats.attack,
    hitstun: m.hitstun + 9,
    hitstop: Math.max(4, m.hitstop - 2),
    knockBack: Math.max(1.6, m.knockback.x * SIM * 1.4),
    knockUp: m.knockback.y * SIM,
    reach: box.x * 1.15 + 0.1,
    height: box.y,
    radius: Math.max(box.w, box.h) / 2 + 0.32,
    lunge: 2.2,
    lungeFrom: 1,
    lungeTo: m.startup + 1,
    hits: m.hits ?? 1,
    hitInterval: m.hitInterval ?? 4,
    launch: !!m.launch,
    knockdown: !!m.knockdown,
    unblockable: false,
    energyCost: 0,
    ultCost: 0,
    chain: [],
    color: def.color,
    ...over,
  };
}

function fromSpecial(def: CharacterDef, m: MoveData, kind: MoveKind, over: Partial<Move3D> = {}): Move3D {
  const box = m.hitboxes[0]?.box ?? { x: 0.7, y: 1.0, w: 0.8, h: 0.9 };
  const seg = m.movement?.find((s) => s.vx !== undefined);
  const p = m.projectiles?.[0];
  const firstHit = m.hitboxes[0]?.from ?? m.startup + 1;
  return {
    id: `${def.id}.a3.${kind}`,
    name: m.name,
    kind,
    anim: m.anim,
    startup: m.startup,
    active: Math.max(3, m.active),
    recovery: Math.min(m.recovery, 30),
    damage: m.damage * def.stats.attack,
    hitstun: m.hitstun + 6,
    hitstop: m.hitstop,
    knockBack: Math.max(3, m.knockback.x * SIM * 1.6),
    knockUp: m.knockback.y * SIM,
    reach: box.x * 1.15 + 0.15,
    height: box.y,
    radius: Math.max(box.w, box.h) / 2 + 0.35,
    lunge: seg?.vx ? seg.vx * SIM : 0,
    lungeFrom: seg?.from ?? 1,
    lungeTo: seg?.to ?? firstHit,
    rise: seg?.vy ? seg.vy * SIM * 0.8 : undefined,
    hits: m.hits ?? 1,
    hitInterval: m.hitInterval ?? 4,
    launch: !!m.launch,
    knockdown: !!m.knockdown,
    unblockable: false,
    energyCost: 0,
    ultCost: 0,
    chain: [],
    color: m.color ?? def.color,
    projectile: p
      ? {
          frame: p.spawnFrame,
          speed: Math.max(9, p.vx * SIM * 1.1),
          radius: Math.max(0.35, Math.max(p.w, p.h) / 2 + 0.15),
          damage: p.damage * def.stats.attack,
          lifetime: Math.min(150, p.lifetime + 30),
          height: p.offset.y,
          color: p.color,
          visual: p.visual,
          homing: 1.4,
          hitstun: p.hitstun + 6,
          knock: Math.max(3, p.knockback.x * SIM * 1.6),
        }
      : undefined,
    invulnTo: m.invuln?.find((v) => v.kind === 'full' || v.kind === 'strike')?.to,
    ...over,
  };
}

/** Build the arena move set for one character from its existing data. */
export function buildMoveSet(def: CharacterDef): MoveSet3D {
  const c = def.color;
  const l1 = fromNormal(def, '5LP', 'light', { id: `${def.id}.a3.l1`, lunge: 3.2, knockBack: 1.6 });
  const l2 = fromNormal(def, '5MP', 'light', { id: `${def.id}.a3.l2`, lunge: 3.6, knockBack: 1.8 });
  const l3 = fromNormal(def, '5MK', 'light', { id: `${def.id}.a3.l3`, lunge: 4.0, knockBack: 3.2 });
  const heavy = fromNormal(def, '5HP', 'heavy', { id: `${def.id}.a3.heavy`, lunge: 3.4, knockBack: 4.5, hitstun: 26 });
  const finisher = fromNormal(def, '5HK', 'finisher', { id: `${def.id}.a3.finisher`, lunge: 3.0, knockBack: 7.5, knockUp: 6.5, launch: true, knockdown: true, damage: (find(def, '5HK')?.damage ?? 80) * 1.15 * def.stats.attack, hitstop: 13 });
  const launcher = fromNormal(def, '2HP', 'launcher', { id: `${def.id}.a3.launcher`, lunge: 1.5, knockBack: 0.6, knockUp: 11.5, launch: true, height: 1.0, radius: 0.75 });
  const air = fromNormal(def, 'j.MK', 'air', { id: `${def.id}.a3.air`, lunge: 2.5, knockUp: 3.2, knockBack: 2.2 });
  const dive = fromNormal(def, 'j.HK', 'dive', { id: `${def.id}.a3.dive`, anim: 'a3_dive_kick', lunge: 7.5, lungeFrom: 6, lungeTo: 40, rise: -9, active: 26, recovery: 10, knockBack: 4, knockUp: 2.5, knockdown: true, height: 0.4 });
  // chains: L1 > L2 > L3, any light > heavy finisher, launcher > jump (air combo)
  l1.chain = [l2.id, finisher.id, launcher.id];
  l2.chain = [l3.id, finisher.id, launcher.id];
  l3.chain = [finisher.id, launcher.id];
  heavy.chain = [];
  air.chain = [air.id, dive.id];

  const proj = def.specials.find((m) => m.projectiles?.length);
  const advancing = def.specials.find((m) => m.category === 'advancing' && !m.teleport && !m.grab) ?? def.specials.find((m) => m.hitboxes.length && !m.grab && !m.air);
  const dash = advancing
    ? fromSpecial(def, advancing, 'dash', { lunge: Math.max(9, (advancing.movement?.find((s) => s.vx)?.vx ?? 0.15) * SIM), lungeFrom: 1, lungeTo: advancing.startup + Math.min(10, advancing.active), rise: undefined, energyCost: 0, knockBack: 5.5 })
    : fromNormal(def, '5HP', 'dash', { id: `${def.id}.a3.dash`, lunge: 10, lungeTo: 12 });
  const sp = proj ?? advancing ?? def.specials[0];
  const special = fromSpecial(def, sp, 'special', { energyCost: 30, color: sp.color ?? c });
  if (!special.projectile && special.lunge < 4) special.lunge = 6;
  const sup = def.supers[0];
  const ultimate = fromSpecial(def, sup, 'ultimate', {
    name: sup.name,
    ultCost: 100,
    cinematic: true,
    hitstop: 9,
    lunge: Math.max(7, special.lunge),
    lungeFrom: 2,
    lungeTo: sup.startup + 6,
    rise: undefined,
    radius: 1.1,
    reach: 1.0,
    height: 1.0,
    knockBack: 9,
    knockUp: 8,
    launch: true,
    knockdown: true,
    invulnTo: sup.startup + 4,
    damage: (sup.damage * Math.max(1, sup.hits ?? 1) * 1.6 * def.stats.attack) / Math.max(1, sup.hits ?? 1),
    projectile: undefined,
  });
  const all = [l1, l2, l3, heavy, finisher, launcher, air, dive, dash, special, ultimate];
  return { light: [l1, l2, l3], heavy, finisher, launcher, air, dive, dash, special, ultimate, byId: new Map(all.map((m) => [m.id, m])) };
}

/** Per-character arena movement stats, derived from the 2D stats so each fighter keeps its feel. */
export interface MoveStats3D {
  walk: number;
  run: number;
  sprint: number;
  strafe: number;
  jumpV: number;
  gravity: number;
  dodgeDist: number;
  height: number;
  radius: number;
  health: number;
  defense: number;
}

export function moveStats(def: CharacterDef): MoveStats3D {
  const s = def.stats;
  const k = Math.min(1.25, Math.max(0.8, Math.sqrt(s.walkSpeed / 0.046)));
  return {
    walk: 2.6 * k,
    run: 6.2 * k,
    sprint: 9.6 * k,
    strafe: 4.6 * k,
    jumpV: s.jumpVelocity * SIM * 0.92,
    gravity: s.gravity * SIM * SIM,
    dodgeDist: 4.0 * Math.min(1.2, Math.max(0.85, (s.dashSpeed * s.dashFrames) / (0.13 * 14))),
    height: s.height,
    radius: Math.max(0.36, s.width + 0.1),
    health: s.health,
    defense: s.defense,
  };
}
