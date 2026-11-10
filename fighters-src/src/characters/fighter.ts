import { InputBuffer, toNumpad } from '../combat/input-buffer';
import { Meter, METER_RULES } from '../combat/meter-system';
import { bodyHurtboxes, boxToWorld, type Posture, type Rect } from '../combat/hitbox-system';
import { canBlockGuard, computeChipDamage, computeHitDamage, decayedHitstun, COMBO_RULES } from '../combat/damage-system';
import type { GameEvent } from '../combat/events';
import {
  IN,
  type Button,
  type CharacterDef,
  type Guard,
  type MoveCategory,
  type MoveData,
  type Numpad,
  type ProjectileSpec,
} from '../combat/types';
import { isLegalTransition, type FState } from './fighter-state';
import { buildClimax, buildRoll, buildShatter, CLIMAX_COST, EX_COST, GUARD_CANCEL_COST, MAX_MODE_COST, MAX_MODE_FRAMES, SHATTER_COST } from '../data/moves/universal';

export interface ActiveMove {
  data: MoveData;
  frame: number;
  strength: 0 | 1 | 2;
  hits: number;
  lastHitFrame: number;
  connected: boolean;
  hitConfirmed: boolean;
  blocked: boolean;
  projectilesSpawned: number;
  armorLeft: number;
  /** grab already resolved */
  grabChecked: boolean;
  healed: boolean;
  teleported: boolean;
  /** EX version (two-button special) */
  ex?: boolean;
  /** started by the Rush auto-combo */
  rushStep?: number;
}

/** Everything a hit needs to know (from a strike, projectile or grab). */
export interface HitInfo {
  /** this hit leaves the victim on at least 1 health (all but the last hit of a scripted super) */
  nonLethal?: boolean;
  attacker: 0 | 1;
  attackerX: number;
  moveId: string;
  /** visual style of the move (hit effects can react to it) */
  vfx?: string;
  category: MoveCategory;
  damage: number;
  chip: number;
  hitstun: number;
  blockstun: number;
  hitstop: number;
  knockback: { x: number; y: number };
  pushback: number;
  guard: Guard;
  juggle: number;
  launch: boolean;
  knockdown: boolean;
  airUnblockable: boolean;
  isProjectile: boolean;
  attackMul: number;
  strengthBonus: number;
  meterGain: number;
  color?: string;
  contact: { x: number; y: number };
}

export type HitResult = 'hit' | 'block' | 'invuln' | 'armor' | 'countered' | 'juggle-limit';

/** World services a fighter needs (implemented by CombatSystem). */
export interface FighterContext {
  frame: number;
  stageLeft: number;
  stageRight: number;
  emit(ev: Omit<GameEvent, 'frame'>): void;
  spawnProjectile(owner: Fighter, spec: ProjectileSpec, strength: 0 | 1 | 2): void;
  startSuperFreeze(owner: Fighter, frames: number): void;
  /** is any opposing projectile threatening this fighter (for proximity guard) */
  projectileThreat(f: Fighter): boolean;
  /** training/handicap flags */
  infiniteMeter?: boolean;
}

const STRENGTH_SPEED = [0.82, 1, 1.18];
const PREJUMP_FRAMES = 4;
const LANDING_FRAMES = 3;
const GETUP_FRAMES = 22;
const THROW_TECH_WINDOW = 10;
const THROW_DAMAGE_FRAME = 26;
const THROW_TOTAL = 36;
const FRICTION = 0.8;
const MAX_FALL = -0.4;

export class Fighter {
  readonly def: CharacterDef;
  readonly index: 0 | 1;
  readonly input = new InputBuffer();
  readonly meter = new Meter();
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  facing: 1 | -1 = 1;
  state: FState = 'intro';
  /** play the character's match-opening animation (round 1 only) during the intro */
  matchIntro = false;
  /** lost the round: plays the character's "lose" clip (if it has one) */
  losePose = false;
  /** held in place by a scripted super: frames left, and where */
  pin: { frames: number; x: number; y: number } | null = null;
  /** this round's win also won the match: plays the "victory_match" clip if the character has one */
  matchWin = false;
  private loseFrames = 0;
  stateFrame = 0;
  health: number;
  readonly maxHealth: number;
  move: ActiveMove | null = null;
  hitstun = 0;
  blockstun = 0;
  hitstop = 0;
  airHitstun = 0;
  hardKnockdown = false;
  knockdownFrames = 0;
  juggle = 0;
  /** hits taken in the current combo (as victim) */
  comboHits = 0;
  comboDamage = 0;
  comboFrames = 0;
  /** posture while blocking / in blockstun */
  guardPosture: 'stand' | 'crouch' | 'air' = 'stand';
  crouchHit = false;
  jumpDir: -1 | 0 | 1 = 0;
  superJump = false;
  airAttacksUsed = 0;
  throwPartner: Fighter | null = null;
  throwFrame = 0;
  throwIsCommand = false;
  throwDamage = 0;
  throwSwap = false;
  hitFlash = 0;
  lastHitWasCounter = false;
  extraBuffer = 0;
  /** total frames lived, used to drive looping animations */
  animClock = 0;
  /** diagnostics: illegal transitions requested (should stay empty) */
  readonly illegalTransitions: string[] = [];
  /** set by the CPU/training dummy to request automatic blocking (dummy "block" mode) */
  autoBlock: 'none' | 'all' | 'random' = 'none';
  /** set for super flash rendering */
  superFlash = 0;
  /** frames of MAX Mode left (KOF-style powered-up state) */
  maxMode = 0;
  private stats;
  /** shared KOF-style system moves, built from this fighter's own data */
  readonly shatterMove: MoveData;
  readonly rollMove: MoveData;
  readonly rollBackMove: MoveData;
  readonly climaxMoves: MoveData[];
  private rushList: MoveData[] | null = null;

  constructor(def: CharacterDef, index: 0 | 1) {
    this.def = def;
    this.index = index;
    this.stats = def.stats;
    this.maxHealth = def.stats.health;
    this.health = this.maxHealth;
    this.shatterMove = buildShatter(def);
    this.rollMove = buildRoll(def, false);
    this.rollBackMove = buildRoll(def, true);
    this.climaxMoves = def.climax ? [def.climax] : def.supers.map((m) => buildClimax(def, m));
  }

  /** outgoing damage multiplier: MAX Mode +10%, EX specials +30% */
  powerMul(): number {
    return (this.maxMode > 0 ? 1.1 : 1) * (this.move?.ex ? 1.3 : 1);
  }

  /* ------------------------------------------------------------------ state */

  setState(s: FState): boolean {
    if (!isLegalTransition(this.state, s)) {
      this.illegalTransitions.push(`${this.state}->${s}`);
      return false;
    }
    this.state = s;
    this.stateFrame = 0;
    return true;
  }

