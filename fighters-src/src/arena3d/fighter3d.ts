import * as THREE from 'three';
import type { CharacterDef } from '../combat/types';
import { closestOnPoly, insidePoly, type Poly } from './boundary';
import { buildMoveSet, moveStats, type Move3D, type MoveSet3D, type MoveStats3D } from './moves3d';

/**
 * One arena fighter: a kinematic capsule character controller (fixed 60 Hz, delta-time physics)
 * plus its combat state. The player and the CPU drive the exact same class through an Intent.
 */

export const DT = 1 / 60;

export type State3D =
  | 'intro'
  | 'idle'
  | 'move'
  | 'air'
  | 'land'
  | 'dodge'
  | 'attack'
  | 'guard'
  | 'guardstun'
  | 'hitstun'
  | 'stagger'
  | 'launched'
  | 'knockdown'
  | 'getup'
  | 'victory'
  | 'defeat';

/** What a controller (keyboard, gamepad or AI) asks the fighter to do this frame. World space. */
export interface Intent {
  /** desired horizontal direction (world x/z), length 0..1 */
  mx: number;
  mz: number;
  sprint: boolean;
  guard: boolean;
  jump: boolean;
  dodge: boolean;
  light: boolean;
  heavy: boolean;
  special: boolean;
  ultimate: boolean;
}

export const NO_INTENT: Intent = { mx: 0, mz: 0, sprint: false, guard: false, jump: false, dodge: false, light: false, heavy: false, special: false, ultimate: false };

export interface Obstacle {
  name: string;
  x: number;
  z: number;
  r: number;
  breakable: boolean;
  hp: number;
  maxHp: number;
  alive: boolean;
}

export interface WorldShape {
  boundaryR: number;
  floorY: number;
  obstacles: Obstacle[];
  /** non-circular arenas: walkable outline (x, z) */
  boundary?: Poly | null;
  /** ground height under a point (domed or uneven floors) */
  groundAt?(x: number, z: number): number;
}

export interface ActiveMove {
  def: Move3D;
  frame: number;
  hitCount: number;
  lastHitFrame: number;
  connected: boolean;
  /** the victim is held for a cinematic ultimate */
  locked: boolean;
  projectileFired: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

export class Fighter3D {
  readonly moves: MoveSet3D;
  readonly stats: MoveStats3D;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  /** facing angle: the body faces (sin yaw, 0, cos yaw) */
  yaw = 0;
  state: State3D = 'intro';
  stateTime = 0;
  grounded = true;
  jumps = 0;
  health: number;
  energy = 50;
  ult = 0;
  move: ActiveMove | null = null;
  hitstop = 0;
  invuln = 0;
  /** frames the guard button has been held (perfect guard window) */
  guardHeld = 0;
  guardMeter = 100;
  /** the opponent this fighter is locked onto (null = free movement) */
  lockTarget: Fighter3D | null = null;
  /** combo being taken: hits and damage, for scaling and the combo counter */
  comboHits = 0;
  comboDamage = 0;
  juggles = 0;
  /** locomotion: distance travelled (drives the stride so feet do not slide) */
  stride = 0;
  speed = 0;
  sprinting = false;
  dodgeDir: 'f' | 'b' | 'l' | 'r' = 'b';
  dodgeCooldown = 0;
  private dodgeVel = new THREE.Vector3();
  /** attack requested but not yet started (input buffer) */
  private buffered: { kind: 'light' | 'heavy' | 'special' | 'ultimate'; age: number } | null = null;
  lightStep = 0;
  /** frames after a connected light attack in which the next press continues the string */
  chainGrace = 0;
  /** radius kept while circling the lock target */
  private orbitR = 0;
  /** hit reaction variant (alternates between high and body hits) */
  hitVariant = 0;
  heldBy: Fighter3D | null = null;
  doubleJumped = false;
  lastLandSpeed = 0;
  /** ground height under the fighter (updated every step) */
  groundY = 0;
  /** event sink for effects and sound */
  events: Array<{ type: string; [k: string]: unknown }> = [];

  constructor(
    readonly def: CharacterDef,
    readonly index: 0 | 1,
  ) {
    this.moves = buildMoveSet(def);
    this.stats = moveStats(def);
    this.health = this.stats.health;
  }

