import { describe, expect, it } from 'vitest';
import { CpuController, DIFFICULTY, DummyController } from '../../src/ai/cpu-controller';
import { IN } from '../../src/combat/types';
import { numpadToBits } from '../../src/combat/input-buffer';
import { place, world } from './helpers';

describe('CPU decision making', () => {
  it('only produces pad inputs (no direct state manipulation)', () => {
    const w = world('fox', 'nyx');
    const cpu = new CpuController(w, 1, 'hard', 3);
    for (let i = 0; i < 600; i++) {
      const bits = cpu.next();
      expect(Number.isInteger(bits)).toBe(true);
      expect(bits & ~0x3ff).toBe(0);
      w.step([0, bits]);
    }
  });

  it('difficulty changes reaction time and decision quality, not damage', () => {
    expect(DIFFICULTY.easy.reaction).toBeGreaterThan(DIFFICULTY.normal.reaction);
    expect(DIFFICULTY.normal.reaction).toBeGreaterThan(DIFFICULTY.hard.reaction);
    expect(DIFFICULTY.hard.blockChance).toBeGreaterThan(DIFFICULTY.easy.blockChance);
    for (const d of Object.values(DIFFICULTY)) expect(Object.keys(d)).not.toContain('damage');
  });

  it('anti-airs a jumping opponent on hard', () => {
    let antiAirs = 0;
    for (let seed = 0; seed < 10; seed++) {
      const w = world('fox', 'fox');
      place(w, -2.4, 0);
      const cpu = new CpuController(w, 1, 'hard', seed);
      const jump = numpadToBits(9, 1);
      for (let i = 0; i < 70; i++) {
        const ev = w.step([i < 3 ? jump : 0, cpu.next()]);
        if (ev.some((e) => e.type === 'move-start' && e.by === 1 && (e.moveId === 'fox.rising_tail' || e.moveId === 'fox.2HP'))) {
          antiAirs++;
          break;
        }
      }
    }
    expect(antiAirs).toBeGreaterThanOrEqual(5);
  });

  it('defends against reactable threats more often on hard than on easy', () => {
    // P1 throws fireballs from range; count how often the CPU takes the hit
    const hitsTaken = (diff: 'easy' | 'hard') => {
      let n = 0;
      for (let seed = 0; seed < 6; seed++) {
        const w = world('fox', 'fox');
        place(w, -4, 0);
        const cpu = new CpuController(w, 1, diff, seed);
        const fb = [IN.DOWN, IN.DOWN, IN.DOWN | IN.RIGHT, IN.DOWN | IN.RIGHT, IN.RIGHT | IN.LP];
        for (let i = 0; i < 900; i++) {
          const k = i % 90;
          const p0 = k < fb.length ? (w.fighters[0].x < w.fighters[1].x ? fb[k] : 0) : 0;
          n += w.step([p0, cpu.next()]).filter((e) => e.type === 'hit' && e.by === 0 && e.moveId === 'fox.neon_bolt').length;
        }
      }
      return n;
    };
    expect(hitsTaken('hard')).toBeLessThan(hitsTaken('easy'));
  });

  it('training dummy modes behave as configured', () => {
    const w = world('fox', 'fox');
    const d = new DummyController(w, 1);
    d.setMode('crouch');
    expect(d.next() & IN.DOWN).toBeTruthy();
    d.setMode('block');
    expect(w.fighters[1].autoBlock).toBe('all');
    place(w, -0.5, 0.4);
    let blocked = false;
    for (let i = 0; i < 30; i++) blocked ||= w.step([i === 0 ? IN.HP : 0, d.next()]).some((e) => e.type === 'block');
    expect(blocked).toBe(true);
    d.setMode('stand');
    expect(w.fighters[1].autoBlock).toBe('none');
  });
});
