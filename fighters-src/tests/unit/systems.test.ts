import { describe, expect, it } from 'vitest';
import { numpadToBits } from '../../src/combat/input-buffer';
import { IN, type Numpad } from '../../src/combat/types';
import { CLIMAX_COST, MAX_MODE_FRAMES } from '../../src/data/moves/universal';
import { place, run, world } from './helpers';

const BACK_P2 = numpadToBits(4, -1);

/** motion frames for P1 facing right, final direction pressed with `btn` */
function motion(seq: Numpad[], btn: number): number[] {
  const out: number[] = [];
  seq.forEach((n, i) => {
    out.push(numpadToBits(n, 1) | (i === seq.length - 1 ? btn : 0));
    out.push(numpadToBits(n, 1));
  });
  out.push(0);
  return out;
}

describe('KOF-style systems', () => {
  it('Rush: mashing LP runs LP > MP > HP > special on hit', () => {
    const w = world('fox', 'fox');
    place(w, -0.45, 0.4);
    const f: number[] = [];
    for (let i = 0; i < 90; i += 4) f[i] = IN.LP;
    const ev = run(w, 120, f);
    const starts = ev.filter((e) => e.type === 'move-start' && e.by === 0).map((e) => e.moveId);
    expect(starts.slice(0, 4)).toEqual(['fox.5LP', 'fox.5MP', 'fox.5HP', expect.stringMatching(/^fox\./)]);
    expect(starts[3]).not.toMatch(/5[LMH]P/);
    expect(ev.filter((e) => e.type === 'hit' && e.by === 0).length).toBeGreaterThanOrEqual(4);
  });

  it('Rush does not start from a whiffed jab', () => {
    const w = world('fox', 'fox');
    place(w, -3, 0);
    const f: number[] = [];
    for (let i = 0; i < 40; i += 4) f[i] = IN.LP;
    const ev = run(w, 50, f);
    const ids = ev.filter((e) => e.type === 'move-start' && e.by === 0).map((e) => e.moveId);
    expect(ids.every((id) => id === 'fox.5LP')).toBe(true);
  });

  it('EX special: two punches spend half a bar and hit harder', () => {
    const norm = world('fox', 'fox');
    place(norm, -0.5, 0.4);
    norm.fighters[0].meter.gain(1000);
    const e1 = run(norm, 60, motion([6, 2], IN.HP));
    const ex = world('fox', 'fox');
    place(ex, -0.5, 0.4);
    ex.fighters[0].meter.gain(1000);
    const e2 = run(ex, 60, motion([6, 2], IN.HP | IN.MP));
    const s1 = e1.find((e) => e.type === 'move-start' && e.by === 0)!;
    const s2 = e2.find((e) => e.type === 'move-start' && e.by === 0)!;
    expect(s1.moveId).toBe('fox.rising_tail');
    expect(s2.moveId).toBe('fox.rising_tail');
    expect(s2.ex).toBe(true);
    expect(ex.fighters[0].meter.value).toBeLessThan(norm.fighters[0].meter.value);
    const dmg = (ev: typeof e1) => ev.filter((e) => e.type === 'hit' && e.by === 0).reduce((a, e) => a + (e.damage ?? 0), 0);
    expect(dmg(e2)).toBeGreaterThan(dmg(e1));
  });

  it('MAX Mode: MP+MK spends a bar, freezes the world and lasts 10 seconds', () => {
    const w = world('fox', 'fox');
    w.fighters[0].meter.gain(1000);
    const ev = run(w, 5, [IN.MP | IN.MK]);
    expect(ev.some((e) => e.type === 'max-mode' && e.by === 0)).toBe(true);
    expect(w.fighters[0].meter.value).toBe(0);
    expect(w.fighters[0].maxMode).toBeGreaterThan(MAX_MODE_FRAMES - 10);
    expect(w.fighters[0].powerMul()).toBeCloseTo(1.1);
    run(w, MAX_MODE_FRAMES + 60);
    expect(w.fighters[0].maxMode).toBe(0);
  });

  it('MAX Mode does nothing without meter', () => {
    const w = world('fox', 'fox');
    const ev = run(w, 5, [IN.MP | IN.MK]);
    expect(ev.some((e) => e.type === 'max-mode')).toBe(false);
  });

  it('Shatter Strike: HP+HK armors through a jab and launches', () => {
    const w = world('fox', 'fox');
    place(w, -0.5, 0.4);
    w.fighters[0].meter.gain(1000);
    const p2: number[] = [];
    p2[6] = IN.LP;
    const ev = run(w, 70, [IN.HP | IN.HK], p2);
    expect(ev.some((e) => e.type === 'move-start' && e.moveId === 'fox.shatter')).toBe(true);
    expect(ev.some((e) => e.type === 'armor' && e.target === 0)).toBe(true);
    expect(ev.some((e) => e.type === 'hit' && e.by === 0 && e.moveId === 'fox.shatter')).toBe(true);
    expect(w.fighters[0].meter.value).toBeLessThan(1000);
  });

  it('Dodge roll passes through a strike', () => {
    const w = world('fox', 'fox');
    place(w, -1.0, 0.4);
    const p2: number[] = [];
    p2[3] = IN.HP;
    const ev = run(w, 50, [IN.LK | IN.MK], p2);
    expect(ev.some((e) => e.type === 'move-start' && e.moveId === 'fox.roll')).toBe(true);
    expect(ev.some((e) => e.type === 'hit' && e.target === 0)).toBe(false);
  });

  it('Guard cancel roll: LK+MK while blocking spends a bar and escapes blockstun', () => {
    const w = world('fox', 'fox');
    place(w, -0.45, 0.4);
    w.fighters[1].meter.gain(1000);
    const p2: number[] = Array(40).fill(BACK_P2);
    p2[14] = BACK_P2 | IN.LK | IN.MK;
    const p1: number[] = [];
    p1[0] = IN.HP;
    const ev = run(w, 40, p1, p2);
    expect(ev.some((e) => e.type === 'block' && e.target === 1)).toBe(true);
    expect(ev.some((e) => e.type === 'guard-cancel' && e.by === 1)).toBe(true);
    expect(w.fighters[1].meter.value).toBeLessThan(200);
  });

  it('Climax super: all three kicks together at 2 bars', () => {
    const w = world('fox', 'fox');
    place(w, -0.6, 0.4);
    w.fighters[0].meter.gain(CLIMAX_COST);
    const ev = run(w, 660, [IN.LK | IN.MK | IN.HK]);
    const sup = ev.find((e) => e.type === 'super' && e.by === 0);
    expect(sup?.moveId).toBe('fox.nine_tail_eclipse_climax');
    expect(sup?.climax).toBe(true);
    expect(w.fighters[0].meter.value).toBe(0);
    const climaxDmg = 1000 - w.fighters[1].health;
    const n = world('fox', 'fox');
    place(n, -0.6, 0.4);
    n.fighters[0].meter.gain(CLIMAX_COST);
    run(n, 200, [IN.LP | IN.MP | IN.HP]);
    expect(climaxDmg).toBeGreaterThan(1000 - n.fighters[1].health);
  });

  it('Super: all three punches together at 1 bar', () => {
    const w = world('fox', 'fox');
    place(w, -0.6, 0.4);
    w.fighters[0].meter.gain(1000);
    const ev = run(w, 40, [IN.LP | IN.MP | IN.HP]);
    expect(ev.find((e) => e.type === 'super')?.moveId).toBe('fox.kitsune_overdrive');
  });
});

