import * as THREE from 'three';
import { ANIMS, resolvePose } from './pose-library';
import type { BakedAnim } from '../combat/types';
import type { AnimDef, KeyTime, LimbPose, Pose, Timing, V3 } from './pose-types';

const DEG = Math.PI / 180;
const ARM_CHAIN = ['UpperArm', 'LowerArm', 'Hand'] as const;
const LEG_CHAIN = ['UpperLeg', 'LowerLeg', 'Foot'] as const;

/** Rest-pose information captured from a rigged model, used to turn poses into bone rotations. */
export class RigInfo {
  readonly bones = new Map<string, THREE.Bone>();
  readonly restWorldQ = new Map<string, THREE.Quaternion>();
  readonly restWorldPos = new Map<string, THREE.Vector3>();
  readonly restDir = new Map<string, THREE.Vector3>();
  readonly parentRestQ = new Map<string, THREE.Quaternion>();
  readonly parentName = new Map<string, string | null>();
  readonly order: string[] = [];
  hipsParentInv = new THREE.Matrix4();
  height = 1;
  restAnkleY = 0.06;
  tailBones: string[] = [];
  hasWings = false;
  missingBones: string[] = [];

  static readonly REQUIRED = [
    'Hips', 'Spine', 'Chest', 'Neck', 'Head',
    'Shoulder_L', 'UpperArm_L', 'LowerArm_L', 'Hand_L', 'Shoulder_R', 'UpperArm_R', 'LowerArm_R', 'Hand_R',
    'UpperLeg_L', 'LowerLeg_L', 'Foot_L', 'UpperLeg_R', 'LowerLeg_R', 'Foot_R',
  ];

  constructor(root: THREE.Object3D) {
    root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const rootInvQ = new THREE.Quaternion();
    root.getWorldQuaternion(rootInvQ).invert();
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.set(o.name, o as THREE.Bone);
    });
    this.missingBones = RigInfo.REQUIRED.filter((b) => !this.bones.has(b));
    const box = new THREE.Box3().setFromObject(root);
    this.height = Math.max(0.1, box.max.y - box.min.y);
    for (const [name, b] of this.bones) {
      const q = new THREE.Quaternion();
      b.getWorldQuaternion(q);
      this.restWorldQ.set(name, rootInvQ.clone().multiply(q));
      const p = new THREE.Vector3();
      b.getWorldPosition(p);
      p.applyMatrix4(rootInv);
      this.restWorldPos.set(name, p);
      const parent = b.parent && (b.parent as THREE.Bone).isBone ? b.parent.name : null;
      this.parentName.set(name, parent);
      const pq = new THREE.Quaternion();
      if (b.parent) b.parent.getWorldQuaternion(pq);
      this.parentRestQ.set(name, rootInvQ.clone().multiply(pq));
      if (name.startsWith('Tail')) this.tailBones.push(name);
      if (name.startsWith('Wing')) this.hasWings = true;
    }
    this.tailBones.sort();
    // limb directions (to the child joint)
    const child: Record<string, string> = {
      UpperArm_L: 'LowerArm_L', LowerArm_L: 'Hand_L', UpperArm_R: 'LowerArm_R', LowerArm_R: 'Hand_R',
      UpperLeg_L: 'LowerLeg_L', LowerLeg_L: 'Foot_L', UpperLeg_R: 'LowerLeg_R', LowerLeg_R: 'Foot_R',
    };
    for (const [a, c] of Object.entries(child)) {
      const pa = this.restWorldPos.get(a);
      const pc = this.restWorldPos.get(c);
      if (pa && pc) this.restDir.set(a, pc.clone().sub(pa).normalize());
    }
    const hips = this.bones.get('Hips');
    if (hips?.parent) {
      const m = new THREE.Matrix4().copy(rootInv).multiply(hips.parent.matrixWorld);
      this.hipsParentInv = m.invert();
    }
    const fl = this.restWorldPos.get('Foot_L');
    const fr = this.restWorldPos.get('Foot_R');
    if (fl && fr) this.restAnkleY = Math.min(fl.y, fr.y) - box.min.y;
    // order bones parent-first
    const visit = (b: THREE.Object3D) => {
      if ((b as THREE.Bone).isBone) this.order.push(b.name);
      for (const c of b.children) visit(c);
    };
    visit(root);
  }
}

