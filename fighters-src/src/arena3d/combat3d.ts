import * as THREE from 'three';
import { DT, Fighter3D, type WorldShape } from './fighter3d';
import type { Move3D, Projectile3DSpec } from './moves3d';

/**
 * Real-time 3D hit detection and damage: timed hit spheres against capsule hurtboxes,
 * guard (front arc only, so attacks from behind get through), perfect guard, dodge
 * invincibility, combo damage scaling, hit stun, knockback, launches, juggles, projectiles
 * and breakable obstacles.
 */

export interface HitEvent {
  type: 'hit' | 'block' | 'perfect' | 'guard_break' | 'evade' | 'ko' | 'break' | 'clash' | 'projectile' | 'ultimate_connect' | 'obstacle_hit';
  attacker?: Fighter3D;
  victim?: Fighter3D;
  pos: THREE.Vector3;
  color: string;
  strength: number;
  move?: Move3D;
  damage?: number;
  name?: string;
}

export interface Projectile3D {
  owner: Fighter3D;
  spec: Projectile3DSpec;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  alive: boolean;
  id: number;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const GUARD_COS = Math.cos((80 * Math.PI) / 180);

/** Distance from point p to the segment [a, b]. */
function segDist(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = tmpA.subVectors(b, a);
  const t = Math.max(0, Math.min(1, tmpB.subVectors(p, a).dot(ab) / Math.max(1e-6, ab.lengthSq())));
  return tmpB.copy(a).addScaledVector(ab, t).distanceTo(p);
}

/** The victim's hurt capsule (shorter when lying down). */
function hurtSegment(f: Fighter3D): [THREE.Vector3, THREE.Vector3, number] {
  const h = f.state === 'knockdown' || f.state === 'getup' ? 0.55 : f.stats.height;
  const r = f.stats.radius + 0.08;
  return [new THREE.Vector3(f.pos.x, f.pos.y + Math.min(r, h / 2), f.pos.z), new THREE.Vector3(f.pos.x, f.pos.y + Math.max(r, h - r), f.pos.z), r];
}

export class Combat3D {
  readonly projectiles: Projectile3D[] = [];
  readonly events: HitEvent[] = [];
  private nextId = 1;
  /** testing aid / stats */
  hitsLanded: [number, number] = [0, 0];
  maxCombo: [number, number] = [0, 0];
  damageDealt: [number, number] = [0, 0];

  /** Attack sphere centre of a fighter's current move. */
  static hitCentre(a: Fighter3D, m: Move3D, out = new THREE.Vector3()): THREE.Vector3 {
    const f = a.forward;
    return out.set(a.pos.x + f.x * m.reach, a.pos.y + m.height, a.pos.z + f.z * m.reach);
  }

