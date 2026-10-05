import { neutralInput, type BattleOptions, type BattleView, type CharacterDef, type CombatEvent, type Fighter, type FighterState, type InputFrame, type Move, type Projectile } from '../types';
import { AIController } from './ai';
import { attackBox, constrainFighters, FIXED_DT, hurtbox, overlaps, STAGE_MAX, STAGE_MIN, worldBox } from './collision';
import { MotionBuffer } from './motion';

interface FighterRuntime {
  input: MotionBuffer; hitSegments: Set<number>; projectileSpawned: boolean; armor: number;
  knockdown: 'soft' | 'hard' | null; groundBounce: boolean; wallBounce: boolean;
  usedGroundBounce: boolean; usedWallBounce: boolean; gravityScale: number;
  lastDamageFrame: number; guardAfter: boolean; dashDirection: number; throwProtection: number;
  comboGrace: number; hitCount: number; chainMoves: Set<string>;
}
interface Contact { attacker: Fighter; defender: Fighter; move: Move; projectile?: Projectile; segment: number; facing: number }
const COMBO_STATES: FighterState[] = ['hitstun', 'air_hitstun', 'thrown'];
const FREE_STATES: FighterState[] = ['idle', 'walk', 'crouch', 'jump', 'block'];
const EMPTY_PAIR = (): [InputFrame, InputFrame] => [neutralInput(), neutralInput()];
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

function createFighter(character: CharacterDef, id: number): Fighter {
  return {
    id, character, x: id === 0 ? -2.1 : 2.1, y: 0, vx: 0, vy: 0, facing: id === 0 ? 1 : -1,
    state: 'idle', stateFrame: 0, health: character.health, redHealth: character.health, meter: 0, wins: 0,
    move: null, moveFrame: 0, stun: 0, combo: 0, comboDamage: 0, juggle: 0, hitConfirmed: false,
    invulnerable: 0, inputHistory: [], currentInput: neutralInput(), aiState: 'Human', lastDamage: 0, counter: false,
  };
}
function createRuntime(): FighterRuntime {
  return {
    input: new MotionBuffer(), hitSegments: new Set(), projectileSpawned: false, armor: 0,
    knockdown: null, groundBounce: false, wallBounce: false, usedGroundBounce: false, usedWallBounce: false,
    gravityScale: 1, lastDamageFrame: -1000, guardAfter: false, dashDirection: 0, throwProtection: 0,
    comboGrace: 0, hitCount: 0, chainMoves: new Set(),
  };
}

/** Each step is exactly 1/60 second. Rendering and wall-clock time never enter combat. */
export class Battle implements BattleView {
  fighters: [Fighter, Fighter];
  projectiles: Projectile[] = Array.from({ length: 24 }, () => ({ active: false, owner: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, radius: 0, durability: 0, move: null }));
  frame = 0;
  timer: number;
  round = 1;
  phase: BattleView['phase'] = 'intro';
  phaseFrame = 0;
  announcement = 'ROUND 1';
  winner: number | null = null;
  hitstop = 0;
  readonly options: BattleOptions;
  private characters: [CharacterDef, CharacterDef];
  private runtime: [FighterRuntime, FighterRuntime] = [createRuntime(), createRuntime()];
  private events: CombatEvent[] = [];
  private cpu = new AIController();
  private inputClock = 0;
  private roundTicks = 0;
  private projectileCooldown = new Map<Projectile, number>();

  constructor(characters: [CharacterDef, CharacterDef], options: BattleOptions) {
    this.characters = characters;
    this.options = { ...options, training: { ...options.training } };
    this.timer = options.timer;
    this.fighters = [createFighter(characters[0], 0), createFighter(characters[1], 1)];
    this.reset();
  }

  reset(): void {
    this.fighters = [createFighter(this.characters[0], 0), createFighter(this.characters[1], 1)];
    this.runtime = [createRuntime(), createRuntime()];
    this.frame = 0; this.round = 1; this.inputClock = 0; this.winner = null; this.events.length = 0;
    this.cpu.reset();
    this.startRound();
  }

