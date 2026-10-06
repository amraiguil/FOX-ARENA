import test from 'node:test';
import assert from 'node:assert/strict';
import { Battle } from '../src/engine/battle';
import { MotionBuffer } from '../src/engine/motion';
import { CHARACTERS } from '../src/data/characters';
import { neutralInput, type BattleOptions, type Button, type InputFrame, type Move } from '../src/types';

const defaults = (): BattleOptions => ({
  mode: 'versus', difficulty: 'normal', timer: 99, roundsToWin: 2, stage: 'neon', inputBuffer: 8,
  motionLeniency: 16, negativeEdge: false,
  training: { guard: 'none', infiniteHealth: false, infiniteMeter: false, counter: false, dummy: 'idle' },
});
function battle(changes: Partial<BattleOptions> = {}, reverse = false): Battle {
  const b = new Battle(reverse ? [CHARACTERS[1], CHARACTERS[0]] : [CHARACTERS[0], CHARACTERS[1]], { ...defaults(), ...changes });
  if (b.phase === 'intro') for (let i = 0; i < 145; i++) b.step([neutralInput(), neutralInput()]);
  b.drainEvents();
  return b;
}
function input(x = 0, y = 0, ...pressed: Button[]): InputFrame { return { x, y, pressed, held: pressed }; }
function tick(b: Battle, frames = 1, left = neutralInput(), right = neutralInput()): void {
  for (let i = 0; i < frames; i++) b.step([{ ...left, pressed: i === 0 ? left.pressed : [] }, { ...right, pressed: i === 0 ? right.pressed : [] }]);
}
function close(b: Battle, distance = 1.1): void { b.fighters[0].x = -distance / 2; b.fighters[1].x = distance / 2; }
function until(b: Battle, predicate: () => boolean, max = 300, left = neutralInput(), right = neutralInput()): void {
  for (let i = 0; i < max && !predicate(); i++) b.step([left, right]);
  assert.ok(predicate(), `Condition not met after ${max} ticks. ${b.fighters.map(f => `${f.state}:${f.move?.id}/${f.moveFrame}`).join(' / ')}`);
}
function executeMotion(b: Battle, motion: string, button: Button): void {
  const directions: Record<string, [number, number]> = { '1': [-1, -1], '2': [0, -1], '3': [1, -1], '4': [-1, 0], '5': [0, 0], '6': [1, 0], '7': [-1, 1], '8': [0, 1], '9': [1, 1] };
  for (let i = 0; i < motion.length; i++) {
    if (i > 0 && motion[i] === motion[i - 1]) tick(b, 1);
    const [x, y] = directions[motion[i]];
    tick(b, 1, input(x * b.fighters[0].facing, y, ...(i === motion.length - 1 ? [button] : [])));
  }
}

test('data covers eighteen posture normals, differentiated cancel graphs, charge, half-circle and three super levels', () => {
  for (const character of CHARACTERS) {
    for (const posture of ['stand', 'crouch', 'air']) {
      assert.equal(character.moves.filter(m => m.kind === 'normal' && m.posture === posture && m.button !== 'TAUNT').length, 6);
    }
    assert.deepEqual(character.moves.filter(m => m.kind === 'super').map(m => m.meterCost), [100, 200, 300]);
    assert.ok(character.moves.every(m => m.startup >= 1 && m.active >= 0 && m.recovery >= 0 && m.damage >= 0));
  }
  assert.notDeepEqual(CHARACTERS[0].moves[0].cancelInto, CHARACTERS[1].moves[0].cancelInto);
  assert.ok(CHARACTERS[1].moves.some(m => m.command === '[4]6'));
  assert.ok(CHARACTERS[0].moves.some(m => m.command === '41236'));
  assert.ok(CHARACTERS[1].moves.some(m => m.command === '63214'));
});

test('fixed-step walking, stage boundaries and corner pushboxes preserve separation', () => {
  const b = battle();
  tick(b, 20, input(1));
  assert.ok(b.fighters[0].x > -.9);
  b.fighters[0].x = 6.9; b.fighters[1].x = 7.9;
  tick(b, 240, input(1));
  assert.ok(b.fighters[1].x <= 8);
  assert.ok(b.fighters[1].x - b.fighters[0].x >= .98);
  b.fighters[0].x = -7.9; b.fighters[1].x = -6.5;
  tick(b, 180, input(-1));
  assert.equal(b.fighters[0].x, -8);
});

