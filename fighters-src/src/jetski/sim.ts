import { nearestSample, RAMP_HALF, wrapDiff, type Track } from './tracks';

/**
 * FOX Jetski Racing simulation: arcade jetski physics on a flat water plane, track walls, checkpoints,
 * laps and the race clock. Fixed 60 Hz steps, no rendering: the same code runs in tests, for the CPU
 * rider and for each online player's own jetski.
 */
export const SIM_HZ = 60;
const DT = 1 / SIM_HZ;

export const PHYS = {
  maxSpeed: 31, // m/s (about 112 km/h)
  boostSpeed: 1.36, // x maxSpeed while boosting
  accel: 17,
  boostAccel: 1.8,
  brake: 30,
  reverse: 7,
  water: 0.16, // drag per second, always
  coast: 0.5, // extra drag per second off the throttle
  grip: 5.5, // how fast sideways slip dies away
  driftGrip: 1.5,
  turn: 1.95, // rad/s at the best turning speed
  driftTurn: 1.55,
  boostDrain: 0.34, // meter per second
  boostFill: 0.055,
  driftFill: 0.02,
  gateFill: 0.04,
  /** passing a slalom buoy on the correct side charges the boost; the wrong side costs some */
  buoyFill: 0.15,
  buoyMiss: 0.3,
  buoyRadius: 1.25,
  radius: 1.35,
};

export interface JetInput {
  throttle: number;
  brake: number;
  /** -1 = left, 1 = right */
  steer: number;
  boost: boolean;
  drift: boolean;
}
export const NO_INPUT: JetInput = { throttle: 0, brake: 0, steer: 0, boost: false, drift: false };

export interface Jet {
  x: number;
  z: number;
  /** heading: forward = (sin h, cos h) */
  h: number;
  vx: number;
  vz: number;
  /** boost meter 0..1 */
  boost: number;
  boosting: boolean;
  drifting: boolean;
  /** nearest centreline sample, and the same unwrapped across laps (race progress) */
  idx: number;
  prog: number;
  /** checkpoints passed in total; lap = floor(cp / gates) */
  cp: number;
  lap: number;
  finished: boolean;
  /** race time (s) at each checkpoint, and at the finish */
  cpTimes: number[];
  finishTime: number;
  /** visuals: roll into turns (-1..1, + = leaning right), seconds since the last wall or jetski bump */
  lean: number;
  bump: number;
  /** steering as last applied (for the rider's arms) */
  steer: number;
  /** slalom buoys dealt with so far (passed or missed), and how many of them were passed correctly */
  nb: number;
  buoysHit: number;
  /** progress at the last step, to see when a jump ramp has been crossed */
  lastProg: number;
}

export type RaceEvent = { type: 'gate' | 'lap' | 'finish' | 'wall' | 'bump' | 'go' | 'count' | 'buoy' | 'miss' | 'stun' | 'ramp'; jet: number; value?: number };

export function speedOf(j: Jet): number {
  return Math.hypot(j.vx, j.vz);
}

export function newJet(track: Track, slot: number): Jet {
  // grid: three samples behind the line, one each side of the centre, facing down the course
  const i = (track.n - 3) % track.n;
  const side = slot === 0 ? -1 : 1;
  const nx = track.tz[i];
  const nz = -track.tx[i];
  return {
    x: track.xs[i] + nx * side * 4.2,
    z: track.zs[i] + nz * side * 4.2,
    h: Math.atan2(track.tx[i], track.tz[i]),
    vx: 0,
    vz: 0,
    boost: 0.35,
    boosting: false,
    drifting: false,
    idx: i,
    prog: -3,
    cp: 0,
    lap: 0,
    finished: false,
    cpTimes: [],
    finishTime: 0,
    lean: 0,
    bump: 9,
    steer: 0,
    nb: 0,
    buoysHit: 0,
    lastProg: -3,
  };
}

