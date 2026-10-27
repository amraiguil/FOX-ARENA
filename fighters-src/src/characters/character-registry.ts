import type { CharacterDef, MoveCategory, MoveData } from '../combat/types';
import { BUTTONS } from '../combat/types';
import { MOTIONS, buttonLabel, motionLabel } from '../combat/input-buffer';
import { ANIMS, REQUIRED_ANIMS } from './pose-library';
import { FALLBACKS } from './animation-controller';
import { FOX } from '../data/characters/fox';
import { NYX } from '../data/characters/nyx';
import { ORIN } from '../data/characters/orin';
import { BASTION } from '../data/characters/bastion';
import { MIRA } from '../data/characters/mira';
import { NULL_CHAR } from '../data/characters/null';
import { PIP } from '../data/characters/pip';
import { OWL } from '../data/characters/owl';
import { VIBE } from '../data/characters/vibe';

/** The playable roster, in select-screen order. Add a character by adding its definition here. */
export const ROSTER: CharacterDef[] = [FOX, NYX, ORIN, BASTION, MIRA, NULL_CHAR, PIP, OWL, VIBE];

export function getCharacter(id: string): CharacterDef {
  const c = ROSTER.find((r) => r.id === id);
  if (!c) throw new Error(`Unknown character "${id}"`);
  return c;
}

export interface ValidationResult {
  id: string;
  ok: boolean;
  errors: string[];
  warnings: string[];
}

/** Required ability categories (any one of the listed categories satisfies a slot). */
export const REQUIRED_SLOTS: Array<{ slot: string; accepts: MoveCategory[] }> = [
  { slot: 'ranged / projectile', accepts: ['projectile'] },
  { slot: 'advancing special', accepts: ['advancing'] },
  { slot: 'anti-air', accepts: ['antiair'] },
  { slot: 'defensive / evasive / counter / trap / utility', accepts: ['defensive', 'utility'] },
  { slot: 'signature super', accepts: ['super'] },
];

const VALID_MOTIONS = new Set(['none', 'charge46', 'charge28', ...Object.keys(MOTIONS)]);
const VALID_BUTTONS = new Set<string>([...BUTTONS, 'P', 'K', 'PP', 'KK', 'THROW']);

function animResolvable(name: string, mapping: Record<string, string>, baked?: Record<string, unknown>): boolean {
  if (baked && name in baked) return true;
  const mapped = mapping[name] ?? name;
  return !!ANIMS[mapped] || !!ANIMS[FALLBACKS[mapped] ?? ''];
}

function validateMove(def: CharacterDef, m: MoveData, errors: string[], warnings: string[]): void {
  const where = `${def.id}/${m.id}`;
  if (!m.id.startsWith(def.id + '.')) errors.push(`${where}: move id must be prefixed with "${def.id}."`);
  if (!VALID_MOTIONS.has(m.motion)) errors.push(`${where}: invalid input motion "${m.motion}"`);
  if (!VALID_BUTTONS.has(m.button)) errors.push(`${where}: invalid button "${m.button}"`);
  if (!(m.startup >= 1) || !(m.active >= 1) || !(m.recovery >= 0)) errors.push(`${where}: invalid timing ${m.startup}/${m.active}/${m.recovery}`);
  if (!(m.damage >= 0) || !(m.chip >= 0)) errors.push(`${where}: negative damage`);
  if (!(m.meterCost >= 0 && m.meterCost <= 3000)) errors.push(`${where}: meter cost out of range`);
  const total = m.startup + m.active + m.recovery;
  for (const hb of m.hitboxes) {
    if (hb.from < 1 || hb.to < hb.from || hb.to > total) errors.push(`${where}: hitbox frames ${hb.from}-${hb.to} outside move (${total})`);
    if (!(hb.box.w > 0 && hb.box.h > 0)) errors.push(`${where}: empty hitbox`);
  }
  for (const p of m.projectiles ?? []) {
    if (p.spawnFrame < 1 || p.spawnFrame > total) errors.push(`${where}: projectile spawn frame ${p.spawnFrame} outside move`);
    if (!(p.lifetime > 0) || !(p.hits > 0) || !(p.w > 0) || !(p.h > 0)) errors.push(`${where}: invalid projectile definition`);
    if (!Number.isFinite(p.vx) || !Number.isFinite(p.vy)) errors.push(`${where}: projectile velocity not finite`);
  }
  if (m.counter) {
    const resp = [...def.specials, ...def.supers].find((x) => x.id === m.counter!.response);
    if (!resp) errors.push(`${where}: counter response "${m.counter.response}" not found`);
  }
  const doesSomething =
    m.hitboxes.length > 0 || (m.projectiles?.length ?? 0) > 0 || !!m.grab || !!m.counter || !!m.heal || !!m.teleport || !!m.armor || (m.invuln?.length ?? 0) > 0 || (m.movement?.length ?? 0) > 0;
  if (!doesSomething) errors.push(`${where}: move has no gameplay effect`);
  if (!animResolvable(m.anim, def.animations, def.bakedAnims)) errors.push(`${where}: animation "${m.anim}" not found and has no fallback`);
  if (m.category !== 'normal' && m.category !== 'throw' && !m.hidden && !m.ai) errors.push(`${where}: missing CPU usage rule (ai)`);
  if (m.category === 'super' && m.meterCost <= 0) errors.push(`${where}: super must cost meter`);
  if (m.hidden && m.motion !== 'none') warnings.push(`${where}: hidden move has an input`);
}

