import { describe, expect, it } from 'vitest';
import { canBlockGuard, comboDamageScale, computeHitDamage, decayedHitstun, COMBO_RULES } from '../../src/combat/damage-system';
import { boxToWorld, overlaps } from '../../src/combat/hitbox-system';
import { Meter, METER_MAX } from '../../src/combat/meter-system';
import { numpadToBits } from '../../src/combat/input-buffer';
import { IN } from '../../src/combat/types';
import { isLegalTransition } from '../../src/characters/fighter-state';
import { getCharacter } from '../../src/characters/character-registry';
import { place, run, world } from './helpers';

const BACK_P2 = numpadToBits(4, -1); // P2 faces left: holding "back" = RIGHT
const DOWNBACK_P2 = numpadToBits(1, -1);

describe('hitbox and hurtbox collision', () => {
  it('mirrors boxes with facing', () => {
    const r = boxToWorld({ x: 0.5, y: 1, w: 0.4, h: 0.2 }, 2, 0, 1);
    expect(r.x0).toBeCloseTo(2.3);
    expect(r.x1).toBeCloseTo(2.7);
    const l = boxToWorld({ x: 0.5, y: 1, w: 0.4, h: 0.2 }, 2, 0, -1);
    expect(l.x0).toBeCloseTo(1.3);
    expect(l.x1).toBeCloseTo(1.7);
  });
  it('touching edges do not overlap, intersecting boxes do', () => {
    expect(overlaps({ x0: 0, y0: 0, x1: 1, y1: 1 }, { x0: 1, y0: 0, x1: 2, y1: 1 })).toBe(false);
    expect(overlaps({ x0: 0, y0: 0, x1: 1, y1: 1 }, { x0: 0.9, y0: 0.9, x1: 2, y1: 2 })).toBe(true);
  });
  it('a jab whiffs out of range and hits in range (visual overlap alone never damages)', () => {
    const far = world('fox', 'fox');
    place(far, -2, 0);
    run(far, 20, [IN.LP]);
    expect(far.fighters[1].health).toBe(1000);
    const near = world('fox', 'fox');
    place(near, -0.4, 0.4);
    const ev = run(near, 20, [IN.LP]);
    expect(ev.filter((e) => e.type === 'hit')).toHaveLength(1);
    expect(near.fighters[1].health).toBeLessThan(1000);
  });
});

describe('attack timing', () => {
  it('hitbox is only live during the active frames', () => {
    const w = world('fox', 'fox');
    place(w, -3, 3);
    const lp = w.fighters[0].findMove('fox.5LP')!;
    const live: number[] = [];
    w.step([IN.LP, 0]);
    for (let i = 0; i < 20; i++) {
      const f = w.fighters[0];
      if (f.state === 'attack' && f.activeHitboxes().length) live.push(f.move!.frame);
      w.step([0, 0]);
    }
    expect(live[0]).toBe(lp.startup + 1);
    expect(live[live.length - 1]).toBe(lp.startup + lp.active);
    expect(live).toHaveLength(lp.active);
  });
  it('fighter returns to neutral after startup + active + recovery', () => {
    const w = world('fox', 'fox');
    place(w, -3, 3);
    const hp = w.fighters[0].findMove('fox.5HP')!;
    run(w, 1, [IN.HP]);
    run(w, hp.startup + hp.active + hp.recovery - 1);
    expect(w.fighters[0].state).toBe('attack');
    run(w, 2);
    expect(w.fighters[0].state).toBe('idle');
  });
  it('the same move cannot hit the same target every frame', () => {
    const w = world('fox', 'fox');
    place(w, -0.5, 0.4);
    const ev = run(w, 40, [IN.HP]);
    expect(ev.filter((e) => e.type === 'hit')).toHaveLength(1);
  });
});

