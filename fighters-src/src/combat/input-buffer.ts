import { BUTTON_BITS, IN, type Button, type ButtonGroup, type MotionId, type Numpad, KICKS, PUNCHES } from './types';

/** Convert a raw input bitmask to numpad notation relative to the fighter's facing (+1 right, -1 left). */
export function toNumpad(bits: number, facing: 1 | -1): Numpad {
  const up = (bits & IN.UP) !== 0;
  const down = (bits & IN.DOWN) !== 0 && !up;
  const l = (bits & IN.LEFT) !== 0;
  const r = (bits & IN.RIGHT) !== 0;
  let h = 0;
  if (l !== r) h = r ? 1 : -1;
  h *= facing; // +1 forward, -1 back
  const v = up ? 1 : down ? -1 : 0;
  return (5 + h + v * 3) as Numpad;
}

/** Build a raw bitmask from a numpad direction for a given facing (used by the CPU and tests). */
export function numpadToBits(n: Numpad, facing: 1 | -1): number {
  let bits = 0;
  const col = ((n - 1) % 3) - 1; // -1 back, 0, +1 forward
  const row = Math.floor((n - 1) / 3) - 1; // -1 down, 0, +1 up
  if (row > 0) bits |= IN.UP;
  if (row < 0) bits |= IN.DOWN;
  const worldH = col * facing;
  if (worldH > 0) bits |= IN.RIGHT;
  if (worldH < 0) bits |= IN.LEFT;
  return bits;
}

/**
 * Every special is two directions then one attack key (e.g. down, forward + punch).
 * The motion ids keep their classic names; the input they ask for is the two-step version.
 * Supers and climax supers are not motions at all: they are three-key chords (see InputBuffer.allThree).
 */
export const MOTIONS: Record<Exclude<MotionId, 'none' | 'charge46' | 'charge28'>, Numpad[]> = {
  '236': [2, 6],
  '214': [2, 4],
  '623': [6, 2],
  '421': [4, 2],
  '41236': [4, 6],
  '63214': [6, 4],
  '236236': [2, 6],
  '214214': [2, 4],
  '22': [2, 2],
};

/** The two directions a motion asks for (charge moves became plain two-step inputs). */
export function motionSteps(m: MotionId): Numpad[] {
  if (m === 'none') return [];
  if (m === 'charge46') return [4, 6];
  if (m === 'charge28') return [6, 2];
  return MOTIONS[m];
}

/** does numpad direction n include the cardinal direction c (2 down, 4 back, 6 forward, 8 up)? */
function hasDir(n: Numpad, c: Numpad): boolean {
  if (c === 2) return n === 1 || n === 2 || n === 3;
  if (c === 8) return n === 7 || n === 8 || n === 9;
  if (c === 4) return n === 1 || n === 4 || n === 7;
  if (c === 6) return n === 3 || n === 6 || n === 9;
  return n === c;
}

/** Frames allowed for a whole motion, by length */
const MOTION_WINDOW: Record<number, number> = { 2: 20, 3: 18, 5: 26, 6: 40 };
/** last direction of the motion must happen this close to the button press */
const MOTION_TO_BUTTON = 10;
export const CHARGE_FRAMES = 36;
const CHARGE_GRACE = 8;
/** a button press stays "fresh" this many frames (input buffering for links/cancels) */
export const PRESS_BUFFER = 4;

const HISTORY = 64;

/**
 * Per-fighter input history with motion/charge recognition.
 * Pure logic - used identically by human players and the CPU.
 */
export class InputBuffer {
  private raw = new Int32Array(HISTORY);
  private head = -1; // index of latest frame
  private count = 0;
  backCharge = 0;
  downCharge = 0;
  private backChargeHeldUntil = -999;
  private downChargeHeldUntil = -999;
  private frame = 0;
  private consumedAt = new Map<Button, number>();
  /** frame the last three-key chord was used (a chord can only fire once) */
  private chordAt = -1e9;

  reset(): void {
    this.raw.fill(0);
    this.head = -1;
    this.count = 0;
    this.backCharge = 0;
    this.downCharge = 0;
    this.backChargeHeldUntil = -999;
    this.downChargeHeldUntil = -999;
    this.frame = 0;
    this.chordAt = -1e9;
    this.consumedAt.clear();
  }

