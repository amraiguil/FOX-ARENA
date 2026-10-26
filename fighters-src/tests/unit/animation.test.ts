import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AnimationController, FALLBACKS, RigInfo, buildClip, evaluatePose } from '../../src/characters/animation-controller';
import { ANIMS, POSES, REQUIRED_ANIMS, resolvePose } from '../../src/characters/pose-library';
import { ROSTER } from '../../src/characters/character-registry';

/** Synthetic skeleton with the FOX rig bone names (no GLB needed). */
function testRig(): THREE.Object3D {
  const root = new THREE.Group();
  const mk = (name: string, parent: THREE.Object3D, x: number, y: number, z = 0) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const armature = new THREE.Group();
  root.add(armature);
  const hips = mk('Hips', armature, 0, 0.5);
  const spine = mk('Spine', hips, 0, 0.08);
  const chest = mk('Chest', spine, 0, 0.09);
  const neck = mk('Neck', chest, 0, 0.11);
  mk('Head', neck, 0, 0.04);
  for (const s of ['L', 'R'] as const) {
    const sx = s === 'L' ? 1 : -1;
    const sh = mk(`Shoulder_${s}`, chest, 0.03 * sx, 0.08);
    const ua = mk(`UpperArm_${s}`, sh, 0.09 * sx, 0);
    const la = mk(`LowerArm_${s}`, ua, 0.06 * sx, -0.16);
    mk(`Hand_${s}`, la, 0.03 * sx, -0.13);
    const ul = mk(`UpperLeg_${s}`, hips, 0.06 * sx, -0.02);
    const ll = mk(`LowerLeg_${s}`, ul, 0.02 * sx, -0.19);
    mk(`Foot_${s}`, ll, 0.03 * sx, -0.22);
  }
  mk('Tail1', hips, 0, -0.04, -0.05);
  // a mesh so the rig has a height
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1, 0.3));
  m.position.y = 0.5;
  root.add(m);
  return root;
}

describe('animation system', () => {
  it('every library animation references existing poses', () => {
    for (const [name, def] of Object.entries(ANIMS)) {
      expect(def.keys.length, name).toBeGreaterThanOrEqual(2);
      for (const k of def.keys) expect(() => resolvePose(k.pose)).not.toThrow();
    }
    expect(Object.keys(POSES).length).toBeGreaterThan(10);
  });

  it('every required and every move animation resolves for every character', () => {
    for (const c of ROSTER) {
      const names = new Set<string>(REQUIRED_ANIMS);
      for (const m of [...c.normals, ...c.specials, ...c.supers, c.throwMove]) names.add(m.anim);
      for (const n of names) {
        const mapped = c.animations[n] ?? n;
        expect(!!ANIMS[mapped] || !!ANIMS[FALLBACKS[mapped] ?? ''], `${c.id}:${n}`).toBe(true);
      }
    }
  });

  it('builds clips whose keys line up with move frame data', () => {
    const rig = new RigInfo(testRig());
    expect(rig.missingBones).toEqual([]);
    const clip = buildClip(rig, 'hp', ANIMS.hp, { startup: 10, active: 4, recovery: 19 }, false);
    expect(clip.duration).toBeCloseTo(33 / 60);
    const track = clip.tracks.find((t) => t.name === 'UpperArm_R.quaternion')!;
    // key at the first active frame (startup + 1)
    expect(Array.from(track.times).some((t) => Math.abs(t - 11 / 60) < 1e-6)).toBe(true);
    for (const t of clip.tracks) for (const v of t.values) expect(Number.isFinite(v)).toBe(true);
  });

  it('pose evaluation aims limbs where the pose says (absolute directions)', () => {
    const root = testRig();
    const rig = new RigInfo(root);
    const { quats } = evaluatePose(rig, { armR: { upper: [0, 0, 1], lower: [0, 0, 1] } }, false);
    for (const [name, q] of quats) rig.bones.get(name)!.quaternion.copy(q);
    root.updateMatrixWorld(true);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    rig.bones.get('UpperArm_R')!.getWorldPosition(a);
    rig.bones.get('LowerArm_R')!.getWorldPosition(b);
    const d = b.sub(a).normalize();
    expect(d.z).toBeGreaterThan(0.99);
  });

  it('mirroring swaps sides', () => {
    const root = testRig();
    const rig = new RigInfo(root);
    const { quats } = evaluatePose(rig, { armR: { upper: [-1, 0, 0], lower: [-1, 0, 0] } }, true);
    for (const [name, q] of quats) rig.bones.get(name)!.quaternion.copy(q);
    root.updateMatrixWorld(true);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    rig.bones.get('UpperArm_L')!.getWorldPosition(a);
    rig.bones.get('LowerArm_L')!.getWorldPosition(b);
    expect(b.sub(a).normalize().x).toBeGreaterThan(0.99);
  });

  it('falls back to a documented animation when one is missing, and reports it', () => {
    const root = testRig();
    const ctl = new AnimationController(root, new RigInfo(root), { block_air: 'nonexistent_clip' });
    expect(ctl.resolve('block_air')).toBe('block');
    expect(ctl.resolve('totally_unknown')).toBe('idle');
    expect([...ctl.fallbacksUsed]).toContain('totally_unknown->idle');
  });

  it('drives the AnimationMixer at the exact simulation frame', () => {
    const root = testRig();
    const rig = new RigInfo(root);
    const ctl = new AnimationController(root, rig);
    ctl.play('lp', 5, { startup: 4, active: 2, recovery: 7 }, false, false, 0);
    ctl.update(1 / 60);
    const q1 = rig.bones.get('UpperArm_L')!.quaternion.clone();
    ctl.play('lp', 5, { startup: 4, active: 2, recovery: 7 }, false, false, 0);
    ctl.update(0.5); // render time passing must not advance a sim-driven clip
    expect(rig.bones.get('UpperArm_L')!.quaternion.angleTo(q1)).toBeLessThan(1e-3);
  });
});