/** Advance one jetski by one step. Returns true if it scraped a track wall hard. */
export function stepJet(j: Jet, inp: JetInput, track: Track): boolean {
  const fx = Math.sin(j.h);
  const fz = Math.cos(j.h);
  const rx = fz;
  const rz = -fx;
  let vf = j.vx * fx + j.vz * fz;
  let vl = j.vx * rx + j.vz * rz;
  const throttle = j.finished ? 0 : inp.throttle;
  // the boost fires only from a full meter; once lit it runs while held, until the meter is empty
  j.boosting = !j.finished && inp.boost && throttle > 0 && (j.boosting ? j.boost > 0.01 : j.boost >= 0.999);
  j.drifting = !j.finished && inp.drift && Math.abs(vf) > 6;
  const top = PHYS.maxSpeed * (j.boosting ? PHYS.boostSpeed : 1);
  if (throttle > 0 && vf < top) vf += PHYS.accel * (j.boosting ? PHYS.boostAccel : 1) * throttle * (1 - Math.max(0, vf) / top) * DT + 0.6 * DT;
  if (inp.brake > 0 && !j.finished) vf = Math.max(-PHYS.reverse, vf - PHYS.brake * inp.brake * DT);
  // water resistance: under power it is the (1 - v / top) term above; off the throttle the hull digs in
  if (throttle <= 0 || vf < 0) vf *= Math.exp(-(PHYS.water + PHYS.coast + (j.finished ? 1.2 : 0)) * DT);
  if (vf > top) vf -= (vf - top) * 2.5 * DT;
  vl *= Math.exp(-(j.drifting ? PHYS.driftGrip : PHYS.grip) * DT);
  // steering needs way on; it is sharpest at mid speed and tightens again in a drift
  const sp = Math.min(1, Math.abs(vf) / 8) * (1 - 0.34 * Math.min(1, Math.max(0, vf) / PHYS.maxSpeed));
  const steer = j.finished ? 0 : Math.max(-1, Math.min(1, inp.steer));
  // heading grows toward the rider's left, so steering right turns it down
  const rate = -steer * PHYS.turn * sp * (j.drifting ? PHYS.driftTurn : 1) * (vf < -0.5 ? -1 : 1);
  j.steer += (steer - j.steer) * Math.min(1, 12 * DT);
  j.vx = fx * vf + rx * vl;
  j.vz = fz * vf + rz * vl;
  j.h += rate * DT;
  j.x += j.vx * DT;
  j.z += j.vz * DT;
  j.lean += ((-rate / PHYS.turn) * (0.55 + 0.45 * Math.min(1, Math.abs(vf) / PHYS.maxSpeed)) * (j.drifting ? 1.25 : 1) - j.lean) * Math.min(1, 7 * DT);
  // boost meter: drains in use; refills slowly, faster while drifting
  if (j.boosting) j.boost = Math.max(0, j.boost - PHYS.boostDrain * DT);
  else j.boost = Math.min(1, j.boost + (PHYS.boostFill + (j.drifting ? PHYS.driftFill * Math.min(1, Math.abs(vl) / 5) * 6 : 0)) * DT);
  j.bump += DT;
  return wall(j, track);
}

/** Keep a jetski between the buoy lines; returns true on a hard scrape. */
function wall(j: Jet, track: Track): boolean {
  const i = nearestSample(track, j.x, j.z, j.idx);
  j.prog += wrapDiff(track, j.idx, i);
  j.idx = i;
  const nx = track.tz[i];
  const nz = -track.tx[i];
  const d = (j.x - track.xs[i]) * nx + (j.z - track.zs[i]) * nz;
  const lim = track.halfWidth - PHYS.radius;
  if (Math.abs(d) <= lim) return false;
  const s = Math.sign(d);
  j.x -= nx * s * (Math.abs(d) - lim);
  j.z -= nz * s * (Math.abs(d) - lim);
  const out = (j.vx * nx + j.vz * nz) * s;
  if (out <= 0) return false;
  // bounce off the buoy line and lose speed in proportion to how square the hit was
  j.vx -= nx * s * out * 1.35;
  j.vz -= nz * s * out * 1.35;
  const keep = out > 3 ? 0.78 : 0.96;
  j.vx *= keep;
  j.vz *= keep;
  if (out > 3) j.bump = 0;
  return out > 3;
}