test('jump arcs land and down-up produces a higher super jump', () => {
  const jumpHeight = (superJump: boolean): number => {
    const b = battle(); if (superJump) tick(b, 2, input(0, -1));
    tick(b, 1, input(1, 1)); let peak = 0;
    for (let i = 0; i < 100; i++) { tick(b); peak = Math.max(peak, b.fighters[0].y); }
    assert.equal(b.fighters[0].y, 0); assert.equal(b.fighters[0].state, 'idle');
    return peak;
  };
  assert.ok(jumpHeight(true) > jumpHeight(false) * 1.3);
});

test('double taps dash, holding does not repeat dashes, and backdash has brief invulnerability', () => {
  const b = battle(); tick(b, 1, input(1)); tick(b); tick(b, 1, input(1));
  assert.equal(b.fighters[0].state, 'dash');
  const start = b.fighters[0].x; tick(b, 10, input(1));
  assert.ok(b.fighters[0].x > start + 1.3);
  tick(b, 30, input(1)); assert.notEqual(b.fighters[0].state, 'dash');
  tick(b, 1, input(-1)); tick(b); tick(b, 1, input(-1));
  assert.equal(b.fighters[0].state, 'dash'); assert.ok(b.fighters[0].invulnerable > 0);
});

test('all six attack buttons cause one grounded hit with startup and recovery', () => {
  for (const button of ['LP', 'MP', 'HP', 'LK', 'MK', 'HK'] as Button[]) {
    const b = battle(); close(b); const health = b.fighters[1].health;
    tick(b, 1, input(0, 0, button));
    assert.equal(b.fighters[0].move?.id, `s${button}`); assert.equal(b.fighters[1].health, health);
    tick(b, 70);
    assert.ok(b.fighters[1].health < health, button);
    assert.equal(b.fighters[0].state, 'idle');
    assert.equal(b.drainEvents().filter(e => e.type === 'hit').length, 1);
  }
});

test('six crouch normals and six air normals are selected from posture', () => {
  for (const button of ['LP', 'MP', 'HP', 'LK', 'MK', 'HK'] as Button[]) {
    const crouch = battle(); tick(crouch, 1, input(0, -1, button)); assert.equal(crouch.fighters[0].move?.id, `c${button}`);
    const air = battle(); tick(air, 1, input(0, 1)); tick(air, 1, input(0, 0, button)); assert.equal(air.fighters[0].move?.id, `j${button}`);
  }
});

test('standing guard blocks mids, lows beat standing guard, and overheads beat crouch guard', () => {
  const mid = battle(); close(mid); const health = mid.fighters[1].health;
  tick(mid, 1, input(0, 0, 'MP'), input(1)); tick(mid, 18, neutralInput(), input(1));
  assert.equal(mid.fighters[1].health, health); assert.ok(mid.drainEvents().some(e => e.type === 'block'));
  const low = battle(); close(low); tick(low, 1, input(0, -1, 'LK'), input(1)); tick(low, 16, neutralInput(), input(1));
  assert.ok(low.fighters[1].health < health);
  const guardedLow = battle(); close(guardedLow); tick(guardedLow, 1, input(0, -1, 'LK'), input(1, -1)); tick(guardedLow, 16, neutralInput(), input(1, -1));
  assert.equal(guardedLow.fighters[1].health, health);
  const overhead = battle(); close(overhead); tick(overhead, 1, input(1, 0, 'MP'), input(1, -1));
  assert.equal(overhead.fighters[0].move?.id, 'crescent'); tick(overhead, 45, neutralInput(), input(1, -1)); assert.ok(overhead.fighters[1].health < health);
});

