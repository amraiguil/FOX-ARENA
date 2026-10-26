/** Fighter finite-state machine definition: states and the legal transitions between them. */

export type FState =
  | 'intro'
  | 'idle'
  | 'walk'
  | 'crouch'
  | 'prejump'
  | 'air'
  | 'land'
  | 'dash'
  | 'backdash'
  | 'attack'
  | 'block'
  | 'blockstun'
  | 'hitstun'
  | 'launched'
  | 'knockdown'
  | 'getup'
  | 'throwing'
  | 'thrown'
  | 'victory'
  | 'defeat';

const HIT_REACTIONS: FState[] = ['hitstun', 'launched', 'knockdown', 'thrown', 'defeat'];

export const LEGAL_TRANSITIONS: Record<FState, FState[]> = {
  intro: ['idle', 'victory', 'defeat'],
  idle: ['idle', 'walk', 'crouch', 'prejump', 'dash', 'backdash', 'attack', 'block', 'blockstun', 'throwing', 'victory', 'air', ...HIT_REACTIONS],
  walk: ['idle', 'walk', 'crouch', 'prejump', 'dash', 'backdash', 'attack', 'block', 'blockstun', 'throwing', 'victory', 'air', ...HIT_REACTIONS],
  crouch: ['idle', 'walk', 'crouch', 'prejump', 'attack', 'block', 'blockstun', 'throwing', 'victory', ...HIT_REACTIONS],
  prejump: ['air', 'attack', 'victory', ...HIT_REACTIONS],
  air: ['air', 'land', 'attack', 'block', 'blockstun', 'victory', ...HIT_REACTIONS],
  land: ['idle', 'walk', 'crouch', 'prejump', 'attack', 'block', 'blockstun', 'dash', 'backdash', 'throwing', 'victory', ...HIT_REACTIONS],
  dash: ['idle', 'walk', 'crouch', 'prejump', 'attack', 'throwing', 'victory', 'block', 'blockstun', ...HIT_REACTIONS],
  backdash: ['idle', 'crouch', 'walk', 'attack', 'victory', 'block', 'blockstun', ...HIT_REACTIONS],
  attack: ['idle', 'crouch', 'air', 'land', 'attack', 'prejump', 'throwing', 'victory', 'blockstun', ...HIT_REACTIONS],
  block: ['idle', 'walk', 'crouch', 'block', 'blockstun', 'air', 'land', 'attack', 'prejump', 'victory', ...HIT_REACTIONS],
  blockstun: ['idle', 'crouch', 'block', 'blockstun', 'air', 'land', 'victory', ...HIT_REACTIONS],
  hitstun: ['idle', 'crouch', 'air', 'victory', ...HIT_REACTIONS],
  launched: ['air', 'land', 'victory', ...HIT_REACTIONS],
  knockdown: ['getup', 'knockdown', 'defeat', 'victory'],
  getup: ['idle', 'crouch', 'victory', 'defeat', 'hitstun', 'launched', 'thrown', 'knockdown'],
  throwing: ['idle', 'victory', ...HIT_REACTIONS],
  thrown: ['idle', 'knockdown', 'launched', 'defeat', 'victory'],
  victory: ['victory'],
  defeat: ['defeat'],
};

export function isLegalTransition(from: FState, to: FState): boolean {
  return LEGAL_TRANSITIONS[from].includes(to);
}

/** States in which a fighter may start new actions (normals / specials / movement). */
export const ACTIONABLE: ReadonlySet<FState> = new Set(['idle', 'walk', 'crouch', 'block', 'dash']);
export const GROUNDED_NEUTRAL: ReadonlySet<FState> = new Set(['idle', 'walk', 'crouch']);
