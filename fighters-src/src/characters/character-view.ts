import * as THREE from 'three';
import type { CharacterDef } from '../combat/types';
import type { Fighter } from './fighter';
import { AnimationController, RigInfo } from './animation-controller';
import { LifeLayer } from './life-layer';

const YAW = (60 * Math.PI) / 180;

/** How a climax restyles a fighter this frame (see FighterView.applyLook). */
export interface FighterLook {
  dx: number;
  dy: number;
  mode: 'normal' | 'hidden' | 'silhouette' | 'xray';
  amt: number;
  /** roll in the screen plane about the body's middle (radians; a tumbling, flung fighter) */
  rz?: number;
}

/** Visual representation of one fighter: model, skeleton animation, hit flash, turn and ground contact. */
export class FighterView {
  readonly root = new THREE.Group();
  readonly model: THREE.Object3D;
  readonly rig: RigInfo;
  readonly anim: AnimationController;
  private readonly materials: THREE.MeshStandardMaterial[] = [];
  private readonly baseEmissive: THREE.Color[] = [];
  private yaw = 0;
  private snapOffset = 0;
  private readonly scale: number;
  private readonly footL?: THREE.Bone;
  private readonly footR?: THREE.Bone;
  private readonly tmp = new THREE.Vector3();
  private readonly accent: THREE.Color;
  private opacity = 1;
  private readonly flashColor = new THREE.Color(1, 0.95, 0.85);
  /** a spread of skinned vertices used to keep the whole body above the floor */
  private readonly floorSamples: Array<{ mesh: THREE.SkinnedMesh; index: number }> = [];
  private floorLift = 0;
  /** breathing, momentum, gaze and pose smoothing (characters with `life: true`) */
  private readonly life: LifeLayer | null;
  /** testing aid: turn the life layer off to compare */
  lifeOn = true;

