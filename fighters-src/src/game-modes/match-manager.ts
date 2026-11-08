import { CombatSystem, DEFAULT_WORLD, type WorldConfig } from '../combat/combat-system';
import type { GameEvent } from '../combat/events';
import type { CharacterDef } from '../combat/types';
import { SIM_HZ } from '../combat/types';

export type MatchPhase = 'intro' | 'fight' | 'ko' | 'timeover' | 'round-end' | 'match-end';

export interface MatchConfig {
  roundsToWin: number;
  roundSeconds: number;
  /** safety cap for draws */
  maxRounds: number;
  training: boolean;
  introFrames: number;
  koFrames: number;
}

export const DEFAULT_MATCH: MatchConfig = { roundsToWin: 2, roundSeconds: 99, maxRounds: 5, training: false, introFrames: 150, koFrames: 170 };

export interface Announcement {
  text: string;
  sub?: string;
  frames: number;
  kind: 'round' | 'ready' | 'fight' | 'ko' | 'time' | 'winner' | 'draw' | 'perfect' | 'info';
  /** a pause in the announcement queue: nothing is shown or spoken */
  silent?: boolean;
}

export interface RoundResult {
  round: number;
  winner: 0 | 1 | null;
  reason: 'ko' | 'time' | 'double-ko' | 'draw';
  perfect: boolean;
}

/**
 * Best-of-N match flow around the combat system: intro -> fight -> KO/time -> round end -> ...
 * Fully deterministic and frame-stepped; no rendering dependencies.
 */
export class MatchManager {
  readonly world: CombatSystem;
  readonly cfg: MatchConfig;
  phase: MatchPhase = 'intro';
  phaseFrame = 0;
  round = 1;
  wins: [number, number] = [0, 0];
  timerFrames: number;
  results: RoundResult[] = [];
  matchWinner: 0 | 1 | 'draw' | null = null;
  announcements: Announcement[] = [];
  /** frames of the current round's intro phase */
  introLength = 150;
  /** slow-motion factor requested by the match (render side may use it) */
  slowmo = 1;
  private roundDecided = false;

  constructor(p1: CharacterDef, p2: CharacterDef, cfg: Partial<MatchConfig> = {}, world: WorldConfig = DEFAULT_WORLD) {
    this.cfg = { ...DEFAULT_MATCH, ...cfg };
    this.world = new CombatSystem(p1, p2, world);
    this.timerFrames = this.cfg.roundSeconds * SIM_HZ;
    this.startRound(false);
  }

  get timerSeconds(): number {
    return Math.ceil(this.timerFrames / SIM_HZ);
  }

  private announce(a: Announcement): void {
    this.announcements.push(a);
  }

  private startRound(keepMeter: boolean): void {
    this.world.resetPositions(keepMeter);
    for (const f of this.world.fighters) f.matchIntro = this.round === 1 && !this.cfg.training;
    this.timerFrames = this.cfg.roundSeconds * SIM_HZ;
    this.phase = 'intro';
    this.phaseFrame = 0;
    this.roundDecided = false;
    this.slowmo = 1;
    if (this.cfg.training) {
      this.goFight();
    } else {
      // round 1 waits for the longest match-intro clip (e.g. a dance), up to 5 s, before ROUND 1 / READY
      this.introLength = this.cfg.introFrames;
      if (this.round === 1) {
        for (const f of this.world.fighters) {
          const c = f.def.bakedAnims?.intro;
          if (c) this.introLength = Math.max(this.introLength, Math.min(300, Math.ceil((((c.to - c.from) / c.fps) * 60) / (c.speed ?? 1))));
        }
        if (this.introLength > this.cfg.introFrames) this.announce({ text: '', frames: this.introLength - this.cfg.introFrames, kind: 'info', silent: true });
      }
      const final = this.wins[0] === this.cfg.roundsToWin - 1 && this.wins[1] === this.cfg.roundsToWin - 1;
      this.announce({ text: final ? 'FINAL ROUND' : `ROUND ${this.round}`, frames: 62, kind: 'round' });
      // a drawn-out "Readyyyy..." (about 2 s) runs right up to GO!
      this.announce({ text: 'READY', frames: 86, kind: 'ready' });
    }
  }

  private goFight(): void {
    this.phase = 'fight';
    this.phaseFrame = 0;
    for (const f of this.world.fighters) {
      f.state = 'intro';
      f.setState('idle');
      // the match-intro clip is over: from here on the fighter idles normally
      f.matchIntro = false;
    }
    if (!this.cfg.training) this.announce({ text: 'GO!', frames: 40, kind: 'fight' });
  }

  /** Restart the whole match with the same characters (rematch). */
  rematch(): void {
    this.round = 1;
    this.wins = [0, 0];
    this.results = [];
    this.matchWinner = null;
    this.announcements = [];
    this.startRound(false);
  }