const tmpE = new THREE.Euler();
function eul(v: V3 | undefined, mirror: boolean, out = new THREE.Quaternion()): THREE.Quaternion {
  if (!v) return out.identity();
  tmpE.set(v[0] * DEG, (mirror ? -v[1] : v[1]) * DEG, (mirror ? -v[2] : v[2]) * DEG, 'XYZ');
  return out.setFromEuler(tmpE);
}
function dir(v: V3, mirror: boolean): THREE.Vector3 {
  return new THREE.Vector3(mirror ? -v[0] : v[0], v[1], v[2]).normalize();
}

/** Evaluate a pose into per-bone LOCAL quaternions + the hips local position. */
export function evaluatePose(rig: RigInfo, pose: Pose, mirror: boolean): { quats: Map<string, THREE.Quaternion>; hipsPos: THREE.Vector3 } {
  const G = new Map<string, THREE.Quaternion>();
  const gHips = eul(pose.hips?.rot, mirror);
  G.set('Hips', gHips);
  const gSpine = gHips.clone().multiply(eul(pose.spine, mirror));
  G.set('Spine', gSpine);
  const gChest = gSpine.clone().multiply(eul(pose.chest, mirror));
  G.set('Chest', gChest);
  const gNeck = gChest.clone().multiply(eul(pose.neck, mirror));
  G.set('Neck', gNeck);
  G.set('Head', gNeck.clone().multiply(eul(pose.head, mirror)));

  const limb = (side: 'L' | 'R', kind: 'arm' | 'leg', frame: THREE.Quaternion) => {
    const chain = kind === 'arm' ? ARM_CHAIN : LEG_CHAIN;
    // mirroring swaps which pose drives which side
    const srcSide = mirror ? (side === 'L' ? 'R' : 'L') : side;
    const lp: LimbPose | undefined = kind === 'arm' ? (srcSide === 'L' ? pose.armL : pose.armR) : srcSide === 'L' ? pose.legL : pose.legR;
    const upperName = `${chain[0]}_${side}`;
    const lowerName = `${chain[1]}_${side}`;
    const endName = `${chain[2]}_${side}`;
    if (kind === 'arm') G.set(`Shoulder_${side}`, frame.clone());
    if (!lp || !rig.restDir.has(upperName) || !rig.restDir.has(lowerName)) {
      G.set(upperName, frame.clone());
      G.set(lowerName, frame.clone());
      G.set(endName, frame.clone());
      return;
    }
    const r1 = rig.restDir.get(upperName)!.clone().applyQuaternion(frame);
    const t1 = dir(lp.upper, mirror);
    const gUpper = new THREE.Quaternion().setFromUnitVectors(r1, t1).multiply(frame);
    const r2 = rig.restDir.get(lowerName)!.clone().applyQuaternion(gUpper);
    const t2 = dir(lp.lower, mirror);
    const gLower = new THREE.Quaternion().setFromUnitVectors(r2, t2).multiply(gUpper);
    G.set(upperName, gUpper);
    G.set(lowerName, gLower);
    G.set(endName, gLower.clone().multiply(eul(lp.end, mirror)));
  };
  limb('L', 'arm', gChest);
  limb('R', 'arm', gChest);
  limb('L', 'leg', gHips);
  limb('R', 'leg', gHips);

  // tails curl segment by segment (the bend is shared between segments)
  let prev = gHips;
  const n = Math.max(1, rig.tailBones.length);
  const tailSeg: V3 | undefined = pose.tail ? [(pose.tail[0] * 1.4) / n, (pose.tail[1] * 1.4) / n, (pose.tail[2] * 1.4) / n] : undefined;
  for (const t of rig.tailBones) {
    const g = prev.clone().multiply(eul(tailSeg, mirror));
    G.set(t, g);
    prev = g;
  }
  // wings (symmetric)
  if (rig.hasWings) {
    for (const side of ['L', 'R'] as const) {
      const m = side === 'R' ? !mirror : mirror;
      const w1 = gChest.clone().multiply(eul(pose.wing, m));
      G.set(`Wing1_${side}`, w1);
      G.set(`Wing2_${side}`, w1.clone().multiply(eul(pose.wingTip, m)));
    }
  }

  // convert global deltas to local rotations
  const quats = new Map<string, THREE.Quaternion>();
  const posedWorld = new Map<string, THREE.Quaternion>();
  for (const name of rig.order) {
    const parent = rig.parentName.get(name) ?? null;
    let g = G.get(name);
    if (!g) g = parent ? G.get(parent) ?? new THREE.Quaternion() : new THREE.Quaternion();
    G.set(name, g);
    const w = g.clone().multiply(rig.restWorldQ.get(name)!);
    posedWorld.set(name, w);
    const pw = parent ? posedWorld.get(parent)! : rig.parentRestQ.get(name)!;
    quats.set(name, pw.clone().invert().multiply(w));
  }
  const h = rig.height;
  const off = new THREE.Vector3((pose.hips?.x ?? 0) * (mirror ? -h : h), (pose.hips?.y ?? 0) * h, (pose.hips?.z ?? 0) * h);
  const hipsModel = rig.restWorldPos.get('Hips')!.clone().add(off);
  const hipsPos = hipsModel.applyMatrix4(rig.hipsParentInv);
  return { quats, hipsPos };
}

