/**
 * Core data model for the FOX FIGHTERS combat engine.
 *
 * Units: metres and frames (the simulation runs at a fixed 60 Hz).
 * Positions are on the 2D fighting plane: x = horizontal, y = height above the floor.
 * Move data is authored facing RIGHT; "forward" offsets are multiplied by the fighter's facing.
 */

export const SIM_HZ = 60;

export type Button = 'LP' | 'MP' | 'HP' | 'LK' | 'MK' | 'HK';
export const BUTTONS: readonly Button[] = ['LP', 'MP', 'HP', 'LK', 'MK', 'HK'];
export type ButtonGroup = Button | 'P' | 'K' | 'PP' | 'KK' | 'THROW';

/** Numpad notation (fighting-game standard) relative to facing: 6 = forward, 4 = back, 2 = down, 8 = up. */
export type Numpad = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type MotionId = 'none' | '236' | '214' | '623' | '421' | '41236' | '63214' | '236236' | '214214' | '22' | 'charge46' | 'charge28';

export type Guard = 'mid' | 'high' | 'low' | 'overhead' | 'unblockable' | 'throw';

export type MoveCategory =
  | 'normal'
  | 'throw'
  | 'projectile'
  | 'advancing'
  | 'antiair'
  | 'defensive'
  | 'utility'
  | 'super';

/** Axis-aligned box relative to the fighter origin (feet centre). x is forward-facing. */
export interface Box {
  x: number; // centre, forward offset
  y: number; // centre, height above feet
  w: number;
  h: number;
}

export interface HitboxSpec {
  /** First and last frame (1-based, inclusive, counted from the move's first frame) the box is live. */
  from: number;
  to: number;
  box: Box;
}

export interface MovementSegment {
  from: number;
  to: number;
  /** velocity in m/frame, forward-relative; undefined = keep current velocity */
  vx?: number;
  vy?: number;
  /** if true gravity is suspended during the segment */
  noGravity?: boolean;
}

export interface InvulnSpec {
  from: number;
  to: number;
  kind: 'full' | 'strike' | 'projectile' | 'throw';
}

export interface ProjectileSpec {
  spawnFrame: number;
  offset: { x: number; y: number };
  vx: number;
  vy: number;
  gravity?: number;
  lifetime: number;
  w: number;
  h: number;
  damage: number;
  chip: number;
  hitstun: number;
  blockstun: number;
  hitstop: number;
  knockback: { x: number; y: number };
  guard: Guard;
  hits: number;
  hitInterval: number;
  launch?: boolean;
  knockdown?: boolean;
  /** clash durability: projectiles cancel each other's durability on contact */
  durability: number;
  /** ground trap: stays where it lands until triggered */
  trap?: boolean;
  /** dies when it touches the floor (arcing throws) */
  diesOnGround?: boolean;
  visual: string;
  color: string;
  scale?: number;
  /** AOT: projectile spawns relative to the opponent's x instead of the owner (rain / pillars) */
  spawnAtOpponent?: boolean;
}

export interface CancelRules {
  /** IDs of normals this move can chain into on hit/block */
  chain?: string[];
  special?: boolean;
  super?: boolean;
  /** jump-cancel (launchers into air combos) */
  jump?: boolean;
  /** cancel window, frames relative to move start; default = first active frame .. end of active + 6 */
  window?: [number, number];
}

export interface CounterSpec {
  from: number;
  to: number;
  /** move performed automatically when the counter catches a strike */
  response: string;
  /** what can be countered */
  catches: Array<'strike' | 'projectile'>;
}

export interface AiUsage {
  role: 'poke' | 'zoning' | 'approach' | 'antiair' | 'reversal' | 'punish' | 'combo' | 'defensive' | 'finisher' | 'utility';
  minRange: number;
  maxRange: number;
  /** relative preference weight */
  weight: number;
}

export interface MoveData {
  id: string;
  name: string;
  description: string;
  category: MoveCategory;
  /** input command */
  motion: MotionId;
  button: ButtonGroup;
  /** posture the move is performed from */
  stance?: 'stand' | 'crouch' | 'air';
  /** held direction required for command normals (numpad, relative to facing), e.g. 6 for an overhead */
  dir?: Numpad;
  /** normal strength tier used for chain rules and AI (1 light, 2 medium, 3 heavy) */
  tier?: 1 | 2 | 3;
  startup: number;
  active: number;
  recovery: number;
  damage: number;
  chip: number;
  hitstun: number;
  blockstun: number;
  hitstop: number;
  /** velocity applied to the victim on hit (m/frame, away from attacker for +x) */
  knockback: { x: number; y: number };
  /** push applied to the attacker/defender on block */
  pushback: number;
  guard: Guard;
  hitboxes: HitboxSpec[];
  /** number of hits allowed per move (multi-hit), default 1 */
  hits?: number;
  /** multi-hit: the last hit uses this knockback and launches (earlier hits keep the victim in place) */
  finish?: { knockback: { x: number; y: number }; launch?: boolean };
  /** frames between re-hits for multi-hit moves */
  hitInterval?: number;
  /**
   * Cinematic multi-hit super. `hits` lists the move frame of every hit (replacing hits / hitInterval).
   * The first hit must connect normally; if it whiffs or is blocked the move skips to its recovery.
   * Once it lands the rest cannot miss: the victim is held `hold` metres in front of the attacker
   * (at height `y`, or distance `d`, from the hit that gives one) until the last hit, and only the
   * last hit can KO.
   */
  script?: { hold: number; hits: Array<{ at: number; y?: number; d?: number }> };
  launch?: boolean;
  knockdown?: boolean;
  /** juggle cost (how much of the victim's juggle allowance this hit uses) */
  juggle: number;
  meterGain: number;
  meterCost: number;
  cancels: CancelRules;
  invuln?: InvulnSpec[];
  armor?: { from: number; to: number; hits: number };
  movement?: MovementSegment[];
  projectiles?: ProjectileSpec[];
  counter?: CounterSpec;
  heal?: { frame: number; amount: number };
  teleport?: { frame: number; dx: number; behindOpponent?: boolean };
  /** command grab range (m) – the move grabs instead of striking */
  grab?: { range: number; damage: number; throwVx: number };
  /** air-only move (e.g. dive kick); ground-only by default */
  air?: boolean;
  /** usable in both air and ground */
  anywhere?: boolean;
  /** ends when the fighter lands (dive kicks) */
  endsOnLanding?: boolean;
  /** airborne opponents cannot block this (anti-airs, launchers) */
  airUnblockable?: boolean;
  /** strength scaling applies (L/M/H versions) */
  strengthScaled?: boolean;
  anim: string;
  /** follow-up moves (e.g. counter responses) that cannot be input directly */
  hidden?: boolean;
  /** extra moves (hidden follow-ups) are attached to the parent for the move list */
  parent?: string;
  vfx?: string;
  sfx?: string;
  color?: string;
  ai?: AiUsage;
}

