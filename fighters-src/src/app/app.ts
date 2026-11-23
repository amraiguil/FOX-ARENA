import * as THREE from 'three';
import type { DummyMode } from '../ai/cpu-controller';
import { AudioSystem } from '../audio/audio';
import { ROSTER, validateRoster } from '../characters/character-registry';
import type { CharacterDef } from '../combat/types';
import { getArena } from '../data/arenas/arenas';
import { AssetLoader, AssetLoadError } from '../engine/asset-loader';
import { GameLoop } from '../engine/game-loop';
import { InputManager } from '../engine/input';
import { Renderer } from '../engine/renderer';
import { characterSelect, type SelectResult } from '../ui/character-select';
import { h, navigate, type Screen } from '../ui/dom';
import { Hud } from '../ui/hud';
import { versusScreen } from '../ui/versus-screen';
import { mainMenu } from '../ui/main-menu';
import { hubMenu } from '../ui/hub-menu';
import { moveList } from '../ui/move-list';
import { pauseMenu } from '../ui/pause-menu';
import { resultsScreen, type ResultsData } from '../ui/results-screen';
import { settingsScreen } from '../ui/settings-screen';
import { touchControls } from '../ui/touch-controls';
import { FightScene, type FightMode } from './fight-scene';
import { MenuScene } from './menu-scene';
import { loadSettings, saveSettings, type Settings } from './settings';
import { Profiles } from './profile';
import { loginScreen, playerPage } from '../ui/player-screens';
import { Challenge, type StageDef } from '../challenge/challenge';
import { challengeIntro, challengeResults, challengeTransfer } from '../ui/challenge-screens';
import { JetskiGame, type JetConfig, type JetOutcome } from '../jetski/game';
import { jetLobby } from '../jetski/lobby';
import type { JetRoom } from '../jetski/net';
import { ArenaGame } from '../arena3d/game3d';
import { ARENA_STAGES } from '../arena3d/stage';

type ScreenName = 'boot' | 'title' | 'select' | 'loading' | 'fight' | 'results' | 'jetlobby' | 'jet' | 'challenge' | 'arena';

export class App {
  readonly settings: Settings;
  readonly renderer: Renderer;
  readonly loader: AssetLoader;
  readonly audio = new AudioSystem();
  readonly input: InputManager;
  readonly loop: GameLoop;
  private menuScene: MenuScene;
  fight: FightScene | null = null;
  private hud: Hud | null = null;
  private stack: Screen[] = [];
  private readonly ui: HTMLElement;
  private readonly hudLayer: HTMLElement;
  private touch: HTMLElement | null = null;
  screen: ScreenName = 'boot';
  private lastMode: FightMode = 'cpu';
  private lastSelect: SelectResult | null = null;
  private resultsShown = false;
  readonly profiles = new Profiles();
  private dummyMode: DummyMode = 'stand';
  /** FOX Jetski Racing, while a match is on */
  jet: JetskiGame | null = null;
  /** FOX Fighters 3D arena match, while one is on */
  arena: ArenaGame | null = null;
  private lastArena: SelectResult | null = null;
  private jetRider: string | undefined;
  /** FOX Ultimate Challenge in progress (null when the games are played separately) */
  private challenge: Challenge | null = null;
  private challengeCast: { chars: [CharacterDef, CharacterDef]; names: [string, string]; difficulty: Settings['difficulty'] } | null = null;
  /** recent simulation events (for automated browser tests) */
  readonly eventLog: string[] = [];
  readonly validation = validateRoster();

