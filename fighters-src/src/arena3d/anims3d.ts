import { ANIMS, POSES } from '../characters/pose-library';
import type { AnimDef, LimbPose, Pose, V3 } from '../characters/pose-types';

/*
 * Locomotion, dodge and reaction animations for free 360-degree movement.
 * They use the same procedural pose format as the rest of the library (model frame:
 * +Z forward, +Y up, +X = the character's LEFT), so every rig in the roster can play
 * them: the 65-bone Mixamo rigs (FOX, NULL, MIRA, NOVA, ORIN) and the 19-23 bone rigs
 * (NYX, BASTION, PIP, OWL). All are in place: the character controller moves the body.
 */

const merge = (a: Pose, b: Pose): Pose => ({ ...a, ...b, hips: { ...a.hips, ...b.hips } });
const mirrorX = (v: V3): V3 => [-v[0], v[1], v[2]];
const mirrorLimb = (l: LimbPose): LimbPose => ({ upper: mirrorX(l.upper), lower: mirrorX(l.lower), end: l.end });
/** Swap left and right (a step with the other foot). */
function mirrorPose(p: Pose): Pose {
  const r: Pose = { ...p };
  r.armL = p.armR && mirrorLimb(p.armR);
  r.armR = p.armL && mirrorLimb(p.armL);
  r.legL = p.legR && mirrorLimb(p.legR);
  r.legR = p.legL && mirrorLimb(p.legL);
  const flip = (v?: V3): V3 | undefined => (v ? [v[0], -v[1], -v[2]] : undefined);
  r.spine = flip(p.spine);
  r.chest = flip(p.chest);
  r.neck = flip(p.neck);
  r.head = flip(p.head);
  if (p.hips) r.hips = { ...p.hips, x: p.hips.x !== undefined ? -p.hips.x : undefined, rot: flip(p.hips.rot) };
  return r;
}

/** Fighting guard facing straight ahead (lock-on movement). */
const GUARD_ARMS: Pick<Pose, 'armL' | 'armR'> = {
  armL: { upper: [0.35, -0.75, 0.55], lower: [-0.25, 0.75, 0.6] },
  armR: { upper: [-0.35, -0.75, 0.55], lower: [0.25, 0.75, 0.6] },
};

// ---------------------------------------------------------------- run cycle (left foot forward contact)
const RUN_CONTACT: Pose = {
  hips: { y: -0.045, rot: [0, -6, 0] },
  spine: [12, 0, 0],
  chest: [4, 10, 0],
  neck: [-4, -4, 0],
  head: [-8, -6, 0],
  legL: { upper: [0.07, -0.82, 0.57], lower: [0.05, -0.97, 0.22] },
  legR: { upper: [-0.07, -0.86, -0.5], lower: [-0.04, -0.25, -0.97] },
  armR: { upper: [-0.18, -0.62, 0.76], lower: [-0.08, 0.35, 0.93] },
  armL: { upper: [0.2, -0.78, -0.58], lower: [0.1, -0.62, 0.78] },
  tail: [18, 6, 0],
};
const RUN_PASS: Pose = {
  hips: { y: 0.0, rot: [0, -2, 0] },
  spine: [14, 0, 0],
  chest: [4, 3, 0],
  neck: [-4, -1, 0],
  head: [-9, -2, 0],
  legL: { upper: [0.07, -0.99, -0.12], lower: [0.05, -0.75, -0.66] },
  legR: { upper: [-0.07, -0.55, 0.83], lower: [-0.04, -0.98, 0.1] },
  armR: { upper: [-0.18, -0.95, 0.25], lower: [-0.08, -0.2, 0.97] },
  armL: { upper: [0.2, -0.96, -0.15], lower: [0.1, -0.35, 0.93] },
  tail: [22, 0, 0],
};

