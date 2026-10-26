import { describe, expect, it } from 'vitest';
import { ROSTER } from '../../src/characters/character-registry';
import type { GameEvent } from '../../src/combat/events';
import { IN, type CharacterDef, type MoveData } from '../../src/combat/types';
import { inputsFor, place, run, world } from './helpers';

/** Perform `m` with P1 against an idle fox at distance `gap`. */
function perform(c: CharacterDef, m: MoveData, gap: number, opts: { meter?: number; health?: number; oppInputs?: number[] } = {}) {
  const w = world(c, 'fox');
  place(w, -3, -3 + gap);
  const me = w.fighters[0];
  me.meter.value = opts.meter ?? 3000;
  if (opts.health) me.health = opts.health;
  const inputs = inputsFor(m, 1);
  const events = run(w, inputs.length + 240, inputs, opts.oppInputs ?? []);
  return { w, events, me, opp: w.fighters[1] };
}

const started = (ev: GameEvent[], id: string) => ev.some((e) => e.type === 'move-start' && e.moveId === id);

describe('every playable character: special moves work from their documented inputs', () => {
  for (const c of ROSTER) {
    describe(c.displayName, () => {
      for (const m of [...c.specials, ...c.supers].filter((x) => !x.hidden)) {
        it(`${m.name} (${m.motion} + ${m.button}) activates and has a real effect`, () => {
          // activation
          const { events, me, w } = perform(c, m, m.grab ? 0.95 : 1.2, { health: m.heal ? 500 : undefined });
          expect(started(events, m.id), `${m.id} did not start; events: ${events.map((e) => e.type + ':' + (e.moveId ?? '')).join(',')}`).toBe(true);
          if (m.category === 'super') {
            expect(events.some((e) => e.type === 'super' && e.by === 0)).toBe(true);
            expect(me.meter.value).toBeLessThanOrEqual(3000 - m.meterCost + 400);
          }
          // gameplay effect
          if (m.projectiles?.length) {
            expect(events.some((e) => (e.type === 'projectile-spawn' || e.type === 'trap-set') && e.by === 0)).toBe(true);
          }
          if (m.heal) {
            expect(events.some((e) => e.type === 'heal' && e.by === 0)).toBe(true);
            expect(me.health).toBeGreaterThan(500);
          }
          if (m.teleport) expect(events.some((e) => e.type === 'teleport')).toBe(true);
          if (m.grab) expect(events.some((e) => e.type === 'throw' && e.by === 0)).toBe(true);
          if (m.hitboxes.length || m.projectiles?.some((p) => !p.trap)) {
            // some distance must produce a hit on the idle opponent
            let hit = false;
            for (const gap of [0.9, 1.4, 2.0, 2.8, 3.6, 4.5]) {
              const r = perform(c, m, gap);
              if (r.events.some((e) => (e.type === 'hit' || e.type === 'throw') && e.by === 0)) {
                hit = true;
                expect(r.opp.health).toBeLessThan(r.opp.maxHealth);
                break;
              }
            }
            expect(hit, `${m.id} never connected`).toBe(true);
          }
          if (m.counter) {
            // opponent attacks into the counter stance
            const r = perform(c, m, 1.0, { oppInputs: [...Array(inputsFor(m, 1).length + 1).fill(0), IN.HP] });
            expect(r.events.some((e) => e.type === 'counter' && e.by === 0), `${m.id} did not counter`).toBe(true);
            expect(r.opp.health).toBeLessThan(r.opp.maxHealth);
          }
          if (m.armor && !m.projectiles) {
            const r = perform(c, m, 1.0, { oppInputs: [...Array(inputsFor(m, 1).length + 2).fill(0), IN.LP] });
            expect(r.events.some((e) => e.type === 'armor' && e.target === 0) || r.events.some((e) => e.type === 'hit' && e.by === 0)).toBe(true);
          }
          const moved = m.movement?.some((s) => s.vx || s.vy);
          if (moved && !m.hitboxes.length) {
            const r = perform(c, m, 3);
            expect(Math.abs(r.me.x + 3) + r.me.y > 0.2 || r.events.some((e) => e.type === 'land')).toBe(true);
          }
          expect(w.fighters[0].illegalTransitions).toEqual([]);
        });
      }

      it('cannot use the super without meter', () => {
        const sup = c.supers[0];
        const { events } = perform(c, sup, 1.2, { meter: 0 });
        expect(started(events, sup.id)).toBe(false);
        expect(events.some((e) => e.type === 'super')).toBe(false);
      });
    });
  }
});