function resolveTime(at: KeyTime, t: Timing, total: number): number {
  if (typeof at === 'number') return at * total;
  if (at === 'windup') return Math.max(1, t.startup * 0.65);
  if (at === 'strike') return t.startup + 1;
  if (at === 'strikeEnd') return Math.max(t.startup + 1.5, t.startup + t.active);
  if (at === 'end') return total;
  if ('frame' in at) return at.frame;
  return t.startup + 1 + (t.active - 1) * at.activeFrac;
}

/** Build a THREE.AnimationClip for an animation definition at a specific timing. */
export function buildClip(rig: RigInfo, name: string, def: AnimDef, timing: Timing, mirror: boolean): THREE.AnimationClip {
  const total = Math.max(2, timing.startup + timing.active + timing.recovery);
  const frames: number[] = [];
  const samples: Array<ReturnType<typeof evaluatePose>> = [];
  let last = -1;
  for (const k of def.keys) {
    let f = resolveTime(k.at, timing, total);
    f = Math.min(total, Math.max(0, f));
    if (f <= last) f = last + 0.01;
    last = f;
    frames.push(f / 60);
    samples.push(evaluatePose(rig, resolvePose(k.pose), mirror));
  }
  const tracks: THREE.KeyframeTrack[] = [];
  for (const bone of rig.order) {
    const values: number[] = [];
    for (const s of samples) {
      const q = s.quats.get(bone)!;
      values.push(q.x, q.y, q.z, q.w);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, frames, values));
  }
  const hp: number[] = [];
  for (const s of samples) hp.push(s.hipsPos.x, s.hipsPos.y, s.hipsPos.z);
  tracks.push(new THREE.VectorKeyframeTrack('Hips.position', frames, hp));
  return new THREE.AnimationClip(`${name}${mirror ? '@m' : ''}`, total / 60, tracks);
}

export function animIsGroundSnapped(name: string): boolean {
  const def = ANIMS[name];
  if (!def) return true;
  return !def.keys.some((k) => resolvePose(k.pose).free);
}

/**
 * Cut [from, to] (source frames) out of a baked clip. Only rotations are kept (plus the hips
 * position) so the model's proportions stay as imported; with `inPlace` the hips' horizontal
 * travel is removed, measured along the hips' parent "up" axis.
 */
export function cutBakedClip(src: THREE.AnimationClip, name: string, def: BakedAnim, root: THREE.Object3D): THREE.AnimationClip {
  return cutBakedSequence([{ src, from: def.from, to: def.to }], name, def, root);
}