  private startRound(): void {
    const previous = this.fighters;
    this.fighters = this.characters.map((character, id) => {
      const next = createFighter(character, id);
      next.wins = previous[id].wins;
      next.meter = previous[id].meter;
      return next;
    }) as [Fighter, Fighter];
    this.runtime = [createRuntime(), createRuntime()];
    for (const projectile of this.projectiles) projectile.active = false;
    this.projectileCooldown.clear();
    this.phase = this.options.mode === 'training' ? 'fight' : 'intro';
    this.phaseFrame = 0; this.roundTicks = 0; this.timer = this.options.timer; this.hitstop = 0; this.winner = null;
    this.announcement = this.options.mode === 'training' ? 'TRAINING' : `ROUND ${this.round}`;
    if (this.options.mode === 'training' && this.options.training.infiniteMeter) {
      for (const fighter of this.fighters) fighter.meter = fighter.character.meterMax;
    }
    this.emit('round', this.fighters[0], 1, this.announcement);
  }

  drainEvents(): CombatEvent[] { const result = this.events; this.events = []; return result; }

  step(inputs: [InputFrame, InputFrame] = EMPTY_PAIR()): void {
    this.frame++; this.phaseFrame++;
    if (this.hitstop <= 0) this.inputClock++;
    const supplied: [InputFrame, InputFrame] = [inputs[0], inputs[1]];
    if (this.phase === 'fight') {
      if (this.options.mode === 'cpu' || this.options.mode === 'arcade' || this.options.mode === 'training' && this.options.training.dummy === 'cpu') {
        supplied[1] = this.cpu.step(this.fighters[1], this.fighters[0], this.projectiles, this.frame, this.options.difficulty);
      } else if (this.options.mode === 'training') supplied[1] = this.trainingInput();
    }
    for (let i = 0; i < 2; i++) {
      const fighter = this.fighters[i], runtime = this.runtime[i];
      fighter.currentInput = supplied[i];
      runtime.input.push(supplied[i], fighter.facing, this.inputClock, this.options.negativeEdge, this.options.inputBuffer);
      fighter.inputHistory = runtime.input.history;
    }
    if (this.phase === 'intro') {
      this.announcement = this.phaseFrame < 65 ? `ROUND ${this.round}` : this.phaseFrame < 115 ? 'READY' : 'FIGHT!';
      if (this.phaseFrame === 115) this.emit('round', this.fighters[0], 1, 'FIGHT!');
      if (this.phaseFrame >= 145) { this.phase = 'fight'; this.phaseFrame = 0; this.announcement = ''; }
      return;
    }
    if (this.phase === 'roundEnd') {
      for (const fighter of this.fighters) { fighter.stateFrame++; if (fighter.y > 0) this.physics(fighter); }
      if (this.phaseFrame >= 180) {
        const matchWinner = this.fighters.find(f => f.wins >= this.options.roundsToWin);
        if (matchWinner) { this.phase = 'matchEnd'; this.phaseFrame = 0; this.winner = matchWinner.id; this.announcement = `${matchWinner.character.name} WINS`; this.setState(matchWinner, 'victory'); }
        else { this.round++; this.startRound(); }
      }
      return;
    }
    if (this.phase === 'matchEnd') { for (const fighter of this.fighters) fighter.stateFrame++; return; }
    if (this.hitstop > 0) { this.hitstop--; return; }
    this.roundTicks++;
    if (this.options.mode !== 'training' && this.options.timer > 0) this.timer = Math.max(0, this.options.timer - Math.floor(this.roundTicks / 60));
    if (this.options.mode === 'training' && this.phaseFrame > 100) this.announcement = '';

    // Both controllers and hitboxes are evaluated before applying contacts, so
    // simultaneous strikes trade instead of granting player one update priority.
    for (const fighter of this.fighters) this.updateFighter(fighter);
    constrainFighters(this.fighters);
    for (const fighter of this.fighters) this.updateFacing(fighter);
    const contacts: Contact[] = [];
    for (const attacker of this.fighters) {
      const move = attacker.move;
      if (!move) continue;
      const runtime = this.runtime[attacker.id];
      if (move.projectile && attacker.moveFrame >= move.startup && !runtime.projectileSpawned) {
        this.spawnProjectile(attacker, move); runtime.projectileSpawned = true;
      }
      const box = attackBox(attacker);
      if (!box) continue;
      const defender = this.fighters[1 - attacker.id];
      const elapsed = attacker.moveFrame - move.startup;
      let segment = 0;
      if (move.multihit) segment = move.multihit.reduce((result, offset, index) => elapsed >= offset ? index : result, -1);
      if (segment >= 0 && !runtime.hitSegments.has(segment) && overlaps(box, hurtbox(defender))) {
        contacts.push({ attacker, defender, move, segment, facing: attacker.facing });
      }
    }
    this.updateProjectiles(contacts);
    for (const contact of contacts) this.resolveContact(contact);
    for (const fighter of this.fighters) this.afterCombat(fighter);
    if (this.fighters.some(f => f.health <= 0)) this.finishRound(false);
    else if (this.options.mode !== 'training' && this.options.timer > 0 && this.timer === 0) this.finishRound(true);
  }

