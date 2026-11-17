import type { Difficulty } from '../ai/cpu-controller';
import { DEFAULT_KEYS, type KeyMap } from '../engine/input';

export type JetAction = 'accel' | 'brake' | 'left' | 'right' | 'boost' | 'drift';
export type JetKeys = Record<JetAction, string[]>;
export const JET_ACTIONS: Array<[JetAction, string]> = [
  ['accel', 'Accelerate'],
  ['brake', 'Brake / reverse'],
  ['left', 'Turn left'],
  ['right', 'Turn right'],
  ['boost', 'Boost'],
  ['drift', 'Drift (sharper turns)'],
];
/** W / S / A / D (by key position) or the arrows, Space to boost, Shift to drift */
export const DEFAULT_JET_KEYS: JetKeys = {
  accel: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  boost: ['Space'],
  drift: ['ShiftLeft', 'ShiftRight'],
};

export interface Settings {
  difficulty: Difficulty;
  sfxVolume: number;
  musicVolume: number;
  quality: 'high' | 'low';
  showHitboxes: boolean;
  touchControls: 'auto' | 'on' | 'off';
  roundSeconds: 60 | 99;
  keys: [KeyMap, KeyMap];
  /** FOX Jetski Racing controls (keyboard codes per action) */
  jetKeys: JetKeys;
  /** bumped when the default controls change, so old saved bindings are replaced */
  keysVersion?: number;
}

/** 3 = Z Q S D movement for player 1, arrows for player 2, two-step specials, three-key supers */
const KEYS_VERSION = 3;

const KEY = 'fox-fighters.settings.v1';

export function defaultSettings(): Settings {
  return {
    difficulty: 'normal',
    sfxVolume: 0.7,
    musicVolume: 0.35,
    quality: 'high',
    showHitboxes: false,
    touchControls: 'auto',
    roundSeconds: 99,
    keys: structuredClone(DEFAULT_KEYS),
    jetKeys: structuredClone(DEFAULT_JET_KEYS),
    keysVersion: KEYS_VERSION,
  };
}

/** Settings are a per-browser convenience: storage failures fall back to defaults silently. */
export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<Settings>;
    const keepKeys = s.keysVersion === KEYS_VERSION && s.keys && s.keys.length === 2;
    return { ...d, ...s, jetKeys: { ...d.jetKeys, ...(s.jetKeys ?? {}) }, keysVersion: KEYS_VERSION, keys: keepKeys ? [{ ...d.keys[0], ...s.keys![0] }, { ...d.keys[1], ...s.keys![1] }] : d.keys };
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode / storage blocked: settings last for this session only */
  }
}
