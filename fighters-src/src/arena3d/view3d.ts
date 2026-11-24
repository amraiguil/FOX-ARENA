import * as THREE from 'three';
import { AnimationController, RigInfo } from '../characters/animation-controller';
import type { Fighter3D } from './fighter3d';
import { toonify } from './toon';
import type { BakedAnim } from '../combat/types';

/** Locomotion cycles: clip length (frames) and the ground covered by one full cycle (metres, for a 1.8 m body). */
const CYCLES: Record<string, { frames: number; stride: number }> = {
  a3_run: { frames: 36, stride: 2.5 },
  a3_sprint: { frames: 30, stride: 3.6 },
  a3_guard_fwd: { frames: 40, stride: 1.5 },
  a3_run_back: { frames: 40, stride: 1.4 },
  a3_strafe_l: { frames: 30, stride: 1.25 },
  a3_strafe_r: { frames: 30, stride: 1.25 },
};

let shadowTex: THREE.Texture | null = null;
function blobTexture(): THREE.Texture {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

/**
 * Renders one arena fighter: the character's own rigged model, animated through the shared
 * AnimationController (crossfades between clips), with stride-matched locomotion (no foot
 * sliding), feet kept on the floor, a lean into turns, hit flashes and a contact shadow.
 */
export class ArenaView {
  readonly root = new THREE.Group();
  readonly model: THREE.Object3D;
  readonly rig: RigInfo;
  readonly anim: AnimationController;
  private readonly scale: number;
  private readonly materials: THREE.MeshStandardMaterial[] = [];
  private readonly baseEmissive: THREE.Color[] = [];
  private readonly accent: THREE.Color;
  private readonly footL?: THREE.Bone;
  private readonly footR?: THREE.Bone;
  private snapOffset = 0;
  private lastYaw = 0;
  private lean = 0;
  private tilt = 0;
  private readonly blob: THREE.Mesh;
  private readonly tmp = new THREE.Vector3();
  /** the logical animation playing (testing aid) */
  current = '';
  /** blend weight of the last crossfade, for tests: frames since the clip changed */
  sinceChange = 0;

  /** shared mocap clips retargeted onto this rig in Blender (run, hit reactions, defeat, cheer) */
  readonly mocap: Set<string>;

  constructor(
    readonly f: Fighter3D,
    model: THREE.Object3D,
    extraClips: THREE.AnimationClip[] = [],
  ) {
    this.model = model;
    this.rig = new RigInfo(model);
    this.scale = (f.def.stats.height / this.rig.height) * f.def.scale;
    model.scale.setScalar(this.scale);
    this.root.add(model);
    this.root.name = `arena-fighter-${f.def.id}`;
    // the character's own clips plus the arena clips; the original model and its textures are untouched
    model.userData.clips = [...((model.userData.clips as THREE.AnimationClip[]) ?? []), ...extraClips];
    const have = new Set(extraClips.map((c) => c.name));
    const extra: Record<string, BakedAnim> = {};
    if (have.has('a3_run')) extra.m_run = { clip: 'a3_run', from: 0, to: 30, fps: 24, repeat: true, inPlace: true };
    if (have.has('a3_hit_body')) extra.m_hit_body = { clip: 'a3_hit_body', from: 0, to: 26, fps: 24, fit: true, inPlace: true };
    if (have.has('a3_hit_head')) extra.m_hit_head = { clip: 'a3_hit_head', from: 1, to: 34, fps: 24, fit: true, inPlace: true };
    if (have.has('a3_defeat')) extra.m_defeat = { clip: 'a3_defeat', from: 48, to: 133, fps: 24, speed: 1.3, inPlace: true };
    if (have.has('a3_cheer')) extra.m_cheer = { clip: 'a3_cheer', from: 0, to: 290, fps: 24, inPlace: true };
    this.mocap = new Set(Object.keys(extra));
    this.anim = new AnimationController(model, this.rig, f.def.animations, { ...extra, ...(f.def.bakedAnims ?? {}) });
    // anime cel shading on the model's own textures, with a rim light in the character's colour
    toonify(model, { rim: new THREE.Color(f.def.color).lerp(new THREE.Color(0xffffff), 0.35), rimStrength: 0.42, unique: true });
    this.footL = this.rig.bones.get('Foot_L');
    this.footR = this.rig.bones.get('Foot_R');
    this.accent = new THREE.Color(f.def.color);
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = false;
        m.frustumCulled = false;
        const mat = m.material as THREE.MeshStandardMaterial;
        this.materials.push(mat);
        this.baseEmissive.push(mat.emissive.clone());
      }
    });
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }));
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.renderOrder = 1;
  }

  /** Pick the clip for the fighter's state and drive it; called every render frame. */
  sync(dt: number, floorY: number, freeze: boolean): void {
    const f = this.f;
    this.root.position.copy(f.pos);
    const yawDelta = Math.atan2(Math.sin(f.yaw - this.lastYaw), Math.cos(f.yaw - this.lastYaw));
    this.lastYaw = f.yaw;
    this.root.rotation.y = f.yaw;

    const { name, frame, timing, loop, fade } = this.pick();
    if (name !== this.current) {
      this.current = name;
      this.sinceChange = 0;
    } else this.sinceChange++;
    this.anim.play(name, frame, timing, loop, false, fade);
    this.anim.update(freeze ? 0 : dt);

    // lean into turns and with speed while running (body roll and pitch, eased)
    const moving = f.state === 'move' && f.grounded;
    const turnRate = dt > 0 ? yawDelta / dt : 0;
    const wantLean = moving ? Math.max(-0.22, Math.min(0.22, -turnRate * 0.045 * Math.min(1, f.speed / 6))) : 0;
    const wantTilt = moving && f.sprinting ? 0.08 : 0;
    const k = 1 - Math.exp(-dt * 8);
    this.lean += (wantLean - this.lean) * k;
    this.tilt += (wantTilt - this.tilt) * k;
    this.model.rotation.z = this.lean;
    this.model.rotation.x = this.tilt;

    // keep the lowest foot on the floor for grounded clips
    let want = 0;
    if (this.anim.snap && f.grounded && this.footL && this.footR && f.state !== 'knockdown') {
      this.model.position.y = this.snapOffset;
      this.model.updateMatrixWorld(true);
      const yl = this.footL.getWorldPosition(this.tmp).y;
      const yr = this.footR.getWorldPosition(this.tmp).y;
      const minFoot = Math.min(yl, yr) - this.root.position.y - this.snapOffset;
      want = this.rig.restAnkleY * this.scale - minFoot;
      want = Math.max(-0.5, Math.min(0.35, want));
    }
    this.snapOffset += (want - this.snapOffset) * Math.min(1, dt * 25);
    this.model.position.y = this.snapOffset;

    // contact shadow: shrinks and fades with height
    const gy = Number.isFinite(f.groundY) && f.groundY !== 0 ? f.groundY : floorY;
    const h = Math.max(0, f.pos.y - gy);
    const s = Math.max(0.35, 1 - h * 0.25) * (f.stats.radius / 0.4);
    this.blob.position.set(f.pos.x, gy + 0.03, f.pos.z);
    this.blob.scale.setScalar(s);
    (this.blob.material as THREE.MeshBasicMaterial).opacity = Math.max(0.2, 1 - h * 0.3);

    // flashes: hit white, ultimate in the character's colour, i-frames flicker
    const hit = f.state === 'hitstun' || f.state === 'stagger' || f.state === 'launched' ? Math.max(0, 1 - f.stateTime / 8) : 0;
    const ult = f.state === 'attack' && f.move?.def.kind === 'ultimate' ? 0.45 + 0.25 * Math.sin(performance.now() / 60) : 0;
    const pg = f.state === 'guard' && f.guardHeld > 0 && f.guardHeld <= 8 ? 0.25 : 0;
    for (let i = 0; i < this.materials.length; i++) {
      const m = this.materials[i];
      m.emissive.copy(this.baseEmissive[i]);
      if (ult > 0) m.emissive.lerp(this.accent, ult);
      if (pg > 0) m.emissive.lerp(this.accent, pg);
      if (hit > 0) m.emissive.lerp(new THREE.Color(1, 0.95, 0.9), hit * 0.35);
    }
    this.model.visible = !(f.state === 'getup' && Math.floor(f.stateTime / 3) % 2 === 1 && f.stateTime > 14);
  }

  private pick(): { name: string; frame: number; timing: { startup: number; active: number; recovery: number; hitFrames?: number[] }; loop: boolean; fade: number } {
    const f = this.f;
    const st = f.stateTime;
    const once = (name: string, len: number, fade = 6) => ({ name, frame: st, timing: { startup: 0, active: 0, recovery: len }, loop: false, fade });
    const loopAt = (name: string, frame: number, len: number, fade = 6) => ({ name, frame, timing: { startup: 0, active: 0, recovery: len }, loop: true, fade });
    const hScale = 1.8 / f.stats.height;
    switch (f.state) {
      case 'intro':
        return this.anim.baked.has('intro') ? once('intro', 200, 4) : loopAt('idle', st, 120);
      case 'idle':
      case 'guard':
        if (f.state === 'guard') return once('block', 10, 4);
        return loopAt('idle', st, 120, 8);
      case 'move': {
        let name: string;
        if (f.lockTarget && !f.sprinting) {
          // direction of travel relative to the body
          const fw = f.forward;
          const vf = f.vel.x * fw.x + f.vel.z * fw.z;
          const vr = f.vel.x * -fw.z + f.vel.z * fw.x;
          if (Math.abs(vf) >= Math.abs(vr)) name = vf >= 0 ? (f.speed > 4.2 ? 'a3_run' : 'a3_guard_fwd') : 'a3_run_back';
          else name = vr > 0 ? 'a3_strafe_r' : 'a3_strafe_l';
        } else name = f.sprinting ? 'a3_sprint' : f.speed > 3.4 ? 'a3_run' : 'a3_guard_fwd';
        if (f.speed < 0.5) return loopAt('idle', st, 120, 8);
        if ((name === 'a3_run' || name === 'a3_sprint') && this.mocap.has('m_run')) {
          // motion-captured run, stride matched to the ground speed
          const strideLen = name === 'a3_sprint' ? 4.2 : 3.4;
          return loopAt('m_run', ((f.stride * hScale) / strideLen) * 75, 75, 7);
        }
        const c = CYCLES[name];
        const frame = ((f.stride * hScale) / c.stride) * c.frames;
        return loopAt(name, frame, c.frames, 7);
      }
      case 'land':
        return once('land', 10, 3);
      case 'air':
        if (f.doubleJumped) return once('a3_double_jump', 30, 3);
        return f.vel.y > 1 ? once('jump', 24, 4) : once('fall', 30, 8);
      case 'dodge':
        return once(`a3_dodge_${f.dodgeDir}`, 22, 2);
      case 'attack': {
        const mv = f.move!;
        const d = mv.def;
        const hitFrames = Array.from({ length: Math.max(1, d.hits) }, (_, i) => d.startup + 1 + i * d.hitInterval);
        return { name: d.anim, frame: mv.frame, timing: { startup: d.startup, active: d.active, recovery: d.recovery, hitFrames }, loop: false, fade: 2 };
      }
      case 'guardstun':
        return once('a3_guard_impact', Math.max(8, f.stunFor), 2);
      case 'hitstun':
        if (this.mocap.has('m_hit_head')) return once(f.hitVariant ? 'm_hit_head' : 'm_hit_body', Math.max(14, f.stunFor), 1);
        return once(f.hitVariant ? 'hit_high' : 'hit_body', Math.max(12, f.stunFor), 1);
      case 'stagger':
        return once('a3_stagger', Math.max(20, f.stunFor), 2);
      case 'launched':
        return once('launched', 40, 2);
      case 'knockdown':
        return once('knockdown', 30, 6);
      case 'getup':
        return once('getup', 26, 4);
      case 'victory':
        return this.anim.baked.has('victory_match') ? once('victory_match', 400, 8) : this.mocap.has('m_cheer') ? once('m_cheer', 600, 8) : once('victory', 90, 8);
      case 'defeat':
        return this.anim.baked.has('defeat') ? once('defeat', 120, 4) : this.mocap.has('m_defeat') ? once('m_defeat', 120, 4) : once('defeat', 90, 4);
    }
  }

  get shadow(): THREE.Object3D {
    return this.blob;
  }

  /** A bone's world position (for trails and effects). */
  bone(name: string, out = new THREE.Vector3()): THREE.Vector3 | null {
    const b = this.rig.bones.get(name);
    return b ? b.getWorldPosition(out) : null;
  }

  dispose(): void {
    this.anim.dispose();
    this.root.removeFromParent();
    this.blob.removeFromParent();
    (this.blob.material as THREE.Material).dispose();
    this.blob.geometry.dispose();
  }
}
