import { describe, expect, it } from 'vitest';
import { IN } from '../../src/combat/types';
import { CLIMAX_COST } from '../../src/data/moves/universal';
import { place, run, world } from './helpers';

/** [character, super id, super range: P1 x, P2 x, minimum hits] */
const SUPERS: Array<[string, string, number, number, number]> = [
  ['bastion', 'bastion.abyssal_geyser', -2.2, 1.6, 2],
  ['pip', 'pip.prism_piercer', -3, 2, 4],
  ['nyx', 'nyx.raven_requiem', -2, 1, 5],
  ['mira', 'mira.adrenaline_rush', -1.2, 0.4, 4],
  ['nova', 'nova.gale_crescent', -1.0, 0.4, 4],
];

/** [character, climax id, hits it must land] */
const CLIMAXES: Array<[string, string, number]> = [
  ['bastion', 'bastion.leviathan_maelstrom_climax', 12],
  ['pip', 'pip.prism_bloom_climax', 16],
  ['nyx', 'nyx.night_without_dawn_climax', 9],
  ['mira', 'mira.code_blue_climax', 11],
  ['nova', 'nova.supernova_talon_climax', 11],
];

describe('signature supers', () => {
  for (const [ch, id, x1, x2, min] of SUPERS) {
    it(`${id}: fires on U+I+O at 1 bar and hits at least ${min} times`, () => {
      const w = world(ch, 'fox');
      place(w, x1, x2);
      w.fighters[0].meter.gain(1000);
      const ev = run(w, 200, [IN.LP | IN.MP | IN.HP]);
      expect(ev.find((e) => e.type === 'super' && e.by === 0)?.moveId).toBe(id);
      expect(ev.filter((e) => e.type === 'hit' && e.by === 0 && e.moveId === id).length).toBeGreaterThanOrEqual(min);
      expect(w.fighters[1].health).toBeLessThan(1000);
    });
  }
});

describe('signature climaxes', () => {
  for (const [ch, id, n] of CLIMAXES) {
    it(`${id}: J+K+L at 2 bars lands all ${n} hits; only the last can KO`, () => {
      const w = world(ch, 'fox');
      place(w, -1.0, 0.3);
      w.fighters[0].meter.gain(CLIMAX_COST);
      w.fighters[1].health = 60;
      const ev: ReturnType<typeof run> = [];
      let aliveBeforeLast = false;
      for (let i = 0; i < 420; i++) {
        ev.push(...run(w, 1, i === 0 ? [IN.LK | IN.MK | IN.HK] : []));
        if (ev.filter((e) => e.type === 'hit' && e.by === 0).length === n - 1) aliveBeforeLast = w.fighters[1].state !== 'defeat';
      }
      expect(ev.find((e) => e.type === 'super' && e.by === 0)?.moveId).toBe(id);
      expect(ev.filter((e) => e.type === 'hit' && e.by === 0 && e.moveId === id).length).toBe(n);
      expect(aliveBeforeLast).toBe(true);
      expect(ev.some((e) => e.type === 'ko' && e.target === 1)).toBe(true);
    });

    it(`${id}: a blocked opener ends the climax early`, () => {
      const w = world(ch, 'fox');
      place(w, -1.0, 0.3);
      w.fighters[0].meter.gain(CLIMAX_COST);
      w.fighters[1].autoBlock = 'all';
      const ev = run(w, 200, [IN.LK | IN.MK | IN.HK]);
      expect(ev.some((e) => e.type === 'hit' && e.by === 0)).toBe(false);
      expect(w.fighters[0].state).not.toBe('attack');
    });
  }
});
