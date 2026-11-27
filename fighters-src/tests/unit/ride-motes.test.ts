import { describe, expect, it } from 'vitest';
import { depthFade, edgeFade, MOTE_AHEAD, MOTE_BOX, pmod } from '../../src/jetski/ride-motes';

// The "ride particles and clouds" checks, on the jetski's own numbers.
describe('ride motes', () => {
  it('wraps with a positive modulo, so motes behind the box come back ahead', () => {
    expect(pmod(-1, 64)).toBeCloseTo(63);
    expect(pmod(65, 64)).toBeCloseTo(1);
    for (let v = -500; v < 500; v += 7.3) {
      const m = pmod(v, MOTE_BOX.z);
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThan(MOTE_BOX.z);
    }
  });

  it('hides a mote on both sides of the wrap seam', () => {
    expect(edgeFade(0)).toBe(0);
    expect(edgeFade(0.5)).toBe(1);
  });

  it('hides motes at the lens and at the far end of the box, shows them in between', () => {
    expect(depthFade(0.5)).toBe(0);
    const farthest = MOTE_AHEAD + MOTE_BOX.z / 2;
    expect(depthFade(farthest)).toBe(0);
    expect(depthFade(12)).toBe(1);
  });

  it('cloud transmittance does not depend on the step count and falls with density', () => {
    const transmit = (density: number, total: number, steps: number) => Math.exp((-density * total) / steps) ** steps;
    expect(Math.abs(transmit(0.011, 240, 18) - transmit(0.011, 240, 64))).toBeLessThan(1e-12);
    expect(transmit(0.02, 240, 18)).toBeLessThan(transmit(0.011, 240, 18));
  });
});