describe('ORIN baked moves', () => {
  it('Badger Wheel: down, back + punch starts the cartwheel overhead', () => {
    const w = world('orin', 'fox');
    place(w, -1.6, 0.4);
    const ev = run(w, 80, motion([2, 4], IN.MP));
    expect(ev.find((e) => e.type === 'move-start' && e.by === 0)?.moveId).toBe('orin.badger_wheel');
    expect(ev.some((e) => e.type === 'hit' && e.by === 0 && e.moveId === 'orin.badger_wheel')).toBe(true);
  });

  it('Badger Combination: back, down + kick lands three hits', () => {
    const w = world('orin', 'fox');
    place(w, -0.7, 0.4);
    const ev = run(w, 90, motion([4, 2], IN.MK));
    expect(ev.find((e) => e.type === 'move-start' && e.by === 0)?.moveId).toBe('orin.badger_combination');
    expect(ev.filter((e) => (e.type === 'hit' || e.type === 'block') && e.by === 0 && e.moveId === 'orin.badger_combination').length).toBe(3);
  });

  it('Badger Cyclone climax: J+K+L at 2 bars, ten flips in three seconds, the last one launches', () => {
    const w = world('orin', 'fox');
    place(w, -0.8, 0.4);
    w.fighters[0].meter.gain(CLIMAX_COST);
    const ev = run(w, 360, [IN.LK | IN.MK | IN.HK]);
    const sup = ev.find((e) => e.type === 'super' && e.by === 0);
    expect(sup?.moveId).toBe('orin.badger_cyclone_climax');
    const hits = ev.filter((e) => e.type === 'hit' && e.by === 0 && e.moveId === 'orin.badger_cyclone_climax');
    expect(hits.length).toBe(10);
    expect(hits.every((h) => h.vfx === 'quake')).toBe(true);
    // ten hits spread over about three seconds of the move
    expect(hits[9].frame - hits[0].frame).toBeGreaterThanOrEqual(150);
    expect(hits[9].frame - hits[0].frame).toBeLessThanOrEqual(185);
    expect(w.fighters[1].health).toBeLessThan(1000 - 300);
    expect(w.fighters[0].meter.value).toBe(0);
  });

  it('NOVA: Storm Kick super on U+I+O, Talon Dive climax lands four hits on J+K+L', () => {
    const a = world('nova', 'fox');
    place(a, -0.8, 0.4);
    a.fighters[0].meter.gain(1000);
    const e1 = run(a, 90, [IN.LP | IN.MP | IN.HP]);
    expect(e1.find((e) => e.type === 'super' && e.by === 0)?.moveId).toBe('nova.storm_kick');
    expect(e1.some((e) => e.type === 'hit' && e.by === 0 && e.moveId === 'nova.storm_kick')).toBe(true);
    const b = world('nova', 'fox');
    place(b, -1.2, 0.4);
    b.fighters[0].meter.gain(CLIMAX_COST);
    const e2 = run(b, 220, [IN.LK | IN.MK | IN.HK]);
    expect(e2.find((e) => e.type === 'super' && e.by === 0)?.moveId).toBe('nova.talon_dive_climax');
    expect(e2.filter((e) => e.type === 'hit' && e.by === 0 && e.moveId === 'nova.talon_dive_climax').length).toBe(4);
  });

  it('Climax needs exactly 2 bars: fires at 2, not at 1', () => {
    const one = world('fox', 'fox');
    place(one, -0.6, 0.4);
    one.fighters[0].meter.gain(1999);
    expect(run(one, 40, [IN.LK | IN.MK | IN.HK]).some((e) => e.type === 'super' && e.climax)).toBe(false);
    const two = world('fox', 'fox');
    place(two, -0.6, 0.4);
    two.fighters[0].meter.gain(2000);
    expect(run(two, 40, [IN.LK | IN.MK | IN.HK]).some((e) => e.type === 'super' && e.climax)).toBe(true);
    expect(two.fighters[0].meter.value).toBe(0);
  });

  it('FOX Nine-Tail Eclipse: scripted climax lands all 19 hits, lifts the victim, and only the last hit can KO', () => {
    const w = world('fox', 'nyx');
    place(w, -0.9, 0.4);
    w.fighters[0].meter.gain(CLIMAX_COST);
    w.fighters[1].health = 60; // far less than the climax deals: must survive until the final hit
    const ev: ReturnType<typeof run> = [];
    let lifted = 0;
    let aliveAtHit18 = false;
    for (let i = 0; i < 660; i++) {
      ev.push(...run(w, 1, i === 0 ? [IN.LK | IN.MK | IN.HK] : []));
      lifted = Math.max(lifted, w.fighters[1].y);
      const hits = ev.filter((e) => e.type === 'hit' && e.by === 0).length;
      if (hits === 18) aliveAtHit18 = w.fighters[1].health >= 1 && w.fighters[1].state !== 'defeat';
    }
    const hits = ev.filter((e) => e.type === 'hit' && e.by === 0 && e.moveId === 'fox.nine_tail_eclipse_climax');
    expect(ev.find((e) => e.type === 'super' && e.by === 0)?.moveId).toBe('fox.nine_tail_eclipse_climax');
    expect(hits.length).toBe(19);
    expect(lifted).toBeGreaterThan(1);
    expect(aliveAtHit18).toBe(true);
    expect(ev.some((e) => e.type === 'ko' && e.target === 1)).toBe(true);
    expect(w.fighters[1].pin).toBeNull();
  });

  it('FOX Nine-Tail Eclipse: a blocked or whiffed opening kick ends the move early', () => {
    const blocked = world('fox', 'nyx');
    place(blocked, -0.9, 0.4);
    blocked.fighters[0].meter.gain(CLIMAX_COST);
    blocked.fighters[1].autoBlock = 'all';
    const e1 = run(blocked, 170, [IN.LK | IN.MK | IN.HK]);
    expect(e1.filter((e) => e.type === 'block' && e.by === 0).length).toBe(1);
    expect(e1.some((e) => e.type === 'hit' && e.by === 0)).toBe(false);
    expect(blocked.fighters[0].state).not.toBe('attack');
    const whiff = world('fox', 'nyx');
    place(whiff, -3.5, 3.5);
    whiff.fighters[0].meter.gain(CLIMAX_COST);
    const e2 = run(whiff, 170, [IN.LK | IN.MK | IN.HK]);
    expect(e2.some((e) => (e.type === 'hit' || e.type === 'block') && e.by === 0)).toBe(false);
    expect(whiff.fighters[0].state).not.toBe('attack');
  });
});