  get forward(): THREE.Vector3 {
    return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  get alive(): boolean {
    return this.health > 0;
  }

  get airborne(): boolean {
    return !this.grounded;
  }

  /** States in which the fighter can start a new action. */
  get actionable(): boolean {
    return this.state === 'idle' || this.state === 'move' || (this.state === 'land' && this.stateTime > 3) || this.state === 'guard';
  }

  get invulnerable(): boolean {
    if (this.invuln > 0) return true;
    if (this.state === 'dodge' && this.stateTime >= 1 && this.stateTime <= 13) return true;
    if (this.state === 'getup') return true;
    if (this.state === 'attack' && this.move?.def.invulnTo && this.move.frame <= this.move.def.invulnTo) return true;
    return false;
  }

  reset(spawn: THREE.Vector3, yaw: number): void {
    this.pos.copy(spawn);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.health = this.stats.health;
    this.energy = 50;
    this.guardMeter = 100;
    this.move = null;
    this.hitstop = 0;
    this.invuln = 0;
    this.comboHits = this.comboDamage = this.juggles = 0;
    this.grounded = true;
    this.heldBy = null;
    this.setState('intro');
  }

  setState(s: State3D): void {
    if (s !== this.state) {
      this.state = s;
      this.stateTime = 0;
    }
  }

  /* ----------------------------------------------------------------- per-frame update */

  step(int: Intent, world: WorldShape, opponents: Fighter3D[]): void {
    // presses are buffered even during hit-stop, so strings feel responsive
    if (int.light) this.buffered = { kind: 'light', age: 0 };
    else if (int.heavy) this.buffered = { kind: 'heavy', age: 0 };
    else if (int.special) this.buffered = { kind: 'special', age: 0 };
    else if (int.ultimate) this.buffered = { kind: 'ultimate', age: 0 };
    else if (this.buffered && this.hitstop === 0 && ++this.buffered.age > 10) this.buffered = null;
    if (this.hitstop > 0) {
      this.hitstop--;
      return;
    }
    this.stateTime++;
    if (this.invuln > 0) this.invuln--;
    if (this.dodgeCooldown > 0) this.dodgeCooldown--;
    if (this.chainGrace > 0 && --this.chainGrace === 0) this.lightStep = 0;
    this.energy = Math.min(100, this.energy + 7 * DT);
    this.guardMeter = Math.min(100, this.guardMeter + (this.state === 'guard' ? 4 : 14) * DT);
    this.guardHeld = int.guard ? this.guardHeld + 1 : 0;
    // recover from a combo once free
    if (this.state !== 'hitstun' && this.state !== 'launched' && this.state !== 'stagger' && this.state !== 'knockdown') {
      this.comboHits = 0;
      this.comboDamage = 0;
      this.juggles = 0;
    }

    const target = this.lockTarget ?? this.nearest(opponents);

    switch (this.state) {
      case 'intro':
      case 'victory':
      case 'defeat':
        this.friction(30);
        break;
      case 'idle':
      case 'move':
      case 'land':
        this.ground(int, target);
        break;
      case 'guard':
        this.friction(40);
        // guarding turns slowly toward the lock target only: side and back attacks can get around it
        if (this.lockTarget) this.faceToward(this.lockTarget.pos, 3);
        if (int.dodge) this.startDodge(int, target);
        else if (!int.guard) this.setState('idle');
        else if (this.buffered && this.buffered.kind !== 'ultimate') this.tryAttack(int, target);
        break;
      case 'guardstun':
        this.friction(14);
        if (this.stateTime >= (this.stunFor || 10)) this.setState(int.guard ? 'guard' : 'idle');
        break;
      case 'hitstun':
      case 'stagger':
        if (this.heldBy) break;
        this.friction(9);
        if (this.stateTime >= (this.stunFor || 16)) this.setState('idle');
        break;
      case 'air':
        this.airControl(int, target);
        break;
      case 'launched':
        if (this.heldBy) break;
        if (this.grounded && this.stateTime > 4) {
          this.events.push({ type: 'land_hard', speed: this.lastLandSpeed });
          this.setState('knockdown');
          this.vel.set(0, 0, 0);
        }
        break;
      case 'knockdown':
        this.friction(12);
        // quick recovery: press jump or dodge to get up early (and invincible)
        if (this.stateTime > 14 && (int.jump || int.dodge) && this.alive) {
          this.setState('getup');
          this.events.push({ type: 'tech' });
        } else if (this.stateTime > 50 && this.alive) this.setState('getup');
        break;
      case 'getup':
        this.friction(20);
        if (this.stateTime >= 26) {
          this.invuln = 8;
          this.setState('idle');
        }
        break;
      case 'dodge':
        this.stepDodge();
        break;
      case 'attack':
        this.stepAttack(int, target);
        break;
    }
    this.integrate(world);
  }

  stunFor = 0;

  private nearest(opps: Fighter3D[]): Fighter3D | null {
    let best: Fighter3D | null = null;
    let bd = Infinity;
    for (const o of opps) {
      if (!o.alive && o.state !== 'defeat') continue;
      const d = o.pos.distanceToSquared(this.pos);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  private friction(k: number): void {
    if (!this.grounded) return;
    const f = Math.exp(-k * DT);
    this.vel.x *= f;
    this.vel.z *= f;
  }

  /** Turn toward a point at a limited rate (rad/s). */
  faceToward(p: THREE.Vector3, rate: number): void {
    const dx = p.x - this.pos.x;
    const dz = p.z - this.pos.z;
    if (dx * dx + dz * dz < 1e-4) return;
    this.turnTo(Math.atan2(dx, dz), rate);
  }

  private turnTo(target: number, rate: number): void {
    let d = target - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const max = rate * DT;
    this.yaw += Math.max(-max, Math.min(max, d));
  }

  /* ----------------------------------------------------------------- ground locomotion */

  private ground(int: Intent, target: Fighter3D | null): void {
    if (this.state === 'land' && this.stateTime > 7) this.setState('idle');
    if (this.state === 'land' && this.stateTime <= 3) {
      this.friction(30);
      return;
    }
    if (int.guard) {
      this.setState('guard');
      this.friction(40);
      return;
    }
    if (this.buffered && this.tryAttack(int, target)) return;
    if (int.dodge && this.dodgeCooldown === 0) {
      this.startDodge(int, target);
      return;
    }
    if (int.jump) {
      this.jump(int);
      return;
    }
    const len = Math.min(1, Math.hypot(int.mx, int.mz));
    const locked = !!this.lockTarget;
    let want = new THREE.Vector3();
    this.sprinting = false;
    if (len > 0.05) {
      const dir = new THREE.Vector3(int.mx, 0, int.mz).divideScalar(Math.max(len, 1e-6));
      let speed: number;
      if (locked && !int.sprint) {
        speed = len < 0.55 ? this.stats.walk : this.stats.strafe;
        want = this.orbitVelocity(dir, speed * len, this.lockTarget!);
      } else {
        this.sprinting = int.sprint && len > 0.5;
        speed = this.sprinting ? this.stats.sprint : len < 0.55 ? this.stats.walk : this.stats.run;
        want.copy(dir).multiplyScalar(speed * Math.max(len, 0.4));
      }
      this.setState(this.state === 'land' ? 'land' : 'move');
    } else if (this.state === 'move') this.setState('idle');

    // acceleration / deceleration toward the wanted velocity (no teleporting)
    const accel = len > 0.05 ? (this.sprinting ? 26 : 34) : 30;
    const dv = new THREE.Vector3(want.x - this.vel.x, 0, want.z - this.vel.z);
    const maxDv = accel * DT;
    if (dv.length() > maxDv) dv.setLength(maxDv);
    this.vel.x += dv.x;
    this.vel.z += dv.z;
    // circling: hold the orbit radius (moving straight along a tangent would drift outward)
    if (locked && !this.sprinting && this.lockTarget) {
      const t = this.lockTarget;
      const to = new THREE.Vector3(t.pos.x - this.pos.x, 0, t.pos.z - this.pos.z);
      const dist = to.length();
      if (dist > 0.3) {
        to.divideScalar(dist);
        const dir = len > 0.05 ? new THREE.Vector3(int.mx, 0, int.mz).divideScalar(len) : null;
        const radial = dir ? dir.dot(to) : 0;
        const lateral = dir ? Math.abs(dir.x * -to.z + dir.z * to.x) : 0;
        if (!dir || Math.abs(radial) > 0.35 || this.orbitR === 0) this.orbitR = dist;
        if (dir && lateral > 0.5 && Math.abs(radial) <= 0.35) {
          const speedNow = Math.hypot(this.vel.x, this.vel.z);
          const vRad = this.vel.x * to.x + this.vel.z * to.z;
          const wantRad = radial * speedNow + (dist - this.orbitR) * 6;
          this.vel.x += to.x * (wantRad - vRad);
          this.vel.z += to.z * (wantRad - vRad);
        }
      }
    } else this.orbitR = 0;

    // turning: face the lock target, or the direction of travel
    if (locked && !this.sprinting) this.faceToward(this.lockTarget!.pos, 12);
    else if (len > 0.05) {
      const hv = Math.hypot(this.vel.x, this.vel.z);
      if (hv > 0.3) this.turnTo(Math.atan2(this.vel.x, this.vel.z), this.sprinting ? 9 : 13);
    } else if (target && target.pos.distanceTo(this.pos) < 6) this.faceToward(target.pos, 4);
  }

  /**
   * Movement while locked on: input toward / away from the target changes the distance, sideways
   * input circles AROUND the target (the distance is kept, so A / D orbit instead of drifting away).
   */
  private orbitVelocity(dir: THREE.Vector3, speed: number, t: Fighter3D): THREE.Vector3 {
    const to = new THREE.Vector3(t.pos.x - this.pos.x, 0, t.pos.z - this.pos.z);
    const dist = Math.max(0.5, to.length());
    to.divideScalar(dist);
    const side = new THREE.Vector3().crossVectors(UP, to); // left of the line to the target
    const radial = dir.dot(to);
    const lateral = dir.dot(side);
    const v = new THREE.Vector3();
    v.addScaledVector(to, radial * speed);
    if (Math.abs(lateral) > 0.01) {
      // angular speed so the arc length per second equals the lateral speed
      const w = (lateral * speed) / dist;
      const ang = w * DT;
      // position on the circle one step ahead, minus where we are, gives the tangent velocity
      const rel = new THREE.Vector3(this.pos.x - t.pos.x, 0, this.pos.z - t.pos.z);
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const next = new THREE.Vector3(rel.x * c - rel.z * s, 0, rel.x * s + rel.z * c);
      v.add(next.sub(rel).divideScalar(DT));
    }
    return v;
  }

  private jump(int: Intent): void {
    this.vel.y = this.stats.jumpV;
    // keep running momentum, plus a nudge in the input direction
    this.vel.x += int.mx * 1.2;
    this.vel.z += int.mz * 1.2;
    this.grounded = false;
    this.doubleJumped = false;
    this.setState('air');
    this.events.push({ type: 'jump' });
  }

  private airControl(int: Intent, target: Fighter3D | null): void {
    // limited steering in the air
    const want = new THREE.Vector3(int.mx, 0, int.mz).multiplyScalar(this.sprinting ? this.stats.sprint : this.stats.run);
    const k = 1 - Math.exp(-2.2 * DT);
    if (Math.hypot(int.mx, int.mz) > 0.05) {
      this.vel.x += (want.x - this.vel.x) * k;
      this.vel.z += (want.z - this.vel.z) * k;
      if (!this.lockTarget) this.turnTo(Math.atan2(int.mx, int.mz), 6);
    }
    if (this.lockTarget) this.faceToward(this.lockTarget.pos, 8);
    if (int.jump && !this.doubleJumped) {
      this.doubleJumped = true;
      this.vel.y = this.stats.jumpV * 0.82;
      this.vel.x += int.mx * 1.5;
      this.vel.z += int.mz * 1.5;
      this.stateTime = 0;
      this.events.push({ type: 'double_jump' });
    }
    if (this.buffered) this.tryAttack(int, target);
    if (int.dodge && this.dodgeCooldown === 0 && !this.doubleJumped) this.startDodge(int, target);
  }

  /* ----------------------------------------------------------------- dodge */

  private startDodge(int: Intent, target: Fighter3D | null): void {
    const len = Math.hypot(int.mx, int.mz);
    const fwd = this.forward;
    let dir: THREE.Vector3;
    if (len > 0.2) dir = new THREE.Vector3(int.mx / len, 0, int.mz / len);
    else dir = fwd.clone().negate();
    // classify relative to facing (for the animation)
    if (this.lockTarget || target) {
      if (this.lockTarget) this.faceToward(this.lockTarget.pos, 1000);
    } else if (len > 0.2) this.yaw = Math.atan2(dir.x, dir.z);
    const f = this.forward;
    const right = new THREE.Vector3(-f.z, 0, f.x); // the character's right
    const df = dir.dot(f);
    const dr = dir.dot(right);
    this.dodgeDir = Math.abs(df) >= Math.abs(dr) ? (df > 0 ? 'f' : 'b') : dr > 0 ? 'r' : 'l';
    const dist = this.stats.dodgeDist * (this.dodgeDir === 'f' ? 1.15 : 1);
    this.dodgeVel.copy(dir).multiplyScalar(dist / (16 * DT));
    this.vel.x = this.dodgeVel.x;
    this.vel.z = this.dodgeVel.z;
    this.buffered = null;
    this.move = null;
    this.setState('dodge');
    this.events.push({ type: 'dodge', dir: this.dodgeDir });
  }

  private stepDodge(): void {
    const t = this.stateTime;
    // fast burst, then ease out (no instant stop)
    const k = t <= 12 ? 1 : Math.max(0, 1 - (t - 12) / 8);
    this.vel.x = this.dodgeVel.x * k;
    this.vel.z = this.dodgeVel.z * k;
    if (t >= 22) {
      this.dodgeCooldown = 10;
      this.setState(this.grounded ? 'idle' : 'air');
    }
  }

  /* ----------------------------------------------------------------- attacks */

  private chooseMove(kind: 'light' | 'heavy' | 'special' | 'ultimate', int: Intent): Move3D | null {
    const M = this.moves;
    if (kind === 'ultimate') return this.ult >= 100 ? M.ultimate : null;
    if (kind === 'special') return this.energy >= M.special.energyCost ? M.special : null;
    if (!this.grounded) return kind === 'light' ? M.air : M.dive;
    if (this.sprinting && Math.hypot(this.vel.x, this.vel.z) > this.stats.run * 0.9) return M.dash;
    if (kind === 'light') return M.light[0];
    // directional heavy: pulling away from the target turns it into the launcher
    if (this.lockTarget || this.move) {
      const f = this.forward;
      const back = int.mx * f.x + int.mz * f.z < -0.5;
      if (back) return M.launcher;
    }
    return M.heavy;
  }

  /** Start (or chain into) an attack from the buffered input. */
  private tryAttack(int: Intent, target: Fighter3D | null): boolean {
    const b = this.buffered;
    if (!b) return false;
    const m = this.chooseMove(b.kind, int);
    if (!m) {
      this.buffered = null;
      this.events.push({ type: 'denied', kind: b.kind });
      return false;
    }
    this.buffered = null;
    if (b.kind === 'light' && this.grounded && m.kind === 'light') {
      // a press just after a connected light hit keeps the string going
      if (this.chainGrace > 0 && this.lightStep < 2) {
        this.lightStep++;
        this.chainGrace = 0;
        this.startMove(this.moves.light[this.lightStep], target);
        return true;
      }
      this.lightStep = 0;
    }
    if (b.kind === 'heavy' && this.grounded && this.chainGrace > 0 && m.kind === 'heavy') {
      this.chainGrace = 0;
      this.lightStep = 0;
      this.startMove(this.moves.finisher, target);
      return true;
    }
    this.chainGrace = 0;
    this.startMove(m, target);
    return true;
  }

  private startMove(m: Move3D, target: Fighter3D | null): void {
    this.move = { def: m, frame: 0, hitCount: 0, lastHitFrame: -99, connected: false, locked: false, projectileFired: false };
    this.energy -= m.energyCost;
    if (m.ultCost) this.ult = 0;
    // soft targeting: snap toward an opponent within reach so attacks connect from any angle
    if (target && target.pos.distanceTo(this.pos) < 7.5) this.faceToward(target.pos, m.kind === 'ultimate' || m.kind === 'special' ? 1000 : 22);
    this.setState('attack');
    this.events.push({ type: 'attack_start', move: m.id, kind: m.kind });
  }

  private stepAttack(int: Intent, target: Fighter3D | null): void {
    const mv = this.move!;
    const m = mv.def;
    mv.frame++;
    const f = mv.frame;
    const total = m.startup + m.active + m.recovery;
    // tracking during the wind-up
    if (target && f <= m.startup && !mv.locked) this.faceToward(target.pos, m.kind === 'light' ? 10 : 6);
    // lunge
    const fwd = this.forward;
    if (f >= m.lungeFrom && f <= m.lungeTo) {
      let lunge = m.lunge;
      // do not run through the opponent: stop lunging once in range
      if (target && m.kind !== 'dive' && target.pos.distanceTo(this.pos) < m.reach + 0.25 && !m.cinematic) lunge = Math.min(lunge, 0.5);
      this.vel.x = fwd.x * lunge;
      this.vel.z = fwd.z * lunge;
      if (m.rise !== undefined && f === m.lungeFrom) {
        this.vel.y = m.rise;
        if (m.rise > 0) this.grounded = false;
      }
    } else if (this.grounded) this.friction(16);
    // dives end on landing
    if (m.kind === 'dive' && this.grounded && f > m.lungeFrom) {
      this.move = null;
      this.setState('land');
      this.events.push({ type: 'land', speed: 6 });
      return;
    }
    // combo chains: a light press in the window continues the string
    const winStart = m.startup + 1;
    const winEnd = m.startup + m.active + Math.min(14, m.recovery);
    if (this.buffered && f >= winStart && f <= winEnd && (mv.connected || f > m.startup + m.active)) {
      const b = this.buffered;
      let next: Move3D | null = null;
      if (m.kind === 'light' && b.kind === 'light' && this.lightStep < 2) next = this.moves.light[this.lightStep + 1];
      else if ((m.kind === 'light' || m.kind === 'air') && b.kind === 'heavy') {
        const f2 = this.forward;
        next = this.grounded ? (int.mx * f2.x + int.mz * f2.z < -0.5 ? this.moves.launcher : this.moves.finisher) : this.moves.dive;
      } else if (m.kind === 'air' && b.kind === 'light' && mv.connected) next = this.moves.air;
      else if (b.kind === 'special' && mv.connected && this.energy >= this.moves.special.energyCost) next = this.moves.special;
      else if (b.kind === 'ultimate' && this.ult >= 100) next = this.moves.ultimate;
      if (next) {
        this.buffered = null;
        if (next.kind === 'light') this.lightStep++;
        this.startMove(next, target);
        return;
      }
    }
    // launcher: jump-cancel into an air combo after it connects
    if (m.kind === 'launcher' && mv.connected && int.jump && f > m.startup + 2) {
      this.move = null;
      this.vel.y = this.stats.jumpV * 1.05;
      this.grounded = false;
      this.setState('air');
      this.events.push({ type: 'jump' });
      return;
    }
    // guard cancel out of recovery (only when the move did not connect)
    if (int.dodge && f > m.startup + m.active && !mv.connected && this.dodgeCooldown === 0 && m.kind !== 'ultimate') {
      this.startDodge(int, target);
      return;
    }
    if (f >= total) {
      if (m.kind === 'light' && mv.connected) this.chainGrace = 14;
      this.move = null;
      this.setState(this.grounded ? 'idle' : 'air');
    }
  }

  /* ----------------------------------------------------------------- physics */

  private integrate(world: WorldShape): void {
    if (this.heldBy) return;
    if (!this.grounded) {
      const g = this.state === 'launched' ? this.stats.gravity * 0.85 : this.stats.gravity;
      this.vel.y -= g * DT;
      // air attacks hang briefly so air combos are possible
      if (this.state === 'attack' && this.move && this.move.def.kind === 'air' && this.vel.y < 0) this.vel.y *= 0.9;
    }
    this.pos.addScaledVector(this.vel, DT);
    const gy = world.groundAt ? world.groundAt(this.pos.x, this.pos.z) : world.floorY;
    this.groundY = gy;
    // ground detection (snaps down gentle slopes while running, so the fighter does not skip)
    if (this.grounded && this.pos.y > gy && this.pos.y - gy < 0.25 && this.vel.y <= 0) this.pos.y = gy;
    if (this.pos.y <= gy) {
      if (!this.grounded) {
        this.lastLandSpeed = -this.vel.y;
        this.grounded = true;
        this.vel.y = 0;
        this.jumps = 0;
        if (this.state === 'air') {
          this.setState('land');
          this.events.push({ type: 'land', speed: this.lastLandSpeed });
        } else if (this.state === 'attack' && this.move && this.move.def.kind === 'air') {
          this.move = null;
          this.setState('land');
          this.events.push({ type: 'land', speed: this.lastLandSpeed });
        }
      }
      this.pos.y = gy;
      if (this.vel.y < 0) this.vel.y = 0;
    } else if (this.grounded && this.pos.y > gy + 0.001) {
      this.grounded = false;
    }
    // arena boundary: the measured floor outline, or a circle
    if (world.boundary && !insidePoly(world.boundary, this.pos.x, this.pos.z)) {
      const c = closestOnPoly(world.boundary, this.pos.x, this.pos.z);
      const nx = (this.pos.x - c.x) / (c.d || 1);
      const nz = (this.pos.z - c.z) / (c.d || 1);
      this.pos.x = c.x - nx * 0.01;
      this.pos.z = c.z - nz * 0.01;
      const out = this.vel.x * nx + this.vel.z * nz;
      if (out > 0) {
        this.vel.x -= nx * out;
        this.vel.z -= nz * out;
        if (out > 6 && (this.state === 'launched' || this.state === 'hitstun')) this.events.push({ type: 'wall', speed: out });
      }
    }
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (!world.boundary && r > world.boundaryR) {
      const nx = this.pos.x / r;
      const nz = this.pos.z / r;
      this.pos.x = nx * world.boundaryR;
      this.pos.z = nz * world.boundaryR;
      const out = this.vel.x * nx + this.vel.z * nz;
      if (out > 0) {
        this.vel.x -= nx * out;
        this.vel.z -= nz * out;
        if (out > 6 && (this.state === 'launched' || this.state === 'hitstun')) this.events.push({ type: 'wall', speed: out });
      }
    }
    // round obstacles (breakable crystal pylons)
    for (const o of world.obstacles) {
      if (!o.alive) continue;
      const dx = this.pos.x - o.x;
      const dz = this.pos.z - o.z;
      const d = Math.hypot(dx, dz);
      const min = o.r + this.stats.radius;
      if (d < min && d > 1e-5) {
        this.pos.x = o.x + (dx / d) * min;
        this.pos.z = o.z + (dz / d) * min;
        const into = -(this.vel.x * dx + this.vel.z * dz) / d;
        if (into > 0) {
          this.vel.x += (dx / d) * into;
          this.vel.z += (dz / d) * into;
        }
      }
    }
    const hv = Math.hypot(this.vel.x, this.vel.z);
    this.speed = hv;
    if (this.grounded) this.stride += hv * DT;
  }

  /** Keep two fighters' capsules from overlapping (they push each other apart). */
  static separate(a: Fighter3D, b: Fighter3D): void {
    if (a.heldBy || b.heldBy) return;
    if (a.state === 'dodge' || b.state === 'dodge') return;
    const dy = Math.abs(a.pos.y - b.pos.y);
    if (dy > Math.min(a.stats.height, b.stats.height) * 0.8) return;
    const dx = b.pos.x - a.pos.x;
    const dz = b.pos.z - a.pos.z;
    const d = Math.hypot(dx, dz);
    const min = a.stats.radius + b.stats.radius;
    if (d >= min) return;
    const nx = d > 1e-4 ? dx / d : 1;
    const nz = d > 1e-4 ? dz / d : 0;
    const push = (min - d) / 2;
    a.pos.x -= nx * push;
    a.pos.z -= nz * push;
    b.pos.x += nx * push;
    b.pos.z += nz * push;
  }

  /* ----------------------------------------------------------------- being hit */

  /** Point in the middle of the body (for effects and the lock-on marker). */
  chest(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.pos.x, this.pos.y + this.stats.height * (this.state === 'knockdown' ? 0.15 : 0.6), this.pos.z);
  }
}
