import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FOX } from '../../src/data/characters/fox';
import { NULL_CHAR as NULL } from '../../src/data/characters/null';
import { Fighter3D, NO_INTENT, type Intent, type WorldShape } from '../../src/arena3d/fighter3d';
import { Combat3D } from '../../src/arena3d/combat3d';
import { ArenaAI } from '../../src/arena3d/ai3d';
import { ROSTER } from '../../src/characters/character-registry';
import { buildMoveSet } from '../../src/arena3d/moves3d';

const world = (): WorldShape => ({ boundaryR: 13.5, floorY: 0.065, obstacles: [] });
function pair() {
  const w = world();
  const p = new Fighter3D(FOX, 0);
  const c = new Fighter3D(NULL, 1);
  p.reset(new THREE.Vector3(0, w.floorY, 4), Math.PI);
  c.reset(new THREE.Vector3(0, w.floorY, 0), 0);
  p.setState('idle');
  c.setState('idle');
  return { w, p, c };
}
const I = (o: Partial<Intent>): Intent => ({ ...NO_INTENT, ...o });
function run(f: Fighter3D, other: Fighter3D, w: WorldShape, int: Intent, n: number, combat?: Combat3D) {
  for (let i = 0; i < n; i++) {
    f.step(int, w, [other]);
    other.step(NO_INTENT, w, [f]);
    Fighter3D.separate(f, other);
    combat?.step([f, other], w);
  }
}

describe('arena 3D fighter controller', () => {
  it('every roster character gets a full arena move set', () => {
    for (const def of ROSTER) {
      const m = buildMoveSet(def);
      expect(m.light).toHaveLength(3);
      expect(m.ultimate.ultCost).toBe(100);
    }
  });

  it('accelerates smoothly instead of teleporting, and diagonal input is not faster', () => {
    const { w, p, c } = pair();
    c.pos.set(0, w.floorY, -12);
    p.step(I({ mx: 0, mz: -1 }), w, [c]);
    expect(p.speed).toBeLessThan(1);
    run(p, c, w, I({ mx: 0, mz: -1 }), 40);
    const straight = p.speed;
    const { w: w2, p: p2, c: c2 } = pair();
    c2.pos.set(0, w2.floorY, -12);
    run(p2, c2, w2, I({ mx: -Math.SQRT1_2, mz: -Math.SQRT1_2 }), 40);
    expect(Math.abs(p2.speed - straight)).toBeLessThan(0.05);
  });

  it('dodges with invincibility frames', () => {
    const { w, p, c } = pair();
    c.pos.set(0, w.floorY, -6);
    run(p, c, w, NO_INTENT, 3);
    p.step(I({ mx: 1, mz: 0, dodge: true }), w, [c]);
    expect(p.state).toBe('dodge');
    run(p, c, w, I({ mx: 1 }), 5);
    expect(p.invulnerable).toBe(true);
    run(p, c, w, NO_INTENT, 30);
    expect(p.state).toBe('idle');
  });

  it('jumps, lands and can double jump', () => {
    const { w, p, c } = pair();
    p.step(I({ jump: true }), w, [c]);
    expect(p.state).toBe('air');
    let landed = false;
    let maxY = 0;
    for (let i = 0; i < 120; i++) {
      p.step(NO_INTENT, w, [c]);
      maxY = Math.max(maxY, p.pos.y);
      if (p.events.some((e) => e.type === 'land')) landed = true;
      p.events.length = 0;
    }
    expect(maxY).toBeGreaterThan(1);
    expect(landed).toBe(true);
    expect(p.grounded).toBe(true);
  });

  it('circles the lock target, keeping the distance', () => {
    const { w, p, c } = pair();
    p.lockTarget = c;
    const d0 = p.pos.distanceTo(c.pos);
    let swept = 0;
    let last = Math.atan2(p.pos.z, p.pos.x);
    let maxDev = 0;
    for (let i = 0; i < 600; i++) {
      // the player holds "left" relative to a camera behind them: left of the facing direction
      const f = p.forward;
      p.step(I({ mx: f.z, mz: -f.x }), w, [c]);
      const a = Math.atan2(p.pos.z, p.pos.x);
      swept += Math.atan2(Math.sin(a - last), Math.cos(a - last));
      last = a;
      maxDev = Math.max(maxDev, Math.abs(p.pos.distanceTo(c.pos) - d0));
    }
    expect(Math.abs(swept)).toBeGreaterThan(Math.PI * 2);
    expect(maxDev).toBeLessThan(0.3);
  });

  it('stays inside the round boundary', () => {
    const { w, p, c } = pair();
    run(p, c, w, I({ mz: 1, sprint: true }), 400);
    expect(Math.hypot(p.pos.x, p.pos.z)).toBeLessThanOrEqual(w.boundaryR + 1e-6);
  });

  it('light string connects as a combo; guard blocks the front but not the back', () => {
    const { w, p, c } = pair();
    p.pos.set(0, w.floorY, 1.3);
    const combat = new Combat3D();
    for (let k = 0; k < 3; k++) {
      p.step(I({ light: true }), w, [c]);
      c.step(NO_INTENT, w, [p]);
      combat.step([p, c], w);
      run(p, c, w, NO_INTENT, 9, combat);
    }
    run(p, c, w, NO_INTENT, 30, combat);
    expect(combat.maxCombo[0]).toBeGreaterThanOrEqual(3);
    // guarding stops a hit from the front but not one from behind
    const h0 = c.health;
    run(p, c, w, NO_INTENT, 60, combat);
    p.pos.set(0, w.floorY, 1.3);
    c.pos.set(0, w.floorY, 0);
    c.yaw = 0;
    c.setState('guard');
    c.guardHeld = 30;
    p.step(I({ light: true }), w, [c]);
    for (let i = 0; i < 20; i++) {
      p.step(NO_INTENT, w, [c]);
      c.step(I({ guard: true }), w, [p]);
      combat.step([p, c], w);
    }
    expect(c.health).toBe(h0);
    run(p, c, w, NO_INTENT, 30, combat);
    p.pos.set(0, w.floorY, 1.3);
    c.pos.set(0, w.floorY, 0);
    c.yaw = Math.PI; // now facing away from FOX
    c.setState('guard');
    p.step(I({ light: true }), w, [c]);
    for (let i = 0; i < 20; i++) {
      p.step(NO_INTENT, w, [c]);
      c.step(I({ guard: true }), w, [p]);
      combat.step([p, c], w);
    }
    expect(c.health).toBeLessThan(h0);
  });

  it('the CPU drives the same controller and attacks', () => {
    const { w, p, c } = pair();
    c.pos.set(0, w.floorY, -6);
    const ai = new ArenaAI(c, p, 'hard', 3);
    const combat = new Combat3D();
    let attacked = false;
    let maxStep = 0;
    for (let i = 0; i < 900; i++) {
      const before = c.pos.clone();
      p.step(NO_INTENT, w, [c]);
      c.step(ai.think(w), w, [p]);
      Fighter3D.separate(p, c);
      combat.step([p, c], w);
      if (c.state === 'attack') attacked = true;
      maxStep = Math.max(maxStep, before.distanceTo(c.pos));
      if (!p.alive) break;
    }
    expect(attacked).toBe(true);
    expect(maxStep).toBeLessThan(0.5); // < 30 m/s: moved, never teleported
  });
});
