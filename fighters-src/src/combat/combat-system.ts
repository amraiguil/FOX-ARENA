import { Fighter, type FighterContext, type HitInfo } from '../characters/fighter';
import type { GameEvent } from './events';
import { anyOverlap, contactPoint, overlaps, type Rect } from './hitbox-system';
import { Projectile } from './projectile';
import type { CharacterDef, MoveData, ProjectileSpec } from './types';

export interface WorldConfig {
  stageHalfWidth: number;
  /** fighters can't get further apart than this (keeps both on screen) */
  maxSeparation: number;
  startSeparation: number;
}

export const DEFAULT_WORLD: WorldConfig = { stageHalfWidth: 8, maxSeparation: 6.6, startSeparation: 2.8 };

const STRENGTH_SPEED = [0.82, 1, 1.18];
const STRENGTH_DAMAGE = [0, 0.06, 0.12];

/**
 * Deterministic fixed-step fighting simulation. Rendering-independent:
 * `step()` is called exactly 60 times per simulated second.
 */
export class CombatSystem implements FighterContext {
  readonly cfg: WorldConfig;
  frame = 0;
  readonly fighters: [Fighter, Fighter];
  projectiles: Projectile[] = [];
  /** projectiles that ended this frame (for VFX) */
  endedProjectiles: Projectile[] = [];
  events: GameEvent[] = [];
  freeze = 0;
  freezeOwner: 0 | 1 | null = null;
  stageLeft: number;
  stageRight: number;
  infiniteMeter = false;
  private rectsA: Rect[] = [];
  private rectsB: Rect[] = [];

  constructor(a: CharacterDef, b: CharacterDef, cfg: WorldConfig = DEFAULT_WORLD) {
    this.cfg = cfg;
    this.stageLeft = -cfg.stageHalfWidth;
    this.stageRight = cfg.stageHalfWidth;
    this.fighters = [new Fighter(a, 0), new Fighter(b, 1)];
    this.resetPositions(false);
  }

  resetPositions(keepMeter: boolean): void {
    const h = this.cfg.startSeparation / 2;
    this.fighters[0].resetForRound(-h, 1, keepMeter);
    this.fighters[1].resetForRound(h, -1, keepMeter);
    this.projectiles = [];
    this.freeze = 0;
    this.freezeOwner = null;
  }

  /* ---------------------------------------------------- FighterContext */

  emit(ev: Omit<GameEvent, 'frame'>): void {
    this.events.push({ ...ev, frame: this.frame });
  }

  startSuperFreeze(owner: Fighter, frames: number): void {
    this.freeze = frames;
    this.freezeOwner = owner.index;
  }

  spawnProjectile(owner: Fighter, spec: ProjectileSpec, strength: 0 | 1 | 2): void {
    const opp = this.fighters[1 - owner.index];
    const scaled = owner.move?.data.strengthScaled ?? false;
    const speedMul = scaled ? STRENGTH_SPEED[strength] : 1;
    if (spec.trap) {
      for (const p of this.projectiles) if (p.owner === owner.index && p.spec.trap) p.kill('expired');
    }
    const baseX = spec.spawnAtOpponent ? opp.x : owner.x;
    const x = baseX + spec.offset.x * owner.facing;
    const y = (spec.spawnAtOpponent ? 0 : owner.y) + spec.offset.y;
    const p = new Projectile(owner.index, spec, x, y, owner.facing, strength, owner.move?.data.id ?? 'projectile', speedMul);
    p.powerMul = owner.powerMul();
    this.projectiles.push(p);
    this.emit({ type: spec.trap ? 'trap-set' : 'projectile-spawn', by: owner.index, x, y, moveId: p.moveId, color: spec.color, vfx: spec.visual });
  }