  push(bits: number, facing: 1 | -1): void {
    this.head = (this.head + 1) % HISTORY;
    this.raw[this.head] = bits;
    this.count = Math.min(this.count + 1, HISTORY);
    this.frame++;
    const n = toNumpad(bits, facing);
    // charge tracking (relative to current facing)
    if (n === 1 || n === 4 || n === 7) {
      this.backCharge++;
      this.backChargeHeldUntil = this.frame;
    } else if (this.frame - this.backChargeHeldUntil > CHARGE_GRACE) {
      this.backCharge = 0;
    }
    if (n === 1 || n === 2 || n === 3) {
      this.downCharge++;
      this.downChargeHeldUntil = this.frame;
    } else if (this.frame - this.downChargeHeldUntil > CHARGE_GRACE) {
      this.downCharge = 0;
    }
  }

  /** raw bits `ago` frames back (0 = this frame) */
  at(ago: number): number {
    if (ago >= this.count) return 0;
    return this.raw[(this.head - ago + HISTORY * 2) % HISTORY];
  }

  current(): number {
    return this.at(0);
  }

  held(bit: number): boolean {
    return (this.at(0) & bit) !== 0;
  }

  /** button went down `ago` frames back */
  pressedAgo(btn: Button, ago: number): boolean {
    const b = BUTTON_BITS[btn];
    return (this.at(ago) & b) !== 0 && (this.at(ago + 1) & b) === 0;
  }

  /** frames since the most recent (unconsumed) press of btn within the buffer, or -1 */
  freshPress(btn: Button, buffer = PRESS_BUFFER): number {
    for (let i = 0; i < buffer; i++) {
      if (this.pressedAgo(btn, i)) {
        const c = this.consumedAt.get(btn);
        if (c !== undefined && c >= this.frame - i) return -1;
        return i;
      }
    }
    return -1;
  }

  consume(btn: Button): void {
    this.consumedAt.set(btn, this.frame);
  }

  consumeAll(): void {
    for (const b of [...PUNCHES, ...KICKS]) this.consumedAt.set(b, this.frame);
  }

  /** returns the strongest freshly pressed button in a group, e.g. 'P' -> HP>MP>LP */
  pressedInGroup(group: ButtonGroup, buffer = PRESS_BUFFER): Button | null {
    const list: Button[] =
      group === 'P' || group === 'PP' ? [...PUNCHES].reverse() : group === 'K' || group === 'KK' ? [...KICKS].reverse() : group === 'THROW' ? ['LP'] : [group as Button];
    if (group === 'THROW') {
      // LP + LK within 3 frames of each other
      const a = this.freshPress('LP', buffer);
      const b = this.freshPress('LK', buffer);
      if (a >= 0 && b >= 0 && Math.abs(a - b) <= 3) return 'LP';
      return null;
    }
    for (const b of list) if (this.freshPress(b, buffer) >= 0) return b;
    return null;
  }

  /** both buttons freshly pressed within `slack` frames of each other (KOF-style two-button inputs) */
  pair(a: Button, b: Button, buffer = PRESS_BUFFER, slack = 3): boolean {
    const x = this.freshPress(a, buffer);
    const y = this.freshPress(b, buffer);
    return x >= 0 && y >= 0 && Math.abs(x - y) <= slack;
  }

  /**
   * All three buttons of a group pressed together: U+I+O = super, J+K+L = climax super.
   * Real key presses land a frame or two apart, and the first key may already have started a
   * normal; the chord ignores that (it may cancel the normal's first frames) but fires only once.
   */
  allThree(group: 'P' | 'K', buffer = PRESS_BUFFER, slack = 6): boolean {
    const list = group === 'P' ? PUNCHES : KICKS;
    const ago: number[] = [];
    for (const b of list) {
      let found = -1;
      for (let i = 0; i < buffer + slack; i++) {
        if (this.pressedAgo(b, i)) {
          found = i;
          break;
        }
      }
      if (found < 0 || this.frame - found <= this.chordAt) return false;
      ago.push(found);
    }
    return Math.max(...ago) - Math.min(...ago) <= slack && Math.min(...ago) <= buffer;
  }

  consumeChord(): void {
    this.chordAt = this.frame;
    this.consumeAll();
  }

  /** at least two buttons of a group ('P' or 'K') freshly pressed together (EX / climax inputs) */
  twoOf(group: 'P' | 'K', buffer = PRESS_BUFFER, slack = 3): boolean {
    const list = group === 'P' ? PUNCHES : KICKS;
    const ago = list.map((b) => this.freshPress(b, buffer)).filter((x) => x >= 0);
    return ago.length >= 2 && Math.max(...ago) - Math.min(...ago) <= slack;
  }

  numpadAgo(ago: number, facing: 1 | -1): Numpad {
    return toNumpad(this.at(ago), facing);
  }

  /**
   * Does the history contain `motion`, completed within the motion window and with
   * its last direction no more than MOTION_TO_BUTTON frames before `pressAgo`?
   */
  hasMotion(motion: MotionId, facing: 1 | -1, pressAgo = 0): boolean {
    return this.motionOnset(motion, facing, pressAgo) >= 0;
  }