/** Two jetskis touching: push apart and trade a little speed. `moveB` false = b is a remote player. */
export function collide(a: Jet, b: Jet, moveB = true): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dz);
  const min = PHYS.radius * 2;
  if (d >= min || d < 1e-4) return false;
  const nx = dx / d;
  const nz = dz / d;
  const push = (min - d) * (moveB ? 0.5 : 1);
  a.x -= nx * push;
  a.z -= nz * push;
  if (moveB) {
    b.x += nx * push;
    b.z += nz * push;
  }
  const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (rel < 0) {
    const k = rel * (moveB ? 0.55 : 0.8);
    a.vx += nx * k;
    a.vz += nz * k;
    if (moveB) {
      b.vx -= nx * k;
      b.vz -= nz * k;
    }
    a.bump = 0;
    if (moveB) b.bump = 0;
    return true;
  }
  return false;
}

export type RacePhase = 'countdown' | 'racing' | 'done';
/** frames of 3-2-1 before GO, and how long the others get once somebody finishes */
export const COUNTDOWN_FRAMES = 3 * SIM_HZ;
export const GRACE_SECONDS = 20;

export class Race {
  readonly jets: Jet[];
  phase: RacePhase = 'countdown';
  /** frames since the countdown began */
  frame = 0;
  /** race time in seconds (0 until GO) */
  time = 0;
  /** jets whose movement comes from the network: this sim does not integrate them */
  readonly external: boolean[];
  private firstFinish = -1;
  /** an online opponent's own race clock (seconds since GO on their screen), as last reported */
  readonly remoteClock: number[] = [];

  constructor(readonly track: Track, racers = 2, external: boolean[] = []) {
    this.jets = Array.from({ length: racers }, (_, i) => newJet(track, i));
    this.external = this.jets.map((_, i) => !!external[i]);
  }

  /** Mark checkpoints, laps and the finish for a jet from its progress along the course. */
  private progress(i: number, ev: RaceEvent[]): void {
    const j = this.jets[i];
    const t = this.track;
    const per = t.n / t.gates;
    while (!j.finished && j.prog >= (j.cp + 1) * per) {
      j.cp++;
      j.cpTimes.push(this.time);
      j.boost = Math.min(1, j.boost + PHYS.gateFill);
      if (j.cp % t.gates === 0) {
        j.lap++;
        if (j.lap >= t.laps) {
          j.finished = true;
          j.finishTime = this.time;
          if (this.firstFinish < 0) this.firstFinish = this.time;
          ev.push({ type: 'finish', jet: i, value: this.time });
        } else ev.push({ type: 'lap', jet: i, value: j.lap });
      } else ev.push({ type: 'gate', jet: i, value: j.cp });
    }
  }

  /** Slalom: score the next buoy as the jet passes it, and bounce off it on contact. */
  private slalom(i: number, ev: RaceEvent[]): void {
    const j = this.jets[i];
    const t = this.track;
    const B = t.buoys.length;
    const b = t.buoys[j.nb % B];
    const at = Math.floor(j.nb / B) * t.n + b.i;
    const bx = t.xs[b.i] + t.tz[b.i] * b.d;
    const bz = t.zs[b.i] - t.tx[b.i] * b.d;
    const dx = j.x - bx;
    const dz = j.z - bz;
    const dist = Math.hypot(dx, dz);
    const min = PHYS.radius + PHYS.buoyRadius;
    if (dist < min && dist > 1e-4) {
      // ran into it: knocked back and stunned
      j.x += (dx / dist) * (min - dist);
      j.z += (dz / dist) * (min - dist);
      const into = -(j.vx * dx + j.vz * dz) / dist;
      if (into > 2) {
        j.vx = (j.vx + (dx / dist) * into * 1.3) * 0.55;
        j.vz = (j.vz + (dz / dist) * into * 1.3) * 0.55;
        j.bump = 0;
        ev.push({ type: 'stun', jet: i });
      }
    }
    if (j.finished || j.prog < at) return;
    // which side of the buoy did the jet cross on? (+ = left of the centreline)
    const side = dx * t.tz[b.i] - dz * t.tx[b.i];
    const ok = b.kind === 'R' ? side < 0 : side > 0;
    j.nb++;
    if (ok) {
      j.buoysHit++;
      j.boost = Math.min(1, j.boost + PHYS.buoyFill);
      ev.push({ type: 'buoy', jet: i, value: j.nb });
    } else {
      j.boost = Math.max(0, j.boost - PHYS.buoyMiss);
      ev.push({ type: 'miss', jet: i, value: j.nb });
    }
  }

