import * as THREE from 'three';
import type { Fighter3D } from './fighter3d';

/**
 * Third-person camera: free orbit around the player (full 360 degrees, adjustable pitch, zoom),
 * a lock-on mode that frames both fighters and scales with their separation, collision against
 * the arena's camera proxies, damped motion (never snaps or flips), shake, and cinematic shots.
 */
export class ArenaCamera {
  readonly cam: THREE.PerspectiveCamera;
  /** orbit angle around the player (camera sits at yaw, looking back at the player) */
  yaw = Math.PI;
  pitch = 0.2;
  dist = 6.2;
  /** extra orbit applied by the player while locked on */
  lockYaw = 0.38;
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private trauma = 0;
  private inited = false;
  private readonly ray = new THREE.Raycaster();
  colliders: THREE.Object3D[] = [];
  floorY = 0;
  /** height of solid structures under a point (walls, statues): the camera pulls in before them */
  topAt: ((x: number, z: number) => number) | null = null;
  /** cinematic shot: orbit a point for a while */
  private cine: { center: THREE.Vector3; t: number; dur: number; yaw0: number; spin: number; dist: number; height: number } | null = null;
  readonly minDist = 3.2;
  readonly maxDist = 12;

  constructor(aspect: number) {
    this.cam = new THREE.PerspectiveCamera(55, aspect, 0.1, 700);
  }

