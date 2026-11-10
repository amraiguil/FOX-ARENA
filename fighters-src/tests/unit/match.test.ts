import { describe, expect, it } from 'vitest';
import { getCharacter } from '../../src/characters/character-registry';
import { IN } from '../../src/combat/types';
import { MatchManager } from '../../src/game-modes/match-manager';

function toFight(m: MatchManager) {
  while (m.phase !== 'fight') m.step([0, 0]);
}

/** KO player `loser` with a real hit: set health low and land a jab. */
function koRound(m: MatchManager, loser: 0 | 1) {
  toFight(m);
  const [a, b] = m.world.fighters;
  a.x = -0.45;
  b.x = 0.4;
  a.facing = 1;
  b.facing = -1;
  m.world.fighters[loser].health = 1;
  const att = loser === 1 ? 0 : 1;
  for (let i = 0; i < 30 && m.phase === 'fight'; i++) m.step(att === 0 ? [i === 0 ? IN.LP : 0, 0] : [0, i === 0 ? IN.LP : 0]);
  expect(m.phase).toBe('ko');
  let guard = 0;
  while ((m.phase === 'ko' || m.phase === 'intro') && guard++ < 1000) m.step([0, 0]);
}

describe('round and match management', () => {
  it('starts with a round intro, then fight, with a 99 second timer', () => {
    const m = new MatchManager(getCharacter('fox'), getCharacter('nyx'));
    expect(m.phase).toBe('intro');
    expect(m.announcements.find((a) => !a.silent)?.text).toBe('ROUND 1');
    // inputs are ignored during the intro
    for (let i = 0; i < 30; i++) m.step([IN.RIGHT, 0]);
    expect(m.world.fighters[0].x).toBeCloseTo(-1.4);
    toFight(m);
    expect(m.timerSeconds).toBe(99);
    for (let i = 0; i < 120; i++) m.step([0, 0]);
    expect(m.timerSeconds).toBe(97);
  });

  it('a KO ends the round, awards it and starts the next one with meter carried over', () => {
    const m = new MatchManager(getCharacter('fox'), getCharacter('nyx'));
    toFight(m);
    m.world.fighters[0].meter.value = 1200;
    koRound(m, 1);
    expect(m.wins).toEqual([1, 0]);
    expect(m.results[0]).toMatchObject({ round: 1, winner: 0, reason: 'ko' });
    expect(m.round).toBe(2);
    expect(m.world.fighters[1].health).toBe(m.world.fighters[1].maxHealth);
    expect(m.world.fighters[0].meter.value).toBeGreaterThanOrEqual(1200);
  });

  it('best of three: first to two round wins takes the match', () => {
    const m = new MatchManager(getCharacter('fox'), getCharacter('nyx'));
    koRound(m, 1);
    koRound(m, 0);
    expect(m.wins).toEqual([1, 1]);
    expect(m.announcements.some((a) => a.text === 'FINAL ROUND')).toBe(true);
    koRound(m, 1);
    expect(m.phase).toBe('match-end');
    expect(m.matchWinner).toBe(0);
  });

  it('time over gives the round to the healthier fighter', () => {
    const m = new MatchManager(getCharacter('fox'), getCharacter('nyx'), { roundSeconds: 2 });
    toFight(m);
    m.world.fighters[0].health = 500;
    while (m.phase === 'fight') m.step([0, 0]);
    expect(m.phase).toBe('timeover');
    while (m.phase === 'timeover') m.step([0, 0]);
    expect(m.results[0]).toMatchObject({ winner: 1, reason: 'time' });
  });

  it('winner strikes a victory pose and the KO uses slow motion', () => {
    const m = new MatchManager(getCharacter('fox'), getCharacter('nyx'));
    toFight(m);
    m.world.fighters[1].health = 1;
    m.world.fighters[0].x = -0.45;
    m.world.fighters[1].x = 0.4;
    m.step([IN.LP, 0]);
    for (let i = 0; i < 20 && m.phase === 'fight'; i++) m.step([0, 0]);
    expect(m.slowmo).toBeLessThan(1);
    for (let i = 0; i < 80; i++) m.step([0, 0]);
    expect(m.world.fighters[0].state).toBe('victory');
    expect(m.world.fighters[1].state).toBe('defeat');
  });

  it('rematch resets wins, rounds and health', () => {
    const m = new MatchManager(getCharacter('fox'), getCharacter('nyx'));
    koRound(m, 1);
    koRound(m, 1);
    expect(m.phase).toBe('match-end');
    m.rematch();
    expect(m.phase).toBe('intro');
    expect(m.round).toBe(1);
    expect(m.wins).toEqual([0, 0]);
    expect(m.matchWinner).toBeNull();
    expect(m.world.fighters.every((f) => f.health === f.maxHealth && f.meter.value === 0)).toBe(true);
  });

  it('training mode has no timer or KO and refills health', () => {
    const m = new MatchManager(getCharacter('fox'), getCharacter('nyx'), { training: true });
    expect(m.phase).toBe('fight');
    m.world.fighters[1].health = 0;
    m.step([0, 0]);
    expect(m.world.fighters[1].health).toBe(m.world.fighters[1].maxHealth);
    for (let i = 0; i < 200; i++) m.step([0, 0]);
    expect(m.phase).toBe('fight');
  });

  it('round 1 waits for a long match-intro clip (MIRA dance), then clears the intro flag at GO', () => {
    const m = new MatchManager(getCharacter('mira'), getCharacter('fox'));
    expect(m.introLength).toBeGreaterThan(150);
    expect(m.introLength).toBeLessThanOrEqual(300);
    expect(m.announcements[0].silent).toBe(true);
    expect(m.announcements[1].text).toBe('ROUND 1');
    let n = 0;
    while (m.phase === 'intro') (m.step([0, 0]), n++);
    expect(n).toBe(m.introLength);
    expect(m.world.fighters.every((f) => !f.matchIntro)).toBe(true);
  });

  it('the round that wins the match is flagged, so a match-win clip plays instead of the round-win clip', () => {
    const m = new MatchManager(getCharacter('mira'), getCharacter('fox'));
    koRound(m, 1);
    expect(m.world.fighters[0].matchWin).toBe(false);
    koRound(m, 1);
    for (let i = 0; i < 200 && m.phase !== 'match-end'; i++) m.step([0, 0]);
    const w = m.world.fighters[0];
    expect(w.matchWin).toBe(true);
    expect(w.state).toBe('victory');
    expect(w.animationState().anim).toBe('victory_match');
  });
});