  /** Force a state for round resets (bypasses the transition table on purpose). */
  resetForRound(x: number, facing: 1 | -1, keepMeter: boolean): void {
    this.x = x;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.facing = facing;
    this.state = 'intro';
    this.stateFrame = 0;
    this.losePose = false;
    this.matchWin = false;
    this.pin = null;
    this.loseFrames = 0;
    this.health = this.maxHealth;
    this.move = null;
    this.hitstun = this.blockstun = this.hitstop = this.airHitstun = 0;
    this.knockdownFrames = 0;
    this.juggle = this.comboHits = this.comboDamage = this.comboFrames = 0;
    this.throwPartner = null;
    this.hitFlash = 0;
    this.superFlash = 0;
    this.maxMode = 0;
    this.input.reset();
    if (!keepMeter) this.meter.reset();
  }

  get airborne(): boolean {
    return this.y > 0.0001 || this.state === 'air' || this.state === 'launched';
  }

  get posture(): Posture {
    if (this.state === 'knockdown' || (this.state === 'defeat' && this.y <= 0.001)) return 'down';
    if (this.airborne) return 'air';
    if (this.state === 'crouch') return 'crouch';
    if (this.state === 'attack' && this.move?.data.stance === 'crouch') return 'crouch';
    if ((this.state === 'blockstun' || this.state === 'block') && this.guardPosture === 'crouch') return 'crouch';
    if (this.state === 'hitstun' && this.crouchHit) return 'crouch';
    return 'stand';
  }

  get numpad(): Numpad {
    return toNumpad(this.input.current(), this.facing);
  }

  /** Inputs relative to a world direction (for blocking crossups correctly). */
  private holdingAwayFrom(worldX: number): boolean {
    const bits = this.input.current();
    const away = worldX > this.x ? IN.LEFT : IN.RIGHT;
    const toward = worldX > this.x ? IN.RIGHT : IN.LEFT;
    return (bits & away) !== 0 && (bits & toward) === 0;
  }

  private holdingDown(): boolean {
    const b = this.input.current();
    return (b & IN.DOWN) !== 0 && (b & IN.UP) === 0;
  }

  /* ---------------------------------------------------------- move phases */

  movePhase(): 'none' | 'startup' | 'active' | 'recovery' {
    if (!this.move) return 'none';
    const d = this.move.data;
    const f = this.move.frame;
    if (f <= d.startup) return 'startup';
    if (f <= d.startup + d.active) return 'active';
    return 'recovery';
  }

  moveTotal(d: MoveData): number {
    return d.startup + d.active + d.recovery;
  }

  /** world-space hitboxes live this frame */
  activeHitboxes(out: Rect[] = []): Rect[] {
    out.length = 0;
    if (this.state !== 'attack' || !this.move) return out;
    const d = this.move.data;
    if (d.grab) return out;
    const f = this.move.frame;
    for (const hb of d.hitboxes) {
      if (f >= hb.from && f <= hb.to) out.push(boxToWorld(hb.box, this.x, this.y, this.facing));
    }
    return out;
  }

  hurtboxes(out: Rect[] = []): Rect[] {
    out.length = 0;
    const p = this.posture;
    for (const b of bodyHurtboxes(this.stats.height, this.stats.width, p)) out.push(boxToWorld(b, this.x, this.y, this.facing));
    // extended limb hurtbox during attacks (makes whiffs punishable and anti-airs meaningful)
    if (this.state === 'attack' && this.move && !this.move.data.grab) {
      const f = this.move.frame;
      const d = this.move.data;
      for (const hb of d.hitboxes) {
        if (f >= hb.from - 1 && f <= hb.to + Math.min(8, d.recovery)) {
          const shrink = { x: hb.box.x - hb.box.w * 0.05, y: hb.box.y, w: hb.box.w * 0.8, h: hb.box.h * 0.8 };
          out.push(boxToWorld(shrink, this.x, this.y, this.facing));
        }
      }
    }
    return out;
  }

  pushWidth(): number {
    return this.stats.width;
  }

  isInvulnerable(kind: 'strike' | 'projectile' | 'throw'): boolean {
    if (this.state === 'knockdown' || this.state === 'getup' || this.state === 'defeat' || this.state === 'victory') return true;
    if (this.state === 'thrown' || this.state === 'throwing' || this.state === 'intro') return true;
    if (this.state === 'backdash' && this.stateFrame <= 6 && kind !== 'throw') return true;
    if (this.state === 'launched' && this.juggle >= COMBO_RULES.juggleLimit) return true;
    if (this.state === 'attack' && this.move?.data.invuln) {
      const f = this.move.frame;
      for (const iv of this.move.data.invuln) {
        if (f >= iv.from && f <= iv.to && (iv.kind === 'full' || iv.kind === kind)) return true;
      }
    }
    if (kind === 'throw') {
      if (this.airborne) return true;
      if (this.state === 'hitstun' || this.state === 'blockstun' || this.state === 'launched') return true;
    }
    return false;
  }

  /* ------------------------------------------------------- main update */

  update(ctx: FighterContext, opp: Fighter): void {
    this.animClock++;
    if (this.hitFlash > 0) this.hitFlash--;
    if (this.superFlash > 0) this.superFlash--;
    if (this.hitstop > 0) {
      this.hitstop--;
      this.extraBuffer = Math.min(24, this.extraBuffer + 1);
      return;
    }
    if (this.maxMode > 0) this.maxMode--;
    this.stateFrame++;
    if (this.losePose) this.loseFrames++;
    if (this.comboHits > 0 && (this.state === 'hitstun' || this.state === 'launched')) this.comboFrames++;

    switch (this.state) {
      case 'intro':
        break;
      case 'idle':
      case 'walk':
      case 'crouch':
      case 'block':
      case 'dash':
        this.updateNeutral(ctx, opp);
        break;
      case 'prejump':
        if (this.stateFrame >= PREJUMP_FRAMES) this.launchJump(ctx);
        break;
      case 'air':
        this.tryAirActions(ctx, opp);
        break;
      case 'land':
        if (this.stateFrame >= LANDING_FRAMES) {
          this.toNeutral();
          this.updateNeutral(ctx, opp);
        }
        break;
      case 'backdash':
        if (this.stateFrame >= this.stats.backdashFrames + 8) this.toNeutral();
        else if (this.stateFrame > this.stats.backdashFrames) this.vx *= 0.5;
        break;
      case 'attack':
        this.updateAttack(ctx, opp);
        break;
      case 'blockstun':
        if (this.tryGuardCancel(ctx, opp)) break;
        this.blockstun--;
        if (this.blockstun <= 0) {
          if (this.airborne) this.setState('air');
          else if (this.holdingAwayFrom(opp.x) && this.threatened(ctx, opp)) {
            this.setState('block');
          } else this.toNeutral();
        }
        break;
      case 'hitstun':
        this.hitstun--;
        if (this.hitstun <= 0) {
          this.endCombo();
          this.toNeutral();
        }
        break;
      case 'launched':
        if (this.airHitstun > 0) this.airHitstun--;
        if (this.airHitstun <= 0 && !this.hardKnockdown && this.y > 0.35) {
          // air recovery
          this.endCombo();
          this.setState('air');
          this.airAttacksUsed = 1;
          this.jumpDir = 0;
          ctx.emit({ type: 'jump', by: this.index, x: this.x, y: this.y });
        }
        break;
      case 'knockdown':
        this.knockdownFrames--;
        if (this.knockdownFrames <= 0) {
          this.setState('getup');
          this.endCombo();
          ctx.emit({ type: 'getup', by: this.index, x: this.x, y: 0 });
        }
        break;
      case 'getup':
        if (this.stateFrame >= GETUP_FRAMES) this.toNeutral();
        break;
      case 'throwing':
        this.updateThrowing(ctx, opp);
        break;
      case 'thrown':
        this.updateThrown(ctx, opp);
        break;
      case 'victory':
      case 'defeat':
        break;
    }
    this.physics(ctx);
    if (this.extraBuffer > 0) this.extraBuffer--;
  }