test('motion parser recognizes 236, 214, 623, 22, half circles and mirrored facing', () => {
  const cases: [string, Button, string, boolean][] = [
    ['236', 'LP', 'ember0', false], ['214', 'MK', 'rush1', false], ['623', 'HP', 'flare2', false],
    ['22', 'HP', 'pulse', false], ['41236', 'HK', 'orbit', false], ['63214', 'HP', 'crusher', true],
  ];
  for (const [motion, button, id, reverse] of cases) {
    const b = battle({}, reverse); executeMotion(b, motion, button); assert.equal(b.fighters[0].move?.id, id);
  }
  const mirror = battle(); mirror.fighters[0].x = 3; mirror.fighters[1].x = -3; tick(mirror);
  executeMotion(mirror, '236', 'LP'); assert.equal(mirror.fighters[0].move?.id, 'ember0');
});

test('charges require forty frames and direction releases, not a mere back-forward tap', () => {
  const charged = battle({}, true); tick(charged, 42, input(-1)); tick(charged, 1, input(1, 0, 'MP'));
  assert.equal(charged.fighters[0].move?.id, 'charge');
  const uncharged = battle({}, true); tick(uncharged, 3, input(-1)); tick(uncharged, 1, input(1, 0, 'MP'));
  assert.equal(uncharged.fighters[0].move?.id, 'sMP');
  const vertical = battle({}, true); tick(vertical, 42, input(0, -1)); tick(vertical, 1, input(0, 1, 'HK'));
  assert.equal(vertical.fighters[0].move?.id, 'vault');
});

test('double-quarter supers outrank projectiles and require meter', () => {
  const b = battle(); b.fighters[0].meter = 150; executeMotion(b, '236236', 'HP');
  assert.equal(b.fighters[0].move?.id, 'nova'); assert.equal(b.fighters[0].meter, 50); assert.ok(b.hitstop > 0);
  const poor = battle(); executeMotion(poor, '236236', 'HP'); assert.equal(poor.fighters[0].move?.id, 'ember2');
  const back = battle(); back.fighters[0].meter = 250; executeMotion(back, '214214', 'HK'); assert.equal(back.fighters[0].move?.id, 'eclipse');
});

test('shortcuts select projectile, DP, rush, ability and super levels from move data', () => {
  for (const [x, y, id] of [[0, 0, 'ember0'], [1, 0, 'flare1'], [-1, 0, 'rush1'], [0, -1, 'pulse']] as [number, number, string][]) {
    const b = battle(); tick(b, 1, input(x, y, 'SPECIAL')); assert.equal(b.fighters[0].move?.id, id);
  }
  for (const [x, y, id, meter] of [[0, 0, 'nova', 200], [-1, 0, 'eclipse', 100], [0, -1, 'singularity', 0]] as [number, number, string, number][]) {
    const b = battle(); b.fighters[0].meter = 300; tick(b, 1, input(x, y, 'SUPER')); assert.equal(b.fighters[0].move?.id, id); assert.equal(b.fighters[0].meter, meter);
  }
});

test('negative edge is optional and simultaneous buttons choose the higher attack priority', () => {
  const buffer = new MotionBuffer();
  buffer.push(input(0, -1, 'LP'), 1, 1, true, 8); buffer.consume(1);
  buffer.push({ ...input(1, -1), held: ['LP'] }, 1, 2, true, 8);
  buffer.push(input(1), 1, 3, true, 8);
  assert.ok(buffer.pending.some(p => p.button === 'LP'));
  const disabled = new MotionBuffer(); disabled.push(input(0, 0, 'LP'), 1, 1, false, 8); disabled.consume(1); disabled.push(input(), 1, 2, false, 8); assert.equal(disabled.pending.length, 0);
  const b = battle(); tick(b, 1, input(0, 0, 'LP', 'HP')); assert.equal(b.fighters[0].move?.id, 'sHP');
});

test('on-hit cancels chain normals and specials, while whiffed normals cannot cancel', () => {
  const b = battle(); close(b); tick(b, 1, input(0, 0, 'LP'));
  until(b, () => b.fighters[0].hitConfirmed); tick(b, 1, input(0, 0, 'MP'));
  until(b, () => b.fighters[0].move?.id === 'sMP');
  until(b, () => b.fighters[0].combo >= 2);
  const lp = CHARACTERS[0].moves.find(m => m.id === 'sLP')!, mp = CHARACTERS[0].moves.find(m => m.id === 'sMP')!;
  assert.ok(b.fighters[0].comboDamage < lp.damage + mp.damage, 'Second hit should scale');
  tick(b, 1, input(0, 0, 'SPECIAL')); until(b, () => b.fighters[0].move?.id === 'ember0');
  const whiff = battle(); tick(whiff, 1, input(0, 0, 'LP')); tick(whiff, 4); tick(whiff, 1, input(0, 0, 'MP'));
  assert.equal(whiff.fighters[0].move?.id, 'sLP');
});

