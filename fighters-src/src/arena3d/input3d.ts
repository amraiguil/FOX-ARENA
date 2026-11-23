/**
 * Arena controls: keyboard (remappable, physical key positions), mouse orbit / zoom and gamepad.
 * Codes are physical positions, so on an AZERTY keyboard KeyW/KeyA/KeyS/KeyD are Z/Q/S/D and
 * KeyQ (lock-on) is the A key. The pause menu shows each key with the player's own layout.
 */

export type ArenaAction = 'forward' | 'back' | 'left' | 'right' | 'sprint' | 'jump' | 'lock' | 'dodge' | 'light' | 'heavy' | 'special' | 'ultimate' | 'guard' | 'camLeft' | 'camRight' | 'camUp' | 'camDown' | 'pause';

export type ArenaKeys = Record<ArenaAction, string[]>;

export const DEFAULT_ARENA_KEYS: ArenaKeys = {
  forward: ['KeyW'],
  back: ['KeyS'],
  left: ['KeyA'],
  right: ['KeyD'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  jump: ['Space'],
  lock: ['KeyQ'],
  dodge: ['KeyE'],
  light: ['KeyJ'],
  heavy: ['KeyK'],
  special: ['KeyL'],
  ultimate: ['KeyU'],
  guard: ['KeyI'],
  camLeft: ['ArrowLeft'],
  camRight: ['ArrowRight'],
  camUp: ['ArrowUp'],
  camDown: ['ArrowDown'],
  pause: ['Escape', 'KeyP'],
};

export const ACTION_LABEL: Record<ArenaAction, string> = {
  forward: 'Move forward',
  back: 'Move back',
  left: 'Move left',
  right: 'Move right',
  sprint: 'Sprint',
  jump: 'Jump',
  lock: 'Lock on',
  dodge: 'Dodge',
  light: 'Light attack',
  heavy: 'Heavy attack',
  special: 'Special attack',
  ultimate: 'Ultimate',
  guard: 'Guard',
  camLeft: 'Camera left',
  camRight: 'Camera right',
  camUp: 'Camera up',
  camDown: 'Camera down',
  pause: 'Pause',
};

const STORE = 'fox-fighters.arena3d.v1';

export interface ArenaPrefs {
  keys: ArenaKeys;
  quality: 'low' | 'medium' | 'high';
  sensitivity: number;
  invertY: boolean;
}

export function loadArenaPrefs(): ArenaPrefs {
  const d: ArenaPrefs = { keys: structuredClone(DEFAULT_ARENA_KEYS), quality: 'high', sensitivity: 1, invertY: false };
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<ArenaPrefs>;
    return { ...d, ...s, keys: { ...d.keys, ...(s.keys ?? {}) } };
  } catch {
    return d;
  }
}

export function saveArenaPrefs(p: ArenaPrefs): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(p));
  } catch {
    /* storage unavailable: settings last for this visit */
  }
}

