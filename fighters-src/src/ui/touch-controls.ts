import { IN } from '../combat/types';
import type { InputManager } from '../engine/input';
import { h } from './dom';

/** On-screen stick + six buttons for phones and tablets (player 1). */
export function touchControls(input: InputManager, onPause: () => void): HTMLElement {
  const stick = h('div.touch-stick', {}, h('div.touch-knob'));
  const pad = h('div.touch-buttons');
  const btns: Array<[string, number]> = [
    ['LP', IN.LP],
    ['MP', IN.MP],
    ['HP', IN.HP],
    ['LK', IN.LK],
    ['MK', IN.MK],
    ['HK', IN.HK],
  ];
  let dirBits = 0;
  let btnBits = 0;
  const apply = () => (input.touchBits = dirBits | btnBits);
  for (const [label, bit] of btns) {
    const b = h('button.touch-btn', { 'aria-label': label }, label);
    const down = (e: Event) => {
      e.preventDefault();
      btnBits |= bit;
      b.classList.add('on');
      apply();
    };
    const up = (e: Event) => {
      e.preventDefault();
      btnBits &= ~bit;
      b.classList.remove('on');
      apply();
    };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
    pad.append(b);
  }
  const knob = stick.firstElementChild as HTMLElement;
  let active: number | null = null;
  const move = (e: PointerEvent) => {
    const r = stick.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    knob.style.transform = `translate(${Math.max(-1, Math.min(1, dx)) * 30}px, ${Math.max(-1, Math.min(1, dy)) * 30}px)`;
    dirBits = 0;
    if (dx < -0.35) dirBits |= IN.LEFT;
    if (dx > 0.35) dirBits |= IN.RIGHT;
    if (dy < -0.45) dirBits |= IN.UP;
    if (dy > 0.45) dirBits |= IN.DOWN;
    apply();
  };
  stick.addEventListener('pointerdown', (e) => {
    active = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    move(e);
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === active) move(e);
  });
  const release = () => {
    active = null;
    dirBits = 0;
    knob.style.transform = '';
    apply();
  };
  stick.addEventListener('pointerup', release);
  stick.addEventListener('pointercancel', release);
  return h('div.touch-controls', {}, stick, pad, h('button.touch-pause', { 'aria-label': 'Pause', onclick: onPause }, 'II'));
}