const SPRINT_CONTACT: Pose = merge(RUN_CONTACT, {
  hips: { y: -0.06, rot: [0, -8, 0] },
  spine: [24, 0, 0],
  chest: [6, 12, 0],
  head: [-20, -6, 0],
  legL: { upper: [0.07, -0.68, 0.73], lower: [0.05, -0.95, 0.3] },
  legR: { upper: [-0.07, -0.75, -0.66], lower: [-0.04, 0.1, -0.99] },
  armR: { upper: [-0.15, -0.35, 0.92], lower: [-0.05, 0.65, 0.75] },
  armL: { upper: [0.2, -0.55, -0.81], lower: [0.1, -0.85, 0.5] },
  tail: [30, 6, 0],
});
const SPRINT_PASS: Pose = merge(RUN_PASS, {
  hips: { y: 0.01, rot: [0, -2, 0] },
  spine: [26, 0, 0],
  head: [-22, -2, 0],
  legL: { upper: [0.07, -0.96, -0.28], lower: [0.05, -0.55, -0.83] },
  legR: { upper: [-0.07, -0.35, 0.94], lower: [-0.04, -0.96, 0.25] },
  tail: [34, 0, 0],
});

function cycle(contact: Pose, pass: Pose): AnimDef {
  const c2 = mirrorPose(contact);
  const p2 = mirrorPose(pass);
  return {
    loop: true,
    keys: [
      { at: 0, pose: contact },
      { at: 0.25, pose: pass },
      { at: 0.5, pose: c2 },
      { at: 0.75, pose: p2 },
      { at: 1, pose: contact },
    ],
  };
}

// ---------------------------------------------------------------- guarded steps (lock-on)
const GUARD_BASE: Pose = {
  hips: { y: -0.05, rot: [0, -10, 0] },
  spine: [8, 0, 0],
  chest: [4, -4, 0],
  neck: [0, 4, 0],
  head: [-4, 8, 0],
  ...GUARD_ARMS,
  legL: { upper: [0.14, -0.97, 0.12], lower: [0.1, -0.98, -0.12] },
  legR: { upper: [-0.14, -0.97, -0.12], lower: [-0.1, -0.95, -0.25] },
  tail: [12, 0, 0],
};

/** Side-step toward the character's left (+X): reach, then gather. */
const STRAFE_REACH: Pose = merge(GUARD_BASE, {
  hips: { y: -0.06, x: 0.01, rot: [0, -6, -3] },
  legL: { upper: [0.5, -0.86, 0.06], lower: [0.36, -0.93, -0.04] },
  legR: { upper: [-0.22, -0.97, -0.05], lower: [-0.14, -0.98, -0.12] },
});
const STRAFE_GATHER: Pose = merge(GUARD_BASE, {
  hips: { y: -0.03, x: 0.0, rot: [0, -6, 2] },
  legL: { upper: [0.18, -0.98, 0.05], lower: [0.12, -0.98, -0.1] },
  legR: { upper: [0.16, -0.92, 0.1], lower: [0.06, -0.85, -0.5] },
});
const strafeLeft: AnimDef = {
  loop: true,
  keys: [
    { at: 0, pose: STRAFE_GATHER },
    { at: 0.5, pose: STRAFE_REACH },
    { at: 1, pose: STRAFE_GATHER },
  ],
};
const strafeRight: AnimDef = { loop: true, keys: strafeLeft.keys.map((k) => ({ at: k.at, pose: mirrorStrafe(k.pose as Pose) })) };
function mirrorStrafe(p: Pose): Pose {
  const m = mirrorPose(p);
  // keep the guard and the head turn of the lead side
  return { ...m, armL: p.armL, armR: p.armR, head: p.head, neck: p.neck, chest: p.chest, spine: p.spine };
}

const BACK_A: Pose = merge(GUARD_BASE, {
  spine: [2, 0, 0],
  legL: { upper: [0.12, -0.9, 0.4], lower: [0.1, -0.97, 0.05] },
  legR: { upper: [-0.12, -0.9, -0.4], lower: [-0.06, -0.95, -0.3] },
});
const BACK_B: Pose = merge(GUARD_BASE, {
  spine: [2, 0, 0],
  hips: { y: -0.03, rot: [0, -10, 0] },
  legL: { upper: [0.12, -0.95, 0.1], lower: [0.1, -0.85, -0.5] },
  legR: { upper: [-0.12, -0.8, 0.0], lower: [-0.06, -0.98, -0.1] },
});
const runBack: AnimDef = {
  loop: true,
  keys: [
    { at: 0, pose: BACK_A },
    { at: 0.25, pose: BACK_B },
    { at: 0.5, pose: mirrorPose(BACK_A) },
    { at: 0.75, pose: mirrorPose(BACK_B) },
    { at: 1, pose: BACK_A },
  ],
};