/** Key label in the player's keyboard layout when the browser can tell it. */
let layoutMap: Map<string, string> | null = null;
export async function loadLayoutMap(): Promise<void> {
  try {
    const kb = (navigator as unknown as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard;
    if (kb) layoutMap = await kb.getLayoutMap();
  } catch {
    layoutMap = null;
  }
}
export function keyLabel(code: string): string {
  const l = layoutMap?.get(code);
  if (l) return l.toUpperCase();
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return { Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'R-Shift', Escape: 'Esc', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }[code] ?? code;
}

/** One simulation frame of player input (before it is turned into a world-space intent). */
export interface RawInput {
  /** -1..1, x = right, y = forward (camera relative) */
  moveX: number;
  moveY: number;
  sprint: boolean;
  guard: boolean;
  jump: boolean;
  lock: boolean;
  dodge: boolean;
  light: boolean;
  heavy: boolean;
  special: boolean;
  ultimate: boolean;
  pause: boolean;
}

export class ArenaInput {
  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();
  private padPrev: boolean[] = [];
  private padNow: boolean[] = [];
  /** camera deltas accumulated since the last read (radians / zoom steps) */
  private camDX = 0;
  private camDY = 0;
  private zoom = 0;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private readonly off: Array<() => void> = [];
  /** set by tests to drive the player without a keyboard */
  scripted: Partial<RawInput> | null = null;

  constructor(
    private prefs: ArenaPrefs,
    target: HTMLElement,
  ) {
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, ev: K, fn: (e: WindowEventMap[K]) => void, opt?: AddEventListenerOptions) => {
      t.addEventListener(ev, fn as EventListener, opt);
      this.off.push(() => t.removeEventListener(ev, fn as EventListener));
    };
    on(window, 'keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
      if (this.isBound(e.code)) e.preventDefault();
    });
    on(window, 'keyup', (e) => this.down.delete(e.code));
    on(window, 'blur', () => this.down.clear());
    on(target, 'pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      target.setPointerCapture?.(e.pointerId);
    });
    on(window, 'pointerup', () => (this.dragging = false));
    on(window, 'pointermove', (e) => {
      if (document.pointerLockElement === target) {
        this.camDX -= e.movementX * 0.0035;
        this.camDY -= e.movementY * 0.0035;
      } else if (this.dragging) {
        this.camDX -= (e.clientX - this.lastX) * 0.006;
        this.camDY -= (e.clientY - this.lastY) * 0.006;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
    });
    on(target, 'wheel', (e) => {
      this.zoom += Math.sign(e.deltaY);
      e.preventDefault();
    }, { passive: false });
    on(target, 'contextmenu', (e) => e.preventDefault());
  }

  setPrefs(p: ArenaPrefs): void {
    this.prefs = p;
  }

  private isBound(code: string): boolean {
    return Object.values(this.prefs.keys).some((list) => list.includes(code));
  }

  private held(a: ArenaAction): boolean {
    return this.prefs.keys[a].some((c) => this.down.has(c));
  }

  private tap(a: ArenaAction): boolean {
    return this.prefs.keys[a].some((c) => this.pressed.has(c));
  }

  private pad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  /** Read this frame's input; call once per simulation step. */
  read(): RawInput {
    const p = this.pad();
    this.padPrev = this.padNow;
    this.padNow = p ? p.buttons.map((b) => b.pressed) : [];
    const pb = (i: number) => !!this.padNow[i];
    const pt = (i: number) => !!this.padNow[i] && !this.padPrev[i];
    let mx = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    let my = (this.held('forward') ? 1 : 0) - (this.held('back') ? 1 : 0);
    if (p) {
      const ax = p.axes[0] ?? 0;
      const ay = p.axes[1] ?? 0;
      if (Math.hypot(ax, ay) > 0.18) {
        mx = ax;
        my = -ay;
      }
    }
    const len = Math.hypot(mx, my);
    // diagonal input is normalised: W + D is not faster than W
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    const r: RawInput = {
      moveX: mx,
      moveY: my,
      sprint: this.held('sprint') || pb(6) || pb(10),
      guard: this.held('guard') || pb(4),
      jump: this.tap('jump') || pt(0),
      lock: this.tap('lock') || pt(11),
      dodge: this.tap('dodge') || pt(1),
      light: this.tap('light') || pt(2),
      heavy: this.tap('heavy') || pt(3),
      special: this.tap('special') || pt(5),
      ultimate: this.tap('ultimate') || pt(7),
      pause: this.tap('pause') || pt(9),
    };
    this.pressed.clear();
    if (this.scripted) {
      Object.assign(r, this.scripted);
      // presses are one frame long, held directions and buttons stay
      for (const k of ['jump', 'lock', 'dodge', 'light', 'heavy', 'special', 'ultimate', 'pause'] as const) delete this.scripted[k];
    }
    return r;
  }

  /** Camera deltas since the last call (radians), from mouse, arrow keys and the right stick. */
  readCamera(dt: number): { yaw: number; pitch: number; zoom: number } {
    const s = this.prefs.sensitivity;
    let yaw = this.camDX * s;
    let pitch = this.camDY * s * (this.prefs.invertY ? -1 : 1);
    const keyYaw = (this.held('camLeft') ? 1 : 0) - (this.held('camRight') ? 1 : 0);
    const keyPitch = (this.held('camUp') ? 1 : 0) - (this.held('camDown') ? 1 : 0);
    yaw += keyYaw * 2.4 * dt * s;
    pitch += keyPitch * 1.4 * dt * s;
    const p = this.pad();
    if (p) {
      const rx = p.axes[2] ?? 0;
      const ry = p.axes[3] ?? 0;
      if (Math.abs(rx) > 0.15) yaw -= rx * 3.0 * dt * s;
      if (Math.abs(ry) > 0.15) pitch -= ry * 1.8 * dt * s * (this.prefs.invertY ? -1 : 1);
    }
    const zoom = this.zoom;
    this.camDX = this.camDY = this.zoom = 0;
    return { yaw, pitch, zoom };
  }

  /** true while the player is turning the camera by hand (the camera then stops auto-turning) */
  get manualCamera(): boolean {
    return this.dragging || this.held('camLeft') || this.held('camRight');
  }

  dispose(): void {
    for (const f of this.off) f();
    this.down.clear();
  }
}
