import { describe, expect, it } from 'vitest';
import { BLOOD_MOON, BLOOD_MOON_HITS, NULL_CHAR } from '../../src/data/characters/null';

// Locks NULL's Blood Moon climax: its own scripted move, its Blender-authored clip and its staging.
describe('NULL Blood Moon climax', () => {
  const m = NULL_CHAR.climax!;

  it('is NULL\'s own scripted climax, not the generic one', () => {
    expect(m.id).toBe('null.blood_moon_climax');
    expect(m.script?.hits).toBe(BLOOD_MOON_HITS);
    expect(m.vfx).toBe('bloodmoon');
    expect(m.anim).toBe('baked_blood_moon');
  });

  it('lands each staged beat on a scripted hit', () => {
    const at = BLOOD_MOON_HITS.map((h) => h.at);
    expect(at).toContain(BLOOD_MOON.lunge);
    expect(at).toContain(BLOOD_MOON.wall);
    expect(at[at.length - 1]).toBe(BLOOD_MOON.end);
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1]);
    expect(at[0]).toBe(m.startup + 1);
  });

  it('fits the whole show inside the move and stays invincible throughout', () => {
    const total = m.startup + m.active + m.recovery;
    expect(total).toBe(BLOOD_MOON.total);
    expect(m.invuln?.[0].to).toBeGreaterThanOrEqual(total);
  });

  it('matches every scripted hit to a contact frame of the clip', () => {
    const clip = NULL_CHAR.bakedAnims!.baked_blood_moon;
    expect(clip.clip).toBe('blood_moon');
    expect(clip.hitAt).toHaveLength(BLOOD_MOON_HITS.length);
    for (let i = 1; i < clip.hitAt!.length; i++) expect(clip.hitAt![i]).toBeGreaterThan(clip.hitAt![i - 1]);
    expect(clip.hitAt![clip.hitAt!.length - 1]).toBeLessThanOrEqual(clip.to);
  });
});