test('launchers assign juggle potential and can jump-cancel into air chains', () => {
  const b = battle(); close(b); tick(b, 1, input(0, -1, 'HP')); until(b, () => b.fighters[1].state === 'air_hitstun');
  assert.ok(b.fighters[1].juggle > 0);
  tick(b, 1, input(0, 1)); until(b, () => b.fighters[0].state === 'jump', 80, input(0, 1));
  tick(b, 1, input(0, 0, 'LP')); assert.equal(b.fighters[0].move?.id, 'jLP');
  until(b, () => b.fighters[0].combo >= 2, 90);
  assert.ok(b.fighters[1].juggle < 7);
});

test('projectile hits at range and projectile pool has stable bounded capacity', () => {
  const b = battle(); const pool = b.projectiles.slice(); const health = b.fighters[1].health;
  tick(b, 1, input(0, 0, 'SPECIAL')); until(b, () => b.projectiles.some(p => p.active));
  until(b, () => b.fighters[1].health < health);
  tick(b, 200); assert.ok(b.projectiles.every(p => !p.active)); assert.equal(b.projectiles.length, 24);
  for (let i = 0; i < 24; i++) assert.equal(b.projectiles[i], pool[i]);
});

test('normal throws beat guard, throw chords work, and simultaneous throws tech', () => {
  const b = battle(); close(b); tick(b, 1, input(0, 0, 'LP', 'LK'), input(1, -1));
  assert.equal(b.fighters[0].move?.id, 'throw'); until(b, () => b.fighters[1].state === 'thrown', 40, neutralInput(), input(1, -1));
  assert.ok(b.fighters[1].health < CHARACTERS[1].health);
  const tech = battle(); close(tech); tick(tech, 1, input(0, 0, 'THROW'), input(0, 0, 'THROW')); tick(tech, 14);
  assert.equal(tech.fighters[0].health, CHARACTERS[0].health); assert.equal(tech.fighters[1].health, CHARACTERS[1].health);
  assert.ok(tech.drainEvents().some(e => e.text === 'THROW TECH'));
});

test('counter-hits add damage and unsafe startup is interruptible', () => {
  const b = battle(); close(b); tick(b, 1, input(0, 0, 'LP'), input(0, 0, 'HP'));
  until(b, () => b.fighters[1].health < CHARACTERS[1].health);
  assert.ok(b.fighters[1].counter); assert.equal(b.fighters[1].move, null);
  assert.ok(b.fighters[0].lastDamage > CHARACTERS[0].moves.find(m => m.id === 'sLP')!.damage);
});

test('knockdowns progress through wakeup with temporary throw protection', () => {
  const b = battle(); close(b); tick(b, 1, input(0, -1, 'HK'));
  until(b, () => b.fighters[1].state === 'knockdown');
  until(b, () => b.fighters[1].state === 'wakeup'); assert.ok(b.fighters[1].invulnerable > 0);
  until(b, () => b.fighters[1].state === 'idle');
});

test('KO awards rounds, best-of-three resolves after two wins, and reset is a fresh match', () => {
  const b = battle();
  for (let round = 1; round <= 2; round++) {
    close(b); b.fighters[1].health = 1; tick(b, 1, input(0, 0, 'LP')); until(b, () => b.phase === 'roundEnd');
    assert.equal(b.fighters[0].wins, round); assert.equal(b.winner, 0);
    tick(b, 180);
    if (round === 1) { assert.equal(b.round, 2); assert.equal(b.phase, 'intro'); tick(b, 145); }
  }
  assert.equal(b.phase, 'matchEnd'); b.reset(); assert.equal(b.round, 1); assert.equal(b.fighters[0].wins, 0); assert.equal(b.fighters[1].health, CHARACTERS[1].health);
});