  constructor(root: HTMLElement) {
    this.settings = loadSettings();
    this.renderer = new Renderer(root, { quality: this.settings.quality });
    this.loader = new AssetLoader();
    this.input = new InputManager(this.settings.keys);
    this.hudLayer = h('div#hud-layer', {});
    this.ui = h('div#ui', {});
    root.append(this.hudLayer, this.ui);
    this.menuScene = new MenuScene(this.renderer, this.loader, this.settings.quality);
    this.loop = new GameLoop(
      () => this.simulate(),
      (dt) => this.render(dt),
    );
    this.renderer.onResize((w, hh) => {
      this.menuScene.resize(w, hh);
      this.fight?.resize(w, hh);
      this.jet?.resize(w, hh);
      this.arena?.resize(w, hh);
    });
    this.audio.setVolume(this.settings.sfxVolume);
    this.audio.musicVolume = this.settings.musicVolume;
    const unlock = () => {
      // no music on the menus: it only plays during fights
      this.audio.unlock();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    window.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.screen === 'fight' && !this.fight?.paused) this.pause();
    });
    for (const r of this.validation) if (!r.ok) console.error(`[FOX FIGHTERS] roster validation failed for ${r.id}:`, r.errors);
    this.exposeTestHooks();
  }

  async start(): Promise<void> {
    await this.menuScene.setArena(getArena('robinhood_castle'));
    void this.menuScene.loadLineup();
    this.loop.start();
    this.showTitle();
    document.body.classList.add('ready');
  }

  /* ------------------------------------------------------------ screens */

  private push(s: Screen): void {
    this.stack.push(s);
    this.ui.append(s.el);
    s.mounted?.();
  }

  private pop(): void {
    const s = this.stack.pop();
    s?.dispose?.();
    s?.el.remove();
    const top = this.stack[this.stack.length - 1];
    top?.mounted?.();
  }

  private clearScreens(): void {
    while (this.stack.length) {
      const s = this.stack.pop()!;
      s.dispose?.();
      s.el.remove();
    }
  }

  /** The game's main menu: the hub picture with FOX Fighters, Jetski Racing and the 3 games challenge. */
  private showTitle(): void {
    this.endFight();
    this.endJet();
    this.endArena();
    this.challenge = null;
    this.clearScreens();
    this.screen = 'title';
    this.menuScene.mode = 'title';
    this.menuScene.clearCharacters();
    this.push(
      hubMenu(
        {
          fighters: () => this.showArenaSelect(),
          jetski: () => this.showJetLobby(),
          challenge: () => this.openChallenge(),
          settings: () => this.openSettings(),
          player: () => this.openPlayer(),
          login: () => this.openLogin(),
        },
        { profiles: this.profiles },
      ),
    );
  }

  /** FOX Fighters' own menu (fight the CPU, versus, training, characters...). */
  private showFighters(): void {
    this.endFight();
    this.endJet();
    this.endArena();
    this.challenge = null;
    this.clearScreens();
    this.screen = 'title';
    this.menuScene.mode = 'title';
    this.menuScene.clearCharacters();
    this.push(
      mainMenu(
        {
          cpu: () => this.showSelect('cpu'),
          versus: () => this.showSelect('versus'),
          training: () => this.showSelect('training'),
          home: () => this.showTitle(),
          moveLists: (id?: string) => this.push(moveList(id ?? ROSTER[0].id, () => this.pop())),
          settings: () => this.openSettings(),
          player: () => this.openPlayer(),
          login: () => this.openLogin(),
        },
        { gamepad: this.input.padsConnected > 0, profiles: this.profiles },
      ),
    );
  }

  private showSelect(mode: FightMode): void {
    this.endFight();
    this.endJet();
    this.clearScreens();
    this.lastMode = mode;
    this.screen = 'select';
    this.menuScene.mode = 'select';
    this.push(
      characterSelect(mode, { difficulty: this.settings.difficulty, arena: this.lastSelect?.arena.id ?? 'robinhood_castle' }, {
        hover: (c, slot) => void this.menuScene.showCharacter(c, slot).catch((e) => console.warn(e)),
        start: (r) => void this.startFight(mode, r),
        // the challenge was started from the main menu: going back from it returns there
        back: () => (this.challenge ? this.showTitle() : this.showFighters()),
        moveList: (id) => this.push(moveList(id, () => this.pop())),
      }),
    );
  }

  /* ------------------------------------------------------- FOX Fighters 3D arena */

  /** Character select for the 3D arena (the FOX Fighters card on the main menu opens it). */
  private showArenaSelect(): void {
    this.endFight();
    this.endJet();
    this.endArena();
    this.challenge = null;
    this.clearScreens();
    this.screen = 'select';
    this.menuScene.mode = 'select';
    const scr = characterSelect('cpu', { difficulty: this.settings.difficulty, arena: ARENA_STAGES[0].id, stages: ARENA_STAGES, label: 'FOX Arena 360', focus: this.lastArena?.p1.id }, {
      hover: (c, slot) => void this.menuScene.showCharacter(c, slot).catch((e) => console.warn(e)),
      start: (r) => void this.startArena(r),
      back: () => this.showTitle(),
      moveList: (id) => this.push(moveList(id, () => this.pop())),
    });
    // the classic side-view game (versus, training, all modes) stays one click away
    const classic = h('button.back-btn.classic-btn', { 'data-nav': true, id: 'classic-modes', onclick: () => this.showFighters() }, 'Classic 2D modes');
    const header = scr.el.querySelector('header.select-top');
    if (header) header.append(classic);
    else {
      classic.classList.add('classic-float');
      scr.el.append(classic);
    }
    this.push(scr);
  }

  private async startArena(r: SelectResult): Promise<void> {
    this.lastArena = r;
    this.endFight();
    this.endJet();
    this.endArena();
    this.clearScreens();
    this.screen = 'loading';
    const bar = h('div.load-bar-fill', {});
    const label = h('p.load-label', {}, 'Loading the arena');
    this.push({ el: versusScreen(r.p1, r.p2, `CPU, ${r.difficulty}`, r.arena.name, bar, label) });
    try {
      const game = new ArenaGame({ renderer: this.renderer, loader: this.loader, audio: this.audio, layer: this.hudLayer }, { p1: r.p1, p2: r.p2, difficulty: r.difficulty }, { select: () => this.showArenaSelect(), menu: () => this.showTitle() });
      this.arena = game;
      await game.start((f, l) => {
        bar.style.transform = `scaleX(${f})`;
        label.textContent = l;
      });
      if (this.arena !== game) return;
      this.clearScreens();
      this.hudLayer.hidden = false;
      this.screen = 'arena';
    } catch (err) {
      this.endArena();
      this.showError(err, () => this.showArenaSelect(), 'Back to character select', 'The arena could not start');
    }
  }

  private endArena(): void {
    if (!this.arena) return;
    this.arena.dispose();
    this.arena = null;
  }

  /* ------------------------------------------------------- jetski racing */

  private showJetLobby(link?: JetRoom): void {
    this.endFight();
    this.endJet();
    this.challenge = null;
    this.clearScreens();
    this.screen = 'jetlobby';
    this.menuScene.mode = 'title';
    this.menuScene.clearCharacters();
    this.push(
      jetLobby(
        { profiles: this.profiles, difficulty: this.settings.difficulty, rider: this.jetRider, link },
        {
          back: () => this.showTitle(),
          cpu: (rider, rival, difficulty) => {
            this.jetRider = rider.id;
            const cfg: JetConfig = { mode: 'cpu', racers: [{ def: rider, name: this.profiles.active?.name ?? 'You' }, { def: rival, name: `${rival.displayName} (CPU)` }], localIdx: 0, difficulty };
            void this.startJet(cfg, (_out, again) => (again ? void this.startJet(cfg, undefined) : this.showJetLobby()));
          },
          online: (room) => {
            const me = room.local;
            const other = room.peer();
            const host = room.role() === 'host';
            this.jetRider = me.c;
            const seat = (s: { n: string; c: string } | null) => ({ def: ROSTER.find((c) => c.id === s?.c) ?? ROSTER[0], name: s?.n || 'Racer' });
            const cfg: JetConfig = { mode: 'online', racers: host ? [seat(me), seat(other)] : [seat(other), seat(me)], localIdx: host ? 0 : 1, difficulty: 'normal', link: room };
            void this.startJet(cfg, (_out, again) => {
              if (again) this.showJetLobby(room);
              else {
                room.leave();
                this.showJetLobby();
              }
            });
          },
        },
      ),
    );
  }

  /** Load and start a jetski match. `done` runs when the player leaves it (default: same as the last call). */
  private jetDone: (out: JetOutcome | null, again: boolean) => void = () => this.showJetLobby();
  private async startJet(cfg: JetConfig, done: ((out: JetOutcome | null, again: boolean) => void) | undefined): Promise<void> {
    if (done) this.jetDone = done;
    this.endFight();
    this.endJet();
    this.clearScreens();
    this.screen = 'loading';
    this.push({ el: h('section.screen.overlay.jet-loading', { role: 'status' }, h('div.panel', {}, h('h2', {}, 'FOX Jetski Racing'), h('p', {}, `${cfg.racers[0].name} against ${cfg.racers[1].name}. Loading the course…`))) });
    try {
      const game = new JetskiGame({ renderer: this.renderer, loader: this.loader, audio: this.audio, settings: this.settings, profiles: this.profiles, layer: this.hudLayer }, cfg, (out, again) => this.jetDone(out, again));
      this.jet = game;
      await game.start();
      if (this.jet !== game) return;
      this.clearScreens();
      this.hudLayer.hidden = false;
      this.screen = 'jet';
    } catch (err) {
      cfg.link?.leave();
      this.endJet();
      this.showError(err, () => this.showJetLobby(), 'Back to the jetski lobby', 'The race could not start');
    }
  }

  private endJet(): void {
    if (!this.jet) return;
    this.jet.dispose();
    this.jet = null;
  }

  /* --------------------------------------------------- ultimate challenge */

  private openChallenge(): void {
    this.push(
      challengeIntro({
        start: () => {
          this.challenge = new Challenge();
          this.challengeCast = null;
          this.showSelect('cpu');
        },
        back: () => this.pop(),
      }),
    );
  }

  /** Stage 1 is over: note the result and move both competitors on. */
  private challengeFightDone(): void {
    const fs = this.fight!;
    const ch = this.challenge!;
    const m = fs.match;
    this.resultsShown = true;
    this.screen = 'challenge';
    this.hudLayer.hidden = true;
    const names: [string, string] = [this.profiles.active?.name ?? 'You', `${fs.setup.p2.displayName} (CPU)`];
    this.challengeCast = { chars: [fs.setup.p1, fs.setup.p2], names, difficulty: fs.setup.difficulty };
    if (this.profiles.active)
      this.profiles.recordMatch({ fighter: fs.setup.p1.id, opponent: fs.setup.p2.id, mode: 'cpu', result: m.matchWinner === 0 ? 'win' : m.matchWinner === 1 ? 'loss' : 'draw', difficulty: fs.setup.difficulty, perfectRounds: m.results.filter((r) => r.winner === 0 && r.perfect).length });
    ch.record({ stage: 'fight', winner: m.matchWinner === 'draw' ? null : m.matchWinner, detail: `${Math.max(m.wins[0], m.wins[1])} rounds to ${Math.min(m.wins[0], m.wins[1])}` });
    this.challengeAdvance();
  }

  /** Show the stage just finished, then start the next one (or the combined result when none is left). */
  private challengeAdvance(): void {
    const ch = this.challenge;
    const cast = this.challengeCast;
    if (!ch || !cast) return this.showTitle();
    const next = ch.next();
    if (!next) {
      this.endFight();
      this.endJet();
      this.clearScreens();
      this.screen = 'challenge';
      this.menuScene.mode = 'title';
      this.push(
        challengeResults(ch, cast.chars, cast.names, {
          again: () => {
            this.showTitle();
            this.openChallenge();
          },
          menu: () => this.showTitle(),
        }),
      );
      return;
    }
    this.clearScreens();
    this.push(challengeTransfer(ch, cast.names, next, () => this.runStage(next)));
  }

  /** Start a challenge stage. A new stage is added by handling its id here. */
  private runStage(stage: StageDef): void {
    const ch = this.challenge;
    const cast = this.challengeCast;
    if (!ch || !cast) return this.showTitle();
    switch (stage.id) {
      case 'jetski': {
        const cfg: JetConfig = { mode: 'cpu', racers: [{ def: cast.chars[0], name: cast.names[0] }, { def: cast.chars[1], name: cast.names[1] }], localIdx: 0, difficulty: cast.difficulty, challenge: true };
        void this.startJet(cfg, (out) => {
          // leaving the race early abandons the challenge
          if (!out || this.challenge !== ch) return this.showTitle();
          ch.record({ stage: 'jetski', winner: out.winner === null ? null : (out.winner as 0 | 1), detail: `${Math.max(...out.points)} race points to ${Math.min(...out.points)}${out.by === 'time' ? ', decided on total time' : ''}` });
          this.challengeAdvance();
        });
        break;
      }
      default:
        // 'fight' always opens the challenge from character select; later stages register here
        this.showTitle();
    }
  }

  /** Player page, or the login screen first when nobody is logged in. */
  private openPlayer(): void {
    if (!this.profiles.active) {
      this.openLogin(() => this.openPlayer());
      return;
    }
    this.push(playerPage(this.profiles, { close: () => this.pop(), login: () => (this.pop(), this.openLogin(() => this.openPlayer())) }));
  }

  private openLogin(then?: () => void): void {
    this.push(
      loginScreen(
        this.profiles,
        () => {
          this.pop();
          then?.();
        },
        () => this.pop(),
      ),
    );
  }

  private openSettings(): void {
    this.push(
      settingsScreen(
        this.settings,
        this.input,
        (s) => {
          saveSettings(s);
          this.input.keys = s.keys;
          this.audio.setVolume(s.sfxVolume);
          this.audio.setMusicVolume(s.musicVolume);
          this.renderer.setQuality(s.quality);
          if (this.fight) this.fight.effects.showHitboxes = s.showHitboxes;
        },
        () => this.pop(),
      ),
    );
  }

  /* --------------------------------------------------------------- fight */

  private async startFight(mode: FightMode, r: SelectResult): Promise<void> {
    this.lastSelect = r;
    this.clearScreens();
    this.screen = 'loading';
    const bar = h('div.load-bar-fill', {});
    const label = h('p.load-label', {}, 'Loading fighters');
    const vs = versusScreen(r.p1, r.p2, mode === 'versus' ? 'Player 2' : mode === 'training' ? 'Training dummy' : `CPU, ${r.difficulty}`, r.arena.name, bar, label);
    this.push({ el: vs });
    try {
      // the VS splash is a deliberate beat: hold it for at least 1.8 s even when models are cached
      const minSplash = new Promise((r) => setTimeout(r, Number(new URLSearchParams(location.search).get('vshold')) || 1800));
      const fs = await FightScene.create(
        { p1: r.p1, p2: r.p2, arena: r.arena, mode, difficulty: r.difficulty, roundSeconds: this.settings.roundSeconds },
        { renderer: this.renderer, loader: this.loader, audio: this.audio, input: this.input, quality: this.settings.quality },
        (f, l) => {
          bar.style.transform = `scaleX(${f})`;
          label.textContent = l;
        },
      );
      await minSplash;
      const problems = fs.views.flatMap((v) => v.missingBones.map((b) => `${v.def.displayName}: missing bone ${b}`));
      if (problems.length) console.warn('[FOX FIGHTERS] rig problems', problems);
      this.fight = fs;
      fs.effects.showHitboxes = this.settings.showHitboxes;
      this.resultsShown = false;
      this.dummyMode = 'stand';
      if (mode === 'training') fs.setDummyMode('stand');
      this.clearScreens();
      this.screen = 'fight';
      this.hud = new Hud(fs.match, { training: mode === 'training', versus: mode === 'versus', touch: this.touchEnabled(), keys: this.settings.keys });
      this.hud.onAnnounce = (a) => {
        if (!this.audio.announcer(a.text)) this.audio.play('announce');
        // the round's winner says their line just after the announcer names them
        if (a.kind === 'winner') {
          const last = fs.match.results[fs.match.results.length - 1];
          if (last && last.winner !== null) window.setTimeout(() => this.fight === fs && this.audio.line(last.winner as 0 | 1, 'win'), 1100);
        }
      };
      this.audio.setFighters([fs.setup.p1.id, fs.setup.p2.id]);
      // fight music (ElevenLabs loops; off when the music volume is 0) and the fighters' opening lines
      this.audio.startMusic();
      if (mode !== 'training') {
        window.setTimeout(() => this.fight === fs && this.audio.line(0, 'intro'), 500);
        window.setTimeout(() => this.fight === fs && this.audio.line(1, 'intro'), 2600);
      }
      fs.onEvents = (ev) => {
        for (const e of ev) {
          if (e.type === 'max-mode') this.audio.announcer('MAX MODE');
          if (e.type === 'super' && e.climax) this.audio.announcer('CLIMAX');
        }
        this.hud?.onEvents(ev);
        for (const e of ev) if (e.type !== 'projectile-end' && e.type !== 'land' && e.type !== 'jump') this.eventLog.push(`${e.type}:${e.by}:${e.moveId ?? ''}`);
        if (this.eventLog.length > 400) this.eventLog.splice(0, this.eventLog.length - 400);
      };
      this.hudLayer.replaceChildren(this.hud.el);
      if (this.touchEnabled()) {
        this.touch = touchControls(this.input, () => this.pause());
        this.hudLayer.append(this.touch);
      }
    } catch (err) {
      this.showError(err, () => this.showSelect(mode));
    }
  }

  private touchEnabled(): boolean {
    if (this.settings.touchControls === 'on') return true;
    if (this.settings.touchControls === 'off') return false;
    return window.matchMedia?.('(pointer: coarse)').matches ?? false;
  }

  private endFight(): void {
    if (!this.fight) return;
    this.audio.stopAmbience();
    this.audio.stopMusic();
    this.fight.dispose();
    this.fight = null;
    this.hud = null;
    this.touch = null;
    this.hudLayer.replaceChildren();
    this.hudLayer.hidden = false;
    this.input.touchBits = 0;
    this.loop.timeScale = 1;
  }

  pause(): void {
    const fs = this.fight;
    if (!fs || fs.paused || this.screen !== 'fight') return;
    fs.paused = true;
    const training = fs.setup.mode === 'training';
    this.push(
      pauseMenu(
        {
          resume: () => this.resume(),
          moveList: () => this.push(moveList(fs.setup.p1.id, () => this.pop())),
          restart: () => {
            fs.rematch();
            this.resume();
          },
          characterSelect: () => this.showSelect(this.lastMode),
          mainMenu: () => (this.challenge ? this.showTitle() : this.showFighters()),
          dummy: (m) => {
            this.dummyMode = m;
            fs.setDummyMode(m);
          },
          resetPositions: () => fs.resetTrainingPositions(),
          toggleHitboxes: (on) => (fs.effects.showHitboxes = on),
        },
        {
          training,
          dummyMode: this.dummyMode,
          hitboxes: fs.effects.showHitboxes,
          matchInfo: training ? `Training: ${fs.setup.p1.displayName} vs ${fs.setup.p2.displayName}` : `Round ${fs.match.round}: ${fs.setup.p1.displayName} ${fs.match.wins[0]}, ${fs.setup.p2.displayName} ${fs.match.wins[1]}`,
        },
      ),
    );
  }

  private resume(): void {
    this.clearScreens();
    if (this.fight) this.fight.paused = false;
    this.input.clearMenuQueue();
  }

  private showResults(): void {
    const fs = this.fight!;
    const m = fs.match;
    this.resultsShown = true;
    this.screen = 'results';
    // the match HUD (corner faces, bars, timer) is not shown behind the results
    this.hudLayer.hidden = true;
    const labels: [string, string] = ['P1', fs.setup.mode === 'versus' ? 'P2' : 'CPU'];
    const humanWon = fs.setup.mode === 'cpu' ? (m.matchWinner === 'draw' ? null : m.matchWinner === 0) : null;
    // coins, XP and gems for the logged-in player (always Player 1); training matches are not recorded
    const mode = fs.setup.mode;
    let reward: ResultsData['reward'] = mode === 'training' ? undefined : null;
    if (mode !== 'training' && this.profiles.active) {
      reward = this.profiles.recordMatch({
        fighter: fs.setup.p1.id,
        opponent: fs.setup.p2.id,
        mode,
        result: m.matchWinner === 0 ? 'win' : m.matchWinner === 1 ? 'loss' : 'draw',
        difficulty: fs.setup.difficulty,
        perfectRounds: m.results.filter((r) => r.winner === 0 && r.perfect).length,
      });
    }
    this.push(
      resultsScreen(
        { winner: m.matchWinner, chars: [fs.setup.p1, fs.setup.p2], labels, rounds: m.results, stats: fs.stats, humanWon, reward, player: this.profiles.active },
        {
          rematch: () => {
            fs.rematch();
            this.resultsShown = false;
            this.hudLayer.hidden = false;
            this.clearScreens();
            this.screen = 'fight';
          },
          select: () => this.showSelect(this.lastMode),
          menu: () => this.showFighters(),
        },
      ),
    );
  }

  private showError(err: unknown, back: () => void, backLabel = 'Back to character select', title = 'Match could not start'): void {
    console.error(err);
    this.clearScreens();
    const msg = err instanceof AssetLoadError ? `A required file could not be loaded (${err.message.split(': ').slice(1).join(': ')}). Check that the assets folder was deployed next to index.html, then try again.` : `Something went wrong while starting the match: ${err instanceof Error ? err.message : String(err)}`;
    this.push({
      el: h('section.screen.overlay.error-panel', { role: 'alertdialog' }, h('div.panel', {}, h('h2', {}, title), h('p', {}, msg), h('button.cta', { 'data-nav': true, onclick: back }, backLabel))),
      mounted() {
        (this.el.querySelector('button') as HTMLElement).focus();
      },
    });
  }

  /* ------------------------------------------------------------ per frame */

  private onKey(e: KeyboardEvent): void {
    if (this.screen !== 'fight' || !this.fight) return;
    const isStart = this.settings.keys[0].start.includes(e.code) || this.settings.keys[1].start.includes(e.code);
    if (isStart && !this.fight.paused) {
      e.preventDefault();
      this.input.clearMenuQueue();
      this.pause();
      return;
    }
    if (this.fight.setup.mode === 'training' && !this.fight.paused) {
      if (e.code === 'KeyR') this.fight.resetTrainingPositions();
      if (e.code === 'KeyH') this.fight.effects.showHitboxes = !this.fight.effects.showHitboxes;
    }
  }

  private simulate(): void {
    if (this.fight && this.screen !== 'loading') {
      this.fight.simulate();
      const m = this.fight.match;
      if (m.phase === 'match-end' && !this.resultsShown && m.phaseFrame > 50) {
        if (this.challenge && this.fight.setup.mode === 'cpu') this.challengeFightDone();
        else this.showResults();
      }
    }
    if (this.jet && this.screen === 'jet') this.jet.simulate();
    if (this.arena && this.screen === 'arena') this.arena.simulate();
  }

  private render(dt: number): void {
    // menu navigation (keyboard + gamepad)
    if (this.stack.length) {
      const top = this.stack[this.stack.length - 1];
      for (const a of this.input.pollMenu()) {
        if (top.onAction?.(a)) continue;
        if (a === 'back') {
          if (top.onBack) {
            this.audio.play('ui_back');
            top.onBack();
          }
          break;
        }
        if (navigate(top.el, a)) this.audio.play(a === 'confirm' ? 'ui_confirm' : 'ui_move');
      }
    } else {
      this.input.clearMenuQueue();
      if (this.screen === 'fight' && this.input.startPressed()) this.pause();
    }
    if (this.jet && this.screen === 'jet') {
      this.loop.timeScale = 1;
      this.jet.render(dt);
    } else if (this.arena && this.screen === 'arena') {
      this.loop.timeScale = 1;
      this.arena.render(dt);
    } else if (this.fight && this.screen !== 'loading') {
      this.loop.timeScale = this.fight.paused ? 1 : this.fight.match.slowmo;
      this.fight.render(dt);
      this.hud?.update(this.fight.paused ? 0 : dt);
    } else {
      this.menuScene.render(dt);
    }
  }

  /* -------------------------------------------------------- test hooks */

  private exposeTestHooks(): void {
    const app = this;
    (window as unknown as { __fox: unknown }).__fox = {
      get screen() {
        return app.screen;
      },
      get stackDepth() {
        return app.stack.length;
      },
      get match() {
        const m = app.fight?.match;
        if (!m) return null;
        return {
          phase: m.phase,
          round: m.round,
          wins: [...m.wins],
          timer: m.timerSeconds,
          winner: m.matchWinner,
          fighters: m.world.fighters.map((f) => ({ id: f.def.id, x: f.x, y: f.y, health: f.health, meter: f.meter.value, state: f.state, move: f.move?.data.id ?? null, illegal: [...f.illegalTransitions] })),
          projectiles: m.world.projectiles.length,
          frame: m.world.frame,
        };
      },
      get simFrames() {
        return app.loop.simFrames;
      },
      /** 3D arena: state snapshot, scripted player input and a still CPU (testing aids) */
      get arena() {
        return app.arena?.snapshot() ?? null;
      },
      arenaInput(raw: Record<string, unknown> | null) {
        if (app.arena) app.arena.input.scripted = raw as never;
      },
      arenaHoldCpu(on: boolean) {
        if (app.arena) app.arena.ai.hold = on;
      },
      arenaLog() {
        return app.arena?.log.slice(-300) ?? [];
      },
      arenaDebug() {
        return app.arena ?? null;
      },
      /** deterministic stepping for tests: stop the real-time clock and advance n frames */
      arenaManual(on: boolean) {
        if (app.arena) app.arena.manual = on;
      },
      arenaStep(n: number) {
        const g = app.arena;
        if (!g) return 0;
        g.stepping = true;
        for (let i = 0; i < n; i++) g.simulate();
        g.stepping = false;
        g.render(1 / 60);
        return g.frames;
      },
      /** testing aid: a fighter's bone in world space, and the life layer on/off */
      bone(i: 0 | 1, name: string) {
        return app.fight?.views[i].boneWorld(name) ?? null;
      },
      setLife(i: 0 | 1, on: boolean) {
        if (app.fight) app.fight.views[i].lifeOn = on;
      },
      /** recorded sounds started most recently */
      get audioPlayed() {
        return [...app.audio.played];
      },
      /** FOX Jetski Racing state (null outside a race) */
      get jet() {
        const d = app.jet?.debug;
        if (!d?.race) return null;
        const r = d.race;
        return {
          phase: r.phase,
          time: r.time,
          round: d.match.round,
          over: d.match.over,
          track: r.track.id,
          points: d.match.totals(),
          jets: r.jets.map((j) => ({ x: j.x, z: j.z, h: j.h, speed: Math.hypot(j.vx, j.vz), cp: j.cp, lap: j.lap, finished: j.finished, boost: j.boost, nb: j.nb, buoysHit: j.buoysHit })),
        };
      },
      input(p: 0 | 1) {
        return app.input.read(p);
      },
      validation: app.validation,
      debug: {
        /** testing aid: set a fighter's health (used by browser tests to reach KO quickly) */
        setHealth(i: 0 | 1, v: number) {
          const f = app.fight?.match.world.fighters[i];
          if (f) f.health = v;
        },
        /** testing aid: feed exact per-frame input bitmasks to a player (bypasses keyboard timing) */
        inject(i: 0 | 1, frames: number[]) {
          app.fight?.injected[i].push(...frames);
        },
        get injectedLeft() {
          return app.fight ? app.fight.injected[0].length + app.fight.injected[1].length : 0;
        },
        get events() {
          return app.eventLog;
        },
        /** testing aid: the frame of a fighter's current move (-1 when not attacking) */
        moveFrame(i: 0 | 1) {
          return app.fight?.match.world.fighters[i].move?.frame ?? -1;
        },
        setMeter(i: 0 | 1, v: number) {
          const f = app.fight?.match.world.fighters[i];
          if (f) f.meter.value = v;
        },
        /** testing aid (jetski): the 3D scene, to switch parts off while measuring */
        get jetScene() {
          return app.jet?.debug.scene ?? null;
        },
        /** testing aid (jetski): how far round the course the first racer is on this lap (samples) */
        jetProg() {
          const r = app.jet?.debug.race;
          return r ? ((r.jets[0].prog % r.track.n) + r.track.n) % r.track.n : -1;
        },
        /** testing aid (jetski): let the computer ride the local jetski, and run the race n times faster */
        jetAuto(on: boolean, fast = 1) {
          if (app.jet) {
            app.jet.autopilot = on;
            app.jet.fast = Math.max(1, Math.min(16, Math.floor(fast)));
          }
        },
        /** testing aid: hold the CPU still (true) or let it play again (false) */
        holdCpu(on: boolean) {
          if (app.fight) app.fight.cpuHeld = on;
        },
        roster: ROSTER.map((c: CharacterDef) => c.id),
        /** testing aid: freeze the simulation (true) and advance it n frames at a time with step() */
        hold(on: boolean) {
          if (app.fight) app.fight.stepBudget = on ? 0 : null;
        },
        step(n: number) {
          if (app.fight && app.fight.stepBudget !== null) app.fight.stepBudget += n;
        },
        get stepsLeft() {
          return app.fight?.stepBudget ?? 0;
        },
        /** testing aid: where fighter i's model is drawn (world bounding box) and which clip plays */
        viewInfo(i: 0 | 1) {
          const v = app.fight?.views[i];
          if (!v) return null;
          const b = new THREE.Box3().setFromObject(v.model, true);
          const mats: string[] = [];
          v.model.traverse((o) => {
            const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
            if (m) mats.push(`${m.type} t=${m.transparent} o=${m.opacity} dw=${m.depthWrite} side=${m.side} vis=${o.visible} at=${m.alphaTest}`);
          });
          return { min: b.min.toArray(), max: b.max.toArray(), scale: v.model.scale.x, visible: v.model.visible, baked: [...v.anim.baked.keys()], mats };
        },
      },
    };
  }
}