  private endCombo(): void {
    this.comboHits = 0;
    this.comboDamage = 0;
    this.comboFrames = 0;
    this.juggle = 0;
    this.crouchHit = false;
  }

  private toNeutral(): void {
    const s: FState = this.holdingDown() ? 'crouch' : 'idle';
    if (this.state !== s) this.setState(s);
    this.move = null;
  }

  /** Proximity guard: is something dangerous coming? */
  threatened(ctx: FighterContext, opp: Fighter): boolean {
    if (ctx.projectileThreat(this)) return true;
    if (opp.state === 'attack' && opp.move && opp.movePhase() !== 'recovery') {
      return Math.abs(opp.x - this.x) < 3.2;
    }
    return false;
  }

  /* ----------------------------------------------------------- neutral */

  private updateNeutral(ctx: FighterContext, opp: Fighter): void {
    // face the opponent while grounded and neutral
    if (opp.x !== this.x && this.state !== 'dash') {
      const want: 1 | -1 = opp.x > this.x ? 1 : -1;
      if (want !== this.facing && !this.airborne) this.facing = want;
    }
    if (this.state === 'dash') {
      if (this.tryActions(ctx, opp, false)) return;
      if (this.stateFrame >= this.stats.dashFrames) this.toNeutral();
      else this.vx = this.stats.dashSpeed * this.facing;
      return;
    }
    if (this.tryActions(ctx, opp, false)) return;
    this.movement(ctx, opp);
  }

  private movement(ctx: FighterContext, opp: Fighter): void {
    const n = this.numpad;
    if (n >= 7) {
      this.jumpDir = n === 7 ? -1 : n === 9 ? 1 : 0;
      this.superJump = this.input.superJumpInput(this.facing);
      this.setState('prejump');
      this.vx = 0;
      return;
    }
    if (this.input.doubleTap(6, this.facing)) {
      this.setState('dash');
      this.vx = this.stats.dashSpeed * this.facing;
      ctx.emit({ type: 'dash', by: this.index, x: this.x, y: 0 });
      return;
    }
    if (this.input.doubleTap(4, this.facing)) {
      this.setState('backdash');
      this.vx = -this.stats.backdashSpeed * this.facing;
      ctx.emit({ type: 'dash', by: this.index, x: this.x, y: 0 });
      return;
    }
    const wantsBlock = this.holdingAwayFrom(opp.x) && (this.threatened(ctx, opp) || this.autoBlock !== 'none');
    if (n <= 3) {
      if (wantsBlock || (this.autoBlock === 'all' && this.threatened(ctx, opp))) {
        this.guardPosture = 'crouch';
        if (this.state !== 'block') this.setState('block');
      } else if (this.state !== 'crouch') this.setState('crouch');
      this.vx = 0;
      return;
    }
    if (wantsBlock) {
      this.guardPosture = 'stand';
      if (this.state !== 'block') this.setState('block');
      this.vx = 0;
      return;
    }
    if (n === 6) {
      if (this.state !== 'walk') this.setState('walk');
      this.vx = this.stats.walkSpeed * this.facing;
    } else if (n === 4) {
      if (this.state !== 'walk') this.setState('walk');
      this.vx = -this.stats.backWalkSpeed * this.facing;
    } else {
      if (this.state !== 'idle') this.setState('idle');
      this.vx = 0;
    }
  }

  private launchJump(ctx: FighterContext): void {
    this.setState('air');
    this.vy = this.superJump ? this.stats.superJumpVelocity : this.stats.jumpVelocity;
    this.vx = this.jumpDir * this.stats.jumpForwardSpeed * this.facing * (this.superJump ? 1.25 : 1);
    this.y = 0.001;
    this.airAttacksUsed = 0;
    ctx.emit({ type: 'jump', by: this.index, x: this.x, y: 0 });
  }

  /* ------------------------------------------------------------ actions */

  /** All moves this fighter can use (for lookups) */
  allMoves(): MoveData[] {
    return [...this.def.normals, ...this.def.specials, ...this.def.supers, this.def.throwMove, this.shatterMove, this.rollMove, this.rollBackMove, ...this.climaxMoves];
  }

  findMove(id: string): MoveData | undefined {
    return this.allMoves().find((m) => m.id === id);
  }

  private buffer(): number {
    return 4 + this.extraBuffer;
  }

  /** Try supers -> specials -> throw -> normals. Returns true if something started. */
  private tryActions(ctx: FighterContext, opp: Fighter, inAir: boolean, cancelFrom?: ActiveMove): boolean {
    const allowSuper = !cancelFrom || !!cancelFrom.data.cancels.super;
    const allowSpecial = !cancelFrom || !!cancelFrom.data.cancels.special;
    if (allowSuper && this.tryClimax(ctx, opp, inAir)) return true;
    if (allowSuper && this.trySuper(ctx, opp, inAir)) return true;
    if (allowSpecial && this.trySpecialList(ctx, opp, this.def.specials, inAir, true)) return true;
    if (!inAir && this.trySystem(ctx, opp, cancelFrom)) return true;
    if (!cancelFrom && !inAir && this.tryThrow(ctx, opp)) return true;
    return this.tryNormal(ctx, opp, inAir, cancelFrom);
  }

  /** Climax super: the super's motion with two buttons of its group, 2 bars. */
  /** Climax super: all three kicks together (J+K+L by default), 2 bars. */
  private tryClimax(ctx: FighterContext, opp: Fighter, inAir: boolean): boolean {
    if (!ctx.infiniteMeter && !this.meter.canSpend(CLIMAX_COST)) return false;
    if (!this.input.allThree('K', this.buffer())) return false;
    for (const m of this.climaxMoves) {
      if (inAir && !(m.air || m.anywhere)) continue;
      if (!inAir && m.air && !m.anywhere) continue;
      this.input.consumeChord();
      return this.startMove(ctx, m, 2, opp);
    }
    return false;
  }

