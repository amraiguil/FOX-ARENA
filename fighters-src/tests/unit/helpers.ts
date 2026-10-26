import { CombatSystem } from '../../src/combat/combat-system';
import type { GameEvent } from '../../src/combat/events';
import { numpadToBits } from '../../src/combat/input-buffer';
import { BUTTON_BITS, type Button, type CharacterDef, type MoveData, type Numpad } from '../../src/combat/types';
import { getCharacter } from '../../src/characters/character-registry';

/** World with both fighters idle, `gap` metres apart, P1 on the left. */
export function world(a: string | CharacterDef = 'fox', b: string | CharacterDef = 'fox', gap = 2.8): CombatSystem {
  const ca = typeof a === 'string' ? getCharacter(a) : a;
  const cb = typeof b === 'string' ? getCharacter(b) : b;
  const w = new CombatSystem(ca, cb, { stageHalfWidth: 8, maxSeparation: 7, startSeparation: gap });
  for (const f of w.fighters) {
    f.state = 'intro';
    f.setState('idle');
  }
  return w;
}

export function place(w: CombatSystem, x0: number, x1: number): void {
  w.fighters[0].x = x0;
  w.fighters[1].x = x1;
  w.fighters[0].facing = x1 > x0 ? 1 : -1;
  w.fighters[1].facing = x1 > x0 ? -1 : 1;
}

/** Run frames; p0/p1 are per-frame input arrays (missing = neutral). Returns all events. */
export function run(w: CombatSystem, frames: number, p0: number[] = [], p1: number[] = []): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < frames; i++) all.push(...w.step([p0[i] ?? 0, p1[i] ?? 0]));
  return all;
}

/** Per-frame bits for a motion + button, as a player facing `facing` would input it. */
export function motionFrames(seq: Numpad[], button: number, facing: 1 | -1, hold = 2): number[] {
  const out: number[] = [];
  seq.forEach((n, i) => {
    for (let k = 0; k < hold; k++) out.push(numpadToBits(n, facing) | (i === seq.length - 1 && k === 0 ? button : 0));
  });
  out.push(0);
  return out;
}

const SEQ: Record<string, Numpad[]> = {
  '236': [2, 3, 6],
  '214': [2, 1, 4],
  '623': [6, 2, 3],
  '421': [4, 2, 1],
  '41236': [4, 1, 2, 3, 6],
  '63214': [6, 3, 2, 1, 4],
  '236236': [2, 3, 6, 2, 3, 6],
  '214214': [2, 1, 4, 2, 1, 4],
};

export function buttonBits(m: MoveData): number {
  const b = m.button;
  if (b === 'P') return BUTTON_BITS.HP;
  if (b === 'K') return BUTTON_BITS.HK;
  if (b === 'THROW') return BUTTON_BITS.LP | BUTTON_BITS.LK;
  if (b === 'PP') return BUTTON_BITS.LP | BUTTON_BITS.MP;
  if (b === 'KK') return BUTTON_BITS.LK | BUTTON_BITS.MK;
  return BUTTON_BITS[b as Button];
}

/** Full input sequence that performs `m` (charge, motion, air) for a fighter facing `facing`. */
export function inputsFor(m: MoveData, facing: 1 | -1): number[] {
  const btn = buttonBits(m);
  let frames: number[] = [];
  if (m.air) {
    frames.push(numpadToBits(8, facing));
    for (let i = 0; i < 14; i++) frames.push(0);
  }
  if (m.motion === 'charge46') {
    for (let i = 0; i < 44; i++) frames.push(numpadToBits(4, facing));
    frames.push(numpadToBits(6, facing) | btn, numpadToBits(6, facing), 0);
  } else if (m.motion === 'charge28') {
    for (let i = 0; i < 44; i++) frames.push(numpadToBits(1, facing));
    frames.push(numpadToBits(8, facing) | btn, 0);
  } else if (m.motion === 'none') {
    frames.push(btn, 0);
  } else {
    frames = frames.concat(motionFrames(SEQ[m.motion], btn, facing));
  }
  return frames;
}