  resize(aspect: number): void {
    this.cam.aspect = aspect;
    this.cam.updateProjectionMatrix();
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** a quick zoom punch on big impacts (anime impact frame) */
  private kickAmt = 0;
  kick(amount: number): void {
    this.kickAmt = Math.min(1, this.kickAmt + amount);
  }

  cinematic(center: THREE.Vector3, dur: number, yaw0: number, dist = 3.8, height = 1.3, spin = 0.55): void {
    this.cine = { center: center.clone(), t: 0, dur, yaw0, spin, dist, height };
  }

  get inCinematic(): boolean {
    return !!this.cine;
  }

  /** Point the camera behind the player at the start of a round. */
  placeBehind(p: Fighter3D): void {
    this.yaw = p.yaw + Math.PI;
    this.lockYaw = 0.38;
  }

  update(dt: number, player: Fighter3D, target: Fighter3D | null, locked: boolean, input: { yaw: number; pitch: number; zoom: number }, freeze = false): void {
    // player input: orbit, tilt, zoom
    if (locked) this.lockYaw += input.yaw;
    else this.yaw += input.yaw;
    this.pitch = Math.max(-0.05, Math.min(1.15, this.pitch + input.pitch));
    this.dist = Math.max(this.minDist, Math.min(this.maxDist, this.dist * (1 + input.zoom * 0.1)));

    const chest = new THREE.Vector3(player.pos.x, player.pos.y + player.stats.height * 0.72 + 0.35, player.pos.z);
    let wantLook = chest.clone();
    let wantDist = this.dist;
    let wantYaw = this.yaw;
    let wantPitch = this.pitch;

    if (this.cine) {
      const c = this.cine;
      c.t += dt;
      const k = c.t / c.dur;
      wantLook = c.center.clone();
      wantYaw = c.yaw0 + c.spin * k;
      wantDist = c.dist;
      wantPitch = 0.18;
      if (c.t >= c.dur) this.cine = null;
      const p = new THREE.Vector3(Math.sin(wantYaw), 0, Math.cos(wantYaw)).multiplyScalar(wantDist * Math.cos(wantPitch));
      p.y = c.height + wantDist * Math.sin(wantPitch);
      this.apply(dt, c.center.clone().add(p), wantLook, 7);
      return;
    }

    if (locked && target) {
      // behind the player on the line from the target, framing both fighters
      const tChest = new THREE.Vector3(target.pos.x, target.pos.y + target.stats.height * 0.65, target.pos.z);
      const away = new THREE.Vector3(player.pos.x - target.pos.x, 0, player.pos.z - target.pos.z);
      const sep = away.length();
      const base = sep > 0.05 ? Math.atan2(away.x, away.z) : this.yaw;
      wantYaw = base + this.lockYaw;
      wantLook = chest.clone().lerp(tChest, 0.42);
      wantDist = Math.max(this.dist * 0.85, Math.min(15, 4.2 + sep * 0.62));
      wantPitch = Math.max(0.06, Math.min(0.8, this.pitch * 0.85 + Math.max(0, tChest.y - chest.y) * 0.08));
      // the free-camera yaw follows so turning the lock off does not swing the view
      this.yaw = this.angleLerp(this.yaw, wantYaw, 1 - Math.exp(-8 * dt));
    }

    const p = new THREE.Vector3(Math.sin(wantYaw), 0, Math.cos(wantYaw)).multiplyScalar(wantDist * Math.cos(wantPitch));
    p.y = wantDist * Math.sin(wantPitch) + 0.35;
    const desired = wantLook.clone().add(p);
    if (!freeze) this.apply(dt, desired, wantLook, locked ? 7 : 10);
  }

  private angleLerp(a: number, b: number, t: number): number {
    const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    return a + d * t;
  }

  /** Damped move toward the wanted position, kept out of walls and the floor. */
  private apply(dt: number, desired: THREE.Vector3, look: THREE.Vector3, stiffness: number): void {
    // collision: pull the camera in front of anything between it and the fighters
    const dir = desired.clone().sub(look);
    const len = dir.length();
    if (len > 0.01 && this.colliders.length) {
      dir.divideScalar(len);
      this.ray.set(look, dir);
      this.ray.far = len + 0.3;
      const hit = this.ray.intersectObjects(this.colliders, false)[0];
      if (hit) desired.copy(look).addScaledVector(dir, Math.max(1.2, hit.distance - 0.35));
    }
    if (this.topAt) {
      // walk from the fighters toward the wanted spot; stop just before anything solid above the camera line
      const d = desired.clone().sub(look);
      const L = d.length();
      const steps = Math.ceil(L / 0.4);
      for (let i = 1; i <= steps; i++) {
        const p = look.clone().addScaledVector(d, i / steps);
        if (this.topAt(p.x, p.z) > p.y - 0.3) {
          desired.copy(look).addScaledVector(d, Math.max(1.2 / L, (i - 1.5) / steps));
          break;
        }
      }
    }
    desired.y = Math.max(this.floorY + 0.4, desired.y);
    if (!this.inited) {
      this.pos.copy(desired);
      this.look.copy(look);
      this.inited = true;
    }
    const k = 1 - Math.exp(-stiffness * dt);
    this.pos.lerp(desired, k);
    this.look.lerp(look, 1 - Math.exp(-(stiffness + 3) * dt));
    this.cam.position.copy(this.pos);
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma * 0.28;
      this.cam.position.x += (Math.random() - 0.5) * s;
      this.cam.position.y += (Math.random() - 0.5) * s;
      this.cam.position.z += (Math.random() - 0.5) * s;
      this.trauma = Math.max(0, this.trauma - dt * 1.8);
    }
    this.cam.lookAt(this.look);
    if (this.kickAmt > 0.001 || this.cam.fov !== 55) {
      this.cam.fov = 55 - this.kickAmt * 7;
      this.cam.updateProjectionMatrix();
      this.kickAmt = Math.max(0, this.kickAmt - dt * 4);
    }
  }

  /** Jump straight to the current target (round start). */
  snap(): void {
    this.inited = false;
  }

  /** Camera-relative movement: turns stick / WASD input into a world direction. */
  toWorld(x: number, y: number): { x: number; z: number } {
    const f = new THREE.Vector3();
    this.cam.getWorldDirection(f);
    f.y = 0;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const r = new THREE.Vector3(-f.z, 0, f.x);
    return { x: f.x * y + r.x * x, z: f.z * y + r.z * x };
  }
}