  projectileThreat(f: Fighter): boolean {
    for (const p of this.projectiles) {
      if (!p.alive || p.owner === f.index || p.spec.trap) continue;
      const dx = f.x - p.x;
      if (Math.abs(dx) < 4 && (Math.sign(p.vx) === Math.sign(dx) || Math.abs(p.vx) < 0.01)) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------- step */

  step(inputs: readonly [number, number]): GameEvent[] {
    this.events = [];
    this.endedProjectiles = [];
    this.frame++;
    const [f0, f1] = this.fighters;
    f0.input.push(inputs[0], f0.facing);
    f1.input.push(inputs[1], f1.facing);

    if (this.freeze > 0) {
      this.freeze--;
      for (const f of this.fighters) {
        f.animClock++;
        if (f.superFlash > 0) f.superFlash--;
      }
      if (this.freeze === 0) this.freezeOwner = null;
      return this.events;
    }

    f0.update(this, f1);
    f1.update(this, f0);
    this.resolvePush();
    this.stepProjectiles();
    this.resolveStrikes();
    this.resolveProjectileHits();
    this.enforceSeparation();
    return this.events;
  }

  /* ------------------------------------------------------------ strikes */

  private hitInfoFromMove(att: Fighter, d: MoveData, contact: { x: number; y: number }): HitInfo {
    const s = att.move?.strength ?? 0;
    const total = d.script ? d.script.hits.length : (d.hits ?? 1);
    const lastHit = (att.move?.hits ?? 0) >= total - 1;
    // multi-hit moves use a short hitstop until the final hit so they keep their rhythm
    const hitstop = total > 1 && !lastHit ? Math.min(d.hitstop, 4) : d.hitstop;
    return {
      nonLethal: !!d.script && !lastHit,
      attacker: att.index,
      attackerX: att.x,
      moveId: d.id,
      category: d.category,
      damage: d.damage,
      chip: d.chip,
      hitstun: d.hitstun,
      blockstun: d.blockstun,
      hitstop,
      knockback: d.finish && lastHit ? d.finish.knockback : d.knockback,
      pushback: d.pushback,
      guard: d.guard,
      juggle: d.juggle,
      launch: !!d.launch || (!!d.finish?.launch && lastHit),
      knockdown: !!d.knockdown,
      airUnblockable: !!d.airUnblockable,
      isProjectile: false,
      attackMul: att.def.stats.attack * att.powerMul(),
      strengthBonus: d.strengthScaled ? STRENGTH_DAMAGE[s] : 0,
      meterGain: d.meterGain,
      color: d.color,
      vfx: d.vfx,
      contact,
    };
  }

  private resolveStrikes(): void {
    const [a, b] = this.fighters;
    const pending: Array<{ att: Fighter; def: Fighter; info: HitInfo }> = [];
    for (const [att, def] of [
      [a, b],
      [b, a],
    ] as const) {
      const mv = att.move;
      if (att.state !== 'attack' || !mv || att.hitstop > 0) continue;
      const d = mv.data;
      if (d.script) {
        // scripted super: each hit has its own frame; after the first lands the rest cannot miss
        const sc = d.script;
        if (mv.hits >= sc.hits.length || mv.frame < sc.hits[mv.hits].at) continue;
        if (mv.hits > 0) {
          if (!mv.hitConfirmed || def.state === 'defeat') continue;
          pending.push({ att, def, info: this.hitInfoFromMove(att, d, { x: def.x - att.facing * 0.1, y: def.y + def.def.stats.height * 0.6 }) });
          continue;
        }
      } else {
        if (mv.hits >= (d.hits ?? 1)) continue;
        // re-hit spacing is measured in the attacker's own move frames (hitstop doesn't count)
        if (mv.hits > 0 && mv.frame - mv.lastHitFrame < (d.hitInterval ?? 9999)) continue;
      }
      const hit = att.activeHitboxes(this.rectsA);
      if (hit.length === 0) continue;
      const hurt = def.hurtboxes(this.rectsB);
      if (!anyOverlap(hit, hurt)) continue;
      let cp = { x: (att.x + def.x) / 2, y: 1 };
      outer: for (const h of hit)
        for (const r of hurt)
          if (overlaps(h, r)) {
            cp = contactPoint(h, r);
            break outer;
          }
      pending.push({ att, def, info: this.hitInfoFromMove(att, d, cp) });
    }
    for (const p of pending) {
      const mv = p.att.move;
      const scripted = !!mv?.data.script && mv.hits > 0;
      // a held victim cannot block, dodge or out-prioritise the rest of a scripted super
      const res = scripted ? p.def.receiveScriptedHit(this, p.info, p.att) : p.def.receiveHit(this, p.info, p.att);
      if (!mv) continue;
      if (res === 'hit' || res === 'block' || res === 'armor' || res === 'countered') {
        mv.connected = true;
        mv.hits++;
        mv.lastHitFrame = mv.frame;
        if (res === 'hit') mv.hitConfirmed = true;
        if (res === 'block') mv.blocked = true;
        if (res === 'countered') mv.hits = 999;
        const sc = mv.data.script;
        if (sc && res === 'hit' && mv.hits < sc.hits.length && p.def.state !== 'defeat') {
          // hold the victim in front of the attacker until the next scripted hit
          let y = 0;
          let d = sc.hold;
          for (let i = 0; i < mv.hits; i++) {
            if (sc.hits[i].y !== undefined) y = sc.hits[i].y!;
            if (sc.hits[i].d !== undefined) d = sc.hits[i].d!;
          }
          const lo = this.stageLeft + p.def.def.stats.width;
          const hi = this.stageRight - p.def.def.stats.width;
          const x = Math.max(lo, Math.min(hi, p.att.x + p.att.facing * d));
          p.def.pinFor(sc.hits[mv.hits].at - mv.frame + p.att.hitstop + 12, x, y);
          continue;
        }
        // multi-hit rush moves drag the victim along
        if (res === 'hit' && (mv.data.hits ?? 1) > 1 && mv.hits < (mv.data.hits ?? 1)) {
          p.def.vx = p.att.vx * 0.9 + 0.01 * p.att.facing;
          if (p.def.state === 'launched') p.def.vy = Math.max(p.def.vy, 0.03);
        }
      }
    }
  }

  /* ---------------------------------------------------------- projectiles */

  private stepProjectiles(): void {
    for (const p of this.projectiles) p.step(this.stageLeft, this.stageRight);
    // clashes
    const ra: Rect = { x0: 0, y0: 0, x1: 0, y1: 0 };
    const rb: Rect = { x0: 0, y0: 0, x1: 0, y1: 0 };
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p.alive || p.spec.trap) continue;
      for (let j = i + 1; j < this.projectiles.length; j++) {
        const q = this.projectiles[j];
        if (!q.alive || q.owner === p.owner || q.spec.trap) continue;
        if (overlaps(p.rect(ra), q.rect(rb))) {
          const m = Math.min(p.durability, q.durability);
          p.durability -= m;
          q.durability -= m;
          if (p.durability <= 0) p.kill('clash');
          if (q.durability <= 0) q.kill('clash');
          this.emit({ type: 'clash', by: p.owner, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, color: p.spec.color });
        }
      }
    }
    this.collectDead();
  }

