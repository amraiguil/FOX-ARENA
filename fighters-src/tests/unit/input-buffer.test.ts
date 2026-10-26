import { describe, expect, it } from 'vitest';
import { CHARGE_FRAMES, InputBuffer, numpadToBits, toNumpad } from '../../src/combat/input-buffer';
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
    feed(b, [[2], [3], [6, IN.HP]], 1, 12);
    expect(b.hasMotion('236', 1, b.freshPress('HP', 6))).toBe(false);
  });

  it('rejects a motion when the button comes long after it', () => {
    const b = new InputBuffer();
    feed(b, [[2], [3], [6]]);
    for (let i = 0; i < 14; i++) b.push(0, 1);
    b.push(IN.HP, 1);
    expect(b.hasMotion('236', 1, b.freshPress('HP', 6))).toBe(false);
  });

  it('recognises charge commands only after a full charge', () => {
    const ok = new InputBuffer();
    for (let i = 0; i < CHARGE_FRAMES + 2; i++) ok.push(numpadToBits(4, 1), 1);
    ok.push(numpadToBits(6, 1) | IN.HP, 1);
    expect(ok.hasMotion('charge46', 1, 0)).toBe(true);
    const short = new InputBuffer();
    for (let i = 0; i < 10; i++) short.push(numpadToBits(4, 1), 1);
    short.push(numpadToBits(6, 1) | IN.HP, 1);
    expect(short.hasMotion('charge46', 1, 0)).toBe(false);
    const up = new InputBuffer();
    for (let i = 0; i < CHARGE_FRAMES + 2; i++) up.push(numpadToBits(2, 1), 1);
    up.push(numpadToBits(8, 1) | IN.HP, 1);
    expect(up.hasMotion('charge28', 1, 0)).toBe(true);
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