  /** Super: all three punches together (U+I+O by default), 1 bar. */
  private trySuper(ctx: FighterContext, opp: Fighter, inAir: boolean): boolean {
    if (!this.input.allThree('P', this.buffer())) return false;
    for (const m of this.def.supers) {
      if (inAir && !(m.air || m.anywhere)) continue;
      if (!inAir && m.air && !m.anywhere) continue;
      if (!ctx.infiniteMeter && !this.meter.canSpend(m.meterCost)) continue;
      this.input.consumeChord();
      return this.startMove(ctx, m, 2, opp);
    }
    return false;
  }

  /** KOF-style system actions: MAX Mode (MP+MK), Shatter Strike (HP+HK), dodge roll (LK+MK). */
  private trySystem(ctx: FighterContext, opp: Fighter, cancelFrom?: ActiveMove): boolean {
    const B = this.buffer();
    if (this.maxMode <= 0 && this.input.pair('MP', 'MK', B) && (!cancelFrom || cancelFrom.data.category === 'normal')) {
      if (ctx.infiniteMeter || this.meter.spend(MAX_MODE_COST)) {
        this.input.consumeAll();
        this.maxMode = MAX_MODE_FRAMES;
        this.superFlash = 20;
        ctx.startSuperFreeze(this, 20);
        ctx.emit({ type: 'max-mode', by: this.index, x: this.x, y: this.y + 1, color: this.def.color });
        if (cancelFrom) this.toNeutral();
        return true;
      }
    }
    if (cancelFrom) return false;
    if (this.input.pair('HP', 'HK', B) && (ctx.infiniteMeter || this.meter.canSpend(SHATTER_COST))) {
      this.input.consumeAll();
      return this.startMove(ctx, this.shatterMove, 2, opp);
    }
    if (this.input.pair('LK', 'MK', B)) {
      this.input.consumeAll();
      return this.startMove(ctx, this.holdingBack() ? this.rollBackMove : this.rollMove, 0, opp);
    }
    return false;
  }

  private holdingBack(): boolean {
    const n = this.numpad;
    return n === 4 || n === 1 || n === 7;
  }

  /** Guard cancel while blocking: Shatter Strike (HP+HK) or a guard-cancel roll (LK+MK, 1 bar). */
  private tryGuardCancel(ctx: FighterContext, opp: Fighter): boolean {
    if (this.airborne) return false;
    const B = this.buffer();
    const shatter = this.input.pair('HP', 'HK', B);
    const roll = !shatter && this.input.pair('LK', 'MK', B);
    if (!shatter && !roll) return false;
    const cost = shatter ? SHATTER_COST : GUARD_CANCEL_COST;
    if (!ctx.infiniteMeter && !this.meter.canSpend(cost)) return false;
    this.input.consumeAll();
    if (roll && !ctx.infiniteMeter) this.meter.spend(GUARD_CANCEL_COST);
    this.blockstun = 0;
    ctx.emit({ type: 'guard-cancel', by: this.index, x: this.x, y: 1, color: this.def.color });
    return this.startMove(ctx, shatter ? this.shatterMove : this.holdingBack() ? this.rollBackMove : this.rollMove, shatter ? 2 : 0, opp);
  }

  /** KOF XV-style Rush: light punch repeatedly runs LP > MP > HP > a special > the super (with meter). */
  private rushChain(): MoveData[] {
    if (this.rushList) return this.rushList;
    const n = (k: string) => this.def.normals.find((m) => m.id.endsWith(`.${k}`));
    const ground = this.def.specials.filter((m) => !m.hidden && !m.air && m.meterCost === 0);
    const special = ground.find((m) => m.category === 'advancing') ?? ground.find((m) => m.category === 'projectile') ?? ground[0];
    const sup = this.def.supers.find((m) => !m.air);
    this.rushList = [n('5LP'), n('5MP'), n('5HP'), special, sup].filter((m): m is MoveData => !!m);
    return this.rushList;
  }

  private tryRush(ctx: FighterContext, opp: Fighter, mv: ActiveMove): boolean {
    const step = mv.rushStep ?? 0;
    if (step <= 0 || this.airborne) return false;
    if (this.input.freshPress('LP', this.buffer()) < 0) return false;
    const next = this.rushChain()[step];
    if (!next) return false;
    if (next.meterCost > 0 && !ctx.infiniteMeter && !this.meter.canSpend(next.meterCost)) return false;
    this.input.consume('LP');
    return this.startMove(ctx, next, next.category === 'normal' ? 0 : 1, opp, false, step + 1);
  }

  private trySpecialList(ctx: FighterContext, opp: Fighter, list: MoveData[], inAir: boolean, allowEx = false): boolean {
    // every special whose two directions + key were entered; the one finished last wins
    let pick: { m: MoveData; btn: Button; onset: number } | null = null;
    for (const m of list) {
      if (m.hidden) continue;
      if (inAir && !(m.air || m.anywhere)) continue;
      if (!inAir && m.air && !m.anywhere) continue;
      const btn = this.input.pressedInGroup(m.button, this.buffer());
      if (!btn) continue;
      const pressAgo = this.input.freshPress(btn, this.buffer());
      const onset = this.input.motionOnset(m.motion, this.facing, Math.max(0, pressAgo));
      if (onset < 0) continue;
      if (!ctx.infiniteMeter && !this.meter.canSpend(m.meterCost)) continue;
      // button-only moves ('none') lose to any real motion entered at the same time
      const score = m.motion === 'none' ? 1e6 : onset;
      if (!pick || score < pick.onset) pick = { m, btn, onset: score };
    }
    if (pick) {
      const { m, btn } = pick;
      // EX special: the same motion with two buttons of its group, half a bar (free in MAX Mode)
      const group = m.button === 'P' || m.button === 'K' ? m.button : null;
      const freeEx = ctx.infiniteMeter || this.maxMode > 0;
      const ex = allowEx && !!group && this.input.twoOf(group, this.buffer()) && (freeEx || this.meter.canSpend(EX_COST + m.meterCost));
      const strength = (ex || btn === 'HP' || btn === 'HK' ? 2 : btn === 'MP' || btn === 'MK' ? 1 : 0) as 0 | 1 | 2;
      this.input.consume(btn);
      if (ex || m.button === 'PP' || m.button === 'KK' || m.button === 'THROW') this.input.consumeAll();
      const ok = this.startMove(ctx, m, strength, opp, ex);
      if (ok && ex && !freeEx) this.meter.spend(EX_COST);
      return ok;
    }
    return false;
  }

  private tryThrow(ctx: FighterContext, opp: Fighter): boolean {
    if (!this.input.pressedInGroup('THROW', this.buffer())) return false;
    this.input.consumeAll();
    this.throwSwap = this.numpad === 4 || this.numpad === 1 || this.numpad === 7;
    return this.startMove(ctx, this.def.throwMove, 0, opp);
  }

