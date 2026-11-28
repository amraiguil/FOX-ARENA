/**
 * FOX Jetski Racing: the three courses. Each is a closed loop on the water (x, z in metres), built
 * from a few control points and resampled every ~4 m. Racers start just behind sample 0 and run in
 * the direction of increasing samples; `gates` checkpoints per lap are spread evenly along it.
 */
export interface Track {
  id: string;
  name: string;
  blurb: string;
  /** centreline samples */
  xs: number[];
  zs: number[];
  /** unit tangent at each sample */
  tx: number[];
  tz: number[];
  n: number;
  /** metres between samples */
  step: number;
  halfWidth: number;
  length: number;
  laps: number;
  /** checkpoints per lap (the last one is the start / finish line) */
  gates: number;
  /** slalom buoys, in course order: sample index, sideways offset (m, + = left of the centreline) and kind */
  buoys: Buoy[];
  /** scenery: tropical islands, or a city marina at sunset */
  theme: 'tropical' | 'marina';
  /** jump ramps floating on the course: sample index, sideways offset of the ramp's centre (m) */
  ramps: Array<{ i: number; d: number }>;
  /** marina: the run of samples (from..to, inclusive) that goes up the canal between the quays */
  canal: [number, number] | null;
}

/** Half the width of a jump ramp (m). */
export const RAMP_HALF = 3.4;

/** R (red): pass on its right. L (yellow): pass on its left. */
export interface Buoy {
  i: number;
  d: number;
  kind: 'R' | 'L';
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
}

export function buildTrack(id: string, name: string, blurb: string, ctrl: Array<[number, number]>, halfWidth: number, laps: number, gates = 6, step = 4): Track {
  // dense pass, then resample to even spacing
  const dx: number[] = [];
  const dz: number[] = [];
  const m = ctrl.length;
  for (let i = 0; i < m; i++) {
    const a = ctrl[(i + m - 1) % m];
    const b = ctrl[i];
    const c = ctrl[(i + 1) % m];
    const d = ctrl[(i + 2) % m];
    for (let k = 0; k < 40; k++) {
      dx.push(catmull(a[0], b[0], c[0], d[0], k / 40));
      dz.push(catmull(a[1], b[1], c[1], d[1], k / 40));
    }
  }
  const cum = [0];
  for (let i = 1; i <= dx.length; i++) cum.push(cum[i - 1] + Math.hypot(dx[i % dx.length] - dx[i - 1], dz[i % dx.length] - dz[i - 1]));
  const length = cum[dx.length];
  const n = Math.round(length / step);
  const xs: number[] = [];
  const zs: number[] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = (i / n) * length;
    while (cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const k = (j + 1) % dx.length;
    xs.push(dx[j] + (dx[k] - dx[j]) * t);
    zs.push(dz[j] + (dz[k] - dz[j]) * t);
  }
  const tx: number[] = [];
  const tz: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n;
    const b = (i + 1) % n;
    const l = Math.hypot(xs[b] - xs[a], zs[b] - zs[a]) || 1;
    tx.push((xs[b] - xs[a]) / l);
    tz.push((zs[b] - zs[a]) / l);
  }
  // slalom: a buoy roughly every 75 m, alternately left and right of the centreline, clear of the gates
  const nb = Math.max(6, Math.round(length / 75 / 2) * 2);
  const buoys: Buoy[] = [];
  for (let k = 0; k < nb; k++) {
    const i = Math.round(((k + 0.5) / nb) * n) % n;
    const kind = k % 2 ? 'L' : 'R';
    buoys.push({ i, d: (kind === 'R' ? 1 : -1) * halfWidth * 0.28, kind });
  }
  return { id, name, blurb, xs, zs, tx, tz, n, step: length / n, halfWidth, length, laps, gates, buoys, theme: 'tropical', ramps: [], canal: null };
}