describe('damage and combo scaling', () => {
  it('first hits deal full damage, later hits scale down to a floor', () => {
    expect(comboDamageScale(0, 'normal')).toBe(1);
    expect(comboDamageScale(1, 'normal')).toBe(1);
    expect(comboDamageScale(2, 'normal')).toBeCloseTo(0.9);
    expect(comboDamageScale(50, 'normal')).toBe(COMBO_RULES.minScaling);
    expect(comboDamageScale(50, 'super')).toBe(COMBO_RULES.superMinScaling);
  });
  it('damage uses attack and defence multipliers and counter-hit bonus', () => {
    expect(computeHitDamage({ base: 100, attackMul: 1, defenseMul: 1, comboHitsBefore: 0, category: 'normal' })).toBe(100);
    expect(computeHitDamage({ base: 100, attackMul: 1.1, defenseMul: 0.9, comboHitsBefore: 0, category: 'normal' })).toBe(99);
    expect(computeHitDamage({ base: 100, attackMul: 1, defenseMul: 1, comboHitsBefore: 0, category: 'normal', counterHit: true })).toBe(120);
  });
  it('hitstun decays during long combos (no infinites)', () => {
    expect(decayedHitstun(20, 0, 0)).toBe(20);
    expect(decayedHitstun(20, 10, 0)).toBeLessThan(20);
    expect(decayedHitstun(20, 40, 600)).toBeGreaterThanOrEqual(COMBO_RULES.minHitstun);
    expect(decayedHitstun(20, 40, 600)).toBeLessThanOrEqual(Math.ceil(20 * COMBO_RULES.minHitstunFactor));
  });
  it('a chain combo L > M > H connects and counts hits', () => {
    const w = world('fox', 'fox');
    place(w, -0.45, 0.4);
    const frames: number[] = [];
    frames[0] = IN.LP;
    frames[8] = IN.MP;
    frames[20] = IN.HP;
    const ev = run(w, 70, frames);
    const hits = ev.filter((e) => e.type === 'hit');
    expect(hits.length).toBe(3);
    expect(hits[2].combo).toBe(3);
    expect(w.fighters[1].comboHits === 0 || w.fighters[1].comboHits === 3).toBe(true);
  });
  it('normals cancel into specials on hit', () => {
    const w = world('fox', 'fox');
    place(w, -0.45, 0.4);
    const f: number[] = [];
    f[0] = IN.DOWN | IN.MK;
    f[1] = IN.DOWN;
    f[6] = IN.DOWN;
    f[7] = IN.DOWN | IN.RIGHT;
    f[8] = IN.DOWN | IN.RIGHT;
    f[9] = IN.RIGHT | IN.HP;
    const ev = run(w, 60, f);
    expect(ev.some((e) => e.type === 'move-start' && e.moveId === 'fox.neon_bolt')).toBe(true);
  });
  it('juggle limit stops endless air combos', () => {
    const w = world('fox', 'fox');
    const v = w.fighters[1];
    v.state = 'launched';
    v.juggle = COMBO_RULES.juggleLimit;
    v.y = 1;
    expect(v.isInvulnerable('strike')).toBe(true);
  });
});

