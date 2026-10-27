import { IN } from '../combat/types';

export type Action = 'up' | 'down' | 'left' | 'right' | 'LP' | 'MP' | 'HP' | 'LK' | 'MK' | 'HK' | 'start';
export const ACTIONS: Action[] = ['up', 'down', 'left', 'right', 'LP', 'MP', 'HP', 'LK', 'MK', 'HK', 'start'];
export const ACTION_LABEL: Record<Action, string> = {
  up: 'Up / jump',
  down: 'Down / crouch',
  left: 'Left',
  right: 'Right',
  LP: 'Light punch',
  MP: 'Medium punch',
  HP: 'Heavy punch',
  LK: 'Light kick',
  MK: 'Medium kick',
  HK: 'Heavy kick',
  start: 'Pause',
};
const ACTION_BIT: Record<Action, number> = {
  up: IN.UP,
  down: IN.DOWN,
  left: IN.LEFT,
  right: IN.RIGHT,
  LP: IN.LP,
  MP: IN.MP,
  HP: IN.HP,
  LK: IN.LK,
  MK: IN.MK,
  HK: IN.HK,
  start: IN.START,
};

export type KeyMap = Record<Action, string[]>;

export const DEFAULT_KEYS: [KeyMap, KeyMap] = [
  {
    // player 1 moves with Z Q S D (AZERTY: Z up, Q left, S down, D right); attacks on U I O / J K L.
    // Codes are physical key positions: on an AZERTY keyboard KeyW is the Z key and KeyA is the Q key.
    // KeyZ / KeyQ are added so the same letters also work on a QWERTY keyboard.
    up: ['KeyW', 'KeyZ'],
    down: ['KeyS'],
    left: ['KeyA', 'KeyQ'],
    right: ['KeyD'],
    LP: ['KeyU'],
    MP: ['KeyI'],
    HP: ['KeyO'],
    LK: ['KeyJ'],
    MK: ['KeyK'],
    HK: ['KeyL'],
    start: ['Escape', 'Enter'],
  },
  {
    // player 2 (versus on one keyboard): arrow keys to move, numpad 4 5 6 / 1 2 3 to attack
    up: ['ArrowUp'],
    down: ['ArrowDown'],
    left: ['ArrowLeft'],
    right: ['ArrowRight'],
    LP: ['Numpad4', 'Insert'],
    MP: ['Numpad5', 'Home'],
    HP: ['Numpad6', 'PageUp'],
    LK: ['Numpad1', 'Delete'],
    MK: ['Numpad2', 'End'],
    HK: ['Numpad3', 'PageDown'],
    start: ['NumpadEnter', 'Backspace'],
  },
];

/** Standard gamepad mapping: X/Y/RB = punches, A/B/RT = kicks, Start = pause */
const PAD_BUTTONS: Partial<Record<Action, number[]>> = {
  LP: [2],
  MP: [3],
  HP: [5],
  LK: [0],
  MK: [1],
  HK: [7],
  start: [9],
  up: [12],
  down: [13],
  left: [14],
  right: [15],
};

/**
 * Collects keyboard, gamepad and touch input into per-player bitmasks.
 * Player 1 = keymap 0 + gamepad 0 + touch; player 2 = keymap 1 + gamepad 1.
 */
export class InputManager {
  private down = new Set<string>();
  keys: [KeyMap, KeyMap];
  touchBits = 0;
  /** freshly pressed keys for menus */
  private pressedQueue: string[] = [];
  /** keys pressed since the last read, with the press time: a tap shorter than a frame still counts once */
  private tapped = new Map<string, number>();
  private lastPadBits: [number, number] = [0, 0];
  private menuPadRepeat = 0;
  /** set when a gamepad is connected (UI hints) */
  padsConnected = 0;