const FWD_A: Pose = merge(GUARD_BASE, {
  spine: [12, 0, 0],
  legL: { upper: [0.12, -0.85, 0.5], lower: [0.1, -0.97, 0.12] },
  legR: { upper: [-0.12, -0.9, -0.42], lower: [-0.06, -0.7, -0.7] },
});
const FWD_B: Pose = merge(GUARD_BASE, {
  spine: [12, 0, 0],
  hips: { y: -0.02, rot: [0, -10, 0] },
  legL: { upper: [0.12, -1, 0.02], lower: [0.1, -0.98, -0.12] },
  legR: { upper: [-0.12, -0.72, 0.65], lower: [-0.06, -0.98, -0.1] },
});
const guardForward: AnimDef = {
  loop: true,
  keys: [
    { at: 0, pose: FWD_A },
    { at: 0.25, pose: FWD_B },
    { at: 0.5, pose: mirrorPose(FWD_A) },
    { at: 0.75, pose: mirrorPose(FWD_B) },
    { at: 1, pose: FWD_A },
  ],
};

// ---------------------------------------------------------------- dodges
const TUCK: Pose = {
  free: true,
  hips: { y: -0.22 },
  spine: [55, 0, 0],
  chest: [20, 0, 0],
  head: [30, 0, 0],
  armL: { upper: [0.3, -0.5, 0.8], lower: [-0.1, -0.6, 0.8] },
  armR: { upper: [-0.3, -0.5, 0.8], lower: [0.1, -0.6, 0.8] },
  legL: { upper: [0.15, -0.2, 0.97], lower: [0.1, -0.97, 0.1] },
  legR: { upper: [-0.15, -0.25, 0.96], lower: [-0.1, -0.97, 0.05] },
  tail: [40, 0, 0],
};
const rollForward: AnimDef = {
  keys: [
    { at: 0, pose: GUARD_BASE },
    { at: 0.15, pose: merge(TUCK, { hips: { y: -0.3, rot: [40, 0, 0] } }) },
    { at: 0.4, pose: merge(TUCK, { hips: { y: -0.32, rot: [180, 0, 0] } }) },
    { at: 0.65, pose: merge(TUCK, { hips: { y: -0.28, rot: [330, 0, 0] } }) },
    { at: 0.82, pose: merge(POSES.squat, { hips: { y: -0.2, rot: [360, 0, 0] } }) },
    { at: 1, pose: merge(GUARD_BASE, { hips: { y: -0.05, rot: [360, -10, 0] } }) },
  ],
};
const HOP_BACK: Pose = {
  free: true,
  hips: { y: 0.02, rot: [-14, 0, 0] },
  spine: [-8, 0, 0],
  head: [6, 0, 0],
  ...GUARD_ARMS,
  legL: { upper: [0.12, -0.75, 0.62], lower: [0.1, -0.98, 0.1] },
  legR: { upper: [-0.12, -0.92, 0.3], lower: [-0.08, -0.8, -0.55] },
};
const hopBack: AnimDef = {
  keys: [
    { at: 0, pose: GUARD_BASE },
    { at: 0.2, pose: merge(POSES.squat, { hips: { y: -0.12, rot: [-8, 0, 0] } }) },
    { at: 0.45, pose: HOP_BACK },
    { at: 0.8, pose: merge(POSES.squat, { hips: { y: -0.14, rot: [-4, 0, 0] } }) },
    { at: 1, pose: GUARD_BASE },
  ],
};
/** Side dodge to the character's left: low sweep lean with the legs spread. */
const SIDE_L: Pose = {
  hips: { y: -0.2, x: 0.02, rot: [0, -15, 24] },
  spine: [10, 0, -10],
  chest: [6, 0, -12],
  head: [0, 0, 14],
  armL: { upper: [0.95, -0.25, 0.15], lower: [0.85, 0.2, 0.45] },
  armR: { upper: [-0.3, -0.7, 0.62], lower: [0.2, 0.7, 0.68] },
  legL: { upper: [0.75, -0.62, 0.1], lower: [0.3, -0.95, 0.0] },
  legR: { upper: [-0.4, -0.88, 0.0], lower: [-0.3, -0.92, -0.25] },
  tail: [10, 0, -20],
};
const sideLeft: AnimDef = {
  keys: [
    { at: 0, pose: GUARD_BASE },
    { at: 0.25, pose: SIDE_L },
    { at: 0.7, pose: SIDE_L },
    { at: 1, pose: GUARD_BASE },
  ],
};
const sideRight: AnimDef = { keys: sideLeft.keys.map((k) => ({ at: k.at, pose: mirrorPose(k.pose as Pose) })) };