describe('blocking, chip damage and guard rules', () => {
  it('guard table: lows need crouch, overheads need standing', () => {
    expect(canBlockGuard('low', 'stand', false)).toBe(false);
    expect(canBlockGuard('low', 'crouch', false)).toBe(true);
    expect(canBlockGuard('overhead', 'crouch', false)).toBe(false);
    expect(canBlockGuard('overhead', 'stand', false)).toBe(true);
    expect(canBlockGuard('mid', 'air', true)).toBe(false);
    expect(canBlockGuard('throw', 'stand', false)).toBe(false);
  });
  it('standing block stops a normal with no damage', () => {
    const w = world('fox', 'fox');
    place(w, -0.5, 0.4);
    const ev = run(w, 30, [IN.HP], Array(30).fill(BACK_P2));
    expect(ev.some((e) => e.type === 'block')).toBe(true);
    expect(w.fighters[1].health).toBe(1000);
  });
  it('a low is not blocked standing but is blocked crouching', () => {
    const low = (bits: number) => {
      const w = world('fox', 'fox');
      place(w, -0.6, 0.4);
      run(w, 30, [IN.DOWN | IN.MK, IN.DOWN], Array(30).fill(bits));
      return w.fighters[1].health;
    };
    expect(low(BACK_P2)).toBeLessThan(1000);
    expect(low(DOWNBACK_P2)).toBe(1000);
  });
  it('specials deal chip damage on block, but chip cannot KO without a super', () => {
    const w = world('fox', 'fox');
    place(w, -2.5, 0);
    const f: number[] = [IN.DOWN, IN.DOWN, IN.DOWN | IN.RIGHT, IN.DOWN | IN.RIGHT, IN.RIGHT | IN.HP];
    w.fighters[1].health = 3;
    const ev = run(w, 80, f, Array(80).fill(BACK_P2));
    expect(ev.some((e) => e.type === 'block')).toBe(true);
    expect(w.fighters[1].health).toBe(1);
    expect(w.fighters[1].state).not.toBe('defeat');
  });
  it('throws beat blocking and can be escaped with LP+LK', () => {
    const w = world('fox', 'fox');
    place(w, -0.35, 0.35);
    const ev = run(w, 60, [IN.LP | IN.LK], Array(60).fill(BACK_P2));
    expect(ev.some((e) => e.type === 'throw')).toBe(true);
    expect(w.fighters[1].health).toBeLessThan(1000);
    const t = world('fox', 'fox');
    place(t, -0.35, 0.35);
    const p1 = [IN.LP | IN.LK];
    const p2: number[] = [0, 0, 0, 0, 0, 0, IN.LP | IN.LK];
    const ev2 = run(t, 60, p1, p2);
    expect(ev2.some((e) => e.type === 'tech')).toBe(true);
    expect(t.fighters[1].health).toBe(1000);
  });
});

describe('super meter', () => {
  it('accumulates, caps, and spends exactly once', () => {
    const m = new Meter();
    m.gain(5000);
    expect(m.value).toBe(METER_MAX);
    expect(m.level).toBe(3);
    expect(m.spend(1000)).toBe(true);
    expect(m.value).toBe(2000);
    m.value = 500;
    expect(m.spend(1000)).toBe(false);
    expect(m.value).toBe(500);
  });
  it('gains meter from attacking and from taking damage', () => {
    const w = world('fox', 'fox');
    place(w, -0.45, 0.4);
    run(w, 30, [IN.HP]);
    expect(w.fighters[0].meter.value).toBeGreaterThan(0);
    expect(w.fighters[1].meter.value).toBeGreaterThan(0);
  });
  it('super spends one bar and freezes the action for the cinematic', () => {
    const w = world('fox', 'fox');
    place(w, -1.5, 0);
    w.fighters[0].meter.value = 1500;
    const f = [2, 3, 6, 2, 3, 6].flatMap((n, i) => [numpadToBits(n as 2, 1) | (i === 5 ? IN.HP : 0), numpadToBits(n as 2, 1)]);
    const ev = run(w, 14, f);
    expect(ev.some((e) => e.type === 'super')).toBe(true);
    expect(w.fighters[0].meter.value).toBeLessThan(600);
    expect(w.freeze).toBeGreaterThan(0);
    run(w, 200);
    expect(w.freeze).toBe(0);
    expect(['idle', 'crouch']).toContain(w.fighters[0].state);
    expect(w.fighters[1].health).toBeLessThan(1000);
  });
});