  constructor(
    readonly def: CharacterDef,
    model: THREE.Object3D,
  ) {
    this.model = model;
    this.rig = new RigInfo(model);
    this.scale = (def.stats.height / this.rig.height) * def.scale;
    model.scale.setScalar(this.scale);
    this.root.add(model);
    this.root.name = `fighter-${def.id}`;
    this.anim = new AnimationController(model, this.rig, def.animations, def.bakedAnims);
    this.footL = this.rig.bones.get('Foot_L');
    this.footR = this.rig.bones.get('Foot_R');
    this.accent = new THREE.Color(def.color);
    this.life = def.life ? new LifeLayer(this.rig, this.root) : null;
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.transparent = false;
        this.materials.push(mat);
        this.baseEmissive.push(mat.emissive.clone());
        const sk = o as THREE.SkinnedMesh;
        if (sk.isSkinnedMesh) {
          const n = sk.geometry.attributes.position.count;
          const step = Math.max(1, Math.floor(n / 400));
          for (let i = 0; i < n; i += step) this.floorSamples.push({ mesh: sk, index: i });
        }
      }
    });
  }

  /** testing aid: a bone's world position and quaternion */
  boneWorld(name: string): number[] | null {
    const b = this.rig.bones.get(name);
    if (!b) return null;
    const p = b.getWorldPosition(new THREE.Vector3());
    const q = b.getWorldQuaternion(new THREE.Quaternion());
    return [p.x, p.y, p.z, q.x, q.y, q.z, q.w];
  }

  /** Skeleton problems surfaced to the loading report. */
  get missingBones(): string[] {
    return this.rig.missingBones;
  }

  sync(f: Fighter, dt: number, freeze: boolean, other?: Fighter): void {
    this.root.position.set(f.x, f.y, 0);
    // a struck fighter shudders through the hit pause, so the blow reads the moment it lands
    // (side to side on alternate frames, stronger for bigger hits, nothing once the pause ends)
    if ((f.state === 'hitstun' || f.state === 'blockstun' || f.state === 'knockdown') && f.hitstop > 0) {
      const amp = Math.min(0.07, 0.012 + f.hitstop * 0.004) * (f.state === 'blockstun' ? 0.5 : 1);
      this.root.position.x += (f.hitstop % 2 === 0 ? 1 : -1) * amp;
    }
    // turn toward the facing direction (3/4 toward the camera)
    const targetYaw = f.facing === 1 ? YAW : -YAW;
    const k = 1 - Math.exp(-dt * 22);
    this.yaw += (targetYaw - this.yaw) * k;
    this.root.rotation.set(0, this.yaw, 0);

    const a = f.animationState();
    let timing: { startup: number; active: number; recovery: number; hitFrames?: number[] } = { startup: 0, active: 0, recovery: a.length };
    if (f.state === 'attack' && f.move) {
      const d = f.move.data;
      const n = Math.max(1, d.hits ?? 1);
      const hitFrames = d.script ? d.script.hits.map((h) => h.at) : Array.from({ length: n }, (_, i) => d.startup + 1 + i * (d.hitInterval ?? 0));
      timing = { startup: d.startup, active: d.active, recovery: d.recovery, hitFrames };
    }
    const fade = f.state === 'attack' ? 2 : f.state === 'hitstun' || f.state === 'blockstun' ? 1 : 5;
    this.anim.play(a.anim, a.frame, timing, a.loop, f.facing === -1, fade);
    this.anim.update(freeze ? 0 : dt);
    if (this.lifeOn) this.life?.apply(f, other, dt, freeze);
    else this.life?.reset();

    // keep the lowest foot on the floor for grounded poses (crouches, lunges)
    let want = 0;
    if (this.anim.snap && !this.def.rigidBody && f.y <= 0.0001 && this.footL && this.footR) {
      this.model.position.y = this.snapOffset;
      this.model.updateMatrixWorld(true);
      const yl = this.footL.getWorldPosition(this.tmp).y;
      const yr = this.footR.getWorldPosition(this.tmp).y;
      const minFoot = Math.min(yl, yr) - this.root.position.y - this.snapOffset;
      want = this.rig.restAnkleY * this.scale - minFoot;
      want = Math.max(-0.6, Math.min(0.4, want));
    }
    this.snapOffset += (want - this.snapOffset) * Math.min(1, dt * 30);
    this.model.position.y = this.snapOffset;
    if (this.def.rigidBody) this.rigidMotion(f);
    this.keepAboveFloor(f, dt);

    // flashes: hit (white), super (character colour), invulnerable fades
    const hit = f.hitFlash > 0 ? f.hitFlash / 8 : 0;
    const sup = f.superFlash > 0 ? 0.6 : 0;
    for (let i = 0; i < this.materials.length; i++) {
      const m = this.materials[i];
      m.emissive.copy(this.baseEmissive[i]);
      if (sup > 0) m.emissive.lerp(this.accent, sup);
      // a short warm flash (the body stays readable: a full cream wash hides the reaction)
      // (emissive adds evenly over the whole body, so even a tenth reads as a pale wash: keep it a
      // brief glint on the first frames of the hit; the hit-pause shudder carries the reaction)
      if (hit > 0.6) m.emissive.lerp(this.flashColor, 0.035);
    }
    const alpha = f.state === 'attack' && f.move?.data.vfx === 'fade' && f.movePhase() !== 'recovery' ? 0.18 : f.state === 'attack' && f.move?.data.teleport && f.move.frame >= f.move.data.teleport.frame - 3 && f.move.frame <= f.move.data.teleport.frame + 1 ? 0 : 1;
    if (alpha !== this.opacity) {
      this.opacity = alpha;
      for (const m of this.materials) {
        m.transparent = alpha < 1;
        m.opacity = alpha;
        m.depthWrite = alpha >= 1;
        m.needsUpdate = true;
      }
      this.model.visible = alpha > 0;
    }
  }

  /**
   * Solid, unjointed characters cannot swing a limb, so the whole body shows the move: it leans and
   * lunges toward the opponent on every attack (peaking on the hit frames), hops on specials, and
   * rocks back when hit. Visual only: the simulation (hitboxes, positions) is unchanged.
   */
  private rigidMotion(f: Fighter): void {
    let lean = 0; // radians, + = toward the opponent
    let push = 0; // metres toward the opponent
    let lift = 0; // metres up
    if (f.state === 'attack' && f.move) {
      const d = f.move.data;
      const fr = f.move.frame;
      const total = d.startup + d.active + d.recovery;
      const heavy = d.category !== 'normal' || (d.tier ?? 1) >= 3;
      const amp = heavy ? 1.35 : (d.tier ?? 1) >= 2 ? 1.1 : 0.85;
      let k: number;
      if (fr <= d.startup) k = -0.35 * Math.sin((fr / Math.max(1, d.startup)) * Math.PI); // wind-up: rock back
      else if (fr <= d.startup + d.active) k = 1;
      else k = Math.max(0, 1 - (fr - d.startup - d.active) / Math.max(1, d.recovery));
      if (fr > d.startup && (d.hits ?? 1) > 1) k *= 0.75 + 0.25 * Math.abs(Math.sin(((fr - d.startup) / Math.max(1, d.hitInterval ?? 4)) * Math.PI));
      lean = 0.38 * amp * k;
      push = 0.16 * amp * Math.max(0, k);
      if (heavy && d.category !== 'normal') lift = 0.12 * Math.max(0, Math.sin((Math.min(fr, total) / total) * Math.PI));
    } else if (f.state === 'hitstun' || f.state === 'blockstun') {
      const t = Math.min(1, f.stateFrame / 4);
      const back = f.state === 'hitstun' ? 0.32 : 0.14;
      lean = -back * (f.stateFrame < 4 ? t : Math.max(0, 1 - (f.stateFrame - 4) / 14));
    }
    // the model faces +Z in its own space: tipping about X leans it forward / back
    this.model.rotation.x = lean;
    this.model.position.z = push;
    this.model.position.y += lift;
  }

  /**
   * Whole-body floor guard: whatever the pose (lying after a knockdown, a dive, an imported clip),
   * no part of the body may sink below the floor. Lifts the model by how far its lowest sampled
   * skinned vertex is under y = 0 (only on the ground; airborne fighters are left alone).
   */
  private keepAboveFloor(f: Fighter, dt: number): void {
    let need = 0;
    if (f.y <= 0.02 && this.floorSamples.length) {
      this.model.position.y += this.floorLift;
      this.model.updateMatrixWorld(true);
      let minY = Infinity;
      const v = this.tmp;
      let last: THREE.SkinnedMesh | null = null;
      for (const s of this.floorSamples) {
        if (s.mesh !== last) {
          s.mesh.skeleton.update();
          last = s.mesh;
        }
        v.fromBufferAttribute(s.mesh.geometry.attributes.position as THREE.BufferAttribute, s.index);
        s.mesh.applyBoneTransform(s.index, v);
        v.applyMatrix4(s.mesh.matrixWorld);
        if (v.y < minY) minY = v.y;
      }
      this.model.position.y -= this.floorLift;
      // lift needed on top of the current lift so the lowest point sits on the floor
      need = Math.max(0, this.floorLift - minY);
    }
    // rise immediately (never visibly sink), settle back gently
    this.floorLift = need > this.floorLift ? need : this.floorLift + (need - this.floorLift) * Math.min(1, dt * 8);
    this.model.position.y += this.floorLift;
  }

  private lookMode: FighterLook['mode'] = 'normal';
  private baseColors: THREE.Color[] | null = null;

  /**
   * A climax can restyle a fighter for a moment (applied after sync, every frame): shift the body
   * (visual only), fade it out (camouflage), turn it into a black ink silhouette, or an X-ray glow.
   */
  applyLook(look: FighterLook | null): void {
    const l = look ?? { dx: 0, dy: 0, mode: 'normal' as const, amt: 0 };
    this.root.position.x += l.dx;
    this.root.position.y += l.dy;
    if (l.rz) {
      // roll about the middle of the body, not the feet
      const h = this.def.stats.height * 0.5;
      this.root.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), l.rz));
      this.root.position.x += Math.sin(l.rz) * h;
      this.root.position.y += h - Math.cos(l.rz) * h;
    }
    if (l.mode === 'normal' && this.lookMode === 'normal') return;
    if (!this.baseColors) this.baseColors = this.materials.map((m) => m.color.clone());
    const amt = l.mode === 'normal' ? 0 : Math.max(0, Math.min(1, l.amt));
    this.lookMode = amt > 0 ? l.mode : 'normal';
    const xray = new THREE.Color('#5fd8ff');
    this.materials.forEach((m, i) => {
      m.color.copy(this.baseColors![i]);
      let op = this.opacity;
      if (l.mode === 'silhouette') {
        m.color.lerp(new THREE.Color(0, 0, 0), amt);
        m.emissive.lerp(new THREE.Color(0, 0, 0), amt);
      } else if (l.mode === 'xray') {
        m.color.lerp(new THREE.Color('#06142a'), amt);
        m.emissive.lerp(xray, amt * 0.8);
        op = Math.min(op, 1 - amt * 0.55);
      } else if (l.mode === 'hidden') {
        op = Math.min(op, 1 - amt);
      }
      const t = op < 0.999;
      if (m.transparent !== t) m.needsUpdate = true;
      m.transparent = t;
      m.opacity = op;
      m.depthWrite = !t;
    });
    this.model.visible = this.opacity > 0 && !(l.mode === 'hidden' && amt >= 0.999);
  }

  dispose(): void {
    this.anim.dispose();
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) (m.material as THREE.Material).dispose();
    });
    this.root.removeFromParent();
  }
}
