import type { Guard, MoveCategory } from './types';

/** Tunable combo / damage rules (shared by every character). */
export const COMBO_RULES = {
  /** hits at full damage before scaling starts */
  fullDamageHits: 2,
  /** damage lost per extra hit */
  scalingPerHit: 0.1,
  minScaling: 0.3,
  /** supers never scale below this */
  superMinScaling: 0.5,
  /** hitstun decay per hit in a combo */
  hitstunDecayPerHit: 0.04,
  minHitstunFactor: 0.45,
  /** extra decay once a combo has lasted this many frames */
  longComboFrames: 240,
  /** juggle allowance for airborne victims */
  juggleLimit: 6,
  /** minimum hitstun so combos never become "true" infinites beyond the decay */
  minHitstun: 6,
  /** chip damage can't KO unless the move is a super */
  chipCanKillWithSuper: true,
};

export function comboDamageScale(comboHitsBefore: number, category: MoveCategory): number {
  const extra = Math.max(0, comboHitsBefore - (COMBO_RULES.fullDamageHits - 1));
  const s = 1 - extra * COMBO_RULES.scalingPerHit;
  const min = category === 'super' ? COMBO_RULES.superMinScaling : COMBO_RULES.minScaling;
  return Math.max(min, Math.min(1, s));
}

export function decayedHitstun(base: number, comboHitsBefore: number, comboFrames: number): number {
  let f = 1 - comboHitsBefore * COMBO_RULES.hitstunDecayPerHit;
  if (comboFrames > COMBO_RULES.longComboFrames) f -= (comboFrames - COMBO_RULES.longComboFrames) / 200;
  f = Math.max(COMBO_RULES.minHitstunFactor, f);
  return Math.max(COMBO_RULES.minHitstun, Math.round(base * f));
}

export interface DamageInput {
  base: number;
  attackMul: number;
  defenseMul: number;
  comboHitsBefore: number;
  category: MoveCategory;
  /** 0..1 strength bonus (L/M/H specials) */
  strengthBonus?: number;
  counterHit?: boolean;
}

export function computeHitDamage(d: DamageInput): number {
  const scale = comboDamageScale(d.comboHitsBefore, d.category);
  let dmg = d.base * d.attackMul * d.defenseMul * scale * (1 + (d.strengthBonus ?? 0));
  if (d.counterHit) dmg *= 1.2;
  return Math.max(1, Math.round(dmg));
}

export function computeChipDamage(chip: number, attackMul: number, defenseMul: number): number {
  if (chip <= 0) return 0;
  return Math.max(1, Math.round(chip * attackMul * defenseMul));
}

/** Can a defender in this posture block this guard type? */
export function canBlockGuard(guard: Guard, posture: 'stand' | 'crouch' | 'air', airUnblockable: boolean): boolean {
  switch (guard) {
    case 'unblockable':
    case 'throw':
      return false;
    case 'low':
      return posture === 'crouch';
    case 'overhead':
    case 'high':
      return posture === 'stand' || (posture === 'air' && !airUnblockable);
    case 'mid':
      return posture !== 'air' || !airUnblockable;
  }
}
