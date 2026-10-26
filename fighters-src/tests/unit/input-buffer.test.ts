import { describe, expect, it } from 'vitest';
import { InputBuffer, numpadToBits, toNumpad } from '../../src/combat/input-buffer';
import { IN, type Numpad } from '../../src/combat/types';

function feed(buf: InputBuffer, seq: Array<[Numpad, number?]>, facing: 1 | -1 = 1, hold = 2) {
  for (const [n, btn] of seq) for (let i = 0; i < hold; i++) buf.push(numpadToBits(n, facing) | (i === 0 ? btn ?? 0 : 0), facing);
}

describe('directional input recognition', () => {
  it('converts raw bits to numpad relative to facing', () => {
    expect(toNumpad(IN.RIGHT, 1)).toBe(6);
    expect(toNumpad(IN.RIGHT, -1)).toBe(4);
    expect(toNumpad(IN.DOWN | IN.RIGHT, 1)).toBe(3);
    expect(toNumpad(IN.DOWN | IN.LEFT, 1)).toBe(1);
    expect(toNumpad(IN.UP | IN.LEFT, -1)).toBe(9);
    expect(toNumpad(0, 1)).toBe(5);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9] as Numpad[]) for (const f of [1, -1] as const) expect(toNumpad(numpadToBits(n, f), f)).toBe(n);
  });

  it('recognises quarter-circle forward (236) on either side', () => {
    for (const f of [1, -1] as const) {
      const b = new InputBuffer();
      feed(b, [[2], [3], [6, IN.HP]], f);
      const ago = b.freshPress('HP', 6);
      expect(ago).toBeGreaterThanOrEqual(0);
      expect(b.hasMotion('236', f, ago)).toBe(true);
      expect(b.hasMotion('214', f, ago)).toBe(false);
    }
  });

  it('recognises dragon punch (623) and quarter-circle back (214)', () => {
    const b = new InputBuffer();
    feed(b, [[6], [2], [3, IN.LP]]);
    expect(b.hasMotion('623', 1, b.freshPress('LP', 6))).toBe(true);
    const c = new InputBuffer();
    feed(c, [[2], [1], [4, IN.LK]]);
    expect(c.hasMotion('214', 1, c.freshPress('LK', 6))).toBe(true);
    expect(c.hasMotion('236', 1, c.freshPress('LK', 6))).toBe(false);
  });

  it('recognises double quarter-circle super motion and half circles', () => {
    const b = new InputBuffer();
    feed(b, [[2], [3], [6], [2], [3], [6, IN.HP]]);
    expect(b.hasMotion('236236', 1, b.freshPress('HP', 6))).toBe(true);
    const c = new InputBuffer();
    feed(c, [[6], [3], [2], [1], [4, IN.MP]]);
    expect(c.hasMotion('63214', 1, c.freshPress('MP', 6))).toBe(true);
  });

  it('rejects motions that are too slow', () => {
    const b = new InputBuffer();
    feed(b, [[2], [5], [6, IN.HP]], 1, 24);
    expect(b.hasMotion('236', 1, b.freshPress('HP', 6))).toBe(false);
  });

  it('every special is two directions then the key', () => {
    const b = new InputBuffer();
    feed(b, [[2], [6, IN.HP]]);
    expect(b.hasMotion('236', 1, b.freshPress('HP', 6))).toBe(true);
    expect(b.hasMotion('623', 1, b.freshPress('HP', 6))).toBe(false);
    const dp = new InputBuffer();
    feed(dp, [[6], [2, IN.HP]]);
    expect(dp.hasMotion('623', 1, dp.freshPress('HP', 6))).toBe(true);
    expect(dp.hasMotion('236', 1, dp.freshPress('HP', 6))).toBe(false);
  });

  it('walking forward, then down, forward + P reads as down-forward (the last motion wins)', () => {
    const b = new InputBuffer();
    feed(b, [[6], [2], [6, IN.HP]]);
    const at = b.freshPress('HP', 6);
    expect(b.motionOnset('236', 1, at)).toBeGreaterThanOrEqual(0);
    expect(b.motionOnset('236', 1, at)).toBeLessThan(b.motionOnset('623', 1, at));
  });

  it('three punches together are the super chord, three kicks the climax chord', () => {
    const b = new InputBuffer();
    b.push(IN.LP | IN.MP | IN.HP, 1);
    expect(b.allThree('P')).toBe(true);
    expect(b.allThree('K')).toBe(false);
    const k = new InputBuffer();
    k.push(IN.LK, 1);
    k.push(IN.LK | IN.MK | IN.HK, 1);
    expect(k.allThree('K')).toBe(true);
    const two = new InputBuffer();
    two.push(IN.LP | IN.MP, 1);
    expect(two.allThree('P')).toBe(false);
  });

  it('rejects a motion when the button comes long after it', () => {
    const b = new InputBuffer();
    feed(b, [[2], [3], [6]]);
    for (let i = 0; i < 14; i++) b.push(0, 1);
    b.push(IN.HP, 1);
    expect(b.hasMotion('236', 1, b.freshPress('HP', 6))).toBe(false);
  });

  it('former charge moves are plain two-step inputs (no holding)', () => {
    const ok = new InputBuffer();
    ok.push(numpadToBits(4, 1), 1);
    ok.push(numpadToBits(4, 1), 1);
    ok.push(numpadToBits(6, 1) | IN.HP, 1);
    expect(ok.hasMotion('charge46', 1, 0)).toBe(true);
    const dp = new InputBuffer();
    dp.push(numpadToBits(6, 1), 1);
    dp.push(numpadToBits(2, 1) | IN.HP, 1);
    expect(dp.hasMotion('charge28', 1, 0)).toBe(true);
  });

  it('buffers presses and consumes them once', () => {
    const b = new InputBuffer();
    b.push(IN.LP, 1);
    b.push(IN.LP, 1);
    b.push(0, 1);
    expect(b.freshPress('LP')).toBe(2);
    b.consume('LP');
    expect(b.freshPress('LP')).toBe(-1);
    for (let i = 0; i < 6; i++) b.push(0, 1);
    b.push(IN.MP, 1);
    expect(b.freshPress('MP')).toBe(0);
  });

  it('detects dashes and super jumps', () => {
    const b = new InputBuffer();
    feed(b, [[6], [5], [6]], 1, 2);
    // last frame must be a fresh 6 after neutral
    const c = new InputBuffer();
    c.push(numpadToBits(6, 1), 1);
    c.push(0, 1);
    c.push(0, 1);
    c.push(numpadToBits(6, 1), 1);
    expect(c.doubleTap(6, 1)).toBe(true);
    const d = new InputBuffer();
    d.push(numpadToBits(2, 1), 1);
    d.push(numpadToBits(8, 1), 1);
    expect(d.superJumpInput(1)).toBe(true);
  });

  it('detects LP+LK throw input', () => {
    const b = new InputBuffer();
    b.push(IN.LP | IN.LK, 1);
    expect(b.pressedInGroup('THROW')).toBe('LP');
  });
});