  private normalFor(btn: Button, inAir: boolean): MoveData | undefined {
    const n = this.numpad;
    if (inAir) return this.def.normals.find((m) => m.stance === 'air' && m.button === btn);
    const cmd = this.def.normals.find((m) => m.dir !== undefined && m.dir === n && m.button === btn);
    if (cmd) return cmd;
    const crouch = n <= 3;
    return this.def.normals.find((m) => m.button === btn && m.dir === undefined && m.stance === (crouch ? 'crouch' : 'stand'));
  }

  private tryNormal(ctx: FighterContext, opp: Fighter, inAir: boolean, cancelFrom?: ActiveMove): boolean {
    const order: Button[] = ['HP', 'HK', 'MP', 'MK', 'LP', 'LK'];
    for (const b of order) {
      if (this.input.freshPress(b, this.buffer()) < 0) continue;
      const m = this.normalFor(b, inAir);
      if (!m) continue;
      if (cancelFrom) {
        const chain = cancelFrom.data.cancels.chain ?? [];
        if (!chain.includes(m.id)) continue;
      }
      if (inAir && !cancelFrom && this.airAttacksUsed > 0) continue;
      this.input.consume(b);
      // a standing light punch from neutral starts the Rush auto-combo
      return this.startMove(ctx, m, 0, opp, false, !cancelFrom && !inAir && m.id.endsWith('.5LP') ? 1 : 0);
    }
    return false;
  }

  /** Validate and begin a move. Meter is spent exactly once here. */
  startMove(ctx: FighterContext, m: MoveData, strength: 0 | 1 | 2, opp: Fighter, ex = false, rushStep = 0): boolean {
    if (m.meterCost > 0 && !ctx.infiniteMeter) {
      if (!this.meter.spend(m.meterCost)) return false;
    }
    const wasAirborne = this.airborne;
    if (this.state !== 'attack' && !this.setState('attack')) return false;
    if (this.state === 'attack') this.stateFrame = 0;
    if (wasAirborne) this.airAttacksUsed++;
    // grounded moves stop walking momentum; air moves keep the jump arc
    if (!wasAirborne) this.vx = 0;
    // face the opponent when starting a grounded move
    if (!wasAirborne && opp.x !== this.x) this.facing = opp.x > this.x ? 1 : -1;
    this.move = {
      data: m,
      frame: 0,
      strength,
      hits: 0,
      lastHitFrame: -999,
      connected: false,
      hitConfirmed: false,
      blocked: false,
      projectilesSpawned: 0,
      armorLeft: m.armor?.hits ?? 0,
      grabChecked: false,
      healed: false,
      teleported: false,
      ex,
      rushStep,
    };
    this.meter.gain(m.meterGain * METER_RULES.whiffFraction);
    ctx.emit({ type: 'move-start', by: this.index, x: this.x, y: this.y, moveId: m.id, sfx: m.sfx, vfx: m.vfx, color: m.color, ex: ex || undefined });
    if (m.category === 'super') {
      const climax = m.id.endsWith('_climax');
      this.superFlash = climax ? 70 : 45;
      ctx.startSuperFreeze(this, climax ? 70 : 45);
      ctx.emit({ type: 'super', by: this.index, x: this.x, y: this.y + 1, moveId: m.id, color: m.color ?? this.def.color, climax: climax || undefined });
    }
    return true;
  }

  /* ------------------------------------------------------------ attack */

  private updateAttack(ctx: FighterContext, opp: Fighter): void {
    const mv = this.move;
    if (!mv) {
      this.toNeutral();
      return;
    }
    mv.frame++;
    // the rest of a super / climax chord arriving just after its first key started a normal
    if (mv.data.category === 'normal' && mv.frame <= 6 && !this.airborne) {
      if (this.tryClimax(ctx, opp, false) || this.trySuper(ctx, opp, false)) return;
    }
    const d = mv.data;
    // a scripted super whose opening hit whiffed or was blocked skips straight to its recovery
    if (d.script && !mv.hitConfirmed && mv.frame === d.script.hits[0].at + 8) mv.frame = d.startup + d.active + 1;
    const f = mv.frame;
    const sMul = d.strengthScaled ? STRENGTH_SPEED[mv.strength] : 1;

    // movement segments
    let moving = false;
    if (d.movement) {
      for (const seg of d.movement) {
        if (f >= seg.from && f <= seg.to) {
          moving = true;
          if (seg.vx !== undefined) this.vx = seg.vx * sMul * this.facing;
          if (seg.vy !== undefined) this.vy = seg.vy * (d.strengthScaled ? 0.9 + 0.1 * mv.strength : 1);
          if (seg.noGravity) this.vy = seg.vy ?? 0;
        }
      }
    }
    if (!moving && !this.airborne) this.vx *= FRICTION;

    // projectiles
    if (d.projectiles) {
      d.projectiles.forEach((p, i) => {
        if (p.spawnFrame === f && mv.projectilesSpawned <= i) {
          mv.projectilesSpawned = i + 1;
          ctx.spawnProjectile(this, p, mv.strength);
        }
      });
    }
    // heal
    if (d.heal && f === d.heal.frame && !mv.healed) {
      mv.healed = true;
      this.health = Math.min(this.maxHealth, this.health + d.heal.amount);
      ctx.emit({ type: 'heal', by: this.index, x: this.x, y: 1, damage: d.heal.amount, color: d.color });
    }
    // teleport
    if (d.teleport && f === d.teleport.frame && !mv.teleported) {
      mv.teleported = true;
      const from = this.x;
      if (d.teleport.behindOpponent) {
        // reappear on the far side of the opponent
        this.x = opp.x + (opp.x > from ? 0.9 : -0.9);
        this.facing = opp.x > this.x ? 1 : -1;
      } else {
        this.x += d.teleport.dx * this.facing;
      }
      this.x = Math.max(ctx.stageLeft + this.stats.width, Math.min(ctx.stageRight - this.stats.width, this.x));
      ctx.emit({ type: 'teleport', by: this.index, x: this.x, y: this.y, color: d.color });
    }
    // grabs (throws and command grabs) resolve on their first active frame
    if (d.grab && !mv.grabChecked && f === d.startup + 1) {
      mv.grabChecked = true;
      const dist = Math.abs(opp.x - this.x);
      if (dist <= d.grab.range + this.stats.width + opp.stats.width && !opp.isInvulnerable('throw')) {
        this.beginThrow(ctx, opp, d);
        return;
      }
    }

    // cancels (only after the move made contact)
    if (mv.connected && (!this.airborne || d.stance === 'air')) {
      const win = d.cancels.window ?? [d.startup + 1, d.startup + d.active + 6];
      if (f >= win[0] && f <= win[1]) {
        if (d.cancels.jump && mv.hitConfirmed && this.numpad >= 7 && !this.airborne) {
          this.jumpDir = this.numpad === 7 ? -1 : this.numpad === 9 ? 1 : 0;
          this.superJump = true;
          this.move = null;
          this.setState('prejump');
          this.stateFrame = PREJUMP_FRAMES - 2;
          return;
        }
        if (this.tryRush(ctx, opp, mv)) return;
        if (this.tryActions(ctx, opp, this.airborne, mv)) return;
      }
    }

    // end of move
    if (d.endsOnLanding && this.y <= 0 && f > d.startup) {
      this.move = null;
      this.setState('land');
      ctx.emit({ type: 'land', by: this.index, x: this.x, y: 0 });
      return;
    }
    if (f >= this.moveTotal(d)) {
      this.move = null;
      if (this.airborne) this.setState('air');
      else this.toNeutral();
    }
  }