  private setState(fighter: Fighter, state: FighterState): void {
    if (fighter.state !== state) { fighter.state = state; fighter.stateFrame = 0; }
  }

  private trainingInput(): InputFrame {
    const dummy = this.fighters[1], enemy = this.fighters[0], training = this.options.training;
    dummy.aiState = training.dummy === 'jump' ? 'Jump dummy' : `Training: ${training.guard}`;
    if (training.dummy === 'jump') return { ...neutralInput(), y: 1 };
    const activeGuard = training.guard !== 'none' && (training.guard !== 'after' || this.runtime[1].guardAfter);
    return { ...neutralInput(), x: activeGuard ? -dummy.facing : 0, y: training.guard === 'crouch' || training.guard === 'all' && enemy.move?.level === 'low' ? -1 : 0 };
  }

  private updateFacing(fighter: Fighter): void {
    if (!fighter.move && !['thrown', 'ko', 'knockdown', 'dash'].includes(fighter.state)) {
      const distance = this.fighters[1 - fighter.id].x - fighter.x;
      if (Math.abs(distance) > .05) fighter.facing = distance > 0 ? 1 : -1;
    }
  }

  private updateFighter(fighter: Fighter): void {
    const runtime = this.runtime[fighter.id], input = fighter.currentInput;
    fighter.stateFrame++;
    fighter.invulnerable = Math.max(0, fighter.invulnerable - 1);
    runtime.throwProtection = Math.max(0, runtime.throwProtection - 1);
    if (fighter.health <= 0) { fighter.move = null; this.setState(fighter, 'ko'); this.physics(fighter); return; }
    if (fighter.state === 'knockdown') {
      if (runtime.knockdown === 'soft' && input.pressed.length > 0 && fighter.stateFrame > 6) fighter.stun = Math.min(fighter.stun, 6);
      if (--fighter.stun <= 0) { this.setState(fighter, 'wakeup'); fighter.stun = 12; fighter.invulnerable = 15; runtime.throwProtection = 20; }
      this.physics(fighter); return;
    }
    if (fighter.state === 'wakeup') {
      if (--fighter.stun <= 0) { runtime.knockdown = null; this.setState(fighter, 'idle'); }
      else return;
    }
    if (fighter.stun > 0) {
      fighter.stun--;
      if (fighter.stun <= 0) {
        if (runtime.knockdown && fighter.y <= 0) this.knockDown(fighter);
        else if (fighter.y > 0 && runtime.knockdown === 'hard') fighter.stun = 1;
        else {
          if (fighter.y > 0 && fighter.state === 'air_hitstun') { fighter.invulnerable = 14; fighter.vy = Math.max(fighter.vy, 2); }
          runtime.knockdown = null; runtime.gravityScale = 1;
          this.setState(fighter, fighter.y > 0 ? 'jump' : 'idle');
          runtime.throwProtection = 8;
        }
      }
      this.physics(fighter); return;
    }

    if (fighter.move && fighter.hitConfirmed && fighter.move.cancelInto.includes('jump') && input.y > 0) {
      fighter.move = null; this.jump(fighter, true);
    }
    const controllable = FREE_STATES.includes(fighter.state) || fighter.state === 'dash';
    const canCancel = !!fighter.move && fighter.hitConfirmed && fighter.moveFrame >= fighter.move.startup;
    const selection = runtime.input.select(fighter.character, fighter.y > .03, input.y < 0, fighter.meter, this.inputClock, this.options.motionLeniency,
      fighter.move ? candidate => canCancel && !runtime.chainMoves.has(candidate.id) && this.canCancel(fighter.move!, candidate) : controllable ? undefined : () => false);
    if (selection) { this.startMove(fighter, selection.move); runtime.input.consume(selection.pressed); }

    if (fighter.move) {
      fighter.moveFrame++;
      const move = fighter.move;
      if (move.advance && fighter.moveFrame <= move.startup + move.active) fighter.vx = move.advance * fighter.facing;
      else if (fighter.y <= 0) fighter.vx *= .7;
      if (fighter.moveFrame >= move.startup + move.active + move.recovery) {
        if (!fighter.hitConfirmed && move.damage > 0 && !move.projectile) this.emit('whiff', fighter, move.damage / 90);
        fighter.move = null; fighter.hitConfirmed = false; runtime.armor = 0;
        this.setState(fighter, fighter.y > 0 ? 'jump' : input.y < 0 ? 'crouch' : 'idle');
      }
    } else if (fighter.state === 'dash') {
      if (fighter.stateFrame >= 16) { this.setState(fighter, 'idle'); fighter.vx = 0; }
      else fighter.vx = fighter.character.dashSpeed * runtime.dashDirection;
    } else if (fighter.y <= .001 && FREE_STATES.includes(fighter.state)) {
      if (input.y > 0) this.jump(fighter, this.inputClock - runtime.input.lastDown <= 10);
      else if (runtime.input.dash && input.y >= 0) {
        runtime.dashDirection = runtime.input.dash * fighter.facing;
        this.setState(fighter, 'dash');
        fighter.vx = fighter.character.dashSpeed * runtime.dashDirection;
        if (runtime.input.dash < 0) { fighter.invulnerable = 6; runtime.throwProtection = 16; }
        this.emit('dash', fighter, 1);
      } else {
        fighter.vx = input.y < 0 ? 0 : input.x * fighter.character.walkSpeed * (input.x * fighter.facing < 0 ? .76 : 1);
        this.setState(fighter, input.y < 0 ? 'crouch' : input.x ? 'walk' : 'idle');
      }
    }
    this.physics(fighter);
  }

