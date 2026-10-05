import type { Button, CharacterDef, InputFrame, Move } from '../types';

interface DirectionEntry { direction: number; frame: number; duration: number }
interface ButtonEntry { button: Button; frame: number; direction: number }
const BUTTON_PRIORITY: Button[] = ['SUPER', 'THROW', 'SPECIAL', 'HK', 'HP', 'MK', 'MP', 'LK', 'LP', 'TAUNT'];
const ARROWS: Record<number, string> = { 1: '↙', 2: '↓', 3: '↘', 4: '←', 5: '·', 6: '→', 7: '↖', 8: '↑', 9: '↗' };

export function directionOf(input: InputFrame, facing: number): number {
  return 5 + Math.sign(input.x) * facing + Math.sign(input.y) * 3;
}

/** Direction transitions keep neutral entries: 22 and 66 require separate taps. */
export class MotionBuffer {
  directions: DirectionEntry[] = [];
  pending: ButtonEntry[] = [];
  history: string[] = [];
  lastDirection = 5;
  lastDown = -1000;
  lastUp = -1000;
  lastThrow = -1000;
  dash: 1 | -1 | 0 = 0;
  private previousHeld: Button[] = [];
  private lastDash = -1000;
  private chargeBack = 0;
  private chargeDown = 0;
  private backRelease = -1000;
  private downRelease = -1000;
  private backCharged = false;
  private downCharged = false;

  push(input: InputFrame, facing: number, frame: number, negativeEdge: boolean, buffer: number): void {
    const direction = directionOf(input, facing);
    this.dash = 0;
    const back = direction === 1 || direction === 4 || direction === 7;
    const down = direction <= 3;
    if (back) this.chargeBack++;
    else if (this.chargeBack > 0) { this.backCharged = this.chargeBack >= 40; this.backRelease = frame; this.chargeBack = 0; }
    if (down) { this.chargeDown++; this.lastDown = frame; }
    else if (this.chargeDown > 0) { this.downCharged = this.chargeDown >= 40; this.downRelease = frame; this.chargeDown = 0; }
    if (direction !== this.lastDirection || this.directions.length === 0) {
      this.directions.push({ direction, frame, duration: 1 });
      if (direction !== 5) this.record(ARROWS[direction]);
      if (direction >= 7) this.lastUp = frame;
      if ((direction === 6 || direction === 4) && frame - this.lastDash > 16) {
        const previous = this.directions.slice(0, -1).reverse().find(d => d.direction !== 5);
        if (previous?.direction === direction && frame - previous.frame <= 15) {
          this.dash = direction === 6 ? 1 : -1;
          this.lastDash = frame;
        }
      }
      this.lastDirection = direction;
    } else this.directions[this.directions.length - 1].duration++;
    if (this.directions.length > 100) this.directions.splice(0, this.directions.length - 100);
    let pressed = input.pressed.slice();
    if (negativeEdge) for (const button of this.previousHeld) {
      if (!input.held.includes(button) && !pressed.includes(button)) pressed.push(button);
    }
    if ((input.held.includes('LP') && input.held.includes('LK') && pressed.some(b => b === 'LP' || b === 'LK')) || (pressed.includes('LP') && pressed.includes('LK'))) {
      pressed = pressed.filter(b => b !== 'LP' && b !== 'LK');
      pressed.push('THROW');
    }
    for (const button of pressed) {
      this.pending.push({ button, frame, direction });
      this.record(button);
      if (button === 'THROW') this.lastThrow = frame;
    }
    this.previousHeld = input.held.slice();
    this.pending = this.pending.filter(b => frame - b.frame <= Math.max(1, buffer));
  }

  private record(value: string): void { this.history.unshift(value); if (this.history.length > 18) this.history.length = 18; }

  matches(command: string, frame: number, leniency: number): boolean {
    if (command.startsWith('[')) {
      const hold = command[1], finish = Number(command[3]);
      const charged = hold === '4' ? this.backCharged : this.downCharged;
      const released = hold === '4' ? this.backRelease : this.downRelease;
      const terminal = [...this.directions].reverse().find(d => d.frame <= frame)?.direction;
      return charged && frame - released <= Math.max(4, leniency) && terminal === finish;
    }
    const sequence = command.split('').map(Number);
    const entries = this.directions.filter(d => d.frame <= frame && d.direction !== 5);
    if (!entries.length) return false;
    if (sequence.length === 1) return entries[entries.length - 1].direction === sequence[0] && this.lastDirection === sequence[0];
    if (entries[entries.length - 1].direction !== sequence[sequence.length - 1]) return false;
    // Match from the button backwards. Extra cardinal directions are tolerated,
    // while both diagonals and direction order are required for real motions.
    const gap = Math.max(4, Math.min(30, leniency));
    let cursor = entries.length - 1;
    let nextFrame = frame;
    for (let i = sequence.length - 1; i >= 0; i--) {
      let found = false;
      while (cursor >= 0) {
        const entry = entries[cursor--];
        const end = entry.frame + entry.duration - 1;
        if (nextFrame - end > gap) return false;
        if (entry.direction === sequence[i]) { nextFrame = entry.frame; found = true; break; }
      }
      if (!found) return false;
    }
    return frame - nextFrame <= gap * sequence.length;
  }

  select(character: CharacterDef, airborne: boolean, crouching: boolean, meter: number, frame: number, leniency: number, allowed?: (move: Move) => boolean): { move: Move; pressed: number } | null {
    const candidates: { move: Move; pressed: number; rank: number }[] = [];
    for (const press of this.pending) {
      const shortcut = press.direction <= 3 ? 'down' : press.direction >= 7 ? 'up' : press.direction === 4 ? 'back' : press.direction === 6 ? 'forward' : 'neutral';
      for (const move of character.moves) {
        if (move.meterCost > meter || (allowed && !allowed(move))) continue;
        if (airborne && move.posture !== 'air' && move.posture !== 'any') continue;
        if (!airborne && move.posture === 'air') continue;
        const simple = press.button === 'SPECIAL' && move.kind === 'special' && move.shortcut === shortcut;
        const superShortcut = press.button === 'SUPER' && move.kind === 'super' && (move.shortcut === shortcut || shortcut === 'forward' && move.shortcut === 'neutral' || shortcut === 'up' && move.shortcut === 'neutral');
        if (!simple && !superShortcut) {
          if (move.button !== press.button) continue;
          if (move.command) { if (!this.matches(move.command, press.frame, leniency)) continue; }
          else if (move.kind === 'normal' && move.button !== 'TAUNT' && move.posture !== (airborne ? 'air' : crouching ? 'crouch' : 'stand')) continue;
        }
        candidates.push({ move, pressed: press.frame, rank: (move.priority ?? 0) * 100 - BUTTON_PRIORITY.indexOf(press.button) });
      }
    }
    candidates.sort((a, b) => b.rank - a.rank || b.pressed - a.pressed);
    return candidates[0] ?? null;
  }

  consume(frame: number): void {
    this.pending = this.pending.filter(b => b.frame > frame);
    this.backCharged = false;
    this.downCharged = false;
    // A used motion cannot be recycled by a later unrelated button press.
    this.directions = this.directions.filter(d => d.frame >= frame);
  }
}