  /* ------------------------------------------------------------ air */

  private tryAirActions(ctx: FighterContext, opp: Fighter): void {
    this.tryActions(ctx, opp, true);
  }

  /* ------------------------------------------------------------ throws */

  private beginThrow(ctx: FighterContext, opp: Fighter, d: MoveData): void {
    this.move = null;
    this.setState('throwing');
    opp.move = null;
    opp.setState('thrown');
    this.throwPartner = opp;
    opp.throwPartner = this;
    this.throwFrame = 0;
    opp.throwFrame = 0;
    this.throwIsCommand = d.category !== 'throw';
    opp.throwIsCommand = this.throwIsCommand;
    this.throwDamage = d.grab!.damage;
    this.vx = 0;
    opp.vx = 0;
    opp.vy = 0;
    opp.y = 0;
    this.throwMoveId = d.id;
    ctx.emit({ type: 'throw', by: this.index, target: opp.index, x: (this.x + opp.x) / 2, y: 1, moveId: d.id, color: d.color });
  }

  throwMoveId = '';

  private updateThrowing(ctx: FighterContext, opp: Fighter): void {
    this.throwFrame++;
    if (this.throwPartner !== opp || opp.state !== 'thrown') {
      if (this.throwFrame > 6) this.toNeutral();
      return;
    }
    // hold the victim in front
    opp.x = this.x + this.facing * (this.stats.width + opp.stats.width + 0.1);
    opp.x = Math.max(ctx.stageLeft + opp.stats.width, Math.min(ctx.stageRight - opp.stats.width, opp.x));
    if (this.throwFrame === THROW_DAMAGE_FRAME) {
      const dmg = Math.round(this.throwDamage * this.def.stats.attack * opp.def.stats.defense);
      opp.health = Math.max(0, opp.health - dmg);
      opp.comboHits = 1;
      opp.comboDamage = dmg;
      this.meter.gain(80);
      opp.meter.gain(dmg * METER_RULES.damageTakenRatio);
      const dir = this.throwSwap ? -this.facing : this.facing;
      if (this.throwSwap) {
        // throw to the other side
        const tmp = opp.x;
        opp.x = this.x - this.facing * 0.8;
        this.x = tmp - this.facing * 0.2;
        this.facing = (opp.x > this.x ? 1 : -1) as 1 | -1;
      }
      opp.vx = 0.09 * dir;
      opp.vy = 0.14;
      opp.y = 0.05;
      opp.hardKnockdown = true;
      opp.juggle = COMBO_RULES.juggleLimit; // no juggles after throws
      opp.throwPartner = null;
      opp.hitFlash = 6;
      if (opp.health <= 0) opp.setState('defeat');
      else opp.setState('launched');
      ctx.emit({ type: 'hit', by: this.index, target: opp.index, x: opp.x, y: 1, damage: dmg, combo: 1, heavy: true, moveId: this.throwMoveId });
      if (opp.health <= 0) ctx.emit({ type: 'ko', by: this.index, target: opp.index, x: opp.x, y: 1 });
    }
    if (this.throwFrame >= THROW_TOTAL) {
      this.throwPartner = null;
      this.toNeutral();
    }
  }

  private updateThrown(ctx: FighterContext, opp: Fighter): void {
    this.throwFrame++;
    if (!this.throwIsCommand && this.throwFrame <= THROW_TECH_WINDOW && this.input.pressedInGroup('THROW', 6)) {
      // throw escape
      this.input.consumeAll();
      this.throwPartner = null;
      opp.throwPartner = null;
      this.setState('idle');
      opp.move = null;
      opp.setState('idle');
      this.vx = -0.12 * this.facing;
      opp.vx = -0.12 * opp.facing;
      ctx.emit({ type: 'tech', by: this.index, x: (this.x + opp.x) / 2, y: 1 });
      return;
    }
    if (opp.state !== 'throwing') {
      this.throwPartner = null;
      this.setState('idle');
    }
  }

  /* ---------------------------------------------------- receiving hits */

  /**
   * Apply an incoming hit (strike, projectile or trap). Pure rule application:
   * blocking, invulnerability, armor, counters, juggle limits, scaling and KO.
   */
  receiveHit(ctx: FighterContext, info: HitInfo, attacker: Fighter): HitResult {
    const kind = info.isProjectile ? 'projectile' : 'strike';
    if (this.isInvulnerable(kind)) return 'invuln';
    if (this.state === 'launched' && info.category !== 'super' && this.juggle >= COMBO_RULES.juggleLimit) return 'juggle-limit';

    // counter stance
    if (this.state === 'attack' && this.move?.data.counter) {
      const c = this.move.data.counter;
      const f = this.move.frame;
      if (f >= c.from && f <= c.to && c.catches.includes(info.isProjectile ? 'projectile' : 'strike')) {
        const resp = this.findMove(c.response);
        ctx.emit({ type: 'counter', by: this.index, target: attacker.index, x: this.x, y: 1.2, moveId: this.move.data.id, color: this.move.data.color });
        if (!info.isProjectile) attacker.hitstop = 18;
        this.hitstop = 4;
        if (resp) {
          this.move = null;
          this.facing = attacker.x > this.x ? 1 : -1;
          this.startMove(ctx, resp, 2, attacker);
        }
        return 'countered';
      }
    }

    // blocking
    const blockCapable =
      this.state === 'idle' ||
      this.state === 'walk' ||
      this.state === 'crouch' ||
      this.state === 'block' ||
      this.state === 'blockstun' ||
      this.state === 'land' ||
      (this.state === 'air' && this.airAttacksUsed === 0);
    const holdingBack = this.holdingAwayFrom(info.attackerX) || this.autoBlock === 'all' || (this.autoBlock === 'random' && ctx.frame % 3 !== 0);
    if (blockCapable && holdingBack) {
      const posture: 'stand' | 'crouch' | 'air' = this.airborne ? 'air' : this.holdingDown() || (this.autoBlock !== 'none' && info.guard === 'low') ? 'crouch' : 'stand';
      // the dummy picks the right height when auto-blocking
      const effPosture = this.autoBlock !== 'none' && posture !== 'air' ? (info.guard === 'low' ? 'crouch' : info.guard === 'overhead' ? 'stand' : posture) : posture;
      if (canBlockGuard(info.guard, effPosture, info.airUnblockable)) {
        this.applyBlock(ctx, info, attacker, effPosture);
        return 'block';
      }
    }

    // armor
    if (this.state === 'attack' && this.move?.data.armor && this.move.armorLeft > 0) {
      const a = this.move.data.armor;
      if (this.move.frame >= a.from && this.move.frame <= a.to) {
        this.move.armorLeft--;
        const dmg = Math.round(computeHitDamage({ base: info.damage, attackMul: info.attackMul, defenseMul: this.def.stats.defense, comboHitsBefore: 0, category: info.category }) * 0.5);
        this.health = Math.max(1, this.health - dmg);
        this.hitFlash = 6;
        this.hitstop = attacker.hitstop = Math.round(info.hitstop * 0.8);
        if (info.isProjectile) attacker.hitstop = 0;
        ctx.emit({ type: 'armor', by: attacker.index, target: this.index, x: info.contact.x, y: info.contact.y, damage: dmg });
        return 'armor';
      }
    }

    this.applyHit(ctx, info, attacker);
    return 'hit';
  }