  private canCancel(from: Move, into: Move): boolean {
    if (from.id === into.id) return false;
    return from.cancelInto.includes(into.id) || from.cancelInto.includes(into.kind) || from.cancelInto.includes(into.button);
  }

  private startMove(fighter: Fighter, move: Move): void {
    const runtime = this.runtime[fighter.id];
    if (!fighter.move) runtime.chainMoves.clear();
    runtime.chainMoves.add(move.id);
    fighter.move = move; fighter.moveFrame = 0; fighter.hitConfirmed = false;
    fighter.meter = Math.max(0, fighter.meter - move.meterCost);
    runtime.hitSegments.clear(); runtime.projectileSpawned = false; runtime.armor = move.armor ?? 0;
    if (fighter.y <= 0) fighter.vx = 0;
    this.setState(fighter, move.kind === 'super' ? 'super' : move.kind === 'special' ? 'special' : move.kind === 'throw' ? 'throw' : 'attack');
    fighter.stateFrame = 0;
    if (move.kind === 'super') { this.hitstop = Math.max(this.hitstop, 18); this.emit('super', fighter, move.meterCost / 100, move.name); }
  }

  private jump(fighter: Fighter, superJump: boolean): void {
    fighter.vy = fighter.character.jumpVelocity * (superJump ? 1.23 : 1);
    fighter.vx = fighter.currentInput.x * fighter.character.walkSpeed * 1.13;
    fighter.y = .01; this.setState(fighter, 'jump');
    this.emit('jump', fighter, superJump ? 1.5 : 1);
  }

