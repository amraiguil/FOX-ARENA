import { MOTIONS } from '../combat/input-buffer';
import type { Button, ButtonGroup, MoveData, Numpad } from '../combat/types';
import { h } from './dom';

/** Numpad direction -> arrow glyph */
const ARROW: Record<Numpad, string> = { 1: '↙', 2: '↓', 3: '↘', 4: '←', 5: '•', 6: '→', 7: '↖', 8: '↑', 9: '↗' };

function dirChip(n: Numpad, hold = false): HTMLElement {
  return h('span.glyph.glyph-dir', { 'data-hold': hold ? 'true' : undefined, title: hold ? 'hold' : undefined }, ARROW[n]);
}

function buttonChips(b: ButtonGroup): HTMLElement[] {
  const chip = (label: string, kind: 'p' | 'k') => h(`span.glyph.glyph-btn.glyph-${kind}`, {}, label);
  switch (b) {
    case 'P':
      return [chip('P', 'p')];
    case 'K':
      return [chip('K', 'k')];
    case 'PP':
      return [chip('P', 'p'), chip('P', 'p')];
    case 'KK':
      return [chip('K', 'k'), chip('K', 'k')];
    case 'THROW':
      return [chip('LP', 'p'), chip('LK', 'k')];
    default:
      return [chip(b, b.endsWith('P') ? 'p' : 'k')];
  }
}

/** Visual input command (arrows + buttons) for a move. */
export function commandGlyphs(m: MoveData): HTMLElement {
  const parts: HTMLElement[] = [];
  if (m.stance === 'air' || m.air) parts.push(h('span.glyph-note', {}, 'In air'));
  if (m.motion === 'charge46') parts.push(dirChip(4, true), dirChip(6));
  else if (m.motion === 'charge28') parts.push(dirChip(2, true), dirChip(8));
  else if (m.motion !== 'none') for (const n of MOTIONS[m.motion]) parts.push(dirChip(n));
  if (m.dir) parts.push(dirChip(m.dir));
  else if (m.stance === 'crouch') parts.push(dirChip(2));
  parts.push(h('span.glyph-plus', { 'aria-hidden': 'true' }, '+'), ...buttonChips(m.button));
  return h('span.cmd', { 'aria-label': describe(m) }, ...parts);
}

/** Simple inline glyph strip from numpad directions + a button label. */
/** Two buttons pressed together, e.g. MP + MK, optionally after directions. */
export function buttonPair(a: Button, b: Button, dirs: Numpad[] = []): HTMLElement {
  const chip = (x: Button) => h(`span.glyph.glyph-btn.glyph-${x.endsWith('P') ? 'p' : 'k'}`, {}, x);
  return h('span.cmd', {}, ...dirs.map((n) => dirChip(n)), ...(dirs.length ? [h('span.glyph-plus', { 'aria-hidden': 'true' }, '+')] : []), chip(a), chip(b));
}

export function glyphStrip(dirs: Numpad[], button?: ButtonGroup, hold = false): HTMLElement {
  const parts: HTMLElement[] = dirs.map((n, i) => dirChip(n, hold && i === 0));
  if (button) parts.push(h('span.glyph-plus', { 'aria-hidden': 'true' }, '+'), ...buttonChips(button));
  return h('span.cmd', {}, ...parts);
}

function describe(m: MoveData): string {
  const words: Record<Numpad, string> = { 1: 'down-back', 2: 'down', 3: 'down-forward', 4: 'back', 5: 'neutral', 6: 'forward', 7: 'up-back', 8: 'up', 9: 'up-forward' };
  const dirs = m.motion === 'charge46' ? ['hold back', 'forward'] : m.motion === 'charge28' ? ['hold down', 'up'] : m.motion === 'none' ? [] : MOTIONS[m.motion].map((n) => words[n]);
  return `${dirs.join(', ')}${dirs.length ? ', then ' : ''}${m.button === 'P' ? 'any punch' : m.button === 'K' ? 'any kick' : m.button}`;
}