export function validateCharacter(def: CharacterDef): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!def.id || !def.displayName) errors.push('character id/displayName missing');
  if (!def.modelPath) errors.push(`${def.id}: modelPath missing`);
  const s = def.stats;
  for (const [k, v] of Object.entries(s)) if (!(typeof v === 'number' && v > 0)) errors.push(`${def.id}: stat ${k} invalid (${v})`);
  // six primary attacks standing
  for (const b of BUTTONS) {
    if (!def.normals.some((n) => n.button === b && n.stance === 'stand' && n.dir === undefined)) errors.push(`${def.id}: missing standing ${b}`);
    if (!def.normals.some((n) => n.button === b && n.stance === 'crouch')) errors.push(`${def.id}: missing crouching ${b}`);
    if (!def.normals.some((n) => n.button === b && n.stance === 'air')) errors.push(`${def.id}: missing jumping ${b}`);
  }
  const playable = [...def.specials, ...def.supers].filter((m) => !m.hidden);
  for (const slot of REQUIRED_SLOTS) {
    if (!playable.some((m) => slot.accepts.includes(m.category))) errors.push(`${def.id}: missing required ability: ${slot.slot}`);
  }
  if (playable.length < 5) errors.push(`${def.id}: needs at least five special abilities (has ${playable.length})`);
  const ids = new Set<string>();
  for (const m of [...def.normals, ...def.specials, ...def.supers, def.throwMove]) {
    if (ids.has(m.id)) errors.push(`${def.id}: duplicate move id ${m.id}`);
    ids.add(m.id);
    validateMove(def, m, errors, warnings);
  }
  // identical input conflicts (same motion+button+air) among specials
  const seen = new Map<string, string>();
  for (const m of playable) {
    const key = `${m.motion}|${m.button}|${m.air ? 'air' : 'ground'}`;
    if (seen.has(key)) errors.push(`${def.id}: ${m.id} and ${seen.get(key)} share the same input`);
    seen.set(key, m.id);
  }
  for (const a of REQUIRED_ANIMS) if (!animResolvable(a, def.animations, def.bakedAnims)) errors.push(`${def.id}: required animation "${a}" unavailable`);
  return { id: def.id, ok: errors.length === 0, errors, warnings };
}

export function validateRoster(roster: CharacterDef[] = ROSTER): ValidationResult[] {
  const results = roster.map(validateCharacter);
  // move names must be unique across characters (distinct identities)
  const names = new Map<string, string>();
  for (const c of roster) {
    for (const m of [...c.specials, ...c.supers]) {
      if (m.hidden) continue;
      const prev = names.get(m.name);
      if (prev && prev !== c.id) results.find((r) => r.id === c.id)!.errors.push(`${c.id}: special name "${m.name}" duplicates ${prev}`);
      names.set(m.name, c.id);
    }
  }
  for (const r of results) r.ok = r.errors.length === 0;
  return results;
}

export function commandText(m: MoveData): string {
  if (m.button === 'THROW') return 'LP+LK (near)';
  if (m.category === 'super') return m.id.endsWith('_climax') ? 'LK+MK+HK' : 'LP+MP+HP';
  const mo = motionLabel(m.motion);
  const dir = m.dir ? ({ 6: '→', 3: '↘', 4: '←', 2: '↓', 1: '↙', 7: '↖', 8: '↑', 9: '↗', 5: '' } as Record<number, string>)[m.dir] : '';
  const prefix = m.stance === 'air' || m.air ? '(air) ' : m.stance === 'crouch' ? '↓ + ' : '';
  return `${prefix}${dir}${mo}${mo || dir ? ' + ' : ''}${buttonLabel(m.button)}`;
}

/** Markdown roster report: every character, animations and special moves. */
export function rosterReport(roster: CharacterDef[] = ROSTER): string {
  const lines: string[] = ['# FOX FIGHTERS – Roster Report', ''];
  const results = validateRoster(roster);
  for (const c of roster) {
    const r = results.find((x) => x.id === c.id)!;
    lines.push(`## ${c.displayName} — ${c.title}`);
    lines.push('');
    lines.push(`*${c.style}*`);
    lines.push('');
    lines.push(`- Model: \`${c.modelPath}\` (source: ${c.sourceAsset})`);
    lines.push(`- Health ${c.stats.health}, walk ${c.stats.walkSpeed} m/f, height ${c.stats.height} m`);
    lines.push(`- Validation: ${r.ok ? 'PASS' : 'FAIL'}${r.errors.length ? ' — ' + r.errors.join('; ') : ''}`);
    const anims = new Set<string>(REQUIRED_ANIMS);
    for (const m of [...c.normals, ...c.specials, ...c.supers, c.throwMove]) anims.add(c.animations[m.anim] ?? m.anim);
    lines.push(`- Animations (procedural clips, ${anims.size}): ${[...anims].sort().join(', ')}`);
    lines.push('');
    lines.push('| Move | Category | Command | Startup/Active/Recovery | Damage | Meter | Notes |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const m of [...c.specials, ...c.supers]) {
      const cmd = m.hidden ? `(auto: ${m.parent})` : commandText(m);
      const meter = m.meterCost > 0 ? `${m.meterCost / 1000} bar` : '—';
      const dmg = m.grab ? m.grab.damage : m.projectiles?.length ? m.projectiles.map((p) => `${p.damage}×${p.hits}`).join(', ') : `${m.damage}${(m.hits ?? 1) > 1 ? `×${m.hits}` : ''}`;
      lines.push(`| ${m.name} | ${m.category} | ${cmd} | ${m.startup}/${m.active}/${m.recovery} | ${dmg} | ${meter} | ${m.description} |`);
    }
    lines.push('');
    lines.push('Known limitations:');
    for (const x of c.missingAssets) lines.push(`- ${x}`);
    lines.push('');
  }
  return lines.join('\n');
}
