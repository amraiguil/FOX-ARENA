import * as THREE from 'three';
import type { Fighter } from './fighter';
import type { RigInfo } from './animation-controller';

/**
 * A "life" pass applied after a fighter's animation each frame (visual only: hitboxes and the
 * simulation are untouched).
 *
 * 1. Pose smoothing: every body bone eases toward the animated pose, so state changes blend instead of
 *    snapping and the 60 Hz animation steps are smoothed at the display rate. It is nearly instant on
 *    an attack's startup and active frames so hits stay crisp.
 * 2. Breathing: chest and shoulders rise and fall; the breath quickens after attacks and dashes.
 * 3. Momentum: the upper body leans into walks and dashes, overshoots and settles when the fighter
 *    stops, dips on landing, arches on take-off and jolts when hit (damped springs).
 * 4. Gaze: the head follows the opponent's height and makes small glances around while idle.
 * 5. Idle weight shift: a slow sway so the fighter is never perfectly still.
 */

/** Bones that get smoothed (fingers and toe tips follow their hand / foot). */
const SMOOTHED = [
  'Hips', 'Spine', 'Spine1', 'Chest', 'Neck', 'Head',
  'Shoulder_L', 'UpperArm_L', 'LowerArm_L', 'Hand_L', 'Shoulder_R', 'UpperArm_R', 'LowerArm_R', 'Hand_R',
  'UpperLeg_L', 'LowerLeg_L', 'Foot_L', 'UpperLeg_R', 'LowerLeg_R', 'Foot_R',
];

/** States in which the fighter is in control and calm enough to look around and sway. */
const CALM = new Set(['idle', 'walk', 'crouch', 'block', 'land', 'intro']);