test('timer uses exactly sixty fixed ticks, ratios decide time-over, and equal ratios draw', () => {
  const b = battle({ timer: 1 }); b.fighters[0].health = 500; b.fighters[1].health = 600;
  tick(b, 59); assert.equal(b.phase, 'fight'); tick(b); assert.equal(b.announcement, 'TIME OVER'); assert.equal(b.winner, 1);
  const draw = battle({ timer: 1 }); tick(draw, 60); assert.equal(draw.announcement, 'DRAW'); assert.equal(draw.winner, null);
});

test('simultaneous strikes can produce a true double KO', () => {
  const left = { ...CHARACTERS[0], health: 1 };
  const b = new Battle([left, left], defaults()); tick(b, 145); close(b);
  tick(b, 1, input(0, 0, 'LP'), input(0, 0, 'LP')); until(b, () => b.phase === 'roundEnd');
  assert.equal(b.announcement, 'DOUBLE K.O.'); assert.equal(b.winner, null); assert.equal(b.fighters[0].wins, 0);
});

test('training all guard, infinite health/meter and reset remain usable', () => {
  const options = defaults(); options.mode = 'training'; options.training = { ...options.training, guard: 'all', infiniteHealth: true, infiniteMeter: true };
  const b = battle(options); close(b); assert.equal(b.fighters[0].meter, 300);
  tick(b, 1, input(0, -1, 'LK')); tick(b, 50); assert.equal(b.fighters[1].health, CHARACTERS[1].health);
  b.options.training.guard = 'none'; close(b); tick(b, 1, input(0, 0, 'HP')); until(b, () => b.fighters[1].health < CHARACTERS[1].health);
  tick(b, 240); assert.equal(b.fighters[1].health, CHARACTERS[1].health); assert.equal(b.phase, 'fight');
  tick(b, 1, input(0, 0, 'SUPER')); assert.equal(b.fighters[0].meter, 300);
  b.reset(); assert.equal(b.fighters[0].x, -2.1); assert.equal(b.fighters[1].x, 2.1); assert.equal(b.phase, 'fight');
});

test('CPU responds to visible state and the same fixed input stream is deterministic', () => {
  const simulate = (): string => {
    const b = battle({ mode: 'cpu', difficulty: 'hard' });
    for (let i = 0; i < 2400; i++) {
      const p = i % 97 === 0 ? input(0, 0, 'SPECIAL') : i % 79 === 0 ? input(0, 0, 'HP') : i % 113 === 0 ? input(1, 1) : input(i % 220 < 90 ? 1 : -1);
      b.step([p, neutralInput()]);
    }
    assert.ok(b.fighters.some(f => f.health < f.character.health || f.wins > 0));
    assert.notEqual(b.fighters[1].aiState, 'Human');
    return JSON.stringify({ fighters: b.fighters, phase: b.phase, frame: b.frame, round: b.round, timer: b.timer, projectiles: b.projectiles });
  };
  assert.equal(simulate(), simulate());
});

test('button buffers survive hitstop, expire after recovery and cannot loop the same cancel chain', () => {
  const b = battle({ inputBuffer: 3 }); close(b); tick(b, 1, input(0, 0, 'LP'));
  until(b, () => b.hitstop > 0); tick(b, 1, input(0, 0, 'LK'));
  until(b, () => b.fighters[0].move?.id === 'sLK'); until(b, () => b.fighters[0].hitConfirmed);
  tick(b, 1, input(0, 0, 'LP')); tick(b, 12);
  assert.equal(b.fighters[0].move?.id, 'sLK', 'An uninterrupted chain cannot return to its starter');
  tick(b, 50); assert.equal(b.fighters[0].state, 'idle', 'Old button edges must expire');
});

test('each super has its configured multihit sequence at close range', () => {
  for (let character = 0; character < 2; character++) {
    for (const [x, y, hits] of [[0, 0, character === 0 ? 5 : 3], [-1, 0, character === 0 ? 4 : 6], [0, -1, character === 0 ? 6 : 4]]) {
      const b = battle({ mode: 'training', training: { ...defaults().training, infiniteHealth: true } }, character === 1);
      close(b); b.fighters[0].meter = 300; tick(b, 1, input(x, y, 'SUPER'));
      let highest = 0;
      for (let i = 0; i < 220; i++) { tick(b); highest = Math.max(highest, b.fighters[0].combo); }
      assert.equal(highest, hits, `${b.fighters[0].character.name} super at ${x},${y}`);
    }
  }
});

