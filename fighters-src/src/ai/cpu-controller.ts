import type { CombatSystem } from '../combat/combat-system';
import type { Fighter } from '../characters/fighter';
import { numpadToBits } from '../combat/input-buffer';
import { BUTTON_BITS, IN, type Button, type MoveData, type Numpad } from '../combat/types';

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface DifficultyProfile {
  /** frames of delay before the CPU "sees" what the opponent did */
  reaction: number;
  /** frames between neutral decisions */
  decisionEvery: number;
  blockChance: number;
  antiAirChance: number;
  punishChance: number;
  comboSkill: number;
  superChance: number;
  aggression: number;
  techChance: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyProfile> = {
  easy: { reaction: 26, decisionEvery: 22, blockChance: 0.22, antiAirChance: 0.2, punishChance: 0.2, comboSkill: 0.25, superChance: 0.25, aggression: 0.75, techChance: 0.05 },
  normal: { reaction: 15, decisionEvery: 12, blockChance: 0.58, antiAirChance: 0.5, punishChance: 0.55, comboSkill: 0.6, superChance: 0.55, aggression: 1, techChance: 0.3 },
  hard: { reaction: 9, decisionEvery: 7, blockChance: 0.86, antiAirChance: 0.8, punishChance: 0.85, comboSkill: 0.9, superChance: 0.85, aggression: 1.15, techChance: 0.6 },
};

/** What the CPU is allowed to observe about the world (no inputs, no future). */
interface Observation {
  frame: number;
  oppX: number;
  oppY: number;
  oppVx: number;
  oppVy: number;
  oppState: string;
  oppPhase: string;
  oppMove: MoveData | null;
  oppMoveFrame: number;
  oppMoveStart: number;
  incomingProjectileDist: number;
}

interface Step {
  n: Numpad;
  buttons: number;
  frames: number;
}

/** Small deterministic PRNG so CPU behaviour is reproducible in tests. */
export class Rng {
  private s: number;
  constructor(seed = 12345) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s / 4294967296;
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(arr: T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
}

export interface InputSource {
  next(): number;
  reset?(): void;
}

/**
 * CPU opponent. It produces raw input bits each frame, exactly like a pad, so it obeys
 * the same motion parser, meter costs, frame data and hit rules as a human player.
 */
export class CpuController implements InputSource {
  readonly profile: DifficultyProfile;
  private queue: Step[] = [];
  private history: Observation[] = [];
  private rng: Rng;
  private lastDecision = 0;
  private decidedForMove = -1;
  private blockDecision: { guard: string; block: boolean } | null = null;
  private walkHold = 0;
  private defTriedFor = -2;
  private walkDir: Numpad = 5;
  /** stats for tests / debugging */
  readonly usage = new Map<string, number>();

  constructor(
    private readonly world: CombatSystem,
    private readonly selfIndex: 0 | 1,
    difficulty: Difficulty = 'normal',
    seed = 1337,
  ) {
    this.profile = DIFFICULTY[difficulty];
    this.rng = new Rng(seed + selfIndex * 7919);
  }

  reset(): void {
    this.queue = [];
    this.history = [];
    this.decidedForMove = -1;
    this.blockDecision = null;
  }

  private get me(): Fighter {
    return this.world.fighters[this.selfIndex];
  }
  private get opp(): Fighter {
    return this.world.fighters[1 - this.selfIndex];
  }

  private observe(): void {
    const o = this.opp;
    const me = this.me;
    let pd = 99;
    for (const p of this.world.projectiles) {
      if (p.owner === this.selfIndex || p.spec.trap) continue;
      const dx = me.x - p.x;
      if (Math.sign(p.vx) === Math.sign(dx) || p.spec.spawnAtOpponent) pd = Math.min(pd, Math.abs(dx));
    }
    this.history.push({
      frame: this.world.frame,
      oppX: o.x,
      oppY: o.y,
      oppVx: o.vx,
      oppVy: o.vy,
      oppState: o.state,
      oppPhase: o.movePhase(),
      oppMove: o.move?.data ?? null,
      oppMoveFrame: o.move?.frame ?? 0,
      oppMoveStart: o.move ? this.world.frame - o.move.frame : -1,
      incomingProjectileDist: pd,
    });
    if (this.history.length > 64) this.history.shift();
  }

  /** delayed view of the opponent */
  private seen(): Observation | undefined {
    const i = this.history.length - 1 - this.profile.reaction;
    return this.history[Math.max(0, i)];
  }

  private push(n: Numpad, buttons = 0, frames = 1): void {
    this.queue.push({ n, buttons, frames });
  }

  private queueMotion(m: MoveData, btn: Button): void {
    const b = BUTTON_BITS[btn];
    const seqs: Record<string, Numpad[]> = {
      '236': [2, 3, 6],
      '214': [2, 1, 4],
      '623': [6, 2, 3],
      '421': [4, 2, 1],
      '41236': [4, 1, 2, 3, 6],
      '63214': [6, 3, 2, 1, 4],
      '236236': [2, 3, 6, 2, 3, 6],
      '214214': [2, 1, 4, 2, 1, 4],
    };
    if (m.motion === 'charge46') {
      this.push(4, 0, 40);
      this.push(6, b, 2);
    } else if (m.motion === 'charge28') {
      this.push(1, 0, 40);
      this.push(8, b, 2);
    } else if (m.motion === 'none') {
      this.push(5, b, 2);
    } else {
      const seq = seqs[m.motion];
      seq.forEach((n, i) => this.push(n, i === seq.length - 1 ? b : 0, i === seq.length - 1 ? 2 : 2));
    }
    this.push(5, 0, 1);
    this.usage.set(m.id, (this.usage.get(m.id) ?? 0) + 1);
  }

  private buttonFor(m: MoveData): Button {
    if (m.button === 'P') return this.rng.pick(['LP', 'MP', 'HP'] as Button[]);
    if (m.button === 'K') return this.rng.pick(['LK', 'MK', 'HK'] as Button[]);
    if (m.button === 'PP' || m.button === 'KK' || m.button === 'THROW') return 'LP';
    return m.button;
  }

  private specials(role?: string): MoveData[] {
    return this.me.def.specials.filter((m) => !m.hidden && (!role || m.ai?.role === role));
  }

  private canAfford(m: MoveData): boolean {
    return m.meterCost <= 0 || this.me.meter.value >= m.meterCost || this.world.infiniteMeter;
  }

  next(): number {
    this.observe();
    const me = this.me;
    // getting hit wipes plans
    if (me.state === 'hitstun' || me.state === 'launched' || me.state === 'knockdown' || me.state === 'thrown' || me.state === 'defeat' || me.state === 'victory') {
      this.queue = [];
      if (me.state === 'thrown' && me.stateFrame < 4 && this.rng.chance(this.profile.techChance)) return IN.LP | IN.LK;
      return 0;
    }
    if (this.queue.length) return this.consume();

    const obs = this.seen();
    if (!obs) return 0;
    const decision = this.decide(obs);
    if (decision !== null) return decision;
    if (this.queue.length) return this.consume();
    return 0;
  }

  private consume(): number {
    const s = this.queue[0];
    s.frames--;
    if (s.frames <= 0) this.queue.shift();
    return numpadToBits(s.n, this.me.facing) | s.buttons;
  }

  private decide(o: Observation): number | null {
    const me = this.me;
    const P = this.profile;
    const d = Math.abs(o.oppX - me.x);
    const back: Numpad = 4;

    // ---- defence: react to an observed attack
    if (me.state === 'blockstun') {
      return numpadToBits(this.blockDecision?.guard === 'low' ? 1 : 4, me.facing);
    }
    if (o.oppMove && (o.oppPhase === 'startup' || o.oppPhase === 'active') && o.oppState === 'attack') {
      const reach = Math.max(...o.oppMove.hitboxes.map((h) => h.box.x + h.box.w / 2), 0) + 0.6;
      const threatening = o.oppMove.projectiles?.length ? false : d < reach + 0.6;
      if (threatening && this.decidedForMove !== o.oppMoveStart) {
        this.decidedForMove = o.oppMoveStart;
        this.blockDecision = { guard: o.oppMove.guard, block: this.rng.chance(P.blockChance) };
      }
      if (threatening && !this.blockDecision?.block && this.defTriedFor !== o.oppMoveStart && me.state !== 'attack' && o.oppPhase === 'startup') {
        this.defTriedFor = o.oppMoveStart;
        const defs = this.specials('defensive').filter((m) => !m.air && this.canAfford(m) && d <= m.ai!.maxRange + 0.6);
        if (defs.length && this.rng.chance(0.45 * P.punishChance)) {
          const m = this.rng.pick(defs);
          this.queueMotion(m, this.buttonFor(m));
          return null;
        }
      }
      if (threatening && this.blockDecision?.block && this.decidedForMove === o.oppMoveStart && me.state !== 'attack') {
        const g = o.oppMove.guard;
        const n: Numpad = g === 'low' ? 1 : g === 'overhead' || g === 'high' ? 4 : this.rng.chance(0.5) ? 1 : 4;
        this.blockDecision.guard = n === 1 ? 'low' : 'high';
        return numpadToBits(n, me.facing);
      }
    }
    // incoming projectile
    if (o.incomingProjectileDist < 3.2 && me.state !== 'attack' && !me.airborne) {
      if (this.rng.chance(P.blockChance * 0.6)) return numpadToBits(back, me.facing);
      if (this.rng.chance(0.25)) {
        const thru = this.specials().find((m) => m.invuln?.some((i) => i.kind === 'projectile' || i.kind === 'full') && m.category === 'advancing');
        if (thru && d < (thru.ai?.maxRange ?? 4) + 1) {
          this.queueMotion(thru, this.buttonFor(thru));
          return null;
        }
        this.push(9, 0, 3);
        return null;
      }
    }

    // ---- combos: continue our own confirmed hits
    if (me.state === 'attack' && me.move?.hitConfirmed && this.rng.chance(P.comboSkill)) {
      const mv = me.move.data;
      const superM = this.me.def.supers.find((s) => this.canAfford(s));
      if (mv.cancels.super && superM && this.rng.chance(P.superChance)) {
        this.queueMotion(superM, this.buttonFor(superM));
        return null;
      }
      if (mv.cancels.special) {
        const options = this.specials().filter((m) => m.category === 'advancing' || m.category === 'antiair' || m.category === 'projectile').filter((m) => !m.air && m.motion !== 'charge46' && m.motion !== 'charge28');
        if (options.length && (mv.tier ?? 3) >= 2) {
          const m = this.rng.pick(options);
          this.queueMotion(m, 'HP');
          return null;
        }
      }
      const chain = mv.cancels.chain ?? [];
      if (chain.length) {
        const nextId = this.rng.pick(chain);
        const nm = me.findMove(nextId);
        if (nm) {
          const n: Numpad = nm.stance === 'crouch' ? 2 : nm.dir ?? 5;
          this.push(n, BUTTON_BITS[nm.button as Button], 1);
          this.push(n, 0, 1);
          return null;
        }
      }
    }
    if (me.state === 'attack' || me.state === 'prejump' || me.state === 'throwing') return 0;

    // ---- air behaviour
    if (me.airborne && me.state === 'air') {
      const dy = me.y;
      if (d < 1.5 && dy < 1.2 && me.vy < 0 && me.airAttacksUsed === 0) {
        const b = this.rng.pick([IN.HK, IN.HP, IN.MK]);
        return b;
      }
      const airSp = this.specials().find((m) => m.air && d >= (m.ai?.minRange ?? 0) && d <= (m.ai?.maxRange ?? 5));
      if (airSp && me.vy < 0.05 && this.rng.chance(airSp.ai?.role === 'utility' ? 0.012 : 0.08)) {
        this.queueMotion(airSp, this.buttonFor(airSp));
        return null;
      }
      return 0;
    }

    // ---- anti-air (observed opponent jumping in)
    if (o.oppY > 0.4 && d < 2.6 && (o.oppVx * Math.sign(me.x - o.oppX) > -0.01 || d < 1.4) && o.oppState !== 'launched') {
      if (this.decidedForMove !== -1000 - Math.floor(o.frame / 30)) {
        this.decidedForMove = -1000 - Math.floor(o.frame / 30);
        if (this.rng.chance(P.antiAirChance)) {
          const aa = this.specials('antiair')[0];
          if (aa && this.rng.chance(0.7)) {
            this.queueMotion(aa, this.buttonFor(aa));
            return null;
          }
          this.push(2, IN.HP, 2);
          return null;
        }
        if (this.rng.chance(P.blockChance)) return numpadToBits(4, me.facing);
      }
    }

    // ---- punish observed recovery
    const oppRecovering = (o.oppState === 'attack' && o.oppPhase === 'recovery') || o.oppState === 'land';
    if (oppRecovering && d < 2.2 && this.rng.chance(P.punishChance * 0.25)) {
      const superM = this.me.def.supers.find((s) => this.canAfford(s) && d <= (s.ai?.maxRange ?? 2));
      if (superM && this.rng.chance(P.superChance * 0.6)) {
        this.queueMotion(superM, this.buttonFor(superM));
        return null;
      }
      const grab = this.specials().find((m) => !!m.grab && d <= (m.ai?.maxRange ?? 1));
      if (grab && this.rng.chance(0.3)) {
        this.queueMotion(grab, this.buttonFor(grab));
        return null;
      }
      this.push(d < 1.2 ? 5 : 2, d < 1.2 ? IN.HP : IN.MK, 1);
      this.push(5, 0, 1);
      return null;
    }

    // ---- neutral decisions on a cadence
    if (this.world.frame - this.lastDecision < P.decisionEvery) {
      if (this.walkHold > 0) {
        this.walkHold--;
        return numpadToBits(this.walkDir, me.facing);
      }
      return 0;
    }
    this.lastDecision = this.world.frame;
    return this.neutral(d);
  }

  private neutral(d: number): number | null {
    const me = this.me;
    const cpu = me.def.cpu;
    const P = this.profile;
    const r = this.rng;
    const pref = cpu.preferredRange;

    // super when meter is full-ish and opponent is close and vulnerable-ish
    const superM = me.def.supers.find((s) => this.canAfford(s));
    if (superM && d >= (superM.ai?.minRange ?? 0) && d <= (superM.ai?.maxRange ?? 3) && r.chance(P.superChance * 0.12)) {
      this.queueMotion(superM, this.buttonFor(superM));
      return null;
    }
    // zoning
    const proj = this.specials('zoning').filter((m) => !m.air);
    if (proj.length && d > 2.6 && r.chance(cpu.zoning * 0.5)) {
      const m = r.pick(proj);
      if (d >= m.ai!.minRange && d <= m.ai!.maxRange && !this.world.projectiles.some((p) => p.owner === this.selfIndex && !p.spec.trap)) {
        this.queueMotion(m, this.buttonFor(m));
        return null;
      }
    }
    // utility (traps, healing)
    const util = this.specials('utility').filter((m) => !m.air && this.canAfford(m) && d >= m.ai!.minRange && d <= m.ai!.maxRange);
    if (util.length && r.chance(0.12)) {
      const m = r.pick(util);
      if (!m.heal || me.health < me.maxHealth * 0.7) {
        this.queueMotion(m, this.buttonFor(m));
        return null;
      }
    }
    // approach specials
    const app = this.specials('approach').filter((m) => !m.air && d >= m.ai!.minRange && d <= m.ai!.maxRange);
    if (app.length && r.chance(0.18 * cpu.aggression * P.aggression)) {
      const m = r.pick(app);
      this.queueMotion(m, this.buttonFor(m));
      return null;
    }
    // close range: pokes, throws, pressure
    if (d < 1.35) {
      const roll = r.next();
      if (roll < 0.14) {
        this.push(6, IN.LP | IN.LK, 2);
        this.push(5, 0, 1);
        return null;
      }
      if (roll < 0.22) {
        const grab = this.specials().find((m) => !!m.grab);
        if (grab) {
          this.queueMotion(grab, this.buttonFor(grab));
          return null;
        }
      }
      if (roll < 0.3 && cpu.zoning > 0.5) {
        this.push(4, 0, 1);
        this.push(5, 0, 1);
        this.push(4, 0, 2);
        return null;
      }
      if (roll < 0.4) {
        this.walkDir = 4;
        this.walkHold = 14;
        return numpadToBits(4, me.facing);
      }
      const opts: Array<[Numpad, number]> = [
        [5, IN.LP],
        [2, IN.LK],
        [2, IN.MK],
        [5, IN.MP],
        [5, IN.HK],
        [2, IN.HK],
        [6, IN.MP],
      ];
      const [n, b] = r.pick(opts);
      this.push(n, b, 1);
      this.push(n, 0, 1);
      return null;
    }
    // range management
    if (d > pref + 0.6) {
      const roll = r.next();
      if (roll < cpu.jumpiness * 0.4) {
        this.push(9, 0, 4);
        return null;
      }
      if (roll < 0.35) {
        this.push(6, 0, 1);
        this.push(5, 0, 1);
        this.push(6, 0, 2);
        return null;
      }
      this.walkDir = 6;
      this.walkHold = 18;
      return numpadToBits(6, me.facing);
    }
    if (d < pref - 0.8 && cpu.zoning > 0.5) {
      this.walkDir = 4;
      this.walkHold = 16;
      return numpadToBits(4, me.facing);
    }
    // mid range poke or wait
    const roll = r.next();
    if (roll < 0.3) {
      this.push(2, IN.MK, 1);
      this.push(2, 0, 1);
      return null;
    }
    if (roll < 0.45 && cpu.jumpiness > 0.2) {
      this.push(9, 0, 4);
      return null;
    }
    this.walkDir = roll < 0.75 ? 6 : 4;
    this.walkHold = 10;
    return numpadToBits(this.walkDir, me.facing);
  }
}

/** Training dummy behaviours. */
export type DummyMode = 'stand' | 'crouch' | 'block' | 'jump' | 'attack' | 'recover' | 'cpu';

export class DummyController implements InputSource {
  mode: DummyMode = 'stand';
  private t = 0;
  private cpu: CpuController;
  private wasDown = false;
  private queue: number[] = [];

  constructor(
    private readonly world: CombatSystem,
    private readonly selfIndex: 0 | 1,
  ) {
    this.cpu = new CpuController(world, selfIndex, 'normal', 99);
  }

  setMode(m: DummyMode): void {
    this.mode = m;
    this.world.fighters[this.selfIndex].autoBlock = m === 'block' ? 'all' : 'none';
    this.cpu.reset();
  }

  next(): number {
    this.t++;
    const me = this.world.fighters[this.selfIndex];
    if (this.queue.length) return this.queue.shift()!;
    switch (this.mode) {
      case 'stand':
      case 'block':
        return 0;
      case 'crouch':
        return IN.DOWN;
      case 'jump':
        return this.t % 70 < 3 ? IN.UP : 0;
      case 'attack':
        return this.t % 50 === 0 ? IN.LP : this.t % 50 === 25 ? IN.DOWN | IN.LK : this.t % 50 === 26 ? IN.DOWN : 0;
      case 'recover': {
        const down = me.state === 'knockdown' || me.state === 'getup';
        if (this.wasDown && !down) {
          // reversal anti-air on wake-up
          const aa = me.def.specials.find((m) => m.category === 'antiair' && m.motion === '623');
          if (aa) {
            const f = me.facing;
            const b = aa.button === 'K' ? IN.HK : IN.HP;
            this.queue.push(numpadToBits(6, f), numpadToBits(2, f), numpadToBits(3, f) | b, 0);
          }
        }
        this.wasDown = down;
        return 0;
      }
      case 'cpu':
        return this.cpu.next();
    }
  }
}