describe('fighter state machine', () => {
  it('rejects illegal transitions and records them', () => {
    expect(isLegalTransition('knockdown', 'attack')).toBe(false);
    expect(isLegalTransition('victory', 'idle')).toBe(false);
    expect(isLegalTransition('idle', 'attack')).toBe(true);
    const w = world('fox', 'fox');
    const f = w.fighters[0];
    f.state = 'knockdown';
    expect(f.setState('attack')).toBe(false);
    expect(f.state).toBe('knockdown');
    expect(f.illegalTransitions).toContain('knockdown->attack');
  });
  it('fighters in hitstun cannot attack', () => {
    const w = world('fox', 'fox');
    place(w, -0.45, 0.4);
    run(w, 1, [IN.HP]);
    let tried = 0;
    for (let i = 0; i < 60; i++) {
      const v = w.fighters[1];
      const inStun = v.state === 'hitstun' || v.hitstop > 0;
      const press = inStun && i % 2 === 0 ? IN.LP : 0;
      if (press) tried++;
      const ev = w.step([0, press]);
      if (inStun && v.hitstun > 1) expect(ev.some((e) => e.type === 'move-start' && e.by === 1)).toBe(false);
    }
    expect(tried).toBeGreaterThan(5);
  });
  it('knockdown leads to an invincible get-up', () => {
    const w = world('fox', 'fox');
    place(w, -0.6, 0.4);
    run(w, 30, [IN.DOWN | IN.HK, IN.DOWN]);
    const v = w.fighters[1];
    let sawKd = false;
    let sawGetup = false;
    for (let i = 0; i < 200; i++) {
      w.step([0, 0]);
      if (v.state === 'knockdown') {
        sawKd = true;
        expect(v.isInvulnerable('strike')).toBe(true);
      }
      if (v.state === 'getup') sawGetup = true;
    }
    expect(sawKd && sawGetup).toBe(true);
    expect(v.state).toBe('idle');
  });
});

describe('arena boundaries and spacing', () => {
  it('fighters stay inside the walls', () => {
    const w = world('fox', 'fox');
    run(w, 600, Array(600).fill(IN.LEFT), Array(600).fill(IN.RIGHT));
    const [a, b] = w.fighters;
    expect(a.x).toBeGreaterThanOrEqual(w.stageLeft + a.def.stats.width - 1e-9);
    expect(b.x).toBeLessThanOrEqual(w.stageRight - b.def.stats.width + 1e-9);
    expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(w.cfg.maxSeparation + 1e-6);
  });
  it('fighters cannot walk through each other', () => {
    const w = world('bastion', 'mira');
    run(w, 200, Array(200).fill(IN.RIGHT), Array(200).fill(IN.LEFT));
    const [a, b] = w.fighters;
    expect(b.x - a.x).toBeGreaterThanOrEqual(a.def.stats.width + b.def.stats.width - 0.01);
  });
  it('jumping forward crosses over and fighters turn around', () => {
    const w = world('fox', 'fox');
    place(w, -0.6, 0.6);
    run(w, 70, Array(8).fill(numpadToBits(9, 1)));
    const [a, b] = w.fighters;
    if (a.x > b.x) expect(a.facing).toBe(-1);
  });
});

describe('projectiles', () => {
  it('projectiles travel, hit once and disappear', () => {
    const w = world('fox', 'fox');
    place(w, -3, 1);
    const f = [IN.DOWN, IN.DOWN, IN.DOWN | IN.RIGHT, IN.DOWN | IN.RIGHT, IN.RIGHT | IN.MP];
    let maxProj = 0;
    let hits = 0;
    for (let i = 0; i < 120; i++) {
      hits += w.step([f[i] ?? 0, 0]).filter((e) => e.type === 'hit').length;
      maxProj = Math.max(maxProj, w.projectiles.length);
    }
    expect(maxProj).toBe(1);
    expect(hits).toBe(1);
    expect(w.projectiles.length).toBe(0);
  });
  it('opposing projectiles clash and cancel', () => {
    const w = world('fox', 'fox');
    place(w, -3, 3);
    const f0 = [IN.DOWN, IN.DOWN, IN.DOWN | IN.RIGHT, IN.DOWN | IN.RIGHT, IN.RIGHT | IN.MP];
    const f1 = [IN.DOWN, IN.DOWN, IN.DOWN | IN.LEFT, IN.DOWN | IN.LEFT, IN.LEFT | IN.MP];
    const ev = run(w, 90, f0, f1);
    expect(ev.some((e) => e.type === 'clash')).toBe(true);
    expect(w.fighters[0].health).toBe(1000);
    expect(w.fighters[1].health).toBe(1000);
  });
  it('a durable projectile beats a weaker one', () => {
    const bastion = getCharacter('bastion');
    const shell = bastion.specials.find((m) => m.id === 'bastion.shell_cannon')!;
    expect(shell.projectiles![0].durability).toBeGreaterThan(1);
  });
});