  /** A follow-up hit of a scripted super on its held victim: always lands. */
  receiveScriptedHit(ctx: FighterContext, info: HitInfo, attacker: Fighter): HitResult {
    if (this.state === 'defeat') return 'invuln';
    this.pin = null;
    this.applyHit(ctx, info, attacker);
    return 'hit';
  }

  private applyBlock(ctx: FighterContext, info: HitInfo, attacker: Fighter, posture: 'stand' | 'crouch' | 'air'): void {
    if (this.state !== 'blockstun') this.setState('blockstun');
    else this.stateFrame = 0;
    this.move = null;
    this.guardPosture = posture;
    this.blockstun = info.blockstun;
    const away: 1 | -1 = this.x >= info.attackerX ? 1 : -1;
    this.vx = info.pushback * away;
    if (posture === 'air') {
      this.vy = Math.max(this.vy, 0.04);
    }
    let chip = computeChipDamage(info.chip, info.attackMul, this.def.stats.defense);
    if (chip >= this.health && info.category !== 'super') chip = this.health - 1;
    this.health = Math.max(0, this.health - chip);
    this.hitstop = info.hitstop;
    if (!info.isProjectile) attacker.hitstop = info.hitstop;
    this.meter.gain(METER_RULES.blockGain);
    attacker.meter.gain(info.meterGain * METER_RULES.blockFraction);
    // pushback transfers to the attacker at the wall
    const atWall = this.x <= ctx.stageLeft + this.stats.width + 0.05 || this.x >= ctx.stageRight - this.stats.width - 0.05;
    if (atWall && !info.isProjectile && !attacker.airborne) attacker.vx = -info.pushback * away * 0.9;
    ctx.emit({ type: 'block', by: attacker.index, target: this.index, x: info.contact.x, y: info.contact.y, damage: chip, moveId: info.moveId });
    if (this.health <= 0) {
      this.setState('defeat');
      ctx.emit({ type: 'ko', by: attacker.index, target: this.index, x: this.x, y: 1 });
    }
  }

  private applyHit(ctx: FighterContext, info: HitInfo, attacker: Fighter): void {
    const inCombo = this.state === 'hitstun' || this.state === 'launched';
    if (!inCombo) {
      this.comboHits = 0;
      this.comboDamage = 0;
      this.comboFrames = 0;
      this.juggle = 0;
    }
    const counterHit = this.state === 'attack' && this.movePhase() !== 'recovery' && !inCombo;
    const punish = this.state === 'attack' && this.movePhase() === 'recovery' && !inCombo;
    this.lastHitWasCounter = counterHit;
    const dmg = computeHitDamage({
      base: info.damage,
      attackMul: info.attackMul,
      defenseMul: this.def.stats.defense,
      comboHitsBefore: this.comboHits,
      category: info.category,
      strengthBonus: info.strengthBonus,
      counterHit,
    });
    const stun = decayedHitstun(info.hitstun + (counterHit ? 4 : 0), this.comboHits, this.comboFrames);
    this.comboHits++;
    this.comboDamage += dmg;
    this.health = Math.max(info.nonLethal ? Math.min(1, this.health) : 0, this.health - dmg);
    this.move = null;
    this.hitFlash = 8;
    this.hitstop = info.hitstop + (counterHit ? 3 : 0);
    if (!info.isProjectile) attacker.hitstop = this.hitstop;
    attacker.meter.gain(info.meterGain);
    this.meter.gain(dmg * METER_RULES.damageTakenRatio);
    const away: 1 | -1 = this.x >= info.attackerX ? 1 : -1;
    ctx.emit({
      type: 'hit',
      by: attacker.index,
      target: this.index,
      x: info.contact.x,
      y: info.contact.y,
      damage: dmg,
      combo: this.comboHits,
      counterHit,
      punish,
      heavy: info.hitstop >= 12 || info.category === 'super',
      moveId: info.moveId,
      color: info.color,
      vfx: info.vfx,
    });

    if (this.health <= 0) {
      this.setState('defeat');
      this.vx = 0.08 * away;
      this.vy = 0.16;
      this.y = Math.max(this.y, 0.01);
      ctx.emit({ type: 'ko', by: attacker.index, target: this.index, x: this.x, y: 1 });
      return;
    }

    const goAirborne = info.launch || info.knockdown || this.airborne;
    if (goAirborne) {
      this.setState('launched');
      if (info.category !== 'super') this.juggle += Math.max(1, info.juggle);
      this.hardKnockdown = info.knockdown || info.launch || this.hardKnockdown;
      this.airHitstun = stun;
      this.vx = info.knockback.x * away;
      this.vy = Math.max(info.knockback.y, this.airborne ? 0.08 : 0.12);
      this.y = Math.max(this.y, 0.02);
    } else {
      this.crouchHit = this.posture === 'crouch';
      if (this.state !== 'hitstun') this.setState('hitstun');
      else this.stateFrame = 0;
      this.hitstun = stun;
      this.vx = info.knockback.x * away;
      // pushback at the wall pushes the attacker away instead
      const atWall = this.x <= ctx.stageLeft + this.stats.width + 0.05 || this.x >= ctx.stageRight - this.stats.width - 0.05;
      if (atWall && !info.isProjectile && !attacker.airborne) attacker.vx = -info.knockback.x * away * 0.8;
    }
  }

  /* ----------------------------------------------------------- physics */

  /** Scripted super: hold this fighter at (x, y) in hit-stun for `frames` (until the next scripted hit). */
  pinFor(frames: number, x: number, y: number): void {
    this.pin = { frames, x, y };
    this.vx = 0;
    this.vy = 0;
    if (y > 0) {
      this.y = Math.max(this.y, 0.02);
      if (this.state !== 'launched') this.setState('launched');
      this.airHitstun = Math.max(this.airHitstun, frames);
      this.hardKnockdown = true;
    } else {
      if (this.state !== 'hitstun') this.setState('hitstun');
      this.hitstun = Math.max(this.hitstun, frames);
    }
  }