  constructor(keys: [KeyMap, KeyMap]) {
    this.keys = keys;
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.down.add(e.code);
      this.tapped.set(e.code, performance.now());
      this.pressedQueue.push(e.code);
      if (this.isGameKey(e.code) && (e.target as HTMLElement)?.tagName !== 'INPUT') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => {
      this.down.clear();
      this.tapped.clear();
    });
    window.addEventListener('gamepadconnected', () => (this.padsConnected = this.pads().length));
    window.addEventListener('gamepaddisconnected', () => (this.padsConnected = this.pads().length));
  }

  private isGameKey(code: string): boolean {
    return this.keys.some((k) => Object.values(k).some((list) => list.includes(code))) || code.startsWith('Arrow') || code === 'Space';
  }

  private pads(): Gamepad[] {
    try {
      return (navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p && p.connected);
    } catch {
      return [];
    }
  }

  private padBits(i: number): number {
    const p = this.pads()[i];
    if (!p) return 0;
    let bits = 0;
    for (const a of ACTIONS) for (const b of PAD_BUTTONS[a] ?? []) if (p.buttons[b]?.pressed) bits |= ACTION_BIT[a];
    const ax = p.axes[0] ?? 0;
    const ay = p.axes[1] ?? 0;
    if (ax < -0.5) bits |= IN.LEFT;
    if (ax > 0.5) bits |= IN.RIGHT;
    if (ay < -0.5) bits |= IN.UP;
    if (ay > 0.5) bits |= IN.DOWN;
    return bits;
  }

  /** Current input bitmask for player 0 or 1 (raw; facing is applied by the sim). */
  read(player: 0 | 1): number {
    let bits = 0;
    const km = this.keys[player];
    const now = performance.now();
    const tap = (c: string) => {
      const t = this.tapped.get(c);
      return t !== undefined && now - t < 400;
    };
    for (const a of ACTIONS) {
      if (km[a].some((c) => this.down.has(c) || tap(c))) bits |= ACTION_BIT[a];
      for (const c of km[a]) this.tapped.delete(c);
    }
    bits |= this.padBits(player);
    if (player === 0) bits |= this.touchBits;
    // SOCD: left+right = neutral, up+down = up
    if (bits & IN.LEFT && bits & IN.RIGHT) bits &= ~(IN.LEFT | IN.RIGHT);
    if (bits & IN.UP && bits & IN.DOWN) bits &= ~IN.DOWN;
    return bits;
  }

  /** Was START pressed this poll (either player)? Edge-triggered. */
  startPressed(): boolean {
    let hit = false;
    for (const p of [0, 1] as const) {
      const bits = this.padBits(p);
      if (bits & IN.START && !(this.lastPadBits[p] & IN.START)) hit = true;
      this.lastPadBits[p] = bits;
    }
    return hit;
  }

  /** Menu navigation events from keyboard + gamepad. */
  pollMenu(): Array<'up' | 'down' | 'left' | 'right' | 'confirm' | 'back'> {
    const out: Array<'up' | 'down' | 'left' | 'right' | 'confirm' | 'back'> = [];
    for (const code of this.pressedQueue) {
      if (code === 'ArrowUp' || code === 'KeyW' || code === 'KeyZ') out.push('up');
      else if (code === 'ArrowDown' || code === 'KeyS') out.push('down');
      else if (code === 'ArrowLeft' || code === 'KeyA' || code === 'KeyQ') out.push('left');
      else if (code === 'ArrowRight' || code === 'KeyD') out.push('right');
      else if (code === 'Enter' || code === 'KeyU' || code === 'KeyJ' || code === 'NumpadEnter') out.push('confirm');
      else if (code === 'Escape' || code === 'Backspace' || code === 'KeyI' || code === 'KeyK') out.push('back');
    }
    this.pressedQueue.length = 0;
    const p = this.pads()[0];
    if (p) {
      this.menuPadRepeat--;
      const bits = this.padBits(0);
      const prev = this.lastPadBits[0];
      const edge = (b: number) => bits & b && !(prev & b);
      if (edge(IN.UP) || (bits & IN.UP && this.menuPadRepeat <= 0)) out.push('up');
      if (edge(IN.DOWN) || (bits & IN.DOWN && this.menuPadRepeat <= 0)) out.push('down');
      if (edge(IN.LEFT)) out.push('left');
      if (edge(IN.RIGHT)) out.push('right');
      if (edge(IN.LK) || edge(IN.START)) out.push('confirm');
      if (edge(IN.MK)) out.push('back');
      if (bits & (IN.UP | IN.DOWN)) {
        if (this.menuPadRepeat <= 0) this.menuPadRepeat = 12;
      } else this.menuPadRepeat = 0;
      this.lastPadBits[0] = bits;
    }
    return out;
  }

  clearMenuQueue(): void {
    this.pressedQueue.length = 0;
  }

  /** Wait for the next key press (for rebinding). */
  captureNextKey(): Promise<string> {
    return new Promise((resolve) => {
      const h = (e: KeyboardEvent) => {
        e.preventDefault();
        window.removeEventListener('keydown', h, true);
        resolve(e.code);
      };
      window.addEventListener('keydown', h, true);
    });
  }
}

/** The letter printed on the player's own keyboard for each key (filled in when the browser can tell). */
const layoutLabels = new Map<string, string>();
try {
  const kb = (navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
  void kb?.getLayoutMap?.().then((m) => m.forEach((v, k) => layoutLabels.set(k, v.toUpperCase()))).catch(() => undefined);
} catch {
  /* not available: fall back to the QWERTY name */
}

export function keyLabel(code: string): string {
  const own = layoutLabels.get(code);
  if (own && /^Key/.test(code)) return own;
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '').replace('Numpad', 'Num ').replace('Space', 'Space');
}