  step(fighters: Fighter3D[], world: WorldShape): void {
    for (const a of fighters) {
      // release a victim held by a cinematic that has ended
      for (const b of fighters) if (b.heldBy === a && (a.state !== 'attack' || !a.move?.locked)) this.release(b, a);
      if (a.state !== 'attack' || !a.move || a.hitstop > 0) continue;
      const mv = a.move;
      const m = mv.def;
      // projectile launch
      if (m.projectile && !mv.projectileFired && mv.frame >= m.projectile.frame) {
        mv.projectileFired = true;
        this.fire(a, m.projectile, fighters);
      }
      if (m.projectile) continue;
      const first = m.startup + 1;
      const last = m.startup + m.active;
      if (mv.frame < first || mv.frame > last) continue;
      if (mv.hitCount >= m.hits) continue;
      if (mv.hitCount > 0 && mv.frame - mv.lastHitFrame < m.hitInterval) continue;
      const c = Combat3D.hitCentre(a, m);
      for (const b of fighters) {
        if (b === a || b.state === 'defeat') continue;
        // a held victim (cinematic ultimate) is hit on every interval wherever it is
        const held = b.heldBy === a && mv.locked;
        const [p0, p1, r] = hurtSegment(b);
        const touching = held || segDist(c, p0, p1) <= r + m.radius;
        if (!touching) continue;
        if (b.invulnerable && !held) {
          if (b.state === 'dodge' && !mv.connected && mv.hitCount === 0) {
            mv.hitCount = m.hits; // the whole move is evaded
            this.events.push({ type: 'evade', attacker: a, victim: b, pos: b.chest(), color: b.def.color, strength: 1 });
          }
          continue;
        }
        this.applyHit(a, b, m, mv.hitCount, c, a.forward);
        mv.hitCount++;
        mv.lastHitFrame = mv.frame;
        mv.connected = true;
        break;
      }
      // breakable obstacles
      for (const o of world.obstacles) {
        if (!o.alive || !o.breakable) continue;
        if (Math.hypot(c.x - o.x, c.z - o.z) > o.r + m.radius || c.y > world.floorY + 2.6) continue;
        if (mv.lastHitFrame === mv.frame) continue;
        mv.lastHitFrame = mv.frame;
        this.damageObstacle(o, c, a.def.color);
      }
    }
    this.stepProjectiles(fighters, world);
  }

  private damageObstacle(o: WorldShape['obstacles'][number], at: THREE.Vector3, color: string): void {
    o.hp--;
    if (o.hp <= 0) {
      o.alive = false;
      this.events.push({ type: 'break', pos: new THREE.Vector3(o.x, at.y, o.z), color: '#9dff4a', strength: 2, name: o.name });
    } else this.events.push({ type: 'obstacle_hit', pos: at.clone(), color, strength: 1, name: o.name });
  }

  private release(b: Fighter3D, a: Fighter3D): void {
    b.heldBy = null;
    if (b.state === 'hitstun' || b.state === 'stagger') {
      const f = a.forward;
      b.vel.set(f.x * 6, 6, f.z * 6);
      b.grounded = false;
      b.setState('launched');
    }
  }

  private fire(a: Fighter3D, spec: Projectile3DSpec, fighters: Fighter3D[]): void {
    const f = a.forward;
    const pos = new THREE.Vector3(a.pos.x + f.x * 0.7, a.pos.y + spec.height, a.pos.z + f.z * 0.7);
    const target = a.lockTarget ?? fighters.find((x) => x !== a);
    const dir = f.clone();
    if (target) {
      const aim = target.chest().sub(pos);
      aim.y *= 0.6;
      if (aim.lengthSq() > 0.01) dir.copy(aim.normalize());
    }
    this.projectiles.push({ owner: a, spec, pos, vel: dir.multiplyScalar(spec.speed), life: spec.lifetime, alive: true, id: this.nextId++ });
    this.events.push({ type: 'projectile', attacker: a, pos: pos.clone(), color: spec.color, strength: 1 });
  }

