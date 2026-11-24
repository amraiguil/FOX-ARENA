import * as THREE from 'three';
import { closestOnPoly } from './boundary';
import { NO_INTENT, type Fighter3D, type Intent, type WorldShape } from './fighter3d';

export type Difficulty3D = 'easy' | 'normal' | 'hard';

interface Profile {
  /** frames before the CPU reacts to a threat */
  react: number;
  guard: number;
  dodge: number;
  /** presses in its strings: light chain length and follow-ups */
  combo: number;
  finisher: number;
  launcher: number;
  aggression: number;
  special: number;
  circle: number;
  punish: number;
  tech: number;
  jumpIn: number;
}

const PROFILES: Record<Difficulty3D, Profile> = {
  easy: { react: 26, guard: 0.18, dodge: 0.05, combo: 1, finisher: 0, launcher: 0, aggression: 0.32, special: 0.15, circle: 0.25, punish: 0.1, tech: 0.1, jumpIn: 0 },
  normal: { react: 14, guard: 0.45, dodge: 0.22, combo: 3, finisher: 0.45, launcher: 0.1, aggression: 0.55, special: 0.35, circle: 0.5, punish: 0.5, tech: 0.5, jumpIn: 0.05 },
  hard: { react: 7, guard: 0.6, dodge: 0.38, combo: 3, finisher: 0.6, launcher: 0.35, aggression: 0.75, special: 0.5, circle: 0.7, punish: 0.9, tech: 0.9, jumpIn: 0.12 },
};

/**
 * The CPU opponent. It reads the fight and outputs the same Intent a player would, so it
 * runs, turns, jumps and fights through the same character controller (no teleporting).
 */
export class ArenaAI {
  private readonly p: Profile;
  private frame = 0;
  private plan: Array<'light' | 'heavy' | 'special' | 'ultimate' | 'jump' | 'dodge'> = [];
  private planWait = 0;
  private cooldown = 30;
  private strafeDir = 1;
  private strafeFor = 0;
  private threatAt = -1;
  private defending: 'guard' | 'dodge' | null = null;
  private guardUntil = 0;
  private lastPlayerMove: unknown = null;
  private rng: () => number;
  /** testing aid: true = the CPU stands still */
  hold = false;
  /** testing aid: a fixed intent for the CPU (e.g. hold guard) */
  forced: Partial<Intent> | null = null;

  constructor(
    readonly me: Fighter3D,
    readonly foe: Fighter3D,
    difficulty: Difficulty3D,
    seed = 7,
  ) {
    this.p = PROFILES[difficulty];
    let s = seed;
    this.rng = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  }