/** A 1-D damped spring. */
class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly k: number,
    private readonly damping: number,
  ) {}
  step(target: number, dt: number): number {
    // a few sub-steps keep it stable at low frame rates
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    const c = 2 * Math.sqrt(this.k) * this.damping;
    for (let i = 0; i < n; i++) {
      this.v += (this.k * (target - this.x) - c * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();

/** Rotate a bone about a WORLD axis, keeping its parent as it is. */
function rotateWorld(bone: THREE.Bone | undefined, axis: THREE.Vector3, angle: number): void {
  if (!bone || !bone.parent || Math.abs(angle) < 1e-5) return;
  bone.parent.getWorldQuaternion(tmpQ2); // brings the parent chain up to date
  tmpQ.setFromAxisAngle(axis, angle);
  // local' = P^-1 * R * P * local
  const p = tmpQ2;
  const pInv = p.clone().invert();
  bone.quaternion.premultiply(p).premultiply(tmpQ).premultiply(pInv);
  bone.updateMatrixWorld(true);
}

export class LifeLayer {
  private readonly bones = new Map<string, THREE.Bone>();
  private readonly smoothQ = new Map<string, THREE.Quaternion>();
  private readonly smoothHips = new THREE.Vector3();
  private ready = false;

  private readonly lean = new Spring(70, 0.42); // leans into motion, overshoots a little on stops
  private readonly dip = new Spring(120, 0.5); // landing / take-off / hit jolt, pitch
  private readonly roll = new Spring(110, 0.45); // hit jolt, sideways
  private readonly gazePitch = new Spring(260, 0.9);
  private readonly gazeYaw = new Spring(260, 0.9);

  private lastX = 0;
  private lastY = 0;
  private lastVy = 0;
  private lastFlash = 0;
  private wasAir = false;
  private speed = 0; // smoothed forward speed, m/s
  private exertion = 0; // 0..1, how out of breath
  private breath = 0; // breath phase, radians
  private sway = Math.random() * 10;
  private calm = 0; // 0..1 blend for gaze and sway
  private glance = { yaw: 0, pitch: 0, next: 1.5 };

  constructor(
    rig: RigInfo,
    private readonly viewRoot: THREE.Object3D,
  ) {
    for (const n of SMOOTHED) {
      const b = rig.bones.get(n);
      if (b) this.bones.set(n, b);
    }
  }

  apply(f: Fighter, other: Fighter | undefined, dt: number, frozen: boolean): void {
    const step = frozen ? 0 : Math.min(dt, 1 / 20);

    /* ---------------------------------------------------- 1. pose smoothing */
    let tau = 0.07;
    if (f.state === 'attack') {
      const ph = f.movePhase();
      tau = ph === 'recovery' ? 0.045 : 0.012;
    } else if (f.state === 'hitstun' || f.state === 'blockstun' || f.state === 'thrown') tau = 0.03;
    else if (f.state === 'dash' || f.state === 'backdash') tau = 0.04;
    const a = this.ready ? 1 - Math.exp(-step / tau) : 1;
    for (const [n, b] of this.bones) {
      let s = this.smoothQ.get(n);
      if (!s) {
        s = b.quaternion.clone();
        this.smoothQ.set(n, s);
      } else s.slerp(b.quaternion, a);
      b.quaternion.copy(s);
    }
    const hips = this.bones.get('Hips');
    if (hips) {
      if (!this.ready) this.smoothHips.copy(hips.position);
      else this.smoothHips.lerp(hips.position, a);
      hips.position.copy(this.smoothHips);
    }
    this.ready = true;
    this.viewRoot.updateMatrixWorld(true);

    if (step <= 0) {
      this.lastX = f.x;
      this.lastY = f.y;
      return;
    }

    /* ---------------------------------------------------- motion signals */
    const vx = (f.x - this.lastX) / step;
    const vy = (f.y - this.lastY) / step;
    this.lastX = f.x;
    this.lastY = f.y;
    const fwd = Math.abs(vx) > 40 ? 0 : vx * f.facing; // ignore teleports / round resets
    this.speed += (fwd - this.speed) * (1 - Math.exp(-step * 12));
    const air = f.y > 0.02;
    if (air && !this.wasAir) this.dip.v -= 2.2; // take-off: a small arch back
    if (!air && this.wasAir) this.dip.v += Math.min(6, 2.5 + Math.abs(this.lastVy) * 0.6); // landing: fold forward
    this.wasAir = air;
    this.lastVy = vy;
    if (f.hitFlash > this.lastFlash) {
      // a fresh hit: snap back and twist a little
      this.dip.v -= 5;
      this.roll.v += (Math.random() < 0.5 ? -1 : 1) * 3;
    }
    this.lastFlash = f.hitFlash;

    // exertion: attacks and dashes take the breath away, rest brings it back
    const busy = f.state === 'attack' ? 0.55 : f.state === 'dash' || f.state === 'backdash' ? 0.7 : f.state === 'hitstun' ? 0.3 : 0;
    this.exertion = Math.min(1, Math.max(0, this.exertion + (busy - 0.1) * step));

    const calmTarget = CALM.has(f.state) ? 1 : 0;
    this.calm += (calmTarget - this.calm) * (1 - Math.exp(-step * 6));

    /* ---------------------------------------------------- world axes of the body */
    this.viewRoot.getWorldQuaternion(tmpQ);
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(tmpQ); // lean forward = + about this
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(tmpQ); // roll about this
    const up = new THREE.Vector3(0, 1, 0);

    /* ---------------------------------------------------- 3. momentum lean, dips, jolts */
    const leanTarget = THREE.MathUtils.clamp(this.speed * 0.022, -0.12, 0.2) * (f.state === 'attack' ? 0.4 : 1);
    const lean = this.lean.step(leanTarget, step);
    const dip = this.dip.step(0, step);
    const roll = this.roll.step(0, step);
    rotateWorld(this.bones.get('Spine'), side, lean * 0.5 + dip * 0.24);
    rotateWorld(this.bones.get('Spine1'), side, lean * 0.3 + dip * 0.16);
    rotateWorld(this.bones.get('Spine1'), forward, roll * 0.1);

    /* ---------------------------------------------------- 2. breathing */
    const rate = 0.32 + this.exertion * 0.75; // breaths per second
    this.breath += step * rate * Math.PI * 2;
    const depth = 0.022 + this.exertion * 0.03;
    const b = Math.sin(this.breath);
    rotateWorld(this.bones.get('Chest'), side, -b * depth); // chest lifts on the in-breath
    rotateWorld(this.bones.get('Shoulder_L'), forward, b * depth * 0.6);
    rotateWorld(this.bones.get('Shoulder_R'), forward, -b * depth * 0.6);

    /* ---------------------------------------------------- 5. idle weight shift */
    this.sway += step;
    const sw = this.calm * (f.state === 'idle' || f.state === 'block' ? 1 : 0.5);
    rotateWorld(this.bones.get('Spine'), forward, Math.sin(this.sway * 0.7) * 0.018 * sw);
    rotateWorld(this.bones.get('Chest'), up, Math.sin(this.sway * 0.45 + 1.3) * 0.025 * sw);

    /* ---------------------------------------------------- 4. gaze */
    this.glance.next -= step;
    if (this.glance.next <= 0) {
      const r = Math.random();
      this.glance =
        r < 0.45
          ? { yaw: 0, pitch: 0, next: 1.5 + Math.random() * 2 } // back on the opponent
          : { yaw: (Math.random() - 0.5) * 0.3, pitch: (Math.random() - 0.4) * 0.12, next: 0.5 + Math.random() * 1.2 };
    }
    let pitch = 0;
    if (other) {
      // look up or down at the opponent's head
      const dyHead = other.y - f.y;
      const dxAbs = Math.max(0.6, Math.abs(other.x - f.x));
      pitch = THREE.MathUtils.clamp(Math.atan2(dyHead, dxAbs), -0.35, 0.5);
    }
    const gp = this.gazePitch.step((pitch * 0.8 + this.glance.pitch) * this.calm, step);
    const gy = this.gazeYaw.step(this.glance.yaw * this.calm, step);
    // looking up = tilting the head back
    rotateWorld(this.bones.get('Neck'), side, -gp * 0.45 + dip * 0.08);
    rotateWorld(this.bones.get('Head'), side, -gp * 0.55 + dip * 0.12);
    rotateWorld(this.bones.get('Neck'), up, gy * 0.4);
    rotateWorld(this.bones.get('Head'), up, gy * 0.6);
    rotateWorld(this.bones.get('Head'), forward, roll * 0.08 + Math.sin(this.sway * 0.9) * 0.02 * sw);
  }

  reset(): void {
    this.ready = false;
    this.smoothQ.clear();
  }
}