test('armor absorbs a hit without cancelling its attack; invulnerability ignores it entirely', () => {
  const armored = battle({}, true); close(armored);
  tick(armored, 1, input(1, 0, 'HP'), input(0, 0, 'LP'));
  until(armored, () => armored.fighters[0].health < CHARACTERS[1].health);
  assert.equal(armored.fighters[0].move?.id, 'maul'); assert.ok(armored.drainEvents().some(e => e.text === 'ARMOR'));
  const invulnerable = battle(); close(invulnerable);
  tick(invulnerable, 1, input(1, 0, 'SPECIAL'), input(0, 0, 'LP')); tick(invulnerable, 5);
  assert.equal(invulnerable.fighters[0].health, CHARACTERS[0].health);
});

test('equal-durability projectiles clash and cannot damage a fighter after the clash', () => {
  const b = new Battle([CHARACTERS[0], CHARACTERS[0]], defaults()); tick(b, 145);
  tick(b, 1, input(0, 0, 'SPECIAL'), input(0, 0, 'SPECIAL')); tick(b, 100);
  assert.equal(b.fighters[0].health, CHARACTERS[0].health); assert.equal(b.fighters[1].health, CHARACTERS[0].health);
  assert.ok(b.drainEvents().some(e => e.text === 'CLASH')); assert.ok(b.projectiles.every(p => !p.active));
});

test('finite juggle potential rejects extra airborne hits', () => {
  const move: Move = {
    ...CHARACTERS[0].moves.find(m => m.id === 'sHP')!, id: 'test-juggle', startup: 1, active: 30, recovery: 1,
    launch: 8, juggleStart: 2, juggleCost: 1, multihit: [0, 5, 10, 15, 20, 25],
    hitbox: { x: 1, y: 2, w: 6, h: 6 }, damage: 10, knockback: 0, hitstop: 0, hitstun: 30,
  };
  const custom = { ...CHARACTERS[0], moves: [move] };
  const b = new Battle([custom, CHARACTERS[1]], defaults()); tick(b, 145); close(b);
  tick(b, 1, input(0, 0, 'HP')); tick(b, 28);
  assert.equal(b.fighters[0].combo, 3); assert.equal(b.fighters[1].juggle, 0);
});

test('declared high attacks miss crouchers and unblockable attacks beat guard', () => {
  for (const level of ['high', 'unblockable'] as const) {
    const move: Move = { ...CHARACTERS[0].moves[0], id: 'test-level', startup: 1, level, hitbox: { x: .8, y: 1, w: 2, h: 2 } };
    const custom = { ...CHARACTERS[0], moves: [move] };
    const b = new Battle([custom, CHARACTERS[1]], defaults()); tick(b, 145); close(b);
    tick(b, 1, input(0, 0, 'LP'), input(1, -1)); tick(b, 8, neutralInput(), input(1, -1));
    if (level === 'high') assert.equal(b.fighters[1].health, CHARACTERS[1].health);
    else assert.ok(b.fighters[1].health < CHARACTERS[1].health);
  }
});