  private physics(fighter: Fighter): void {
    const runtime = this.runtime[fighter.id];
    fighter.x += fighter.vx * FIXED_DT;
    if (fighter.y > 0 || fighter.vy > 0) {
      fighter.vy -= fighter.character.gravity * runtime.gravityScale * FIXED_DT;
      fighter.y += fighter.vy * FIXED_DT;
      if (fighter.y <= 0) {
        fighter.y = 0;
        if (runtime.groundBounce && !runtime.usedGroundBounce && fighter.state === 'air_hitstun') {
          runtime.usedGroundBounce = true; runtime.groundBounce = false; fighter.y = .01; fighter.vy = 6.7;
          fighter.stun = Math.max(fighter.stun, 24); this.emit('hit', fighter, 1.2, 'GROUND BOUNCE');
        } else {
          fighter.vy = 0;
          if (fighter.state === 'air_hitstun' || runtime.knockdown && COMBO_STATES.includes(fighter.state)) this.knockDown(fighter);
          else if (!['ko', 'knockdown', 'wakeup', 'thrown', 'hitstun', 'blockstun'].includes(fighter.state)) {
            // Landing cancels aerial recovery, enabling jump-in → ground strings.
            fighter.move = null; fighter.hitConfirmed = false; this.setState(fighter, 'idle');
          }
          this.emit('land', fighter, .65);
        }
      }
    }
    if ((fighter.x <= STAGE_MIN || fighter.x >= STAGE_MAX) && fighter.state === 'air_hitstun' && runtime.wallBounce && !runtime.usedWallBounce) {
      runtime.usedWallBounce = true; runtime.wallBounce = false;
      fighter.vx *= -.8; fighter.vy = Math.max(5.2, fighter.vy); fighter.stun = Math.max(fighter.stun, 26);
      this.emit('hit', fighter, 1.4, 'WALL BOUNCE');
    }
    fighter.x = clamp(fighter.x, STAGE_MIN, STAGE_MAX);
    if (fighter.y <= 0 && ['hitstun', 'blockstun', 'knockdown', 'thrown', 'ko'].includes(fighter.state)) fighter.vx *= .82;
  }

  private knockDown(fighter: Fighter): void {
    const runtime = this.runtime[fighter.id];
    this.setState(fighter, 'knockdown'); fighter.move = null; fighter.stun = runtime.knockdown === 'hard' ? 55 : 31;
    runtime.knockdown ??= 'soft'; fighter.vy = 0; fighter.y = 0; runtime.throwProtection = fighter.stun + 15;
  }

  private spawnProjectile(owner: Fighter, move: Move): void {
    const projectile = this.projectiles.find(p => !p.active);
    if (!projectile || !move.projectile) return;
    const config = move.projectile, box = worldBox(owner, move.hitbox);
    Object.assign(projectile, { active: true, owner: owner.id, x: box.x, y: box.y, vx: config.speed * owner.facing, vy: 0, life: config.life, radius: config.radius, durability: config.durability, move });
    this.projectileCooldown.set(projectile, 0); this.emit('projectile', owner, config.radius * 2);
  }

  private updateProjectiles(contacts: Contact[]): void {
    for (const projectile of this.projectiles) {
      if (!projectile.active || !projectile.move) continue;
      const cooldown = this.projectileCooldown.get(projectile) ?? 0;
      // Durable energy attacks dwell briefly at an impact instead of passing
      // through the target before their next hit can become active.
      if (cooldown <= 0) {
        projectile.x += projectile.vx * FIXED_DT; projectile.y += projectile.vy * FIXED_DT;
        projectile.vy -= (projectile.move.projectile?.gravity ?? 0) * FIXED_DT;
      }
      if (--projectile.life <= 0 || Math.abs(projectile.x) > 11 || projectile.y < -.5) { projectile.active = false; continue; }
      if (cooldown > 0) this.projectileCooldown.set(projectile, cooldown - 1);
      else {
        const defender = this.fighters[1 - projectile.owner];
        const box = { x: projectile.x, y: projectile.y, w: projectile.radius * 2, h: projectile.radius * 2 };
        if (overlaps(box, hurtbox(defender))) contacts.push({ attacker: this.fighters[projectile.owner], defender, move: projectile.move, projectile, segment: 0, facing: projectile.vx > 0 ? 1 : -1 });
      }
    }
    for (let i = 0; i < this.projectiles.length; i++) for (let j = i + 1; j < this.projectiles.length; j++) {
      const a = this.projectiles[i], b = this.projectiles[j];
      if (!a.active || !b.active || a.owner === b.owner || Math.hypot(a.x - b.x, a.y - b.y) > a.radius + b.radius) continue;
      const absorbed = Math.min(a.durability, b.durability);
      a.durability -= absorbed; b.durability -= absorbed;
      if (a.durability <= 0) a.active = false;
      if (b.durability <= 0) b.active = false;
      this.events.push({ type: 'block', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, player: a.owner, strength: 1, text: 'CLASH' });
    }
  }