export interface CharacterStats {
  health: number;
  walkSpeed: number;
  backWalkSpeed: number;
  dashSpeed: number;
  dashFrames: number;
  backdashSpeed: number;
  backdashFrames: number;
  jumpVelocity: number;
  superJumpVelocity: number;
  jumpForwardSpeed: number;
  gravity: number;
  /** multiplier on incoming damage (defence) */
  defense: number;
  /** multiplier on outgoing damage (attack) */
  attack: number;
  /** collision half-width (m) */
  width: number;
  /** body height (m) - used for hurtboxes */
  height: number;
}

/**
 * A move cut from an animation baked into the character's GLB (frames of the source clip).
 * `fit` stretches it over the move's frame data; otherwise it plays at `speed` x real time.
 */
export interface BakedAnim {
  /** clip name in the GLB (exact, or the start of a long name); default: the first clip */
  clip?: string;
  /**
   * several clip segments played back to back (e.g. a dive then a punch combo); from / to / hitAt
   * then count frames along the joined sequence, starting at 0
   */
  parts?: Array<{ clip: string; from: number; to: number }>;
  /** source frames (Blender frame numbers) */
  from: number;
  to: number;
  fps: number;
  /**
   * attacks: the source frame where each hit connects. The clip is time-warped so these frames
   * land exactly on the move's hit frames (startup + 1, then every hitInterval).
   */
  hitAt?: number[];
  fit?: boolean;
  speed?: number;
  /**
   * attacks: play [from, loop.from] over startup, repeat [loop.from, loop.to] `count` times over the
   * active frames, then [loop.to, to] over recovery
   */
  loop?: { from: number; to: number; count: number };
  /** remove the clip's horizontal root travel (the simulation moves the fighter) */
  inPlace?: boolean;
  /** loop the clip for as long as the state lasts (stances, runs) */
  repeat?: boolean;
  /** remove the clip's steady rise or fall (e.g. running up stairs, looped in place) but keep its bounce */
  noRise?: boolean;
}

export interface AnimationMapping {
  /** maps logical animation names to clip names available on the model */
  [logical: string]: string;
}

export interface CpuProfile {
  /** preferred fighting distance in metres */
  preferredRange: number;
  aggression: number; // 0..1
  zoning: number; // 0..1
  jumpiness: number; // 0..1
}

export interface CharacterDef {
  id: string;
  displayName: string;
  title: string;
  style: string;
  bio: string;
  modelPath: string;
  portraitPath?: string;
  /** model is normalised to ~1 unit high; scale converts to metres */
  scale: number;
  /** yaw (degrees) needed so the model faces +Z in game space */
  facingYawOffset: number;
  color: string;
  accent: string;
  stats: CharacterStats;
  normals: MoveData[];
  specials: MoveData[];
  supers: MoveData[];
  throwMove: MoveData;
  animations: AnimationMapping;
  /** solid, unjointed model (e.g. a cube character): skip foot-to-floor snapping */
  rigidBody?: boolean;
  /** breathing, momentum, gaze and pose smoothing on top of the animation (see LifeLayer) */
  life?: boolean;
  /** character-specific climax super (replaces the default powered-up copy of the first super) */
  climax?: MoveData;
  /** logical animation name -> segment of the GLB's baked clip; overrides the procedural pose library */
  bakedAnims?: Record<string, BakedAnim>;
  /** per-character rest pose correction for the procedural animation library */
  restAdjust?: Record<string, [number, number, number]>;
  cpu: CpuProfile;
  /** honest notes on asset gaps */
  missingAssets: string[];
  sourceAsset: string;
}

/** Input bitmask layout */
export const IN = {
  UP: 1 << 0,
  DOWN: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  LP: 1 << 4,
  MP: 1 << 5,
  HP: 1 << 6,
  LK: 1 << 7,
  MK: 1 << 8,
  HK: 1 << 9,
  START: 1 << 10,
} as const;

export const BUTTON_BITS: Record<Button, number> = {
  LP: IN.LP,
  MP: IN.MP,
  HP: IN.HP,
  LK: IN.LK,
  MK: IN.MK,
  HK: IN.HK,
};

export const PUNCHES: Button[] = ['LP', 'MP', 'HP'];
export const KICKS: Button[] = ['LK', 'MK', 'HK'];