/** Like cutBakedClip, for several clip segments joined back to back (frames renumbered from 0). */
export function cutBakedSequence(parts: Array<{ src: THREE.AnimationClip; from: number; to: number }>, name: string, def: BakedAnim, root: THREE.Object3D): THREE.AnimationClip {
  const keep = parts[0].src.tracks.filter((t) => t.name.endsWith('.quaternion') || t.name === 'Hips.position');
  // resample every track at each source frame of the cut (exported tracks can have sparse keys,
  // and a plain frame-range cut would drop the keys either side of the range)
  const samples: Array<[number, number]> = []; // [part index, source frame]
  parts.forEach((p, i) => {
    for (let f = p.from; f <= p.to; f++) samples.push([i, f]);
  });
  const times = samples.map((_, k) => k / def.fps);
  const tracks = keep.map((t) => {
    const interps = parts.map((p) => (p.src.tracks.find((x) => x.name === t.name) ?? t).createInterpolant());
    const size = t.getValueSize();
    const values: number[] = [];
    for (const [i, f] of samples) {
      const v = interps[i].evaluate(f / def.fps);
      for (let j = 0; j < size; j++) values.push(v[j]);
    }
    if (t.name.endsWith('.quaternion')) {
      for (let i = 0; i < values.length; i += 4) {
        const l = Math.hypot(values[i], values[i + 1], values[i + 2], values[i + 3]) || 1;
        for (let j = 0; j < 4; j++) values[i + j] /= l;
      }
      return new THREE.QuaternionKeyframeTrack(t.name, times, values);
    }
    return new THREE.VectorKeyframeTrack(t.name, times, values);
  });
  const clip = new THREE.AnimationClip(name, (samples.length - 1) / def.fps, tracks);
  const hips = clip.tracks.find((t) => t.name === 'Hips.position');
  if (hips && def.inPlace) {
    let hb: THREE.Object3D | undefined;
    root.traverse((o) => {
      if (o.name === 'Hips' && !hb) hb = o;
    });
    const up = new THREE.Vector3(0, 1, 0);
    if (hb?.parent) {
      root.updateMatrixWorld(true);
      const inv = new THREE.Matrix3().setFromMatrix4(hb.parent.matrixWorld).invert();
      up.applyMatrix3(inv).normalize();
    }
    const v = hips.values;
    const p0 = new THREE.Vector3(v[0], v[1], v[2]);
    const d = new THREE.Vector3();
    for (let i = 0; i < v.length; i += 3) {
      d.set(v[i], v[i + 1], v[i + 2]).sub(p0);
      const h = d.dot(up);
      v[i] = p0.x + up.x * h;
      v[i + 1] = p0.y + up.y * h;
      v[i + 2] = p0.z + up.z * h;
    }
  }
  if (hips && def.noRise) {
    // subtract the straight-line climb from the first to the last frame, so a looped climb stays level
    const v = hips.values;
    const n = v.length / 3 - 1;
    if (n > 0) {
      const d = [v[n * 3] - v[0], v[n * 3 + 1] - v[1], v[n * 3 + 2] - v[2]];
      for (let k = 0; k <= n; k++) for (let j = 0; j < 3; j++) v[k * 3 + j] -= (d[j] * k) / n;
    }
  }
  return clip;
}

/**
 * Drives a model's AnimationMixer from the simulation: the fighter state picks the
 * clip and the exact frame; the mixer only handles sampling and cross-fades.
 */
export class AnimationController {
  readonly mixer: THREE.AnimationMixer;
  private readonly rig: RigInfo;
  private readonly cache = new Map<string, THREE.AnimationClip>();
  private current: THREE.AnimationAction | null = null;
  private currentKey = '';
  readonly fallbacksUsed = new Set<string>();
  /** maps logical animation names to library names (from the character definition) */
  private readonly mapping: Record<string, string>;
  snap = true;
  /** logical name -> clip cut from the model's own baked animation */
  readonly baked = new Map<string, { clip: THREE.AnimationClip; def: BakedAnim }>();

  constructor(root: THREE.Object3D, rig: RigInfo, mapping: Record<string, string> = {}, baked: Record<string, BakedAnim> = {}) {
    this.mixer = new THREE.AnimationMixer(root);
    this.rig = rig;
    this.mapping = mapping;
    const clips = (root.userData.clips ?? []) as THREE.AnimationClip[];
    const find = (n?: string) => (n ? clips.find((c) => c.name === n) ?? clips.find((c) => c.name.startsWith(n)) : clips[0]);
    for (const [logical, def] of Object.entries(baked)) {
      if (def.parts) {
        const parts = def.parts.map((p) => ({ src: find(p.clip)!, from: p.from, to: p.to }));
        if (parts.some((p) => !p.src)) continue;
        const n = parts.reduce((a, p) => a + p.to - p.from + 1, 0);
        const seqDef = { ...def, from: 0, to: n - 1 };
        this.baked.set(logical, { clip: cutBakedSequence(parts, `baked:${logical}`, seqDef, root), def: seqDef });
        continue;
      }
      const src = find(def.clip);
      if (src) this.baked.set(logical, { clip: cutBakedClip(src, `baked:${logical}`, def, root), def });
    }
  }

  /** Resolve a logical animation name to an existing library animation (with documented fallbacks). */
  resolve(name: string): string {
    const mapped = this.mapping[name] ?? name;
    if (ANIMS[mapped]) return mapped;
    const fallback = FALLBACKS[mapped] ?? FALLBACKS[name] ?? 'idle';
    this.fallbacksUsed.add(`${name}->${fallback}`);
    return ANIMS[fallback] ? fallback : 'idle';
  }

  private clipFor(name: string, timing: Timing, mirror: boolean): THREE.AnimationClip {
    const key = `${name}|${timing.startup}|${timing.active}|${timing.recovery}|${mirror ? 1 : 0}`;
    let c = this.cache.get(key);
    if (!c) {
      c = buildClip(this.rig, name, ANIMS[name], timing, mirror);
      this.cache.set(key, c);
    }
    return c;
  }

