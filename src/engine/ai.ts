import { neutralInput, type Button, type Difficulty, type Fighter, type InputFrame, type Projectile } from '../types';

const TUNING = {
  easy: { reaction: 32, aggression: .36, guard: .38, combo: .2, super: .18 },
  normal: { reaction: 19, aggression: .62, guard: .65, combo: .6, super: .45 },
  hard: { reaction: 12, aggression: .8, guard: .82, combo: .83, super: .7 },
  expert: { reaction: 8, aggression: .9, guard: .92, combo: .94, super: .88 },
};

/** Seeded, observation-based AI. It reads visible move states, never input queues. */
export class AIController {
  private seed = 0x7239bd;
  private nextDecision = 0;
  private held = neutralInput();
  private lastAttack = -100;
  reset(): void { this.seed = 0x7239bd; this.nextDecision = 0; this.held = neutralInput(); this.lastAttack = -100; }
  private random(): number {
    this.seed ^= this.seed << 13; this.seed ^= this.seed >>> 17; this.seed ^= this.seed << 5;
    return (this.seed >>> 0) / 4294967296;
  }
  step(self: Fighter, enemy: Fighter, projectiles: Projectile[], frame: number, difficulty: Difficulty): InputFrame {
    const result = { x: this.held.x, y: this.held.y, held: [] as Button[], pressed: [] as Button[] };
    if (frame < this.nextDecision) return result;
    const tune = TUNING[difficulty];
    this.nextDecision = frame + tune.reaction + Math.floor(this.random() * 6);
    const distance = Math.abs(enemy.x - self.x);
    const toward = Math.sign(enemy.x - self.x) || self.facing;
    result.x = 0; result.y = 0;
    const press = (button: Button, relative = 0, y = 0): void => {
      result.pressed = [button]; result.held = [button]; result.x = relative * self.facing; result.y = y; this.lastAttack = frame;
    };
    const threat = enemy.move && enemy.moveFrame <= enemy.move.startup + enemy.move.active && distance < 3.2;
    const projectileThreat = projectiles.some(p => p.active && p.owner !== self.id && Math.abs(p.x - self.x) < 4);
    if (self.move && self.hitConfirmed && this.random() < tune.combo) {
      if (self.meter >= 100 && this.random() < tune.super) { press('SUPER'); self.aiState = 'Super confirm'; }
      else {
        const graph = self.move.cancelInto;
        const chain = graph.find(target => ['MP', 'MK', 'HP', 'HK'].includes(target));
        if (chain) press(chain as Button);
        else if (graph.includes('special')) press('SPECIAL', -1);
        self.aiState = 'Hit-confirm chain';
      }
    } else if ((threat || projectileThreat) && this.random() < tune.guard && !self.move) {
      result.x = -toward; result.y = enemy.move?.level === 'overhead' ? 0 : enemy.move?.level === 'low' || projectileThreat ? -1 : 0;
      self.aiState = 'Reading pressure / guard';
    } else if (enemy.y > .75 && distance < 3 && this.random() < tune.aggression) {
      press('SPECIAL', 1); self.aiState = 'Anti-air';
    } else if (distance > 4.8) {
      if (this.random() < .34 * tune.aggression && frame - this.lastAttack > 60) { press('SPECIAL'); self.aiState = 'Projectile zoning'; }
      else { result.x = toward; self.aiState = 'Approaching'; if (projectileThreat && this.random() > .5) result.y = 1; }
    } else if (distance > 2.1) {
      if (this.random() < .23 && frame - this.lastAttack > 40) { press('SPECIAL', -1); self.aiState = 'Advancing special'; }
      else { result.x = toward; self.aiState = 'Closing space'; if (this.random() < .08) result.y = 1; }
    } else if (this.random() < tune.aggression && frame - this.lastAttack >= tune.reaction) {
      if (self.meter >= 100 && this.random() < tune.super * .25) { press('SUPER'); self.aiState = 'Super pressure'; }
      else if (distance < 1.4 && this.random() < .16) { press('THROW'); self.aiState = 'Throw mix-up'; }
      else {
        const recovering = enemy.move && enemy.moveFrame >= enemy.move.startup + enemy.move.active;
        const buttons: Button[] = self.y > .1 ? ['LP', 'MP', 'HK'] : recovering ? ['HP', 'HK'] : ['LP', 'MP', 'LK', 'MK'];
        press(buttons[Math.floor(this.random() * buttons.length)], 0, self.y > .1 ? 0 : this.random() < .27 ? -1 : 0);
        self.aiState = recovering ? 'Whiff punish' : 'Footsies / pressure';
      }
    } else { result.x = -toward; result.y = this.random() < .5 ? -1 : 0; self.aiState = 'Spacing / guard'; }
    this.held = result;
    return result;
  }
}