test('30, 60 and 120 FPS render accumulators produce identical 60 Hz combat snapshots', () => {
  const runAtRenderRate = (fps: number): { snapshots: string[]; ticks: number; maxSteps: number; emptyFrames: number } => {
    const b = battle({ mode: 'cpu', difficulty: 'hard' });
    const snapshots: string[] = [];
    let accumulator = 0, ticks = 0, maxSteps = 0, emptyFrames = 0;
    for (let renderFrame = 0; renderFrame < fps * 12; renderFrame++) {
      accumulator += 1 / fps;
      let frameSteps = 0;
      while (accumulator + 1e-10 >= 1 / 60) {
        const player = ticks % 83 === 0 ? input(0, 0, 'SPECIAL')
          : ticks % 47 === 0 ? input(0, -1, 'HP')
          : ticks % 109 === 0 ? input(1, 1)
          : input(ticks % 180 < 95 ? 1 : -1);
        b.step([player, neutralInput()]);
        accumulator -= 1 / 60; ticks++; frameSteps++;
        if (ticks % 60 === 0) snapshots.push(JSON.stringify({
          frame: b.frame, round: b.round, timer: b.timer, phase: b.phase,
          fighters: b.fighters, projectiles: b.projectiles, events: b.drainEvents(),
        }));
      }
      maxSteps = Math.max(maxSteps, frameSteps);
      if (frameSteps === 0) emptyFrames++;
    }
    return { snapshots, ticks, maxSteps, emptyFrames };
  };
  const slow = runAtRenderRate(30), normal = runAtRenderRate(60), fast = runAtRenderRate(120);
  assert.equal(slow.ticks, 720); assert.equal(normal.ticks, 720); assert.equal(fast.ticks, 720);
  assert.equal(slow.maxSteps, 2); assert.equal(normal.maxSteps, 1); assert.equal(fast.emptyFrames, 720);
  assert.equal(normal.snapshots.length, 12);
  assert.deepEqual(slow.snapshots, normal.snapshots); assert.deepEqual(fast.snapshots, normal.snapshots);
});

test('training guard-after accepts a true combo then guards a later attack after hitstun ends', () => {
  const b = battle({ mode: 'training', training: { ...defaults().training, guard: 'after' } });
  close(b); tick(b, 1, input(0, 0, 'LP'));
  until(b, () => b.fighters[0].hitConfirmed);
  const firstHealth = b.fighters[1].health;
  assert.ok(firstHealth < CHARACTERS[1].health, 'The first hit must connect');
  tick(b, 1, input(0, 0, 'MP'));
  until(b, () => b.fighters[0].combo === 2);
  assert.ok(b.fighters[1].health < firstHealth, 'Guard cannot interrupt genuine hitstun');
  until(b, () => !b.fighters[0].move && b.fighters[1].stun === 0 && b.hitstop === 0);
  const comboHealth = b.fighters[1].health;
  close(b); b.drainEvents(); tick(b, 1, input(0, 0, 'LP')); tick(b, 25);
  assert.equal(b.fighters[1].health, comboHealth);
  assert.ok(b.drainEvents().some(event => event.type === 'block'), 'The next separate attack should be guarded');
  b.reset(); close(b); tick(b, 1, input(0, 0, 'LP'));
  until(b, () => b.fighters[1].health < CHARACTERS[1].health);
});

test('air hitstun can recover in midair with brief invulnerability and then land normally', () => {
  const b = battle(); close(b); tick(b, 1, input(0, -1, 'HP'));
  until(b, () => b.fighters[1].state === 'air_hitstun');
  until(b, () => b.fighters[1].state === 'jump');
  assert.ok(b.fighters[1].y > 0); assert.ok(b.fighters[1].invulnerable > 0);
  assert.equal(b.fighters[1].stun, 0);
  until(b, () => b.fighters[1].y === 0);
  assert.equal(b.fighters[1].state, 'idle');
});

test('Monolith Hammerfall ground-bounces once and Avalanche Drive wall-bounces once', () => {
  const ground = battle({}, true); close(ground); tick(ground, 1, input(1, 0, 'HP'));
  tick(ground, 180);
  assert.equal(ground.drainEvents().filter(event => event.text === 'GROUND BOUNCE').length, 1);
  assert.equal(ground.fighters[1].y, 0);
  const wall = battle({}, true); wall.fighters[0].x = 6.5; wall.fighters[1].x = 7.7;
  tick(wall, 1, input(-1, 0, 'SPECIAL'));
  tick(wall, 180);
  assert.equal(wall.drainEvents().filter(event => event.text === 'WALL BOUNCE').length, 1);
  assert.ok(wall.fighters[1].x < 8); assert.equal(wall.fighters[1].y, 0);
});

test('FOX Orbit Fang delivers its advertised ground bounce', () => {
  const b = battle(); close(b); executeMotion(b, '41236', 'HK');
  assert.equal(b.fighters[0].move?.id, 'orbit');
  tick(b, 180);
  assert.equal(b.drainEvents().filter(event => event.text === 'GROUND BOUNCE').length, 1);
});