  think(world: WorldShape): Intent {
    this.frame++;
    const me = this.me;
    const foe = this.foe;
    const out: Intent = { ...NO_INTENT };
    if (this.forced) return { ...out, ...this.forced };
    if (this.hold || !me.alive || !foe.alive) return out;
    me.lockTarget = foe;
    const to = new THREE.Vector3(foe.pos.x - me.pos.x, 0, foe.pos.z - me.pos.z);
    const d = to.length();
    const dir = d > 1e-4 ? to.clone().divideScalar(d) : me.forward;
    const r = this.rng;
    const P = this.p;

    // recover quickly from knockdowns
    if (me.state === 'knockdown') {
      if (me.stateTime === 16 && r() < P.tech) out.jump = true;
      return out;
    }
    if (me.state === 'hitstun' || me.state === 'launched' || me.state === 'stagger' || me.state === 'getup' || me.state === 'intro') {
      this.plan = [];
      return out;
    }

    // ---------------------------------------------------------------- defence
    const foeAttacking = foe.state === 'attack' && foe.move;
    if (foeAttacking && foe.move !== this.lastPlayerMove) {
      this.lastPlayerMove = foe.move;
      this.threatAt = this.frame;
      this.defending = null;
    }
    if (!foeAttacking) this.lastPlayerMove = null;
    const threatReach = foeAttacking ? foe.move!.def.reach + foe.move!.def.lunge * 0.35 + 1.4 : 0;
    const projectileComing = !!foe.move?.def.projectile && foeAttacking;
    if (foeAttacking && (d < threatReach || projectileComing) && this.frame - this.threatAt >= P.react && !this.defending && me.actionable) {
      const roll = r();
      if (roll < P.dodge) this.defending = 'dodge';
      else if (roll < P.dodge + P.guard) this.defending = 'guard';
      else this.defending = null;
      if (this.defending === 'guard') this.guardUntil = this.frame + 26;
      if (this.defending === 'dodge') {
        // sidestep around the attack
        const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(r() < 0.5 ? 1 : -1);
        out.mx = side.x;
        out.mz = side.z;
        out.dodge = true;
        this.plan = [];
        return out;
      }
    }
    if (this.defending === 'guard' && this.frame < this.guardUntil) {
      out.guard = true;
      // after blocking, punish if the attacker is left open
      if (foe.state === 'stagger' || (foe.state === 'attack' && foe.move && foe.move.frame > foe.move.def.startup + foe.move.def.active && d < 2.2 && r() < P.punish * 0.2)) {
        this.defending = null;
        this.plan = this.string();
      } else return out;
    } else if (this.defending === 'guard') this.defending = null;

    // ---------------------------------------------------------------- running plan (combo strings)
    if (this.plan.length) {
      if (this.planWait > 0) this.planWait--;
      else if (me.state === 'attack' || me.actionable || me.state === 'air') {
        const next = this.plan.shift()!;
        (out as unknown as Record<string, boolean>)[next] = true;
        // keep pushing toward the target during strings; pull back on a heavy to launch
        const back = next === 'heavy' && this.plan[0] === 'jump';
        out.mx = dir.x * (back ? -1 : 0.6);
        out.mz = dir.z * (back ? -1 : 0.6);
        this.planWait = next === 'jump' ? 4 : 9 + Math.floor(r() * 4);
        return out;
      }
    }

    // ---------------------------------------------------------------- positioning
    const steer = dir.clone();
    // keep away from the arena edge and from obstacles
    // near the edge of the floor (or a wall): steer back toward the middle
    const rr = Math.hypot(me.pos.x, me.pos.z);
    const edge = world.boundary ? closestOnPoly(world.boundary, me.pos.x, me.pos.z).d : world.boundaryR - rr;
    if (edge < 2.2 && rr > 0.5) steer.add(new THREE.Vector3(-me.pos.x / rr, 0, -me.pos.z / rr).multiplyScalar(1.4 * (1 - edge / 2.2) + 0.4));
    for (const o of world.obstacles) {
      if (!o.alive) continue;
      const ox = me.pos.x - o.x;
      const oz = me.pos.z - o.z;
      const od = Math.hypot(ox, oz);
      if (od < o.r + 2.2 && od > 1e-3) steer.add(new THREE.Vector3(ox / od, 0, oz / od).multiplyScalar(1.6 * (1 - od / (o.r + 2.2)) + 0.4));
    }
    if (this.cooldown > 0) this.cooldown--;
    const inRange = d < 1.9;
    const punishable = foe.state === 'stagger' || foe.state === 'guardstun' || (foe.state === 'attack' && foe.move && foe.move.frame > foe.move.def.startup + foe.move.def.active + 2) || foe.state === 'land';

    if (me.ult >= 100 && d < 3.2 && !foe.invulnerable && r() < 0.05) {
      out.ultimate = true;
      return out;
    }
    if (inRange && (punishable ? r() < P.punish : this.cooldown === 0 && r() < P.aggression * 0.12)) {
      this.plan = this.string();
      this.cooldown = 30 + Math.floor((1 - P.aggression) * 60 * r());
      return out;
    }
    if (d > 4.5 && d < 11 && me.energy >= me.moves.special.energyCost && this.cooldown === 0 && r() < P.special * 0.02) {
      out.special = true;
      this.cooldown = 70;
      return out;
    }
    if (d > 3.5 && d < 7 && this.cooldown === 0 && r() < P.aggression * 0.01) {
      // dash attack: sprint in and strike
      this.plan = ['light'];
      this.planWait = 14;
      out.mx = steer.normalize().x;
      out.mz = steer.z;
      out.sprint = true;
      this.cooldown = 50;
      return out;
    }
    if (d > 2.5 && d < 5 && this.cooldown === 0 && r() < P.jumpIn * 0.04) {
      this.plan = ['jump', 'light', 'heavy'];
      this.planWait = 0;
      this.cooldown = 60;
    }

    if (d > 3.4) {
      // approach (run, sprint when far)
      steer.normalize();
      out.mx = steer.x;
      out.mz = steer.z;
      out.sprint = d > 8;
      if (out.sprint) me.lockTarget = null; // free running toward the player
    } else {
      // circle around the player at fighting distance, step in and out
      if (this.strafeFor <= 0) {
        this.strafeFor = 40 + Math.floor(r() * 70);
        this.strafeDir = r() < 0.5 ? 1 : -1;
        if (r() > P.circle) this.strafeDir = 0;
      }
      this.strafeFor--;
      const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(this.strafeDir);
      const radial = d > 2.6 ? 0.5 : d < 1.6 ? -0.4 : 0.1;
      const mv = side.addScaledVector(dir, radial).add(steer.sub(dir).multiplyScalar(0.8));
      const len = mv.length();
      if (len > 0.05) {
        mv.divideScalar(Math.max(1, len));
        out.mx = mv.x;
        out.mz = mv.z;
      }
    }
    return out;
  }

  /** A combo string sized to the difficulty. */
  private string(): ArenaAI['plan'] {
    const r = this.rng;
    const P = this.p;
    const s: ArenaAI['plan'] = [];
    const n = 1 + Math.floor(r() * P.combo);
    for (let i = 0; i < n; i++) s.push('light');
    if (r() < P.launcher) {
      // launcher (heavy while pulling back), jump after it, air combo, dive
      s.push('heavy', 'jump', 'light', 'light', 'heavy');
    } else if (r() < P.finisher) s.push('heavy');
    return s;
  }
}