  private stepProjectiles(fighters: Fighter3D[], world: WorldShape): void {
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      p.life--;
      const target = p.owner.lockTarget ?? fighters.find((x) => x !== p.owner);
      // gentle homing toward the target's chest
      if (target && target.alive) {
        const want = target.chest().sub(p.pos).normalize();
        const cur = p.vel.clone().normalize();
        const ang = cur.angleTo(want);
        const maxTurn = p.spec.homing * DT;
        if (ang > 1e-3) cur.lerp(want, Math.min(1, maxTurn / ang)).normalize();
        p.vel.copy(cur.multiplyScalar(p.spec.speed));
      }
      p.pos.addScaledVector(p.vel, DT);
      const g = world.groundAt ? world.groundAt(p.pos.x, p.pos.z) : world.floorY;
      if (p.life <= 0 || p.pos.y < g - 0.2 || Math.hypot(p.pos.x, p.pos.z) > world.boundaryR + 4) {
        p.alive = false;
        continue;
      }
      for (const b of fighters) {
        if (b === p.owner || b.state === 'defeat') continue;
        const [p0, p1, r] = hurtSegment(b);
        if (segDist(p.pos, p0, p1) > r + p.spec.radius) continue;
        if (b.invulnerable) {
          if (b.state === 'dodge') this.events.push({ type: 'evade', attacker: p.owner, victim: b, pos: b.chest(), color: b.def.color, strength: 1 });
          continue;
        }
        const m: Move3D = { ...p.owner.moves.special, damage: p.spec.damage, hitstun: p.spec.hitstun, knockBack: p.spec.knock, knockUp: 0, hits: 1, launch: false, knockdown: false };
        this.applyHit(p.owner, b, m, 0, p.pos.clone(), p.vel.clone().setY(0).normalize());
        p.alive = false;
        break;
      }
      for (const o of world.obstacles) {
        if (!p.alive || !o.alive) continue;
        if (Math.hypot(p.pos.x - o.x, p.pos.z - o.z) < o.r + p.spec.radius && p.pos.y < world.floorY + 2.6) {
          p.alive = false;
          if (o.breakable) this.damageObstacle(o, p.pos, p.spec.color);
        }
      }
    }
    // projectiles cancel each other
    for (const p of this.projectiles)
      for (const q of this.projectiles)
        if (p !== q && p.alive && q.alive && p.owner !== q.owner && p.pos.distanceTo(q.pos) < p.spec.radius + q.spec.radius) {
          p.alive = q.alive = false;
          this.events.push({ type: 'clash', pos: p.pos.clone().lerp(q.pos, 0.5), color: '#ffffff', strength: 2 });
        }
    for (let i = this.projectiles.length - 1; i >= 0; i--) if (!this.projectiles[i].alive) this.projectiles.splice(i, 1);
  }