  /**
   * Two-step motion check. Returns how many frames ago the SECOND direction started (smaller =
   * more recent), or -1. The first direction must have been held on its own just before that,
   * and the second must still be held (or have been released only a few frames) at the press.
   * The onset lets the caller prefer the motion the player finished last (e.g. walking forward,
   * then down, forward + P is down-forward, not forward-down).
   */
  motionOnset(motion: MotionId, facing: 1 | -1, pressAgo = 0): number {
    if (motion === 'none') return pressAgo;
    const seq = motionSteps(motion);
    if (motion === '22') return this.legacyMotion(MOTIONS['22'], facing, pressAgo) ? pressAgo : -1;
    const [a, b] = seq;
    // the second direction, held at (or just before) the press
    let at = -1;
    for (let ago = pressAgo; ago <= pressAgo + MOTION_TO_BUTTON && ago < this.count; ago++) {
      if (hasDir(this.numpadAgo(ago, facing), b)) {
        at = ago;
        break;
      }
    }
    if (at < 0) return -1;
    // walk back to where that hold began
    let onset = at;
    while (onset + 1 < this.count && hasDir(this.numpadAgo(onset + 1, facing), b)) onset++;
    // the second direction must be fresh: holding it for a long time is walking / crouching, not a special
    if (onset - pressAgo > MOTION_WINDOW[2]) return -1;
    // the hold may start on the diagonal between the two (down-forward for down, forward): on a
    // slow frame the two arrow presses can land in the same sample
    if (hasDir(this.numpadAgo(onset, facing), a)) return onset;
    // otherwise the first direction on its own, within the motion window
    const window = MOTION_WINDOW[2];
    for (let ago = onset + 1; ago < Math.min(this.count, onset + 1 + window); ago++) {
      const n = this.numpadAgo(ago, facing);
      if (hasDir(n, a) && !hasDir(n, b)) return onset;
    }
    return -1;
  }

  private legacyMotion(seq: Numpad[], facing: 1 | -1, pressAgo: number): boolean {
    const motion = '22';
    const window = MOTION_WINDOW[seq.length] ?? 24;
    // walk backwards matching the sequence from its last element
    let idx = seq.length - 1;
    let lastMatchAgo = -1;
    for (let ago = pressAgo; ago < Math.min(this.count, pressAgo + window); ago++) {
      const n = this.numpadAgo(ago, facing);
      if (n === seq[idx] || (motion === '22' && seq[idx] === 5 && n !== 2 && n !== 1 && n !== 3)) {
        if (idx === seq.length - 1) {
          lastMatchAgo = ago;
          if (lastMatchAgo - pressAgo > MOTION_TO_BUTTON) return false;
        }
        idx--;
        if (idx < 0) return true;
      }
    }
    return false;
  }

  /** down then up quickly = super jump */
  superJumpInput(facing: 1 | -1): boolean {
    const n0 = this.numpadAgo(0, facing);
    if (n0 < 7) return false;
    for (let ago = 1; ago < 10; ago++) {
      const n = this.numpadAgo(ago, facing);
      if (n === 1 || n === 2 || n === 3) return true;
      if (n >= 7) continue;
    }
    return false;
  }

  /** forward or back tapped twice (dash) */
  doubleTap(dir: 4 | 6, facing: 1 | -1): boolean {
    // pattern: dir (now, newly) ... neutral ... dir within 12 frames
    if (this.numpadAgo(0, facing) !== dir || this.numpadAgo(1, facing) === dir) return false;
    let sawNeutral = false;
    for (let ago = 1; ago < 14; ago++) {
      const n = this.numpadAgo(ago, facing);
      if (n === dir && sawNeutral) return true;
      if (n !== dir) sawNeutral = true;
      if (n !== 5 && n !== dir) return false;
    }
    return false;
  }
}

/** Human-readable command notation used by the move list */
export function motionLabel(m: MotionId): string {
  switch (m) {
    case 'none':
      return '';
    case '236':
    case '236236':
      return '↓→';
    case '214':
    case '214214':
      return '↓←';
    case '623':
    case 'charge28':
      return '→↓';
    case '421':
      return '←↓';
    case '41236':
    case 'charge46':
      return '←→';
    case '63214':
      return '→←';
    case '22':
      return '↓↓';
  }
}

export function buttonLabel(b: ButtonGroup): string {
  switch (b) {
    case 'P':
      return 'P';
    case 'K':
      return 'K';
    case 'PP':
      return 'P+P';
    case 'KK':
      return 'K+K';
    case 'THROW':
      return 'LP+LK';
    default:
      return b;
  }
}