  private resolveContact(contact: Contact): void {
    const { attacker, defender, move, projectile, segment, facing } = contact;
    const ar = this.runtime[attacker.id], dr = this.runtime[defender.id];
    if (projectile && !projectile.active) return;
    if (defender.health <= 0 || defender.invulnerable > 0 || ['ko', 'knockdown', 'wakeup'].includes(defender.state)) return;
    if (defender.move?.invulnerable && defender.moveFrame <= defender.move.invulnerable) return;
    if (move.kind === 'throw' || move.level === 'throw') {
      if (defender.y > .05 || dr.throwProtection > 0 || defender.stun > 0) return;
      if (!move.command && this.inputClock - dr.input.lastThrow <= 7) {
        ar.hitSegments.add(segment); dr.hitSegments.add(segment);
        for (const fighter of [attacker, defender]) { fighter.move = null; fighter.stun = 14; fighter.vx = fighter === attacker ? -facing * 3 : facing * 3; this.setState(fighter, 'blockstun'); }
        this.emit('block', defender, 1, 'THROW TECH'); this.hitstop = 6; return;
      }
    }
    const airborne = defender.y > .05;
    const inCombo = COMBO_STATES.includes(defender.state);
    const juggleCost = move.juggleCost ?? 1;
    if (airborne && inCombo && defender.juggle < juggleCost) return;
    if (move.level === 'high' && !airborne && defender.currentInput.y < 0) return;
    if (projectile) {
      projectile.durability--;
      this.projectileCooldown.set(projectile, 8);
      if (projectile.durability <= 0) projectile.active = false;
      else projectile.x = defender.x - facing * .15;
    } else ar.hitSegments.add(segment);

    const canGuard = !airborne && !defender.move && !['hitstun', 'air_hitstun', 'thrown', 'dash'].includes(defender.state);
    let blocking = canGuard && defender.currentInput.x * defender.facing < 0;
    let crouchGuard = defender.currentInput.y < 0;
    if (this.options.mode === 'training' && defender.id === 1 && this.options.training.guard === 'all' && this.options.training.dummy !== 'cpu' && canGuard) {
      blocking = true; crouchGuard = move.level === 'low';
    }
    blocking = blocking && move.level !== 'throw' && move.level !== 'unblockable' && !(move.level === 'low' && !crouchGuard) && !(move.level === 'overhead' && crouchGuard);
    if (attacker.move === move) attacker.hitConfirmed = true;
    if (blocking) {
      const damage = Math.max(0, move.chip);
      this.damage(defender, damage); defender.stun = move.blockstun; defender.vx = facing * move.pushback * 5;
      this.setState(defender, 'blockstun'); defender.counter = false;
      attacker.meter = Math.min(attacker.character.meterMax, attacker.meter + move.meterGain * .5);
      defender.meter = Math.min(defender.character.meterMax, defender.meter + 3);
      if (!projectile && Math.abs(defender.x) > 7.7) attacker.x -= facing * move.pushback * .35;
      this.hitstop = Math.max(this.hitstop, Math.max(3, move.hitstop - 2));
      this.emit('block', defender, Math.max(.5, move.damage / 100)); return;
    }
    const counter = !!(defender.move && defender.moveFrame <= defender.move.startup + defender.move.active) || this.options.mode === 'training' && defender.id === 1 && this.options.training.counter;
    if (!inCombo) { attacker.combo = 0; attacker.comboDamage = 0; dr.hitCount = 0; dr.usedGroundBounce = false; dr.usedWallBounce = false; }
    const scaling = Math.max(move.minScaling ?? .2, 1 - attacker.combo * .1);
    const damage = Math.max(1, Math.round(move.damage * scaling * (counter ? 1.2 : 1)));
    this.damage(defender, damage);
    attacker.combo++; attacker.comboDamage += damage; dr.hitCount++; ar.comboGrace = 90;
    attacker.lastDamage = damage; defender.counter = counter;
    attacker.meter = Math.min(attacker.character.meterMax, attacker.meter + move.meterGain);
    defender.meter = Math.min(defender.character.meterMax, defender.meter + damage * .09);
    const stun = Math.max(8, move.hitstun + (counter ? move.counterBonus ?? 5 : 0) - Math.max(0, attacker.combo - 3) * 2);
    if (dr.armor > 0 && defender.move && defender.moveFrame <= defender.move.startup + defender.move.active && move.kind !== 'throw' && move.kind !== 'super') {
      dr.armor--; this.hitstop = Math.max(this.hitstop, move.hitstop); this.emit('hit', defender, .8, 'ARMOR'); return;
    }
    defender.move = null; defender.hitConfirmed = false; dr.armor = 0; defender.stun = stun;
    defender.vx = facing * move.knockback / defender.character.weight;
    if (move.knockdown) dr.knockdown = move.knockdown;
    if (move.groundBounce && !dr.usedGroundBounce) dr.groundBounce = true;
    if (move.wallBounce && !dr.usedWallBounce) dr.wallBounce = true;
    if (move.kind === 'throw' || move.level === 'throw') {
      dr.knockdown = 'hard'; this.setState(defender, 'thrown'); this.emit('throw', defender, 1.5, move.name);
    } else if (airborne || move.launch) {
      if (!inCombo || !airborne) defender.juggle = move.juggleStart ?? 6;
      else defender.juggle -= juggleCost;
      defender.y = Math.max(.01, defender.y);
      defender.vy = (move.launch ?? Math.max(2.8, defender.vy * .25 + 2.6)) / Math.sqrt(defender.character.weight);
      dr.gravityScale = (move.gravityScale ?? 1) * (1 + Math.max(0, attacker.combo - 2) * .09);
      this.setState(defender, 'air_hitstun');
    } else this.setState(defender, 'hitstun');
    dr.guardAfter = true;
    this.hitstop = Math.max(this.hitstop, move.hitstop + (counter ? 3 : 0));
    this.emit('hit', defender, damage / 75);
    if (counter) this.emit('counter', defender, 1.4, 'COUNTER');
  }

