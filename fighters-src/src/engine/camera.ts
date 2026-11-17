import * as THREE from 'three';

export interface CameraTargets {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stageHalfWidth: number;
  /** fighter index currently performing a super freeze, or null */
  superFocus: { x: number; y: number; dist?: number } | null;
}

/**
 * 2.5D fighting camera: tracks the midpoint of both fighters, pulls back as they separate,
 * keeps both on screen at any aspect ratio, never dips below the floor, adds shake + super zoom.
 */
export class FightCamera {
  readonly camera: THREE.PerspectiveCamera;
  private pos = new THREE.Vector3(0, 1.6, 7);
  private look = new THREE.Vector3(0, 1.1, 0);
  private shakeT = 0;
  private shakeMag = 0;
  private zoomPunch = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(36, aspect, 0.1, 300);
    this.camera.position.copy(this.pos);
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  shake(mag: number, frames = 10): void {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeT = Math.max(this.shakeT, frames);
  }

  punch(amount: number): void {
    this.zoomPunch = Math.max(this.zoomPunch, amount);
  }

  /** Distance needed to fit `width` metres horizontally and `height` vertically. */
  fitDistance(width: number, height: number): number {
    const vfov = (this.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    return Math.max(width / 2 / Math.tan(hfov / 2), height / 2 / Math.tan(vfov / 2));
  }

  /** Snap without smoothing (round start). */
  snap(t: CameraTargets): void {
    this.update(t, 1, true);
  }

  update(t: CameraTargets, dt: number, instant = false): void {
    const mid = (t.x1 + t.x2) / 2;
    const sep = Math.abs(t.x1 - t.x2);
    const highest = Math.max(t.y1, t.y2);
    let dist = Math.max(5.7, this.fitDistance(sep + 2.6, 3.6 + highest * 0.6));
    dist = Math.min(dist, 14);
    // keep the camera inside the arena horizontally
    const halfView = dist * Math.tan(((this.camera.fov * Math.PI) / 180) / 2) * this.camera.aspect;
    const limit = Math.max(0, t.stageHalfWidth + 1.2 - halfView * 0.9);
    let cx = Math.max(-limit, Math.min(limit, mid));
    // a low camera tilted slightly up: fighters stand near the bottom of the screen and the
    // backdrop (castle and sky) fills the top instead of a large expanse of floor
    let cy = 1.2 + highest * 0.45;
    let lookY = 1.42 + highest * 0.5;
    if (t.superFocus) {
      cx = t.superFocus.x;
      dist = t.superFocus.dist ?? 3.6;
      cy = t.superFocus.y + 1.2;
      lookY = t.superFocus.y + 1.0;
    }
    dist *= 1 - this.zoomPunch * 0.12;
    const targetPos = new THREE.Vector3(cx, Math.max(0.6, cy), dist);
    const targetLook = new THREE.Vector3(cx, Math.max(0.5, lookY), 0);
    const k = instant ? 1 : 1 - Math.exp(-dt * (t.superFocus ? 9 : 6));
    this.pos.lerp(targetPos, k);
    this.look.lerp(targetLook, k);
    this.camera.position.copy(this.pos);
    if (this.shakeT > 0) {
      this.shakeT -= dt * 60;
      const m = this.shakeMag * Math.max(0, this.shakeT / 10);
      this.camera.position.x += (Math.random() - 0.5) * m;
      this.camera.position.y += (Math.random() - 0.5) * m;
      if (this.shakeT <= 0) this.shakeMag = 0;
    }
    this.zoomPunch = Math.max(0, this.zoomPunch - dt * 3);
    this.camera.position.y = Math.max(0.4, this.camera.position.y);
    this.camera.lookAt(this.look);
  }
}
