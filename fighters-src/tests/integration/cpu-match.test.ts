import { describe, expect, it } from 'vitest';
import { CpuController } from '../../src/ai/cpu-controller';
import { ROSTER } from '../../src/characters/character-registry';
import { MatchManager } from '../../src/game-modes/match-manager';

function playMatch(a: number, b: number, seed: number, maxFrames = 60 * 60 * 8) {
  const m = new MatchManager(ROSTER[a], ROSTER[b], { roundSeconds: 60 });
  const c0 = new CpuController(m.world, 0, 'hard', seed);
  const c1 = new CpuController(m.world, 1, 'hard', seed + 1);
  const used = new Set<string>();
  let hits = 0;
  let frames = 0;
  while (m.phase !== 'match-end' && frames < maxFrames) {
    const ev = m.step([c0.next(), c1.next()]);
    for (const e of ev) {
      if (e.type === 'move-start' && e.moveId) used.add(e.moveId);
      if (e.type === 'hit') hits++;
    }
    frames++;
    for (const f of m.world.fighters) {
      expect(Number.isFinite(f.x) && Number.isFinite(f.y)).toBe(true);
      expect(f.x).toBeGreaterThanOrEqual(m.world.stageLeft);
      expect(f.x).toBeLessThanOrEqual(m.world.stageRight);
    }
  }
  return { m, used, hits, frames, c0, c1 };
}

describe('CPU vs CPU matches', () => {
  it('every character completes a full match without illegal states', () => {
    for (let i = 0; i < ROSTER.length; i++) {
      const j = (i + 3) % ROSTER.length;
      const { m, hits, frames } = playMatch(i, j, 100 + i);
      expect(m.phase, `${ROSTER[i].id} vs ${ROSTER[j].id} after ${frames} frames`).toBe('match-end');
      expect(m.matchWinner).not.toBeNull();
      expect(hits).toBeGreaterThan(5);
      for (const f of m.world.fighters) expect(f.illegalTransitions, f.def.id).toEqual([]);
    }
  }, 120_000);

  it('CPU uses its own character special moves and supers', () => {
    const usedByChar = new Map<string, Set<string>>();
    for (let i = 0; i < ROSTER.length; i++) {
      for (let k = 0; k < 2; k++) {
        const { used } = playMatch(i, (i + 1 + k) % ROSTER.length, 500 + i * 10 + k);
        const set = usedByChar.get(ROSTER[i].id) ?? new Set();
        for (const u of used) if (u.startsWith(ROSTER[i].id + '.')) set.add(u);
        usedByChar.set(ROSTER[i].id, set);
      }
    }
    for (const c of ROSTER) {
      const set = usedByChar.get(c.id)!;
      const specialsUsed = c.specials.filter((m) => set.has(m.id));
      expect(specialsUsed.length, `${c.id} used ${[...set].join(',')}`).toBeGreaterThanOrEqual(2);
    }
  }, 180_000);
});