  private damage(fighter: Fighter, amount: number): void {
    fighter.health = Math.max(this.options.mode === 'training' && this.options.training.infiniteHealth ? 1 : 0, fighter.health - amount);
    this.runtime[fighter.id].lastDamageFrame = this.inputClock;
  }

  private afterCombat(fighter: Fighter): void {
    const runtime = this.runtime[fighter.id], target = this.fighters[1 - fighter.id];
    if (!COMBO_STATES.includes(target.state)) {
      if (runtime.comboGrace > 0) runtime.comboGrace--;
      else { fighter.combo = 0; fighter.comboDamage = 0; }
    }
    if (this.inputClock - runtime.lastDamageFrame > 25) fighter.redHealth = Math.max(fighter.health, fighter.redHealth - 4);
    if (this.options.mode === 'training') {
      if (this.options.training.infiniteMeter) fighter.meter = fighter.character.meterMax;
      if (this.options.training.infiniteHealth && this.inputClock - runtime.lastDamageFrame > 120 && FREE_STATES.includes(fighter.state)) {
        fighter.health = fighter.character.health; fighter.redHealth = fighter.health; runtime.guardAfter = false;
      }
    }
    if (!COMBO_STATES.includes(fighter.state) && !['knockdown', 'wakeup'].includes(fighter.state)) {
      fighter.juggle = 0; runtime.gravityScale = 1;
    }
  }

  private finishRound(timeOver: boolean): void {
    const [a, b] = this.fighters;
    const left = timeOver ? a.health / a.character.health : a.health > 0 ? 1 : 0;
    const right = timeOver ? b.health / b.character.health : b.health > 0 ? 1 : 0;
    this.winner = left === right ? null : left > right ? 0 : 1;
    this.phase = 'roundEnd'; this.phaseFrame = 0;
    if (this.winner !== null) {
      const winner = this.fighters[this.winner]; winner.wins++;
      this.announcement = timeOver ? 'TIME OVER' : winner.health === winner.character.health ? 'PERFECT K.O.' : 'K.O.';
      this.setState(winner, 'victory'); winner.move = null; winner.vx = 0;
    } else this.announcement = timeOver ? 'DRAW' : 'DOUBLE K.O.';
    for (const fighter of this.fighters) { if (fighter.health <= 0) this.setState(fighter, 'ko'); fighter.move = null; }
    for (const projectile of this.projectiles) projectile.active = false;
    this.hitstop = 0;
    this.emit('ko', this.fighters[this.winner === null ? 0 : 1 - this.winner], 2.5, this.announcement);
  }

  private emit(type: CombatEvent['type'], fighter: Fighter, strength: number, text?: string): void {
    this.events.push({ type, x: fighter.x, y: fighter.y + 1.25, player: fighter.id, strength, ...(text ? { text } : {}) });
  }
}
