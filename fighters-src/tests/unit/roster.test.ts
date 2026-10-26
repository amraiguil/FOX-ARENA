import { describe, expect, it } from 'vitest';
import { REQUIRED_SLOTS, ROSTER, commandText, rosterReport, validateCharacter, validateRoster } from '../../src/characters/character-registry';
import type { CharacterDef } from '../../src/combat/types';

describe('character roster validation', () => {
  it('has all eight supplied characters', () => {
    expect(ROSTER.map((c) => c.id)).toEqual(['fox', 'nyx', 'orin', 'bastion', 'mira', 'null', 'pip', 'owl']);
  });

  it('every character passes validation', () => {
    const results = validateRoster();
    for (const r of results) expect(r.errors, `${r.id}: ${r.errors.join('\n')}`).toEqual([]);
  });

  it('every character covers all five required ability categories with unique names', () => {
    for (const c of ROSTER) {
      const playable = [...c.specials, ...c.supers].filter((m) => !m.hidden);
      for (const slot of REQUIRED_SLOTS) expect(playable.some((m) => slot.accepts.includes(m.category)), `${c.id} ${slot.slot}`).toBe(true);
      expect(playable.length).toBeGreaterThanOrEqual(5);
    }
    const names = ROSTER.flatMap((c) => [...c.specials, ...c.supers].filter((m) => !m.hidden).map((m) => m.name));
    expect(new Set(names).size).toBe(names.length);
  });

  it('supers cost meter and every special has a CPU usage rule', () => {
    for (const c of ROSTER) {
      for (const s of c.supers) expect(s.meterCost).toBeGreaterThan(0);
      for (const m of c.specials.filter((x) => !x.hidden)) expect(m.ai, m.id).toBeDefined();
    }
  });

  it('reports missing components with a diagnostic instead of silently passing', () => {
    const broken: CharacterDef = { ...ROSTER[0], id: 'broken', specials: ROSTER[0].specials.filter((m) => m.category !== 'antiair'), supers: [] };
    broken.normals = broken.normals.map((n) => ({ ...n, id: n.id.replace('fox.', 'broken.') }));
    broken.throwMove = { ...broken.throwMove, id: 'broken.throw' };
    broken.specials = broken.specials.map((m) => ({ ...m, id: m.id.replace('fox.', 'broken.') }));
    const r = validateCharacter(broken);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/anti-air/);
    expect(r.errors.join('\n')).toMatch(/signature super/);
  });

  it('move list command text matches configured inputs', () => {
    const fox = ROSTER[0];
    const bolt = fox.specials.find((m) => m.id === 'fox.neon_bolt')!;
    expect(commandText(bolt)).toBe('↓↘→ + P');
    const sup = fox.supers[0];
    expect(commandText(sup)).toBe('↓↘→↓↘→ + P');
    const bastion = ROSTER.find((c) => c.id === 'bastion')!;
    expect(commandText(bastion.specials.find((m) => m.motion === 'charge46')!)).toBe('[←] → + P');
  });

  it('generates a roster report listing every character and move', () => {
    const rep = rosterReport();
    for (const c of ROSTER) {
      expect(rep).toContain(c.displayName);
      for (const m of [...c.specials, ...c.supers]) expect(rep).toContain(m.name);
    }
    expect(rep).not.toContain('FAIL');
  });
});