  private collectDead(): void {
    const alive: Projectile[] = [];
    for (const p of this.projectiles) {
      if (p.alive) alive.push(p);
      else {
        this.endedProjectiles.push(p);
        this.emit({ type: 'projectile-end', by: p.owner, x: p.x, y: p.y, color: p.spec.color, vfx: p.spec.visual });
      }
    }
    this.projectiles = alive;
  }

  private resolveProjectileHits(): void {
    const r: Rect = { x0: 0, y0: 0, x1: 0, y1: 0 };
    for (const p of this.projectiles) {
      if (!p.canHit(this.frame)) continue;
      const target = this.fighters[1 - p.owner];
      const owner = this.fighters[p.owner];
      if (p.spec.trap && (target.airborne || p.age < 20)) continue;
      const pr = p.rect(r);
      const hurt = target.hurtboxes(this.rectsB);
      if (!hurt.some((h) => overlaps(pr, h))) continue;
      const s = p.spec;
      const info: HitInfo = {
        attacker: p.owner,
        attackerX: p.x - Math.sign(p.vx || p.facing) * 0.5,
        moveId: p.moveId,
        category: owner.findMove(p.moveId)?.category ?? 'projectile',
        damage: s.damage,
        chip: s.chip,
        hitstun: s.hitstun,
        blockstun: s.blockstun,
        hitstop: s.hitstop,
        knockback: s.knockback,
        pushback: Math.abs(s.knockback.x) * 0.8 + 0.02,
        guard: s.guard,
        juggle: 1,
        launch: !!s.launch,
        knockdown: !!s.knockdown,
        airUnblockable: false,
        isProjectile: true,
        attackMul: owner.def.stats.attack * p.powerMul,
        strengthBonus: STRENGTH_DAMAGE[p.strength] * (owner.findMove(p.moveId)?.strengthScaled ? 1 : 0),
        meterGain: 40,
        color: s.color,
        contact: { x: p.x, y: p.y },
      };
      const res = target.receiveHit(this, info, owner);
      if (res === 'hit' || res === 'block' || res === 'armor') {
        p.hitsLeft--;
        p.lastHitFrame = this.frame;
        if (p.hitsLeft <= 0) p.kill(res === 'block' ? 'block' : 'hit');
      } else if (res === 'countered') {
        p.kill('clash');
      }
    }
    this.collectDead();
  }

