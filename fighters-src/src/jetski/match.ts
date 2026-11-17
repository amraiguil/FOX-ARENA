import type { Race } from './sim';
import { GRACE_SECONDS } from './sim';
import { TRACKS, type Track } from './tracks';

/** FOX Jetski Racing match: exactly three rounds, 3 points for 1st and 1 for 2nd; ties go to total time. */
export const ROUNDS = 3;
export const POINTS = [3, 1];

export interface RoundResult {
  round: number;
  track: string;
  /** racer indices in finishing order */
  order: number[];
  /** race time per racer (s); a racer who did not finish gets the winner's time plus the grace period */
  times: number[];
  finished: boolean[];
  points: number[];
}

export class JetMatch {
  readonly results: RoundResult[] = [];
  /** 1-based round about to be (or being) raced */
  round = 1;
  constructor(readonly racers = 2) {}

  get track(): Track {
    return TRACKS[(this.round - 1) % TRACKS.length];
  }
  get over(): boolean {
    return this.results.length >= ROUNDS;
  }

  /** Record a finished race and move on to the next round. */
  record(race: Race): RoundResult {
    return this.recordRaw(
      race.track.id,
      race.jets.map((j) => j.finished),
      race.jets.map((j) => j.finishTime),
      race.jets.map((j) => j.prog),
    );
  }

  recordRaw(track: string, finished: boolean[], finishTimes: number[], prog: number[]): RoundResult {
    const idx = finished.map((_, i) => i);
    const order = idx.sort((a, b) => (finished[a] !== finished[b] ? (finished[a] ? -1 : 1) : finished[a] ? finishTimes[a] - finishTimes[b] : prog[b] - prog[a]));
    const best = Math.min(...finishTimes.filter((_, i) => finished[i]), Infinity);
    const times = finished.map((f, i) => (f ? finishTimes[i] : (isFinite(best) ? best : 0) + GRACE_SECONDS));
    const points = finished.map(() => 0);
    order.forEach((r, place) => (points[r] = POINTS[place] ?? 0));
    const res: RoundResult = { round: this.round, track, order: [...order], times, finished: [...finished], points };
    this.results.push(res);
    if (!this.over) this.round++;
    return res;
  }

  totals(): number[] {
    const t = Array.from({ length: this.racers }, () => 0);
    for (const r of this.results) r.points.forEach((p, i) => (t[i] += p));
    return t;
  }
  totalTimes(): number[] {
    const t = Array.from({ length: this.racers }, () => 0);
    for (const r of this.results) r.times.forEach((p, i) => (t[i] += p));
    return t;
  }

  /** Winner after the last round: most points, then the lower total race time; null only on an exact tie. */
  winner(): { racer: number | null; by: 'points' | 'time' | 'tie' } {
    const p = this.totals();
    const best = Math.max(...p);
    const top = p.map((v, i) => (v === best ? i : -1)).filter((i) => i >= 0);
    if (top.length === 1) return { racer: top[0], by: 'points' };
    const tt = this.totalTimes();
    const fastest = Math.min(...top.map((i) => tt[i]));
    const quick = top.filter((i) => Math.abs(tt[i] - fastest) < 1e-6);
    return quick.length === 1 ? { racer: quick[0], by: 'time' } : { racer: null, by: 'tie' };
  }
}