  /**
   * @param frame frame within the animation (sim frames)
   * @param timing for attacks: the move's frame data; otherwise {startup:0, active:0, recovery:length}
   */
  play(logical: string, frame: number, timing: Timing, loop: boolean, mirror: boolean, fadeFrames = 4): void {
    const b = this.baked.get(logical);
    if (b) {
      this.playBaked(b.clip, b.def, frame, timing, fadeFrames);
      return;
    }
    const name = this.resolve(logical);
    const clip = this.clipFor(name, timing, mirror);
    const key = clip.name + '|' + clip.duration;
    if (key !== this.currentKey) {
      const action = this.mixer.clipAction(clip);
      action.reset();
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = true;
      action.timeScale = 0; // time is driven by the simulation
      action.play();
      if (this.current && fadeFrames > 0) this.current.crossFadeTo(action, fadeFrames / 60, false);
      else if (this.current) this.current.stop();
      this.current = action;
      this.currentKey = key;
      this.snap = animIsGroundSnapped(name);
    }
    const dur = clip.duration;
    let t = frame / 60;
    if (loop) t = ((t % dur) + dur) % dur;
    else t = Math.min(dur - 1e-4, Math.max(0, t));
    this.current!.time = t;
  }

  private playBaked(clip: THREE.AnimationClip, def: BakedAnim, frame: number, timing: Timing, fadeFrames: number): void {
    this.switchTo(clip, false, fadeFrames, clip.name);
    this.snap = false;
    const dur = clip.duration;
    const total = timing.startup + timing.active + timing.recovery;
    let t: number;
    if (def.loop && total > 0) {
      const lp = def.loop;
      const s = Math.max(1, timing.startup);
      const a = Math.max(1, timing.active);
      const r = Math.max(1, timing.recovery);
      let src: number;
      if (frame <= s) src = def.from + ((lp.from - def.from) * frame) / s;
      else if (frame < s + a) {
        const u = ((frame - s) / a) * lp.count;
        src = lp.from + (u - Math.floor(u)) * (lp.to - lp.from);
      } else src = lp.to + ((def.to - lp.to) * Math.min(1, (frame - s - a) / r));
      t = (src - def.from) / def.fps;
    } else if (def.hitAt?.length && timing.hitFrames?.length && total > 0) {
      // piecewise-linear warp: move start -> from, each hit frame -> its contact frame, move end -> to
      const pts: Array<[number, number]> = [[0, 0]];
      def.hitAt.forEach((src, i) => {
        const sim = timing.hitFrames![Math.min(i, timing.hitFrames!.length - 1)];
        if (sim > pts[pts.length - 1][0]) pts.push([sim, (src - def.from) / def.fps]);
      });
      pts.push([Math.max(total, pts[pts.length - 1][0] + 1), dur]);
      const k = pts.findIndex((p) => p[0] >= frame);
      if (k <= 0) t = 0;
      else {
        const [f0, t0] = pts[k - 1];
        const [f1, t1] = pts[k];
        t = t0 + ((frame - f0) / (f1 - f0)) * (t1 - t0);
      }
      if (frame > pts[pts.length - 1][0]) t = dur;
    } else if (def.repeat) {
      t = (frame / 60) * (def.speed ?? 1);
      t = ((t % dur) + dur) % dur;
    } else t = def.fit && total > 0 ? (frame / total) * dur : (frame / 60) * (def.speed ?? 1);
    this.current!.time = Math.min(dur - 1e-4, Math.max(0, t));
  }

  private switchTo(clip: THREE.AnimationClip, loop: boolean, fadeFrames: number, key: string): void {
    if (key === this.currentKey) return;
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.clampWhenFinished = true;
    action.timeScale = 0;
    action.play();
    if (this.current && fadeFrames > 0) this.current.crossFadeTo(action, fadeFrames / 60, false);
    else if (this.current) this.current.stop();
    this.current = action;
    this.currentKey = key;
  }

  update(dt: number): void {
    this.mixer.update(dt);
    // stop actions that have fully faded out
    for (const a of (this.mixer as unknown as { _actions: THREE.AnimationAction[] })._actions ?? []) {
      if (a !== this.current && a.isRunning() && a.getEffectiveWeight() <= 0.001) a.stop();
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
    this.cache.clear();
  }
}

/** Documented fallbacks when a mapped animation is missing. */
export const FALLBACKS: Record<string, string> = {
  hit_crouch: 'hit_body',
  block_air: 'block',
  block_crouch: 'block',
  backdash: 'walk_backward',
  dash: 'walk_forward',
  throw_whiff: 'mp',
  jump_squat: 'crouch',
  land: 'crouch',
  victory: 'idle',
  defeat: 'knockdown',
};