  /** Resolve one hit of move m from a on b. `dir` is the attack direction (horizontal). */
  applyHit(a: Fighter3D, b: Fighter3D, m: Move3D, hitIndex: number, at: THREE.Vector3, dir: THREE.Vector3): void {
    const pos = b.chest().lerp(at, 0.4);
    const toA = new THREE.Vector3(a.pos.x - b.pos.x, 0, a.pos.z - b.pos.z);
    if (toA.lengthSq() < 1e-6) toA.copy(dir).negate();
    toA.normalize();
    const away = toA.clone().negate();
    const facing = b.forward.dot(toA) > GUARD_COS;
    const guarding = (b.state === 'guard' || b.state === 'guardstun') && b.grounded;
    const heavyHit = m.kind !== 'light' && m.kind !== 'air';
    const ai = a.index;
    if (guarding && facing && !m.unblockable && !(b.heldBy === a)) {
      if (b.state === 'guard' && b.guardHeld > 0 && b.guardHeld <= 8) {
        // perfect guard: the attacker recoils, the defender is ready to punish
        a.hitstop = b.hitstop = 10;
        if (!m.projectile || m.kind !== 'special') {
          a.move = null;
          a.stunFor = 30;
          a.setState('stagger');
          a.vel.set(-a.forward.x * 3, 0, -a.forward.z * 3);
        }
        b.energy = Math.min(100, b.energy + 15);
        b.setState('guard');
        this.events.push({ type: 'perfect', attacker: a, victim: b, pos, color: '#ffffff', strength: 2, move: m });
        return;
      }
      const chip = m.kind === 'special' || m.kind === 'ultimate' ? m.damage * 0.12 : 0;
      b.health = Math.max(1, b.health - chip);
      b.guardMeter -= m.damage * 0.42;
      b.vel.set(away.x * (2.2 + m.knockBack * 0.25), 0, away.z * (2.2 + m.knockBack * 0.25));
      a.hitstop = b.hitstop = Math.max(5, Math.round(m.hitstop * 0.7));
      a.ult = Math.min(100, a.ult + 2);
      b.ult = Math.min(100, b.ult + 3);
      if (b.guardMeter <= 0) {
        b.guardMeter = 40;
        b.stunFor = 55;
        b.setState('stagger');
        this.events.push({ type: 'guard_break', attacker: a, victim: b, pos, color: '#ffd23a', strength: 3, move: m });
      } else {
        b.stunFor = Math.round(m.hitstun * 0.6);
        b.setState('guardstun');
        this.events.push({ type: 'block', attacker: a, victim: b, pos, color: '#9fe8ff', strength: heavyHit ? 2 : 1, move: m });
      }
      return;
    }
    // damage with combo scaling
    const scale = b.comboHits >= 1 ? Math.max(0.35, 1 - 0.08 * b.comboHits) : 1;
    const dmg = Math.max(1, (m.damage * scale) / b.stats.defense);
    b.health = Math.max(0, b.health - dmg);
    b.comboHits++;
    b.comboDamage += dmg;
    this.hitsLanded[ai]++;
    this.damageDealt[ai] += dmg;
    this.maxCombo[ai] = Math.max(this.maxCombo[ai], b.comboHits);
    a.ult = Math.min(100, a.ult + dmg * 0.13);
    b.ult = Math.min(100, b.ult + dmg * 0.07);
    a.energy = Math.min(100, a.energy + 2.5);
    b.move = null;
    const ko = b.health <= 0;
    const lastHit = hitIndex >= m.hits - 1;
    let stop = m.hitstop + (m.kind === 'finisher' || m.kind === 'ultimate' ? 3 : 0);
    if (ko) stop += 8;
    a.hitstop = b.hitstop = stop;

    if (m.cinematic && !lastHit && !ko) {
      // the first hit of an ultimate seizes the victim; the rest of the sequence cannot miss
      if (a.move && !a.move.locked) {
        a.move.locked = true;
        this.events.push({ type: 'ultimate_connect', attacker: a, victim: b, pos, color: m.color, strength: 3, move: m });
      }
      b.heldBy = a;
      const f = a.forward;
      b.pos.set(a.pos.x + f.x * 1.15, a.pos.y + (hitIndex > m.hits * 0.6 ? 0.6 : 0), a.pos.z + f.z * 1.15);
      b.vel.set(0, 0, 0);
      b.yaw = a.yaw + Math.PI;
      b.stunFor = 60;
      b.setState('hitstun');
      b.hitVariant ^= 1;
    } else if (m.launch || !b.grounded || m.knockdown || ko) {
      b.heldBy = null;
      b.juggles++;
      const decay = Math.max(0, 1 - (b.juggles - 1) * 0.14);
      const up = b.grounded ? Math.max(m.knockUp, m.knockdown || ko ? 4.5 : 0) : Math.max(3.4, m.knockUp) * decay;
      const back = (ko ? Math.max(6, m.knockBack) : m.knockBack) * (b.grounded ? 1 : 0.55);
      b.vel.set(away.x * back, up, away.z * back);
      b.grounded = false;
      b.pos.y += 0.02;
      b.setState('launched');
    } else {
      b.vel.set(away.x * m.knockBack, 0, away.z * m.knockBack);
      b.stunFor = m.hitstun;
      b.hitVariant ^= 1;
      b.setState(heavyHit ? 'stagger' : 'hitstun');
      if (heavyHit) b.stunFor += 6;
    }
    // turn the victim toward the hit
    b.yaw = Math.atan2(toA.x, toA.z);
    this.events.push({ type: 'hit', attacker: a, victim: b, pos, color: m.color, strength: m.kind === 'ultimate' || m.kind === 'finisher' ? 3 : heavyHit ? 2 : 1, move: m, damage: dmg });
    if (ko) this.events.push({ type: 'ko', attacker: a, victim: b, pos, color: m.color, strength: 3, move: m });
  }

  clear(): void {
    this.projectiles.length = 0;
    this.events.length = 0;
  }
}