/** Round 1, the marina: up a city canal between two quays, under a road bridge, then out to sea and back. */
const MARINA: Array<[number, number]> = [
  [-170, -120],
  [-60, -120],
  [60, -120],
  [170, -120],
  [232, -82],
  [250, 0],
  [222, 80],
  [140, 128],
  [30, 140],
  [-70, 126],
  [-160, 142],
  [-232, 92],
  [-252, 4],
  [-232, -84],
];
function marina(): Track {
  const t = buildTrack('marina', 'Temple Garden', 'A sunset sprint along the river through the temple garden, under the red bridge and over the jumps.', MARINA, 14, 2);
  t.theme = 'marina';
  // the canal: the straight between the quays (z = -120, x from -160 to 160)
  let from = -1;
  let to = -1;
  for (let i = 0; i < t.n; i++) {
    const inside = Math.abs(t.zs[i] + 120) < 4 && t.xs[i] > -165 && t.xs[i] < 165;
    if (inside && from < 0) from = i;
    if (inside) to = i;
  }
  t.canal = from >= 0 ? [from, to] : null;
  // two ramps out at sea, on the long back straight and coming into the last bend
  const at = (fx: number, fz: number) => nearestSample(t, fx, fz);
  t.ramps = [
    { i: at(80, 136), d: 0 },
    { i: at(-115, 133), d: -3 },
  ];
  // no slalom buoys in the canal (the quays are close) or on a ramp's run-up
  t.buoys = t.buoys.filter((b) => !(t.canal && b.i >= t.canal[0] - 4 && b.i <= t.canal[1] + 4) && t.ramps.every((r) => Math.abs(wrapDiff(t, r.i, b.i)) > 10));
  return t;
}

/** Round 2: a wide, flowing loop among tropical islands. */
const HARBOR: Array<[number, number]> = [[0, -125], [95, -118], [160, -55], [152, 45], [90, 112], [0, 124], [-92, 112], [-152, 45], [-160, -55], [-95, -118]];
/** Two coves joined by a chicane (not in the current three-round match; kept for a later course). */
export const COVES: Array<[number, number]> = [[0, -120], [100, -150], [195, -95], [175, 0], [95, 35], [150, 115], [85, 175], [-20, 140], [-95, 175], [-185, 110], [-150, 10], [-195, -85], [-100, -145]];
/** Round 3: the technical one, with two hairpins. */
const REEF: Array<[number, number]> = [[0, -150], [110, -170], [215, -130], [235, -40], [165, 10], [95, -45], [25, 5], [70, 85], [165, 95], [215, 170], [120, 220], [0, 185], [-90, 225], [-200, 175], [-190, 85], [-105, 55], [-85, -25], [-175, -45], [-215, -125], [-115, -175]];

const scaled = (pts: Array<[number, number]>, k: number): Array<[number, number]> => pts.map(([x, z]) => [x * k, z * k]);

export const TRACKS: Track[] = [
  marina(),
  buildTrack('harbor', 'Harbor Loop', 'Wide and fast among the islands. Find the racing line.', HARBOR, 15, 2),
  buildTrack('reef', 'Reef Sprint', 'Tight hairpins. Drift or lose time.', scaled(REEF, 0.62), 12.5, 2),
];

/** Signed shortest way from sample a to sample b around the loop. */
export function wrapDiff(track: Track, a: number, b: number): number {
  let d = b - a;
  if (d > track.n / 2) d -= track.n;
  if (d < -track.n / 2) d += track.n;
  return d;
}

/** Nearest centreline sample to (x, z), searching around `near` (or everywhere when near < 0). */
export function nearestSample(track: Track, x: number, z: number, near = -1): number {
  let best = 0;
  let bd = Infinity;
  const lo = near < 0 ? 0 : -8;
  const hi = near < 0 ? track.n - 1 : 14;
  for (let k = lo; k <= hi; k++) {
    const i = near < 0 ? k : (((near + k) % track.n) + track.n) % track.n;
    const d = (track.xs[i] - x) ** 2 + (track.zs[i] - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}
