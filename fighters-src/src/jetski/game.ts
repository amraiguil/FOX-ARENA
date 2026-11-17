import type { Profiles } from '../app/profile';
import type { Settings } from '../app/settings';
import type { AudioSystem } from '../audio/audio';
import type { CharacterDef } from '../combat/types';
import { assetUrl, type AssetLoader } from '../engine/asset-loader';
import type { Renderer } from '../engine/renderer';
import { h } from '../ui/dom';
import { fmtTime, JetHud } from './hud';
import { JetMatch, ROUNDS, type RoundResult } from './match';
import { Referee, type JetRoom, type MatchSummary } from './net';
import { JetskiScene, type RacerLook } from './scene';
import { cpuInput, NO_INPUT, PHYS, Race, speedOf, type JetInput } from './sim';
import { nearestSample, wrapDiff } from './tracks';

export interface JetConfig {
  mode: 'cpu' | 'online';
  /** racers in grid order: [0] is the host (or the player, against the CPU) */
  racers: Array<{ def: CharacterDef; name: string }>;
  localIdx: 0 | 1;
  difficulty: 'easy' | 'normal' | 'hard';
  link?: JetRoom;
  /** part of the FOX Ultimate Challenge: the final screen offers "Continue" instead of a rematch */
  challenge?: boolean;
}

export interface JetOutcome {
  /** racer index of the winner (null: exact tie) */
  winner: number | null;
  points: number[];
  times: number[];
  by: 'points' | 'time' | 'tie' | 'forfeit';
  localIdx: number;
}

interface Services {
  renderer: Renderer;
  loader: AssetLoader;
  audio: AudioSystem;
  settings: Settings;
  profiles: Profiles;
  layer: HTMLElement;
}

const COLORS = ['#b8ff2e', '#ff5a3a'];
const SKILL = { easy: 0.86, normal: 0.94, hard: 1.0 };
/** seconds an online opponent may be gone before the round is awarded */
const DROP_LIMIT = 25;

/** One FOX Jetski Racing match: three rounds against the CPU or an online opponent. */
export class JetskiGame {
  private readonly scene: JetskiScene;
  private readonly looks: RacerLook[];
  private readonly match = new JetMatch(2);
  private race!: Race;
  private hud!: JetHud;
  private readonly root = h('div.jet-root', {});
  private overlay: HTMLElement | null = null;
  private keys = new Set<string>();
  private touch: Partial<Record<keyof JetInput | 'left' | 'right', boolean>> = {};
  private paused = false;
  private menu = false;
  private waitingGo = false;
  private lastGo = 0;
  private referee: Referee | null = null;
  private clean = true;
  private finishShown = false;
  private gone = 0;
  private sentGo = false;
  private nextBtn: HTMLButtonElement | null = null;
  private lastBump = -99;
  private disposed = false;
  private readonly offs: Array<() => void> = [];

