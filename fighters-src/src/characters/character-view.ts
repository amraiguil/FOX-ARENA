import * as THREE from 'three';
import type { CharacterDef } from '../combat/types';
import type { Fighter } from './fighter';
import { AnimationController, RigInfo } from './animation-controller';

const YAW = (60 * Math.PI) / 180;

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
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.transparent = false;
        this.materials.push(mat);
        this.baseEmissive.push(mat.emissive.clone());
      }
    });
  }

  /** Skeleton problems surfaced to the loading report. */
  get missingBones(): string[] {
    return this.rig.missingBones;
  }

  sync(f: Fighter, dt: number, freeze: boolean): void {
    this.root.position.set(f.x, f.y, 0);
    // turn toward the facing direction (3/4 toward the camera)
    const targetYaw = f.facing === 1 ? YAW : -YAW;
    const k = 1 - Math.exp(-dt * 22);
    this.yaw += (targetYaw - this.yaw) * k;
    this.root.rotation.y = this.yaw;

    const a = f.animationState();
    let timing: { startup: number; active: number; recovery: number; hitFrames?: number[] } = { startup: 0, active: 0, recovery: a.length };
    if (f.state === 'attack' && f.move) {
      const d = f.move.data;
      const n = Math.max(1, d.hits ?? 1);
      const hitFrames = Array.from({ length: n }, (_, i) => d.startup + 1 + i * (d.hitInterval ?? 0));
      timing = { startup: d.startup, active: d.active, recovery: d.recovery, hitFrames };
    }
    const fade = f.state === 'attack' ? 2 : f.state === 'hitstun' || f.state === 'blockstun' ? 1 : 5;
    this.anim.play(a.anim, a.frame, timing, a.loop, f.facing === -1, fade);
    this.anim.update(freeze ? 0 : dt);

    // keep the lowest foot on the floor for grounded poses (crouches, lunges)
    let want = 0;
    if (this.anim.snap && f.y <= 0.0001 && this.footL && this.footR) {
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

    // flashes: hit (white), super (character colour), invulnerable fades
    const hit = f.hitFlash > 0 ? f.hitFlash / 8 : 0;
    const sup = f.superFlash > 0 ? 0.6 : 0;
    for (let i = 0; i < this.materials.length; i++) {
      const m = this.materials[i];
      m.emissive.copy(this.baseEmissive[i]);
      if (sup > 0) m.emissive.lerp(this.accent, sup);
      if (hit > 0) m.emissive.lerp(this.flashColor, Math.min(0.32, hit * 0.4));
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

  dispose(): void {
    this.anim.dispose();
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) (m.material as THREE.Material).dispose();
    });
    this.root.removeFromParent();
  }
}
