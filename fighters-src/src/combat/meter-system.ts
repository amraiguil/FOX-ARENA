/** Three-level super meter (1000 points per level). */
export const METER_PER_LEVEL = 1000;
export const METER_LEVELS = 3;
export const METER_MAX = METER_PER_LEVEL * METER_LEVELS;

export const METER_RULES = {
  /** fraction of move meterGain earned on whiff (when the move starts) */
  whiffFraction: 0.25,
  /** fraction earned when the move is blocked */
  blockFraction: 0.5,
  /** meter earned by the defender per point of damage taken */
  damageTakenRatio: 0.6,
  /** meter earned by the defender on block */
  blockGain: 12,
  /** meter carries between rounds (KOF style) */
  carryBetweenRounds: true,
};

export class Meter {
  value = 0;

  get level(): number {
    return Math.floor(this.value / METER_PER_LEVEL);
  }

  gain(amount: number): void {
    if (!(amount > 0)) return;
    this.value = Math.min(METER_MAX, this.value + amount);
  }

  canSpend(cost: number): boolean {
    return cost <= 0 || this.value >= cost;
  }

  /** Spend once; returns false (and spends nothing) if insufficient. */
  spend(cost: number): boolean {
    if (cost <= 0) return true;
    if (this.value < cost) return false;
    this.value -= cost;
    return true;
  }

  reset(): void {
    this.value = 0;
  }
}
