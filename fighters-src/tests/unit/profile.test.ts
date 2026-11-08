import { beforeEach, describe, expect, it } from 'vitest';
import { addXp, cleanName, GEMS_PER_LEVEL, matchReward, newProfile, Profiles, START_COINS, START_GEMS, today, xpForLevel } from '../../src/app/profile';

// node test environment: a tiny in-memory localStorage
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
} as Storage;

describe('progression', () => {
  it('needs more XP for each level', () => {
    expect(xpForLevel(1)).toBe(100);
    expect(xpForLevel(2)).toBe(150);
    expect(xpForLevel(10)).toBe(550);
  });

  it('levels up through several levels at once and pays gems per level', () => {
    const p = newProfile('A', 'fox');
    const r = addXp(p, 100 + 150 + 30);
    expect(r.levelsGained).toBe(2);
    expect(p.level).toBe(3);
    expect(p.xp).toBe(30);
    expect(r.gems).toBe(2 * GEMS_PER_LEVEL);
    expect(p.gems).toBe(START_GEMS + 2 * GEMS_PER_LEVEL);
  });

  it('pays more for a win, scales with CPU difficulty and rewards perfect rounds', () => {
    expect(matchReward('win', 'cpu', 'normal', 0)).toEqual({ xp: 100, coins: 150 });
    expect(matchReward('loss', 'cpu', 'normal', 0)).toEqual({ xp: 40, coins: 50 });
    expect(matchReward('draw', 'versus', 'hard', 0)).toEqual({ xp: 60, coins: 80 });
    expect(matchReward('win', 'cpu', 'hard', 0)).toEqual({ xp: 150, coins: 225 });
    expect(matchReward('win', 'cpu', 'easy', 2)).toEqual({ xp: 75 + 50, coins: 113 + 100 });
  });

  it('cleans player names', () => {
    expect(cleanName('  <b>Hamza</b>!! ')).toBe('bHamzab');
    expect(cleanName('')).toBe('Player');
    expect(cleanName('x'.repeat(30))).toHaveLength(16);
  });
});

describe('Profiles store', () => {
  beforeEach(() => mem.clear());

  it('creates a player on first login with starting coins and gems, and finds it again by name', () => {
    const s = new Profiles();
    expect(s.active).toBeNull();
    const p = s.login('Hamza', 'nova');
    expect(p.coins).toBe(START_COINS);
    expect(p.gems).toBe(START_GEMS);
    expect(p.level).toBe(1);
    s.logout();
    expect(s.active).toBeNull();
    const again = new Profiles().login('hamza');
    expect(again.id).toBe(p.id);
    expect(again.avatar).toBe('nova');
  });

  it('records wins, losses and draws with rewards, and keeps them after a reload', () => {
    const s = new Profiles();
    s.login('Hamza');
    const w = s.recordMatch({ fighter: 'fox', opponent: 'pip', mode: 'cpu', result: 'win', difficulty: 'normal', perfectRounds: 0 })!;
    expect(w).toMatchObject({ xp: 100, coins: 150, gems: GEMS_PER_LEVEL, levelsGained: 1, newLevel: 2 });
    s.recordMatch({ fighter: 'fox', opponent: 'nyx', mode: 'versus', result: 'loss', difficulty: 'normal', perfectRounds: 0 });
    s.recordMatch({ fighter: 'orin', opponent: 'nyx', mode: 'cpu', result: 'draw', difficulty: 'normal', perfectRounds: 0 });
    const p = new Profiles().active!;
    expect(p).toMatchObject({ matches: 3, wins: 1, losses: 1, draws: 1, level: 2, coins: START_COINS + 150 + 50 + 80, gems: START_GEMS + GEMS_PER_LEVEL });
    expect(p.fighters).toEqual({ fox: 2, orin: 1 });
    expect(p.history.map((m) => m.result)).toEqual(['draw', 'loss', 'win']);
  });

  it('does not record matches when nobody is logged in', () => {
    const s = new Profiles();
    expect(s.recordMatch({ fighter: 'fox', opponent: 'pip', mode: 'cpu', result: 'win', difficulty: 'normal', perfectRounds: 0 })).toBeNull();
  });

  it('pays the daily reward once per day', () => {
    const s = new Profiles();
    s.login('Hamza');
    expect(s.claimDaily()).toEqual({ coins: 100, gems: 5 });
    expect(s.claimDaily()).toBeNull();
    expect(s.active!.dailyClaimed).toBe(today());
    expect(s.active!.coins).toBe(START_COINS + 100);
  });

  it('notifies listeners on change', () => {
    const s = new Profiles();
    let n = 0;
    const off = s.onChange(() => n++);
    s.login('A');
    s.claimDaily();
    off();
    s.logout();
    expect(n).toBe(2);
  });
});
