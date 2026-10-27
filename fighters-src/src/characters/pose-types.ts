/**
 * Pose description used by the procedural animation library.
 *
 * Model frame: +Z forward, +Y up, +X = the character's LEFT.
 *  - torso bones take Euler deltas (degrees, XYZ) that accumulate down the spine
 *  - limbs take absolute DIRECTIONS (upper / lower segment) in the model frame, so
 *    poses look the same no matter what the character's rest pose is (arms down,
 *    hands on hips, lantern raised ...)
 */
export type V3 = [number, number, number];

export interface LimbPose {
  upper: V3;
  lower: V3;
  /** hand / foot Euler delta (deg) relative to the lower segment */
  end?: V3;
}

export interface Pose {
  /** hips offset as a fraction of character height, + rotation (deg) */
  hips?: { x?: number; y?: number; z?: number; rot?: V3 };
  spine?: V3;
  chest?: V3;
  neck?: V3;
  head?: V3;
  armL?: LimbPose;
  armR?: LimbPose;
  legL?: LimbPose;
  legR?: LimbPose;
  /** Euler applied to every tail segment (curls) */
  tail?: V3;
  /** wing root / tip Euler deltas (left wing; mirrored for right) */
  wing?: V3;
  wingTip?: V3;
  /** when true the renderer does not snap the lowest foot to the floor */
  free?: boolean;
}

/** Named markers resolved against a move's frame data. */
export type KeyTime = number | 'windup' | 'strike' | 'strikeEnd' | 'end' | { frame: number } | { activeFrac: number };

export interface AnimKey {
  at: KeyTime;
  pose: Pose | string;
}

export interface AnimDef {
  loop?: boolean;
  keys: AnimKey[];
}

export interface Timing {
  startup: number;
  active: number;
  recovery: number;
  /** frames (from 1) where hits connect, for clips that sync to them */
  hitFrames?: number[];
}
