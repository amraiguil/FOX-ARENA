import { describe, expect, it } from 'vitest';
import { JetMatch } from '../../src/jetski/match';
import { collide, COUNTDOWN_FRAMES, cpuInput, newJet, NO_INPUT, PHYS, Race, speedOf, stepJet } from '../../src/jetski/sim';
import { nearestSample, TRACKS } from '../../src/jetski/tracks';

describe('jetski tracks', () => {
  it('three distinct closed courses that never run into themselves', () => {
    expect(TRACKS.map((t) => t.id)).toEqual(['marina', 'harbor', 'reef']);
    for (const t of TRACKS) {
      expect(t.length).toBeGreaterThan(600);
      expect(t.length).toBeLessThan(1500);
      let min = Infinity;
      for (let i = 0; i < t.n; i += 2)
        for (let j = i + 2; j < t.n; j += 2) {
          const along = Math.min(j - i, t.n - (j - i)) * t.step;
          if (along < t.halfWidth * 5) continue;
          min = Math.min(min, Math.hypot(t.xs[i] - t.xs[j], t.zs[i] - t.zs[j]));
        }
      // separate stretches of water stay more than two track widths apart (room for both buoy lines)
      expect(min, t.id).toBeGreaterThan(t.halfWidth * 2 + 6);
    }
  });
});

describe('jetski physics', () => {
  const t = TRACKS[0];
  it('the boost fires only from a full meter, then runs while held until it is empty', () => {
    const j = newJet(t, 0);
    const go = { ...NO_INPUT, throttle: 1, boost: true };
    j.boost = 0.9;
    stepJet(j, { ...go, steer: cpuInput(j, t, 1).steer }, t);
    expect(j.boosting).toBe(false);
    j.boost = 1;
    stepJet(j, { ...go, steer: cpuInput(j, t, 1).steer }, t);
    expect(j.boosting).toBe(true);
    // held: keeps going below full
    for (let i = 0; i < 60; i++) stepJet(j, { ...go, steer: cpuInput(j, t, 1).steer }, t);
    expect(j.boost).toBeLessThan(0.9);
    expect(j.boosting).toBe(true);
    // released, then pressed again: not until the meter is full again
    stepJet(j, { ...go, boost: false, steer: cpuInput(j, t, 1).steer }, t);
    stepJet(j, { ...go, steer: cpuInput(j, t, 1).steer }, t);
    expect(j.boosting).toBe(false);
  });

  it('accelerates to top speed, goes faster on boost, and stops when the throttle is released', () => {
    const j = newJet(t, 0);
    const straight = { ...NO_INPUT, throttle: 1 };
    for (let i = 0; i < 60 * 6; i++) stepJet(j, { ...straight, steer: cpuInput(j, t, 1).steer }, t);
    const top = speedOf(j);
    expect(top).toBeGreaterThan(PHYS.maxSpeed * 0.8);
    expect(top).toBeLessThanOrEqual(PHYS.maxSpeed * 1.01);
    j.boost = 1;
    for (let i = 0; i < 90; i++) stepJet(j, { ...straight, boost: true, steer: cpuInput(j, t, 1).steer }, t);
    expect(speedOf(j)).toBeGreaterThan(top * 1.08);
    expect(j.boost).toBeLessThan(0.6);
    for (let i = 0; i < 60 * 12; i++) stepJet(j, { ...NO_INPUT, steer: cpuInput(j, t, 1).steer }, t);
    expect(speedOf(j)).toBeLessThan(1.5);
  });

  it('turns only with way on, and drifting turns tighter and slides', () => {
    const still = newJet(t, 0);
    const h0 = still.h;
    for (let i = 0; i < 30; i++) stepJet(still, { ...NO_INPUT, steer: 1 }, t);
    expect(Math.abs(still.h - h0)).toBeLessThan(0.01);
    const turn = (drift: boolean) => {
      const j = newJet(t, 0);
      j.vx = Math.sin(j.h) * 22;
      j.vz = Math.cos(j.h) * 22;
      let slip = 0;
      for (let i = 0; i < 40; i++) {
        stepJet(j, { throttle: 1, brake: 0, steer: 1, boost: false, drift }, t);
        slip = Math.max(slip, Math.abs(j.vx * Math.cos(j.h) - j.vz * Math.sin(j.h)));
      }
      return { dh: Math.abs(j.h - newJet(t, 0).h), slip };
    };
    expect(turn(true).dh).toBeGreaterThan(turn(false).dh * 1.25);
    expect(turn(true).slip).toBeGreaterThan(turn(false).slip * 1.5);
  });

  it('never leaves the course, flies or spins out: a jetski held flat out against the wall stays inside', () => {
    for (const tr of TRACKS) {
      const j = newJet(tr, 0);
      for (let i = 0; i < 60 * 20; i++) {
        stepJet(j, { throttle: 1, brake: 0, steer: i % 240 < 120 ? 1 : -0.3, boost: true, drift: i % 90 < 30 }, tr);
        const k = nearestSample(tr, j.x, j.z);
        expect(Math.hypot(j.x - tr.xs[k], j.z - tr.zs[k])).toBeLessThan(tr.halfWidth + 0.5);
        expect(speedOf(j)).toBeLessThan(PHYS.maxSpeed * PHYS.boostSpeed * 1.05);
      }
    }
  });

  it('two jetskis cannot overlap', () => {
    const a = newJet(t, 0);
    const b = newJet(t, 1);
    b.x = a.x + 0.8;
    b.z = a.z;
    a.vx = 5;
    expect(collide(a, b)).toBe(true);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(PHYS.radius * 2 - 1e-6);
  });
});