// ---------------------------------------------------------------- air, guard, reactions
const FLIP: Pose = merge(TUCK, { hips: { y: 0 } });
const doubleJump: AnimDef = {
  keys: [
    { at: 0, pose: merge(FLIP, { hips: { rot: [0, 0, 0] } }) },
    { at: 0.3, pose: merge(FLIP, { hips: { rot: [-120, 0, 0] } }) },
    { at: 0.6, pose: merge(FLIP, { hips: { rot: [-240, 0, 0] } }) },
    { at: 0.85, pose: merge(POSES.jump, { hips: { rot: [-360, 0, 0] } }) },
    { at: 1, pose: merge(POSES.fall, { hips: { rot: [-360, 0, 0] } }) },
  ],
};
const GUARD_HIT: Pose = merge(POSES.block, { hips: { y: -0.08, z: -0.03, rot: [-8, -10, 0] }, spine: [-6, 0, 0], head: [8, 0, 0] });
const guardImpact: AnimDef = { keys: [{ at: 0, pose: POSES.block }, { at: 0.25, pose: GUARD_HIT }, { at: 1, pose: POSES.block }] };
const STAGGER: Pose = merge(POSES.hitBody, { hips: { y: -0.08, rot: [-18, 12, 6] }, spine: [-14, 6, 0], head: [20, -10, 0] });
const stagger: AnimDef = { keys: [{ at: 0, pose: 'hitBody' }, { at: 0.3, pose: STAGGER }, { at: 0.7, pose: merge(STAGGER, { hips: { rot: [-8, -8, -4] } }) }, { at: 1, pose: GUARD_BASE }] };
const AIR_KICK: Pose = {
  free: true,
  hips: { rot: [25, 0, 0] },
  spine: [8, 0, 0],
  head: [-20, 0, 0],
  ...GUARD_ARMS,
  legL: { upper: [0.1, -0.55, 0.83], lower: [0.08, -0.55, 0.83] },
  legR: { upper: [-0.12, -0.4, -0.2], lower: [-0.08, -0.95, 0.2] },
};
const diveKick: AnimDef = {
  keys: [
    { at: 0, pose: 'jump' },
    { at: 'windup', pose: merge(TUCK, { hips: { y: 0 } }) },
    { at: 'strike', pose: AIR_KICK },
    { at: 'strikeEnd', pose: AIR_KICK },
    { at: 'end', pose: 'fall' },
  ],
};

export const ARENA_ANIMS: Record<string, AnimDef> = {
  a3_run: cycle(RUN_CONTACT, RUN_PASS),
  a3_sprint: cycle(SPRINT_CONTACT, SPRINT_PASS),
  a3_guard_fwd: guardForward,
  a3_strafe_l: strafeLeft,
  a3_strafe_r: strafeRight,
  a3_run_back: runBack,
  a3_dodge_f: rollForward,
  a3_dodge_b: hopBack,
  a3_dodge_l: sideLeft,
  a3_dodge_r: sideRight,
  a3_double_jump: doubleJump,
  a3_guard_impact: guardImpact,
  a3_stagger: stagger,
  a3_dive_kick: diveKick,
};

/** Register the arena animations in the shared library (idempotent). */
export function registerArenaAnims(): void {
  for (const [k, v] of Object.entries(ARENA_ANIMS)) if (!ANIMS[k]) ANIMS[k] = v;
}