  /** Jump ramps: riding over one at speed gives a burst of boost (the scene throws the jetski in the air). */
  private jumps(i: number, ev: RaceEvent[]): void {
    const j = this.jets[i];
    const t = this.track;
    const was = j.lastProg;
    j.lastProg = j.prog;
    if (!t.ramps.length || j.finished || j.prog <= was) return;
    for (const r of t.ramps) {
      // ramp positions repeat every lap: did the progress pass this one during the step?
      const lapBase = Math.floor(j.prog / t.n) * t.n;
      const at = lapBase + r.i;
      if (!(was < at && j.prog >= at)) continue;
      const off = (j.x - t.xs[r.i]) * t.tz[r.i] - (j.z - t.zs[r.i]) * t.tx[r.i];
      if (Math.abs(off - r.d) > RAMP_HALF || speedOf(j) < 10) continue;
      j.boost = Math.min(1, j.boost + 0.12);
      ev.push({ type: 'ramp', jet: i, value: speedOf(j) });
    }
  }

  step(inputs: JetInput[]): RaceEvent[] {
    const ev: RaceEvent[] = [];
    this.frame++;
    if (this.phase === 'countdown') {
      if (this.frame % SIM_HZ === 1 && this.frame <= COUNTDOWN_FRAMES) ev.push({ type: 'count', jet: -1, value: 3 - Math.floor(this.frame / SIM_HZ) });
      if (this.frame > COUNTDOWN_FRAMES) {
        this.phase = 'racing';
        ev.push({ type: 'go', jet: -1 });
      }
      return ev;
    }
    if (this.phase === 'done') return ev;
    this.time += DT;
    this.jets.forEach((j, i) => {
      if (this.external[i]) return;
      if (stepJet(j, inputs[i] ?? NO_INPUT, this.track)) ev.push({ type: 'wall', jet: i });
      this.slalom(i, ev);
      this.jumps(i, ev);
      this.progress(i, ev);
    });
    for (let a = 0; a < this.jets.length; a++)
      for (let b = a + 1; b < this.jets.length; b++) {
        if (this.external[a] && this.external[b]) continue;
        const hit = this.external[a] ? collide(this.jets[b], this.jets[a], false) : collide(this.jets[a], this.jets[b], !this.external[b]);
        if (hit) ev.push({ type: 'bump', jet: this.external[a] ? b : a });
      }
    const allDone = this.jets.every((j) => j.finished);
    // the round closes once everyone is home, or once each racer still out has had GRACE_SECONDS on
    // their OWN clock since the first finish: online, both screens then reach the same verdict even
    // when one device runs slower than the other
    const clock = (i: number) => (this.external[i] ? (this.remoteClock[i] ?? 0) : this.time);
    if (allDone || (this.firstFinish >= 0 && this.jets.every((j, i) => j.finished || clock(i) - this.firstFinish >= GRACE_SECONDS))) this.phase = 'done';
    return ev;
  }

  /** A remote player's finish, once the local referee has accepted it. */
  markFinished(i: number, time: number): void {
    const j = this.jets[i];
    if (j.finished) return;
    j.finished = true;
    j.finishTime = time;
    // every clock starts at GO, so a finish time from the other screen compares directly with ours
    if (this.firstFinish < 0 || time < this.firstFinish) this.firstFinish = time;
  }

  /** Finishing order: finishers by time, then the rest by distance covered. */
  order(): number[] {
    return this.jets
      .map((_, i) => i)
      .sort((a, b) => {
        const ja = this.jets[a];
        const jb = this.jets[b];
        if (ja.finished !== jb.finished) return ja.finished ? -1 : 1;
        return ja.finished ? ja.finishTime - jb.finishTime : jb.prog - ja.prog;
      });
  }