describe('jetski race and match', () => {
  it('counts 3-2-1-GO, then a CPU rider passes every checkpoint in order and finishes each course', () => {
    for (const tr of TRACKS) {
      const r = new Race(tr, 2);
      const seen: string[] = [];
      let guard = 0;
      while (r.phase !== 'done' && guard++ < 60 * 240) {
        const ev = r.step(r.jets.map((j, i) => cpuInput(j, tr, i === 0 ? 1 : 0.9, r.jets[1 - i])));
        for (const e of ev) if (e.type === 'count' || e.type === 'go') seen.push(e.type + (e.value ?? ''));
        if (r.frame === COUNTDOWN_FRAMES) expect(r.jets[0].prog).toBe(-3);
      }
      expect(seen).toEqual(['count3', 'count2', 'count1', 'go']);
      expect(r.phase, tr.id).toBe('done');
      for (const j of r.jets) {
        expect(j.finished, tr.id).toBe(true);
        expect(j.cpTimes.length).toBe(tr.gates * tr.laps);
        expect([...j.cpTimes].sort((a, b) => a - b)).toEqual(j.cpTimes);
      }
      // the CPU takes most slalom buoys on the correct side
      expect(r.jets[0].nb).toBe(tr.buoys.length * tr.laps);
      expect(r.jets[0].buoysHit / r.jets[0].nb, tr.id).toBeGreaterThan(0.55);
      expect(r.jets[0].finishTime).toBeGreaterThan(30);
      expect(r.jets[0].finishTime).toBeLessThan(150);
      expect(r.order()[0]).toBe(r.jets[0].finishTime <= r.jets[1].finishTime ? 0 : 1);
    }
  });

  it('three rounds, 3 points for first and 1 for second, ties broken by total time', () => {
    const m = new JetMatch(2);
    m.recordRaw('harbor', [true, true], [60, 62], [0, 0]);
    expect(m.round).toBe(2);
    m.recordRaw('coves', [true, true], [71, 70], [0, 0]);
    m.recordRaw('reef', [true, false], [80, 0], [100, 50]);
    expect(m.over).toBe(true);
    expect(m.totals()).toEqual([7, 5]);
    expect(m.results[2].times[1]).toBe(100); // did not finish: winner's time + 20 s
    expect(m.winner()).toEqual({ racer: 0, by: 'points' });
    const tie = new JetMatch(2);
    tie.recordRaw('harbor', [true, true], [60, 61], [0, 0]);
    tie.recordRaw('coves', [true, true], [72, 70], [0, 0]);
    // level on points after two rounds is impossible with three rounds of 3/1, so force a level score
    tie.results[0].points = [2, 2];
    tie.results[1].points = [2, 2];
    tie.recordRaw('reef', [true, true], [80, 80], [0, 0]);
    tie.results[2].points = [2, 2];
    expect(tie.winner()).toEqual({ racer: 1, by: 'time' });
  });

  it('slalom buoys: the correct side charges boost, the wrong side costs it', () => {
    const tr = TRACKS[1];
    const run = (offset: number) => {
      const r = new Race(tr, 1);
      for (let i = 0; i <= COUNTDOWN_FRAMES; i++) r.step([NO_INPUT]);
      const j = r.jets[0];
      const b = tr.buoys[0];
      // put the jet just before the first buoy (an R buoy: pass on its right = further from the left side)
      const k = (b.i - 3 + tr.n) % tr.n;
      j.x = tr.xs[k] + tr.tz[k] * (b.d + offset);
      j.z = tr.zs[k] - tr.tx[k] * (b.d + offset);
      j.h = Math.atan2(tr.tx[k], tr.tz[k]);
      j.vx = tr.tx[k] * 20;
      j.vz = tr.tz[k] * 20;
      j.idx = k;
      j.prog = k;
      j.boost = 0.5;
      const ev: string[] = [];
      for (let i = 0; i < 60; i++) for (const e of r.step([{ ...NO_INPUT, throttle: 1 }])) ev.push(e.type);
      return { ev, boost: j.boost };
    };
    expect(tr.buoys[0].kind).toBe('R');
    const right = run(-5);
    const wrong = run(5);
    expect(right.ev).toContain('buoy');
    expect(right.boost).toBeGreaterThan(0.6);
    expect(wrong.ev).toContain('miss');
    expect(wrong.boost).toBeLessThan(0.3);
    expect(run(0).ev).toContain('stun');
  });

  it('the marina: a canal between quays, and jump ramps that give boost when ridden over at speed', () => {
    const tr = TRACKS[0];
    expect(tr.theme).toBe('marina');
    expect(tr.canal).not.toBeNull();
    const [a, b] = tr.canal!;
    expect((b - a) * tr.step).toBeGreaterThan(250);
    expect(tr.ramps.length).toBe(2);
    // no slalom buoy inside the canal
    expect(tr.buoys.every((bu) => bu.i < a - 4 || bu.i > b + 4)).toBe(true);
    const run = (offset: number, speed: number, throttle = 1) => {
      const r = new Race(tr, 1);
      for (let i = 0; i <= COUNTDOWN_FRAMES; i++) r.step([NO_INPUT]);
      const j = r.jets[0];
      const ramp = tr.ramps[0];
      const k = (ramp.i - 3 + tr.n) % tr.n;
      j.x = tr.xs[k] + tr.tz[k] * (ramp.d + offset);
      j.z = tr.zs[k] - tr.tx[k] * (ramp.d + offset);
      j.h = Math.atan2(tr.tx[k], tr.tz[k]);
      j.vx = tr.tx[k] * speed;
      j.vz = tr.tz[k] * speed;
      j.idx = k;
      j.prog = j.lastProg = k;
      j.boost = 0.2;
      const ev: string[] = [];
      for (let i = 0; i < 90; i++) for (const e of r.step([{ ...NO_INPUT, throttle }])) ev.push(e.type);
      return ev;
    };
    expect(run(0, 25)).toContain('ramp');
    expect(run(9, 25)).not.toContain('ramp');
    // too slow to take off: drifting over it at walking pace does nothing
    expect(run(0, 6, 0)).not.toContain('ramp');
  });
});