  step(inputs: readonly [number, number]): GameEvent[] {
    this.phaseFrame++;
    switch (this.phase) {
      case 'intro': {
        const ev = this.world.step([0, 0]);
        if (this.phaseFrame >= this.introLength) this.goFight();
        return ev;
      }
      case 'fight': {
        const ev = this.world.step(inputs);
        if (this.cfg.training) {
          this.trainingUpkeep();
          return ev;
        }
        if (this.world.freeze === 0) this.timerFrames = Math.max(0, this.timerFrames - 1);
        const [a, b] = this.world.fighters;
        if (a.health <= 0 || b.health <= 0) {
          this.phase = 'ko';
          this.phaseFrame = 0;
          this.slowmo = 0.22;
          this.announce({ text: 'K.O.', frames: 90, kind: 'ko' });
        } else if (this.timerFrames <= 0) {
          this.phase = 'timeover';
          this.phaseFrame = 0;
          this.announce({ text: 'TIME', frames: 90, kind: 'time' });
        }
        return ev;
      }
      case 'ko':
      case 'timeover': {
        if (this.phaseFrame === 30) this.slowmo = 0.45;
        if (this.phaseFrame === 60) this.slowmo = 1;
        const ev = this.world.step([0, 0]);
        if (!this.roundDecided && this.phaseFrame >= 50) this.decideRound();
        if (this.phaseFrame === 70) this.poseWinner();
        if (this.phaseFrame >= this.cfg.koFrames) this.endRound();
        return ev;
      }
      case 'round-end':
      case 'match-end':
        return this.world.step([0, 0]);
    }
  }

  private trainingUpkeep(): void {
    for (const f of this.world.fighters) {
      const neutral = f.state === 'idle' || f.state === 'walk' || f.state === 'crouch' || f.state === 'block';
      if (f.health <= 0) {
        f.health = f.maxHealth;
        if (f.state === 'defeat') {
          f.state = 'getup';
          f.stateFrame = 0;
        }
      }
      if (neutral && f.stateFrame > 40 && f.health < f.maxHealth) f.health = f.maxHealth;
    }
  }

  private decideRound(): void {
    this.roundDecided = true;
    const [a, b] = this.world.fighters;
    let winner: 0 | 1 | null = null;
    let reason: RoundResult['reason'] = 'ko';
    if (a.health <= 0 && b.health <= 0) reason = 'double-ko';
    else if (a.health <= 0) winner = 1;
    else if (b.health <= 0) winner = 0;
    else {
      reason = 'time';
      const ra = a.health / a.maxHealth;
      const rb = b.health / b.maxHealth;
      if (Math.abs(ra - rb) < 1e-6) reason = 'draw';
      else winner = ra > rb ? 0 : 1;
    }
    const perfect = winner !== null && this.world.fighters[winner].health === this.world.fighters[winner].maxHealth;
    this.results.push({ round: this.round, winner, reason, perfect });
    if (winner !== null) this.wins[winner]++;
    if (perfect) this.announce({ text: 'PERFECT', frames: 60, kind: 'perfect' });
    if (reason === 'double-ko') this.announce({ text: 'DOUBLE K.O.', frames: 60, kind: 'draw' });
    if (reason === 'draw') this.announce({ text: 'DRAW', frames: 60, kind: 'draw' });
  }

  private poseWinner(): void {
    const last = this.results[this.results.length - 1];
    if (!last || last.winner === null) return;
    const w = this.world.fighters[last.winner];
    const l = this.world.fighters[1 - last.winner];
    w.move = null;
    if (w.state !== 'victory') {
      if (!w.setState('victory')) {
        // winner was mid-air or in hitstun: force the pose once the round is over
        w.state = 'victory';
        w.stateFrame = 0;
      }
    }
    w.matchWin = this.wins[last.winner] >= this.cfg.roundsToWin;
    // the loser plays its "lose" clip, if the character has one (after falling, when knocked out)
    l.losePose = true;
    this.announce({ text: `${w.def.displayName} WINS`, frames: 80, kind: 'winner' });
  }

  private endRound(): void {
    const max = this.cfg.roundsToWin;
    if (this.wins[0] >= max || this.wins[1] >= max || this.round >= this.cfg.maxRounds) {
      this.phase = 'match-end';
      this.phaseFrame = 0;
      if (this.wins[0] >= max && this.wins[1] >= max) this.matchWinner = 'draw';
      else if (this.wins[0] >= max) this.matchWinner = 0;
      else if (this.wins[1] >= max) this.matchWinner = 1;
      else this.matchWinner = this.wins[0] === this.wins[1] ? 'draw' : this.wins[0] > this.wins[1] ? 0 : 1;
      return;
    }
    this.round++;
    this.startRound(true);
  }
}