  /* -------------------------------------------------------------- space */

  private resolvePush(): void {
    const [a, b] = this.fighters;
    const skip = (f: Fighter) => f.state === 'throwing' || f.state === 'thrown' || f.state === 'knockdown' || f.state === 'defeat';
    if (skip(a) || skip(b)) return;
    // a dodge roll passes through the opponent (KOF-style)
    const rolling = (f: Fighter) => f.state === 'attack' && !!f.move && /\.roll(_back)?$/.test(f.move.data.id) && f.stateFrame <= 16;
    if (rolling(a) || rolling(b)) return;
    const minDist = a.pushWidth() + b.pushWidth();
    const dx = b.x - a.x;
    if (Math.abs(dx) >= minDist) return;
    const vertical = a.y < b.y + b.def.stats.height * 0.75 && b.y < a.y + a.def.stats.height * 0.75;
    if (!vertical) return;
    const overlap = minDist - Math.abs(dx);
    const dir = dx !== 0 ? Math.sign(dx) : a.facing;
    const lo = (f: Fighter) => this.stageLeft + f.def.stats.width;
    const hi = (f: Fighter) => this.stageRight - f.def.stats.width;
    let ma = -dir * overlap / 2;
    let mb = dir * overlap / 2;
    // whoever is pinned against a wall doesn't move
    if (a.x + ma < lo(a) || a.x + ma > hi(a)) {
      mb += ma * -1;
      ma = 0;
    }
    if (b.x + mb < lo(b) || b.x + mb > hi(b)) {
      ma -= mb;
      mb = 0;
    }
    a.x = Math.max(lo(a), Math.min(hi(a), a.x + ma));
    b.x = Math.max(lo(b), Math.min(hi(b), b.x + mb));
  }

  private enforceSeparation(): void {
    const [a, b] = this.fighters;
    const dist = Math.abs(a.x - b.x);
    const excess = dist - this.cfg.maxSeparation;
    if (excess <= 0) return;
    const dirA = Math.sign(a.x - b.x);
    const aAway = a.vx * dirA > 0;
    const bAway = b.vx * -dirA > 0;
    if (aAway && !bAway) a.x -= dirA * excess;
    else if (bAway && !aAway) b.x += dirA * excess;
    else {
      a.x -= (dirA * excess) / 2;
      b.x += (dirA * excess) / 2;
    }
  }
}