  constructor(private readonly svc: Services, private readonly cfg: JetConfig, private readonly onExit: (out: JetOutcome | null, again: boolean) => void) {
    this.scene = new JetskiScene(svc.loader, svc.settings.quality);
    // the local jetski slapping back down after a ramp or a big crest
    this.scene.onLand = (i, power) => {
      if (i === this.me) this.sfx('jet_land', 'land', Math.min(1, 0.4 + power * 0.6));
    };
    this.looks = cfg.racers.map((r, i) => ({ def: r.def, name: r.name, color: COLORS[i] }));
    const down = (e: KeyboardEvent) => {
      if (this.overlay && !this.menu) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        this.togglePause();
        return;
      }
      if (Object.values(svc.settings.jetKeys).some((l) => l.includes(e.code))) e.preventDefault();
      this.keys.add(e.code);
    };
    const up = (e: KeyboardEvent) => this.keys.delete(e.code);
    const blur = () => this.keys.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    this.offs.push(() => window.removeEventListener('keydown', down), () => window.removeEventListener('keyup', up), () => window.removeEventListener('blur', blur));
    svc.layer.append(this.root);
  }

  private get me(): number {
    return this.cfg.localIdx;
  }
  private get online(): boolean {
    return this.cfg.mode === 'online' && !!this.cfg.link;
  }

  /** Load the scene and line up for round 1. */
  async start(): Promise<void> {
    this.scene.setTrack(this.match.track);
    await this.scene.setRacers(this.looks, this.me);
    if (this.disposed) return;
    this.scene.resize(window.innerWidth, window.innerHeight);
    this.hud = new JetHud(this.looks, this.me);
    this.root.append(this.hud.el);
    if (window.matchMedia?.('(pointer: coarse)').matches) this.root.append(this.touchPad());
    const link = this.cfg.link;
    if (this.online && link) {
      // both players line up, and the countdown starts on the host's signal once both have loaded
      this.lastGo = (link.role() === 'host' ? link.local.go : link.peer()?.go) ?? 0;
      this.waitingGo = true;
    }
    this.beginRound(true);
    if (this.waitingGo) this.hud.notice('Waiting for the other player to load…');
  }

  private beginRound(first = false): void {
    const track = this.match.track;
    if (!first && this.race?.track !== track) this.scene.setTrack(track);
    this.race = new Race(track, 2, this.online ? [this.me !== 0, this.me !== 1] : []);
    this.referee = this.online ? new Referee(track) : null;
    this.sentCp = -1;
    this.finishShown = false;
    this.gone = 0;
    this.hud.setTrack(track, this.match.round);
    this.hud.notice('');
    this.closeOverlay();
    if (this.online) this.cfg.link!.set({ ph: 'race', r: this.match.round, cp: 0, ct: [], fn: -1, t: 0, rd: false });
  }

  /* ------------------------------------------------------------------ input */

  private input(): JetInput {
    const k = this.svc.settings.jetKeys;
    const on = (a: keyof typeof k) => k[a].some((c) => this.keys.has(c));
    const t = this.touch;
    const touchOn = Object.values(t).some(Boolean) || !!this.root.querySelector('.jet-touch');
    return {
      // on a touch screen the throttle is held for you; the brake button lifts it
      throttle: on('accel') || (touchOn && !t.brake) ? 1 : 0,
      brake: on('brake') || t.brake ? 1 : 0,
      steer: (on('right') || t.right ? 1 : 0) - (on('left') || t.left ? 1 : 0),
      boost: on('boost') || !!t.boost,
      drift: on('drift') || !!t.drift,
    };
  }

  private touchPad(): HTMLElement {
    const btn = (key: 'left' | 'right' | 'boost' | 'drift' | 'brake', label: string, cls: string) => {
      const b = h(`button.jt-btn.${cls}`, { 'aria-label': label }, label);
      const set = (v: boolean) => (e: Event) => {
        e.preventDefault();
        this.touch[key] = v;
        b.classList.toggle('held', v);
      };
      b.addEventListener('pointerdown', set(true));
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, set(false));
      return b;
    };
    return h('div.jet-touch', {}, h('div.jt-left', {}, btn('left', '◀', 'jt-steer'), btn('right', '▶', 'jt-steer')), h('div.jt-right', {}, btn('brake', 'Brake', 'jt-small'), btn('drift', 'Drift', 'jt-small'), btn('boost', 'Boost', 'jt-boost')));
  }

  /* ------------------------------------------------------------- simulation */

  /** A recorded jetski sound, or the game's older effect when it has not loaded yet. */
  private sfx(name: string, fallback: string, gain = 1, rate = 1): void {
    if (!this.svc.audio.playSample(name, gain, rate)) this.svc.audio.play(fallback);
  }

  /** engine (idle and full-throttle layers) and the sea all around, for the local racer */
  private loops: { idle: ReturnType<AudioSystem['startLoop']>; run: ReturnType<AudioSystem['startLoop']>; sea: ReturnType<AudioSystem['startLoop']> } = { idle: null, run: null, sea: null };
  private wasBoosting = false;
  private updateSound(): void {
    const a = this.svc.audio;
    const l = this.loops;
    // the sounds load in the background: pick each loop up as soon as it is there
    l.idle ??= a.startLoop('jet_idle', 0);
    l.run ??= a.startLoop('jet_run', 0);
    l.sea ??= a.startLoop('jet_ocean', 0);
    const me = this.race.jets[this.me];
    const quiet = this.paused || (this.overlay !== null && !this.menu) || this.race.phase === 'done';
    const k = Math.min(1.3, speedOf(me) / PHYS.maxSpeed);
    const throttle = this.race.phase === 'racing' && !me.finished ? 1 : 0.4;
    l.idle?.set(quiet ? 0 : 0.42 * (1 - Math.min(1, k) * 0.75), 0.85 + k * 0.55);
    l.run?.set(quiet ? 0 : Math.min(0.6, k * 0.7) * throttle, 0.78 + k * 0.42 + (me.boosting ? 0.12 : 0));
    l.sea?.set(quiet ? 0.12 : 0.32);
    if (me.boosting && !this.wasBoosting) this.sfx('jet_boost', 'whoosh_heavy', 0.8);
    this.wasBoosting = me.boosting;
  }

  /** testing aids: the computer rides the local jetski; several steps per tick */
  autopilot = false;
  fast = 1;

  /** One 60 Hz tick. */
  simulate(): void {
    for (let k = 0; k < this.fast; k++) this.step();
  }

  private step(): void {
    if (this.disposed || !this.race || this.paused) return;
    const link = this.cfg.link;
    if (this.online && link) {
      this.netIn(link);
      if (this.waitingGo || this.match.over) return;
    }
    if (this.race.phase === 'done') return;
    const inputs: JetInput[] = this.race.jets.map((j, i) => {
      if (i === this.me) return this.autopilot ? cpuInput(j, this.race.track, 0.97) : this.input();
      if (this.online) return NO_INPUT;
      return cpuInput(j, this.race.track, SKILL[this.cfg.difficulty], this.race.jets[this.me]);
    });
    for (const e of this.race.step(inputs)) {
      const mine = e.jet === this.me;
      const j = e.jet >= 0 ? this.race.jets[e.jet] : null;
      switch (e.type) {
        case 'count':
          this.hud.countdown(String(e.value));
          this.sfx('jet_beep', 'ui_move', 0.9);
          break;
        case 'go':
          this.hud.countdown('GO!');
          this.sfx('jet_horn', 'round_start');
          break;
        case 'gate':
          if (mine) {
            this.hud.callout('Checkpoint');
            this.sfx('jet_gate', 'ui_confirm', 0.8);
          }
          break;
        case 'lap':
          if (mine) {
            const last = (e.value ?? 0) + 1 >= this.race.track.laps;
            this.hud.callout(last ? 'Final lap!' : `Lap ${(e.value ?? 0) + 1}`, last ? 'big' : 'good');
            this.sfx(last ? 'jet_fanfare' : 'jet_gate', 'meter_full');
          }
          break;
        case 'finish':
          if (j) this.scene.splash(j.x, j.z, 1.3);
          if (mine) this.sfx('jet_crowd', 'round_start');
          break;
        case 'buoy':
          if (mine) {
            this.hud.callout('Boost +', 'good');
            this.sfx('jet_buoy', 'ui_confirm', 0.8);
          }
          break;
        case 'miss':
          if (mine) {
            this.hud.callout('Missed buoy!', 'warn');
            this.sfx('jet_miss', 'ui_back', 0.8);
          }
          break;
        case 'ramp':
          if (mine) {
            this.hud.callout('Big air!', 'big');
            this.sfx('jet_boost', 'whoosh_heavy');
          }
          break;
        case 'stun':
          if (j) this.scene.splash(j.x, j.z, 1.1);
          if (mine) {
            this.hud.callout('Stun!', 'warn');
            this.hud.bump();
            this.sfx('jet_stun', 'hit_heavy');
          }
          break;
        case 'wall':
        case 'bump':
          if (this.race.frame - this.lastBump < 30) break;
          if (mine) this.lastBump = this.race.frame;
          if (j) this.scene.splash(j.x, j.z, 0.7);
          if (mine) {
            this.hud.bump();
            this.sfx('jet_bump', 'hit_light', 0.85, 0.92 + Math.random() * 0.16);
          }
          break;
      }
    }
    const meJet = this.race.jets[this.me];
    if (meJet.finished && !this.finishShown) {
      this.finishShown = true;
      this.hud.callout(this.race.place(this.me) === 1 ? 'You win the round!' : 'Finished', 'big');
    }
    if (this.online && link) this.netOut(link);
    if ((this.race.phase as string) === 'done') this.endRound();
  }

  /** Online: take the opponent's published state, check it, and move their jetski toward it. */
  private netIn(link: JetRoom): void {
    const p = link.peer();
    const other = 1 - this.me;
    if (this.match.over) return;
    if (!p || !link.connected()) {
      // opponent (or our own link) is gone: hold the match open for a while before awarding it
      this.gone += 1 / 60;
      this.hud.notice(!link.connected() ? 'Connection lost. Reconnecting…' : `Opponent disconnected. Waiting ${Math.max(0, Math.ceil(DROP_LIMIT - this.gone))} s for them to come back`);
      if (this.gone > DROP_LIMIT && p === null && link.connected()) this.forfeit(other);
      return;
    }
    if (this.gone > 0) {
      this.gone = 0;
      this.hud.notice(this.waitingGo && this.match.round === 1 ? 'Waiting for the other player to load…' : '');
    }
    const host = link.role() === 'host';
    // round 1 starts by itself as soon as both players are lined up; later rounds on the host's button
    if (this.waitingGo && host && this.match.round === 1 && !this.sentGo && p.ph === 'race' && p.r === 1) {
      this.sentGo = true;
      link.set({ go: link.local.go + 1 });
    }
    const go = (host ? link.local.go : p.go) ?? 0;
    if (this.waitingGo && go !== this.lastGo) {
      this.lastGo = go;
      this.waitingGo = false;
      this.beginRound();
    }
    if (this.waitingGo) {
      if (host && this.nextBtn && this.match.round > 1) {
        const ready = p.ph === 'results' || p.ph === 'final';
        this.nextBtn.disabled = !ready;
        this.nextBtn.textContent = ready ? `Start round ${this.match.round}` : `Waiting for ${p.n} to finish…`;
      }
      return;
    }
    const fresh = (p.ph === 'race' || p.ph === 'results' || p.ph === 'final') && p.r === this.match.round;
    if (fresh) this.race.remoteClock[other] = p.ph === 'race' ? p.t : Infinity;
    if (!fresh || this.race.phase === 'countdown') return;
    const j = this.race.jets[other];
    const t = this.race.track;
    const why = this.referee!.check(p);
    if (why && this.clean) {
      this.clean = false;
      console.warn('[jetski] opponent claim rejected:', why);
      this.hud.notice('Opponent data failed a fairness check');
    }
    // dead-reckon a little past the last update, then ease toward it
    const age = Math.min(0.25, link.peerAge());
    const tx = p.x + p.vx * age;
    const tz = p.z + p.vz * age;
    const far = Math.hypot(tx - j.x, tz - j.z) > 25;
    const a = far ? 1 : 0.3;
    j.x += (tx - j.x) * a;
    j.z += (tz - j.z) * a;
    let dh = p.h - j.h;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    j.h += dh * (far ? 1 : 0.35);
    j.vx = p.vx;
    j.vz = p.vz;
    j.lean += (p.ln - j.lean) * 0.4;
    j.steer = p.st;
    j.boosting = p.bo;
    j.drifting = p.dr;
    if (!why) {
      j.cp = p.cp;
      j.lap = Math.floor(p.cp / t.gates);
      j.cpTimes = p.ct.slice(0, p.cp);
      if (p.fn >= 0) this.race.markFinished(other, p.fn);
    }
    // progress for the position display: the last accepted gate plus how far past it they are
    const per = t.n / t.gates;
    j.idx = nearestSample(t, j.x, j.z, j.idx);
    const gate = Math.round(j.cp * per) % t.n;
    j.prog = j.cp * per + Math.max(0, Math.min(per, wrapDiff(t, gate, j.idx)));
  }

  private sentCp = -1;
  private netOut(link: JetRoom): void {
    const j = this.race.jets[this.me];
    const r = (v: number) => Math.round(v * 100) / 100;
    // checkpoints and the finish go out at once; plain movement is limited to about 30 updates a second
    const key = j.finished ? 1e6 : j.cp;
    const send = key !== this.sentCp ? link.set.bind(link) : link.setMotion.bind(link);
    this.sentCp = key;
    send({ x: r(j.x), z: r(j.z), h: r(j.h), vx: r(j.vx), vz: r(j.vz), ln: r(j.lean), st: r(j.steer), bo: j.boosting, dr: j.drifting, t: r(this.race.time), cp: j.cp, ct: j.cpTimes.map(r), fn: j.finished ? r(j.finishTime) : -1 });
  }

  /* ----------------------------------------------------------------- rounds */

  private forfeit(loser: number): void {
    // the absent player takes a did-not-finish for this round and every round left
    const m = this.match;
    while (!m.over) {
      const fin = [0, 1].map((i) => i !== loser);
      const t = [0, 1].map((i) => (i === loser ? 0 : this.race.jets[i].finished ? this.race.jets[i].finishTime : Math.max(this.race.time, 1)));
      m.recordRaw(m.track.id, fin, t, [0, 1].map((i) => (i === loser ? 0 : 1)));
    }
    this.showFinal('forfeit');
  }

  private endRound(): void {
    const res = this.match.record(this.race);
    this.svc.audio.play('round_start');
    if (this.match.over) {
      this.showFinal();
      return;
    }
    // the last checkpoint and finish stay published: the other screen may still need them
    this.cfg.link?.set({ ph: 'results' });
    const host = !this.online || this.cfg.link!.role() === 'host';
    const next = h('button.cta', { id: 'jet-next' }, host ? `Start round ${this.match.round}` : 'Waiting for the host…') as HTMLButtonElement;
    next.disabled = !host || this.online;
    this.nextBtn = host ? next : null;
    next.onclick = () => {
      if (this.online) {
        // both screens start the next round off the host's signal
        const link = this.cfg.link!;
        // the old round's checkpoints are cleared in the same message, so nobody reads them as this round's
        link.set({ go: link.local.go + 1, r: this.match.round, ph: 'race', cp: 0, ct: [], fn: -1, t: 0 });
      } else this.beginRound();
    };
    this.waitingGo = this.online;
    this.showOverlay(h('div.panel.jet-panel', {}, h('h2', {}, `Round ${res.round} of ${ROUNDS}: ${this.race.track.name}`), this.roundTable([res]), this.standings(), h('div.jet-actions', {}, next)));
    if (host) next.focus();
  }

  private roundTable(rs: RoundResult[]): HTMLElement {
    const head = h('tr', {}, h('th', {}, 'Round'), ...this.looks.map((l) => h('th', { style: `color:${l.color}` }, l.name)));
    const rows = rs.map((r) =>
      h(
        'tr',
        {},
        h('td', {}, `${r.round}`),
        ...this.looks.map((_, i) => h('td', {}, h('b', {}, r.finished[i] ? fmtTime(r.times[i]) : 'Did not finish'), h('small', {}, ` ${r.order.indexOf(i) === 0 ? '1st' : '2nd'} · +${r.points[i]}`))),
      ),
    );
    return h('table.jet-table', {}, h('thead', {}, head), h('tbody', {}, ...rows));
  }

  private standings(): HTMLElement {
    const p = this.match.totals();
    return h('p.jet-standings', {}, 'Standings: ', ...this.looks.flatMap((l, i) => [h('b', { style: `color:${l.color}` }, `${l.name} ${p[i]}`), i === 0 ? ' — ' : '']), ' points');
  }

  private showFinal(how?: 'forfeit'): void {
    const m = this.match;
    const w = m.winner();
    const out: JetOutcome = { winner: w.racer, points: m.totals(), times: m.totalTimes(), by: how ?? w.by, localIdx: this.me };
    const won = w.racer === this.me;
    const title = w.racer === null ? 'Dead heat' : won ? 'You win the match!' : `${this.looks[w.racer].name} wins`;
    const why = how === 'forfeit' ? 'The other player left the race.' : w.by === 'time' ? `Level on points: decided on total race time (${fmtTime(out.times[0])} against ${fmtTime(out.times[1])}).` : w.by === 'tie' ? 'Level on points and on total time.' : `${out.points[w.racer ?? 0]} points to ${out.points[1 - (w.racer ?? 0)]}.`;
    const verify = h('p.jet-verify', {});
    // the logged-in player's record, coins and XP
    const prof = this.svc.profiles.active;
    let reward: HTMLElement | null = null;
    if (prof) {
      const r = this.svc.profiles.recordMatch({ fighter: this.cfg.racers[this.me].def.id, opponent: this.cfg.racers[1 - this.me].def.id, mode: this.online ? 'versus' : 'cpu', result: w.racer === null ? 'draw' : won ? 'win' : 'loss', difficulty: this.cfg.difficulty, perfectRounds: 0 });
      if (r) reward = h('p.jet-reward', {}, `${prof.name} earned +${r.coins} coins and +${r.xp} XP${r.levelsGained ? `. Level up! Now level ${r.newLevel} (+${r.gems} gems)` : ''}`);
    }
    const again = h('button.cta', { id: 'jet-again', onclick: () => this.finish(out, true) }, this.cfg.challenge ? 'Continue' : this.online ? 'Back to the lobby' : 'Race again');
    const quit = this.cfg.challenge ? null : h('button.menu-item.compact', { id: 'jet-quit', onclick: () => this.finish(out, false) }, h('span.menu-label', {}, 'Leave'));
    this.showOverlay(
      h(
        'div.panel.jet-panel.jet-final',
        { 'data-won': won ? '1' : '' },
        h('p.jet-kicker', {}, 'FOX Jetski Racing · final result'),
        h('h2', {}, title),
        w.racer !== null ? h('img.jet-face', { src: assetUrl(`assets/ui/faces/${this.looks[w.racer].def.id}.webp`), alt: '' }) : null,
        h('p.jet-why', {}, why),
        this.roundTable(m.results),
        this.standings(),
        verify,
        reward,
        h('div.jet-actions', {}, again, quit),
      ),
    );
    again.focus();
    this.hud.notice('');
    if (this.online && this.cfg.link) {
      const link = this.cfg.link;
      link.set({ ph: 'final' });
      verify.textContent = 'Checking the result with the other player…';
      const summary: MatchSummary = {
        rounds: m.results.map((r) => ({ t: [Math.round(r.times[0] * 100), Math.round(r.times[1] * 100)], f: [r.finished[0], r.finished[1]] })),
        points: [out.points[0], out.points[1]],
        winner: w.racer,
        clean: this.clean,
      };
      void link.report(summary).then((v) => {
        verify.dataset.state = v;
        verify.textContent = v === 'verified' ? 'Result verified: both players recorded the same times and both fairness checks passed.' : v === 'mismatch' ? 'Result NOT verified: the two players’ records disagree or a fairness check failed.' : 'Result not recorded (the other player’s record did not arrive, or saving is not allowed here).';
      });
    }
  }

  private finish(out: JetOutcome | null, again: boolean): void {
    this.onExit(out, again);
  }

  /* --------------------------------------------------------------- overlays */

  private showOverlay(panel: HTMLElement): void {
    this.closeOverlay();
    this.overlay = h('div.jet-overlay', {}, panel);
    this.root.append(this.overlay);
  }
  private closeOverlay(): void {
    this.overlay?.remove();
    this.overlay = null;
  }

  private togglePause(): void {
    if (this.overlay && !this.menu) return;
    const close = () => {
      this.menu = this.paused = false;
      this.closeOverlay();
    };
    if (this.menu) {
      close();
      return;
    }
    // against the CPU the race stops; online it carries on behind the menu
    this.menu = true;
    this.paused = !this.online;
    this.keys.clear();
    const resume = h('button.cta', { onclick: close }, 'Resume');
    this.showOverlay(
      h(
        'div.panel.jet-panel',
        {},
        h('h2', {}, this.online ? 'Race menu' : 'Paused'),
        h('p', {}, 'W / S or the arrows: accelerate and brake. A / D: steer. Space: boost. Shift: drift. Pass red R buoys on the right and yellow L buoys on the left to charge your boost.'),
        h('div.jet-actions', {}, resume, h('button.menu-item.compact', { id: 'jet-leave', onclick: () => this.finish(null, false) }, h('span.menu-label', {}, 'Leave the race'))),
      ),
    );
    resume.focus();
  }

  /* ------------------------------------------------------------------ frame */

  render(dt: number): void {
    if (this.disposed || !this.race) return;
    const me = this.race.jets[this.me];
    const mode = this.race.phase === 'countdown' ? 'intro' : me.finished ? 'finish' : 'race';
    this.scene.update(this.race, this.me, this.paused ? 0 : dt, mode);
    this.hud.update(this.race, dt);
    this.updateSound();
    this.scene.prerender(this.svc.renderer.three);
    this.svc.renderer.render(this.scene.scene, this.scene.camera);
  }

  resize(w: number, hh: number): void {
    this.scene.resize(w, hh);
  }

  /** testing aid */
  get debug() {
    return { race: this.race, match: this.match, speed: () => speedOf(this.race.jets[this.me]), scene: this.scene };
  }

  dispose(): void {
    this.disposed = true;
    for (const l of Object.values(this.loops)) l?.stop();
    for (const o of this.offs) o();
    this.root.remove();
    this.scene.dispose();
  }
}