test('expanded roster fighters load independent move data and land a normal hit', () => {
  assert.equal(CHARACTERS.length,12);
  for(const character of CHARACTERS.slice(2)){
    const b=new Battle([character,CHARACTERS[0]],defaults());
    tick(b,145);close(b);const hp=b.fighters[1].health;
    tick(b,1,input(0,0,'LP'));tick(b,35);
    assert.ok(b.fighters[1].health<hp,`${character.id} must deal damage`);
    assert.notEqual(character.moves,CHARACTERS[character.id==='cow'||character.id==='zombie'?1:0].moves);
    assert.equal(character.moves.filter(m=>m.kind==='super').length,3);
  }
});

test('new fighters select their own signature specials with motions and assist shortcuts',()=>{
 for(const character of CHARACTERS.slice(6)){
  const ids=new Set<string>();
  for(const move of character.moves.filter(m=>m.kind==='special'||m.kind==='super'||m.kind==='command')){
   assert.ok(!ids.has(move.id));ids.add(move.id);
   const b=new Battle([character,CHARACTERS[0]],defaults());tick(b,145);close(b);b.fighters[0].meter=300;
   if(move.command==='[4]6'){tick(b,45,input(-1));tick(b,1,input(1,0,move.button));}
   else executeMotion(b,move.command!,move.button);
   assert.equal(b.fighters[0].move?.id,move.id,`${character.name}: ${move.input}`);
  }
  for(const [x,y,shortcut] of [[0,0,'neutral'],[1,0,'forward'],[-1,0,'back'],[0,-1,'down']] as const){
   const b=new Battle([character,CHARACTERS[0]],defaults());tick(b,145);close(b);tick(b,1,input(x,y,'SPECIAL'));
   assert.equal(b.fighters[0].move?.id,character.moves.find(m=>m.kind==='special'&&m.shortcut===shortcut)?.id,`${character.name}: ${shortcut} assist`);
   const hp=b.fighters[1].health;tick(b,150);
   assert.ok(b.fighters[1].health<hp,`${character.name} ${shortcut} special must connect`);
  }
 }
});

test('new fighter supers connect and consume exactly one, two or three stocks',()=>{
 for(const character of CHARACTERS.slice(6))for(const [x,y,cost] of [[0,0,100],[-1,0,200],[0,-1,300]]){
  const b=new Battle([character,CHARACTERS[0]],defaults());tick(b,145);close(b);b.fighters[0].meter=300;
  tick(b,1,input(x,y,'SUPER'));assert.equal(b.fighters[0].move?.meterCost,cost,character.name);assert.equal(b.fighters[0].meter,300-cost);
  tick(b,180);assert.ok(b.fighters[1].health<CHARACTERS[0].health,`${character.name} level ${cost/100} must deal damage`);
 }
});

test('new fighters keep distinct combat behaviors and private move data',()=>{
 const get=(id:string)=>CHARACTERS.find(c=>c.id===id)!;
 assert.equal(get('fox').name,'FOX');
 assert.ok(get('mira').moves.find(m=>m.id==='mira-triage')!.advance!<0);
 assert.equal(get('nyx').moves.find(m=>m.id==='nyx-sweep')!.level,'low');
 assert.equal(get('nyx').moves.find(m=>m.id==='nyx-wing')!.level,'overhead');
 assert.equal(get('orin').moves.find(m=>m.id==='orin-anvil')!.groundBounce,true);
 assert.equal(get('bastion').moves.find(m=>m.id==='bastion-shell')!.armor,2);
 assert.equal(get('null').moves.find(m=>m.id==='null-lunge')!.wallBounce,true);
 assert.ok(get('pip').moves.find(m=>m.id==='pip-seed')!.projectile!.gravity!>0);
 for(const character of CHARACTERS.slice(6)){
  assert.equal(character.moves.filter(m=>m.kind==='super').length,3);
  assert.equal(character.moves.filter(m=>m.kind==='special').map(m=>m.name).some(name=>CHARACTERS[0].moves.some(m=>m.name===name)),false);
  for(const other of CHARACTERS.filter(c=>c!==character))assert.notEqual(character.moves[0],other.moves[0]);
 }
});