  private physics(ctx: FighterContext): void {
    if (this.state === 'throwing' || this.state === 'thrown') return;
    if (this.pin) {
      // held by a scripted super (released when it runs out, or as soon as the hold is broken)
      this.pin.frames--;
      const held = this.pin.frames > 0 && (this.state === 'hitstun' || this.state === 'launched');
      if (held) {
        // glide to the held spot (a quarter of the way each frame) rather than snapping
        const tx = Math.max(ctx.stageLeft + this.stats.width, Math.min(ctx.stageRight - this.stats.width, this.pin.x));
        this.x += (tx - this.x) * 0.25;
        this.y = Math.max(this.pin.y > 0 ? 0.02 : 0, this.y + (this.pin.y - this.y) * 0.25);
        this.vx = 0;
        this.vy = 0;
        return;
      }
      this.pin = null;
    }
    const air = this.y > 0 || this.vy > 0;
    const segNoGravity = this.state === 'attack' && this.move?.data.movement?.some((s) => s.noGravity && this.move!.frame >= s.from && this.move!.frame <= s.to);
    if (air) {
      if (!segNoGravity) this.vy -= this.stats.gravity * (this.state === 'launched' ? 0.9 : 1);
      if (this.vy < MAX_FALL) this.vy = MAX_FALL;
      this.y += this.vy;
    }
    this.x += this.vx;
    if (this.state === 'hitstun' || this.state === 'blockstun' || this.state === 'getup' || this.state === 'land') this.vx *= FRICTION;
    if (this.state === 'knockdown' || (this.state === 'defeat' && this.y <= 0)) this.vx *= 0.85;

    // walls
    const lo = ctx.stageLeft + this.stats.width;
    const hi = ctx.stageRight - this.stats.width;
    if (this.x < lo) {
      this.x = lo;
      if (this.vx < 0) this.vx = 0;
    } else if (this.x > hi) {
      this.x = hi;
      if (this.vx > 0) this.vx = 0;
    }

    // ground
    if (air && this.y <= 0) {
      this.y = 0;
      this.vy = 0;
      this.onLand(ctx);
    }
  }

  private onLand(ctx: FighterContext): void {
    switch (this.state) {
      case 'air':
        this.setState('land');
        this.vx = 0;
        ctx.emit({ type: 'land', by: this.index, x: this.x, y: 0 });
        break;
      case 'attack':
        if (this.move && (this.move.data.stance === 'air' || this.move.data.air || this.move.data.endsOnLanding || this.move.data.anywhere)) {
          // air attacks end on landing with a short recovery
          const special = this.move.data.category !== 'normal';
          this.move = null;
          this.setState('land');
          this.stateFrame = special ? -6 : 0;
          this.vx = 0;
          ctx.emit({ type: 'land', by: this.index, x: this.x, y: 0 });
        }
        break;
      case 'launched':
        this.setState('knockdown');
        this.knockdownFrames = this.hardKnockdown ? 46 : 26;
        this.hardKnockdown = false;
        this.vx *= 0.4;
        ctx.emit({ type: 'knockdown', by: this.index, x: this.x, y: 0, heavy: true });
        break;
      case 'blockstun':
        this.vx = 0;
        break;
      case 'defeat':
        ctx.emit({ type: 'knockdown', by: this.index, x: this.x, y: 0, heavy: true });
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------- animation */

  /** Which logical animation should be playing, and how far through it (frames). */
  animationState(): { anim: string; frame: number; length: number; loop: boolean } {
    if (this.losePose && this.state !== 'defeat' && this.def.bakedAnims?.lose) return { anim: 'lose', frame: this.loseFrames, length: 90, loop: false };
    const s = this.state;
    switch (s) {
      case 'attack': {
        const d = this.move!.data;
        return { anim: d.anim, frame: this.move!.frame, length: this.moveTotal(d), loop: false };
      }
      case 'walk': {
        const fwd = this.vx * this.facing >= 0;
        return { anim: fwd ? 'walk_forward' : 'walk_backward', frame: this.animClock, length: 48, loop: true };
      }
      case 'idle':
      case 'intro':
        if (this.matchIntro && this.def.bakedAnims?.intro) return { anim: 'intro', frame: this.stateFrame, length: 150, loop: false };
        return { anim: 'idle', frame: this.animClock, length: 90, loop: true };
      case 'crouch':
        return { anim: 'crouch', frame: Math.min(this.stateFrame, 6), length: 6, loop: false };
      case 'prejump':
        return { anim: 'jump_squat', frame: this.stateFrame, length: PREJUMP_FRAMES, loop: false };
      case 'air': {
        const rising = this.vy > 0;
        return { anim: rising ? 'jump' : 'fall', frame: this.stateFrame, length: 20, loop: false };
      }
      case 'land':
        return { anim: 'land', frame: Math.max(0, this.stateFrame), length: LANDING_FRAMES, loop: false };
      case 'dash':
        return { anim: 'dash', frame: this.stateFrame, length: this.stats.dashFrames, loop: false };
      case 'backdash':
        return { anim: 'backdash', frame: this.stateFrame, length: this.stats.backdashFrames + 8, loop: false };
      case 'block':
      case 'blockstun':
        return { anim: this.guardPosture === 'crouch' ? 'block_crouch' : this.guardPosture === 'air' ? 'block_air' : 'block', frame: this.stateFrame, length: 8, loop: false };
      case 'hitstun':
        return { anim: this.crouchHit ? 'hit_crouch' : this.comboHits % 2 ? 'hit_high' : 'hit_body', frame: this.stateFrame, length: Math.max(8, this.hitstun + this.stateFrame), loop: false };
      case 'launched':
        return { anim: 'launched', frame: this.stateFrame, length: 40, loop: false };
      case 'knockdown':
        return { anim: 'knockdown', frame: this.stateFrame, length: 30, loop: false };
      case 'getup':
        return { anim: 'getup', frame: this.stateFrame, length: GETUP_FRAMES, loop: false };
      case 'throwing':
        return { anim: 'throw', frame: this.throwFrame, length: THROW_TOTAL, loop: false };
      case 'thrown':
        return { anim: 'thrown', frame: this.throwFrame, length: THROW_TOTAL, loop: false };
      case 'victory':
        if (this.matchWin && this.def.bakedAnims?.victory_match) return { anim: 'victory_match', frame: this.stateFrame, length: 90, loop: true };
        return { anim: 'victory', frame: this.stateFrame, length: 90, loop: false };
      case 'defeat':
        // characters with a "lose" clip fall first, then play it
        if (this.def.bakedAnims?.lose && this.y <= 0 && this.stateFrame >= 50) return { anim: 'lose', frame: this.stateFrame - 50, length: 90, loop: false };
        return { anim: this.y > 0 ? 'launched' : 'defeat', frame: this.stateFrame, length: 40, loop: false };

    }
  }
}
