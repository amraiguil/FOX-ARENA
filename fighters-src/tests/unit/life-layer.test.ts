import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RigInfo } from '../../src/characters/animation-controller';
import { LifeLayer } from '../../src/characters/life-layer';
import type { Fighter } from '../../src/characters/fighter';

/** A small humanoid chain: Hips > Spine > Spine1 > Chest > Neck > Head, with shoulders. */
function makeRig() {
  const root = new THREE.Group();
  const names: Array<[string, string | null, number]> = [
    ['Hips', null, 1],
    ['Spine', 'Hips', 0.12],
    ['Spine1', 'Spine', 0.12],
    ['Chest', 'Spine1', 0.12],
    ['Neck', 'Chest', 0.15],
    ['Head', 'Neck', 0.1],
    ['Shoulder_L', 'Chest', 0.1],
    ['Shoulder_R', 'Chest', 0.1],
  ];
  const bones = new Map<string, THREE.Bone>();
  for (const [n, parent, y] of names) {
    const b = new THREE.Bone();
    b.name = n;
    b.position.y = y;
    if (n === 'Shoulder_L') b.position.x = 0.1;
    if (n === 'Shoulder_R') b.position.x = -0.1;
    (parent ? bones.get(parent)! : root).add(b);
    bones.set(n, b);
  }
  root.updateMatrixWorld(true);
  return { root, bones, rig: new RigInfo(root) };
}

function fighter(over: Partial<Fighter> = {}): Fighter {
  return { x: 0, y: 0, facing: 1, state: 'idle', hitFlash: 0, movePhase: () => 'none', ...over } as unknown as Fighter;
}

const deg = (q: THREE.Quaternion) => (2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180) / Math.PI;

/** Run the layer for `seconds` at 60 fps; the "animation" resets every bone to `pose` first, like the mixer does; `each` sees the result. */
function run(t: ReturnType<typeof makeRig>, life: LifeLayer, f: Fighter, seconds: number, pose: Map<string, THREE.Quaternion> = new Map(), each?: (i: number) => void) {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) {
    for (const [name, b] of t.bones) b.quaternion.copy(pose.get(name) ?? new THREE.Quaternion());
    life.apply(f, undefined, 1 / 60, false);
    each?.(i);
  }
}

describe('LifeLayer', () => {
  it('breathes: the chest moves a little and never drifts', () => {
    const t = makeRig();
    const life = new LifeLayer(t.rig, t.root);
    let maxDev = 0;
    let minDev = 99;
    run(t, life, fighter(), 12, new Map(), (i) => {
      if (i > 60) {
        const d = deg(t.bones.get('Chest')!.quaternion);
        maxDev = Math.max(maxDev, d);
        minDev = Math.min(minDev, d);
      }
    });
    expect(maxDev).toBeGreaterThan(0.5); // visible
    expect(maxDev).toBeLessThan(5); // subtle
    expect(minDev).toBeLessThan(1); // comes back: no build-up
  });

  it('eases a sudden pose change instead of snapping', () => {
    const t = makeRig();
    const life = new LifeLayer(t.rig, t.root);
    run(t, life, fighter(), 0.5);
    const bent = new Map([['Spine', new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 3)]]);
    run(t, life, fighter(), 1 / 60, bent);
    const afterOne = deg(t.bones.get('Spine')!.quaternion);
    expect(afterOne).toBeLessThan(25); // not the full 60 degrees in one frame
    run(t, life, fighter(), 0.6, bent);
    expect(Math.abs(deg(t.bones.get('Spine')!.quaternion) - 60)).toBeLessThan(4); // arrived
  });

  it('keeps attacks crisp: the strike pose is reached almost at once', () => {
    const t = makeRig();
    const life = new LifeLayer(t.rig, t.root);
    run(t, life, fighter(), 0.5);
    const strike = new Map([['Spine', new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 3)]]);
    run(t, life, fighter({ state: 'attack', movePhase: () => 'active' }), 2 / 60, strike);
    expect(deg(t.bones.get('Spine')!.quaternion)).toBeGreaterThan(55);
  });

  it('dips on landing and settles back', () => {
    const t = makeRig();
    const life = new LifeLayer(t.rig, t.root);
    const f = fighter({ y: 1, state: 'air' });
    run(t, life, f, 0.3);
    // fall the last metre at about 6 m/s
    run(t, life, f, 0.16, new Map(), () => (f.y = Math.max(0.03, f.y - 0.1)));
    f.y = 0;
    (f as { state: string }).state = 'land';
    let peak = 0;
    run(t, life, f, 0.25, new Map(), () => (peak = Math.max(peak, deg(t.bones.get('Spine')!.quaternion))));
    expect(peak).toBeGreaterThan(3); // a visible fold forward
    expect(peak).toBeLessThan(14);
    (f as { state: string }).state = 'idle';
    run(t, life, f, 2);
    expect(deg(t.bones.get('Spine')!.quaternion)).toBeLessThan(2);
  });

  it('holds still during hit-stop (frozen)', () => {
    const t = makeRig();
    const life = new LifeLayer(t.rig, t.root);
    run(t, life, fighter(), 1);
    const before = t.bones.get('Head')!.quaternion.clone();
    for (let i = 0; i < 10; i++) {
      for (const b of t.bones.values()) b.quaternion.identity();
      life.apply(fighter(), undefined, 1 / 60, true);
    }
    expect(t.bones.get('Head')!.quaternion.angleTo(before)).toBeLessThan(0.02);
  });
});