  /** 1-based live position of a jet. */
  place(i: number): number {
    return this.order().indexOf(i) + 1;
  }
}

/** CPU rider: aims at a point further down the course the faster it goes, brakes into tight turns. */
export function cpuInput(j: Jet, track: Track, skill: number, rival?: Jet): JetInput {
  const sp = speedOf(j);
  const look = Math.round(4 + sp * 0.3);
  const a = (j.idx + look) % track.n;
  // how hard the course bends over the next 40 m, as a turn radius
  const far = (j.idx + Math.round(40 / track.step)) % track.n;
  const cross = track.tx[j.idx] * track.tz[far] - track.tz[j.idx] * track.tx[far];
  const dot = track.tx[j.idx] * track.tx[far] + track.tz[j.idx] * track.tz[far];
  const bend = Math.atan2(cross, dot);
  const radius = 40 / Math.max(0.02, Math.abs(bend));
  // line: the inside of the bend ahead (bend < 0 turns left), unless a slalom buoy is coming up,
  // in which case aim to pass it on its correct side
  let inside = -Math.max(-1, Math.min(1, bend * 1.6)) * (track.halfWidth - 5) * 0.6;
  const B = track.buoys.length;
  const nb = track.buoys[j.nb % B];
  const ahead = Math.floor(j.nb / B) * track.n + nb.i - j.prog;
  if (ahead < 70 / track.step && skill > 0.8) {
    // steer for the passing side, over-correcting by how far off it the jetski still is
    const want = nb.d + (nb.kind === 'R' ? -4 : 4);
    const now = (j.x - track.xs[j.idx]) * track.tz[j.idx] - (j.z - track.zs[j.idx]) * track.tx[j.idx];
    const lim = track.halfWidth - 3;
    inside = Math.max(-lim, Math.min(lim, want + (want - now) * 1.2));
  }
  if (rival) {
    // somebody alongside or just ahead: move over to the side we are already on
    const along = rival.prog - j.prog;
    const lat = (k: Jet) => (k.x - track.xs[k.idx]) * track.tz[k.idx] - (k.z - track.zs[k.idx]) * track.tx[k.idx];
    const side = lat(j) - lat(rival);
    if (along > -1.2 && along < 3 && Math.abs(side) < 4.5) inside = Math.max(-(track.halfWidth - 3), Math.min(track.halfWidth - 3, inside + (side >= 0 ? 1 : -1) * (4.5 - Math.abs(side)) * 1.6));
  }
  // a jump ramp coming up: line up on it (it is worth more than a buoy)
  for (const r of track.ramps) {
    const ahead = wrapDiff(track, j.idx, r.i);
    if (ahead > 0 && ahead < 55 / track.step && skill > 0.85) {
      const now = (j.x - track.xs[j.idx]) * track.tz[j.idx] - (j.z - track.zs[j.idx]) * track.tx[j.idx];
      inside = r.d + (r.d - now) * 0.8;
    }
  }
  const tx = track.xs[a] + track.tz[a] * inside;
  const tz = track.zs[a] - track.tx[a] * inside;
  let diff = Math.atan2(tx - j.x, tz - j.z) - j.h;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  // the tightest circle this jetski can hold at its present speed, drifting
  const need = sp / (PHYS.turn * PHYS.driftTurn * (1 - 0.34 * Math.min(1, sp / PHYS.maxSpeed)));
  const tight = radius < need * 1.9;
  const tooFast = radius < need * 1.25;
  // a little rubber band so races stay close: push when behind, ease when far ahead
  const gap = rival ? rival.prog - j.prog : 0;
  const top = skill * (gap > 6 ? 1.03 : gap < -14 ? 0.94 : 1);
  return {
    throttle: tooFast || sp > PHYS.maxSpeed * top ? 0 : 1,
    brake: tooFast && sp > 15 ? 0.5 : 0,
    steer: -Math.max(-1, Math.min(1, diff * 2.8)),
    boost: !tight && Math.abs(diff) < 0.1 && (j.boosting || j.boost >= 0.999) && skill > 0.93,
    drift: tight && sp > 15 && Math.abs(diff) > 0.2,
  };
}
