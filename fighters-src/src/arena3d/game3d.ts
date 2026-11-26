import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { AudioSystem } from '../audio/audio';
import type { CharacterDef } from '../combat/types';
import type { AssetLoader } from '../engine/asset-loader';
import type { Renderer } from '../engine/renderer';
import { ArenaAI, type Difficulty3D } from './ai3d';
import { registerArenaAnims } from './anims3d';
import { ArenaCamera } from './camera3d';
import { Combat3D, type HitEvent } from './combat3d';
import { Fighter3D, NO_INTENT, type Intent } from './fighter3d';
import { ArenaFx } from './fx3d';
import { ArenaHud } from './hud3d';
import { ArenaInput, loadArenaPrefs, loadLayoutMap, saveArenaPrefs, type ArenaPrefs } from './input3d';
import { ArenaView } from './view3d';
import { ArenaWorld } from './world';
import { inkPass } from './toon';
import type { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/** Characters with motion-captured arena clips retargeted onto their own rigs (blender/scripts/share_clips_glb.py). */
const MOCAP = new Set(['fox', 'null', 'mira', 'nova', 'orin']);

export interface ArenaConfig {
  p1: CharacterDef;
  p2: CharacterDef;
  difficulty: Difficulty3D;
}

export interface ArenaServices {
  renderer: Renderer;
  loader: AssetLoader;
  audio: AudioSystem;
  layer: HTMLElement;
}

export interface ArenaExits {
  select(): void;
  menu(): void;
}

type Phase = 'loading' | 'intro' | 'fight' | 'ko' | 'roundEnd' | 'over';

const ROUND_SECONDS = 99;
const WINS_NEEDED = 2;

/**
 * FOX Fighters 3D arena match: free 360-degree movement on the Blender-built arena,
 * third-person / lock-on camera, real-time 3D combat and a CPU opponent, best of three rounds.
 */
export class ArenaGame {
  readonly scene = new THREE.Scene();
  readonly camera: ArenaCamera;
  world!: ArenaWorld;
  readonly fighters: [Fighter3D, Fighter3D];
  views: ArenaView[] = [];
  readonly combat = new Combat3D();
  readonly fx = new ArenaFx();
  readonly input: ArenaInput;
  hud!: ArenaHud;
  ai: ArenaAI;
  prefs: ArenaPrefs;
  phase: Phase = 'loading';
  private phaseTime = 0;
  round = 1;
  wins: [number, number] = [0, 0];
  timer = ROUND_SECONDS;
  paused = false;
  private slow = 1;
  private slowAcc = 0;
  private composer: EffectComposer | null = null;
  private sceneRT: THREE.WebGLRenderTarget | null = null;
  private ink: ShaderPass | null = null;
  private bloom: UnrealBloomPass | null = null;
  private readonly off: Array<() => void> = [];
  private crowd: { set(g: number, r?: number): void; stop(): void } | null = null;
  private water: { set(g: number, r?: number): void; stop(): void } | null = null;
  /** the player's last intent (testing aid) */
  playerIntent: Intent = NO_INTENT;
  private roundWinner: 0 | 1 | null = null;
  private matchTime = 0;
  /** frames simulated (testing aid) */
  frames = 0;
  /** testing aid: when true only explicit test steps advance the fight */
  manual = false;
  stepping = false;
  /** recent events for automated tests */
  readonly log: string[] = [];
  private readonly prevShadow: boolean;

  constructor(
    private readonly svc: ArenaServices,
    readonly cfg: ArenaConfig,
    private readonly exits: ArenaExits,
  ) {
    registerArenaAnims();
    this.prefs = loadArenaPrefs();
    this.camera = new ArenaCamera(window.innerWidth / window.innerHeight);
    this.fighters = [new Fighter3D(cfg.p1, 0), new Fighter3D(cfg.p2, 1)];
    this.ai = new ArenaAI(this.fighters[1], this.fighters[0], cfg.difficulty, (Date.now() % 100000) + 7);
    this.input = new ArenaInput(this.prefs, svc.renderer.canvas);
    this.prevShadow = svc.renderer.three.shadowMap.enabled;
    void loadLayoutMap();
  }

  /** Load the essentials (arena + both fighters), with progress, then start round 1. */
  async start(onProgress: (f: number, label: string) => void): Promise<void> {
    const { loader } = this.svc;
    const prog = [0, 0, 0];
    const rep = (label: string) => onProgress((prog[0] * 2 + prog[1] + prog[2]) / 4, label);
    const clips = (def: CharacterDef) =>
      MOCAP.has(def.id)
        ? loader.loadGLTF(`assets/characters/${def.id}/${def.id}_arena_anims.glb`).then((g) => g.animations).catch((e) => (console.warn('[arena] clips missing for', def.id, e), [] as THREE.AnimationClip[]))
        : Promise.resolve([] as THREE.AnimationClip[]);
    const [world, m1, m2, c1, c2] = await Promise.all([
      ArenaWorld.load(loader, this.prefs.quality, (f) => ((prog[0] = f), rep('Building the FOX arena'))),
      loader.instance(this.cfg.p1.modelPath, (f) => ((prog[1] = f), rep(`Loading ${this.cfg.p1.displayName}`))),
      loader.instance(this.cfg.p2.modelPath, (f) => ((prog[2] = f), rep(`Loading ${this.cfg.p2.displayName}`))),
      clips(this.cfg.p1),
      clips(this.cfg.p2),
    ]);
    onProgress(1, 'Ready');
    this.world = world;
    this.scene.add(world.group);
    this.scene.fog = new THREE.Fog(0xb8d8f5, 80, 420);
    this.camera.colliders = world.cameraColliders;
    if (world.original) this.camera.topAt = (x, z) => world.topAt(x, z);
    this.camera.floorY = world.floorY;
    this.views = [new ArenaView(this.fighters[0], m1, c1), new ArenaView(this.fighters[1], m2, c2)];
    for (const v of this.views) {
      this.scene.add(v.root, v.shadow);
      this.fx.addFighter(v, v.f);
    }
    this.scene.add(this.fx.group);
    this.fx.quality = this.prefs.quality;
    this.hud = new ArenaHud(this.fighters, this.prefs);
    this.svc.layer.append(this.hud.el);
    this.applyQuality();
    // the player is locked onto the opponent from the start (Q toggles it)
    this.fighters[0].lockTarget = this.fighters[1];
    this.svc.audio.setFighters([this.cfg.p1.id, this.cfg.p2.id]);
    this.startAmbience();
    const vis = () => {
      if (document.hidden && !this.paused && this.phase !== 'over') this.pause();
    };
    document.addEventListener('visibilitychange', vis);
    this.off.push(() => document.removeEventListener('visibilitychange', vis));
    const lost = () => this.pause('The graphics were reset by the browser. Resume to continue the match.');
    document.addEventListener('fox:context-lost', lost);
    this.off.push(() => document.removeEventListener('fox:context-lost', lost));
    this.startRound();
  }

  private applyQuality(): void {
    const q = this.prefs.quality;
    const r = this.svc.renderer;
    r.setQuality(q === 'low' ? 'low' : 'high');
    r.three.shadowMap.enabled = q !== 'low';
    r.three.shadowMap.type = THREE.PCFSoftShadowMap;
    r.three.toneMapping = THREE.ACESFilmicToneMapping;
    r.three.toneMappingExposure = 1.0;
    if (q === 'high') r.three.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    else if (q === 'medium') r.three.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    else r.three.setPixelRatio(1);
    this.composer?.dispose();
    this.sceneRT?.dispose();
    this.composer = null;
    this.sceneRT = null;
    this.ink = null;
    this.bloom = null;
    // the supplied arena is drawn directly (no bloom, outlines or grading over it)
    if (q !== 'low' && !this.world?.original) {
      // scene -> (colour + depth) -> ink outlines and grading -> bloom -> tone mapping / sRGB
      const size = r.three.getDrawingBufferSize(new THREE.Vector2());
      const depth = new THREE.DepthTexture(size.x, size.y);
      depth.type = THREE.UnsignedIntType;
      this.sceneRT = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: q === 'high' ? 4 : 0, depthTexture: depth });
      this.composer = new EffectComposer(r.three);
      // ink outlines and colour grading only for the procedural arena: the supplied arena is shown as made
      {
        this.ink = inkPass(this.sceneRT, this.camera.cam);
        this.ink.uniforms.uTexel.value.set(1 / size.x, 1 / size.y);
        this.ink.uniforms.uThick.value = Math.max(1, size.y / 900);
        this.composer.addPass(this.ink);
      }
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), q === 'high' ? 0.3 : 0.24, 0.3, 0.92);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.composer.setSize(window.innerWidth, window.innerHeight);
    }
    this.fx.quality = q;
  }

  private startAmbience(): void {
    const a = this.svc.audio;
    a.startAmbience();
    this.crowd = a.startLoop('jet_crowd', 0.12);
    this.water = a.startLoop('jet_ocean', 0.08, 0.7);
  }

  /* ----------------------------------------------------------------- rounds */

  private startRound(): void {
    const [p, c] = this.fighters;
    const s = this.world.spawns;
    p.reset(new THREE.Vector3(s[0].x, this.world.groundAt(s[0].x, s[0].z), s[0].z), Math.atan2(s[1].x - s[0].x, s[1].z - s[0].z));
    c.reset(new THREE.Vector3(s[1].x, this.world.groundAt(s[1].x, s[1].z), s[1].z), Math.atan2(s[0].x - s[1].x, s[0].z - s[1].z));
    p.ult = Math.min(100, p.ult);
    this.world.resetObstacles();
    this.combat.clear();
    this.timer = ROUND_SECONDS;
    this.roundWinner = null;
    this.phase = 'intro';
    this.phaseTime = 0;
    this.camera.placeBehind(p);
    this.camera.cinematic(new THREE.Vector3(0, 1.2, 0), 2.2, p.yaw + Math.PI + 2.4, 11, 2.2, -2.0);
    const final = this.wins[0] === WINS_NEEDED - 1 && this.wins[1] === WINS_NEEDED - 1;
    this.hud.showBanner(final ? 'Final round' : `Round ${this.round}`, `${this.cfg.p1.displayName} vs ${this.cfg.p2.displayName}`, 1.8);
    this.svc.audio.playSample(final ? 'ann_final' : this.round === 1 ? 'ann_round1' : 'ann_round2');
    if (this.round === 1) window.setTimeout(() => this.svc.audio.line(0, 'intro'), 300);
  }

  private beginFight(): void {
    this.phase = 'fight';
    this.phaseTime = 0;
    for (const f of this.fighters) f.setState('idle');
    this.fighters[0].lockTarget = this.fighters[0].lockTarget ?? this.fighters[1];
    this.hud.showBanner('Fight', '', 0.9, 'go');
    this.svc.audio.playSample('ann_go');
  }

  private endRound(winner: 0 | 1 | null, reason: 'ko' | 'time'): void {
    this.roundWinner = winner;
    if (winner !== null) this.wins[winner]++;
    this.phase = reason === 'ko' ? 'ko' : 'roundEnd';
    this.phaseTime = 0;
    if (reason === 'time') this.hud.showBanner('Time', winner === null ? 'Draw' : `${this.fighters[winner].def.displayName} wins the round`, 2);
  }

  /* ----------------------------------------------------------------- simulation (60 Hz) */

  simulate(): void {
    if (this.phase === 'loading' || this.paused || this.hud?.paused) return;
    if (this.manual && !this.stepping) return;
    // slow motion on KO: only every n-th tick advances the fight
    this.slowAcc += this.slow;
    if (this.slowAcc < 1) return;
    this.slowAcc -= 1;
    this.frames++;
    this.phaseTime++;
    const raw = this.input.read();
    if (raw.pause) {
      this.pause();
      return;
    }
    const [p, c] = this.fighters;
    let pi: Intent = NO_INTENT;
    let ci: Intent = NO_INTENT;
    if (this.phase === 'fight') {
      this.matchTime++;
      // lock on / off (cycles targets when several opponents exist)
      if (raw.lock) {
        const others = this.fighters.filter((f) => f !== p && f.alive);
        if (p.lockTarget) {
          const idx = others.indexOf(p.lockTarget);
          p.lockTarget = others.length > 1 ? others[(idx + 1) % others.length] : null;
        } else p.lockTarget = others.sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos))[0] ?? null;
        this.log.push(`lock:${p.lockTarget ? 'on' : 'off'}`);
      }
      // locked on: forward = toward the target, A / D = circle around it (Storm-style lock);
      // free: relative to the camera
      let w: { x: number; z: number };
      if (p.lockTarget && !this.camera.inCinematic) {
        const fx0 = p.lockTarget.pos.x - p.pos.x;
        const fz0 = p.lockTarget.pos.z - p.pos.z;
        const fl = Math.hypot(fx0, fz0) || 1;
        const fx = fx0 / fl;
        const fz = fz0 / fl;
        w = { x: fx * raw.moveY - fz * raw.moveX, z: fz * raw.moveY + fx * raw.moveX };
      } else w = this.camera.toWorld(raw.moveX, raw.moveY);
      pi = { mx: w.x, mz: w.z, sprint: raw.sprint, guard: raw.guard, jump: raw.jump, dodge: raw.dodge, light: raw.light, heavy: raw.heavy, special: raw.special, ultimate: raw.ultimate };
      ci = this.ai.think(this.world);
      this.timer -= 1 / 60;
    }
    this.playerIntent = pi;
    for (const f of this.fighters) f.events.length = 0;
    p.step(pi, this.world, [c]);
    c.step(ci, this.world, [p]);
    Fighter3D.separate(p, c);
    this.combat.step(this.fighters, this.world);
    this.handleEvents();

    if (this.phase === 'intro' && this.phaseTime > 130) this.beginFight();
    else if (this.phase === 'fight') {
      if (!p.alive || !c.alive) this.endRound(!p.alive && !c.alive ? null : p.alive ? 0 : 1, 'ko');
      else if (this.timer <= 0) {
        const fp = p.health / p.stats.health;
        const fc = c.health / c.stats.health;
        this.endRound(Math.abs(fp - fc) < 1e-3 ? null : fp > fc ? 0 : 1, 'time');
      }
    } else if (this.phase === 'ko') {
      if (this.phaseTime === 1) {
        this.slow = 0.3;
        const loser = this.roundWinner === null ? p : this.fighters[1 - this.roundWinner];
        this.camera.cinematic(loser.chest(), 1.6, this.camera.yaw + 0.6, 5.5, 1.4, 1.1);
        this.hud.showBanner('K.O.', '', 2.2, 'ko');
        this.svc.audio.play('ko');
        this.world.excite(1);
      }
      if (this.phaseTime > 40) this.slow = 1;
      if (this.phaseTime > 120) {
        this.phase = 'roundEnd';
        this.phaseTime = 0;
      }
    } else if (this.phase === 'roundEnd') {
      if (this.phaseTime === 2) {
        const w = this.roundWinner;
        if (w !== null) {
          this.fighters[w].setState('victory');
          this.fighters[w].move = null;
          const l = this.fighters[1 - w];
          if (l.alive) l.setState('defeat');
          const wf = this.fighters[w];
          this.camera.cinematic(wf.chest(), 2.6, wf.yaw + 0.3, 3.6, 1.3, 0.8);
          if (w === 0) this.svc.audio.line(0, 'win');
        }
      }
      if (this.phaseTime > 160) {
        const over = this.wins[0] >= WINS_NEEDED || this.wins[1] >= WINS_NEEDED;
        if (over) this.finish();
        else {
          this.round++;
          this.startRound();
        }
      }
    }
  }

  private finish(): void {
    this.phase = 'over';
    const w: 0 | 1 = this.wins[0] > this.wins[1] ? 0 : 1;
    this.log.push(`match:${w}`);
    this.hud.showResults(
      {
        winner: this.fighters[w],
        loser: this.fighters[1 - w],
        playerWon: w === 0,
        rounds: [...this.wins] as [number, number],
        stats: { hits: [...this.combat.hitsLanded] as [number, number], maxCombo: [...this.combat.maxCombo] as [number, number], damage: [...this.combat.damageDealt] as [number, number] },
        time: this.matchTime / 60,
      },
      { rematch: () => this.restart(), select: () => this.exits.select(), menu: () => this.exits.menu() },
    );
  }

  restart(): void {
    this.hud.closeOverlay();
    this.paused = false;
    this.round = 1;
    this.wins = [0, 0];
    this.combat.hitsLanded = [0, 0];
    this.combat.maxCombo = [0, 0];
    this.combat.damageDealt = [0, 0];
    this.matchTime = 0;
    for (const f of this.fighters) f.ult = 0;
    this.slow = 1;
    this.startRound();
  }

  private handleEvents(): void {
    const a = this.svc.audio;
    for (const f of this.fighters) {
      for (const e of f.events) {
        this.log.push(`${f.def.id}:${e.type}${e.move ? ':' + String(e.move) : ''}`);
        if (e.type === 'jump' || e.type === 'double_jump') a.play('jump');
        else if (e.type === 'land' && (e.speed as number) > 4) a.play('land');
        else if (e.type === 'land_hard') {
          a.play('knockdown');
          this.camera.shake(0.25);
        } else if (e.type === 'dodge') a.playSample('dash', 0.6) || a.play('light');
        else if (e.type === 'attack_start') {
          const k = e.kind as string;
          if (k === 'ultimate') {
            a.play('super');
            a.line(f.index, 'super');
            this.hud.callout(f.moves.ultimate.name, f.def.color, f.index);
            this.world.excite(0.6);
          } else if (k === 'special') {
            a.play('special');
            this.hud.callout(f.moves.special.name, f.def.color, f.index);
          } else a.play(k === 'light' || k === 'air' ? 'light' : 'heavy');
        } else if (e.type === 'denied' && f.index === 0) this.hud.callout(e.kind === 'ultimate' ? 'Ultimate not charged' : 'Not enough energy', '#ffffff', 0);
        else if (e.type === 'tech') this.hud.callout('Quick recovery', f.def.color, f.index);
      }
    }
    this.fx.updateFighters(this.fighters, this.world.floorY);
    for (const ev of this.combat.events) this.onHit(ev);
    this.combat.events.length = 0;
  }

  private onHit(ev: HitEvent): void {
    const a = this.svc.audio;
    this.fx.handle(ev, this.world.floorY);
    this.log.push(`${ev.type}${ev.attacker ? ':' + ev.attacker.def.id : ''}${ev.move ? ':' + ev.move.kind : ''}`);
    switch (ev.type) {
      case 'hit':
        a.play(ev.strength >= 2 ? 'hit_heavy' : 'hit_light');
        this.camera.shake(ev.strength >= 3 ? 0.5 : ev.strength >= 2 ? 0.28 : 0.1);
        if (ev.strength >= 2) {
          this.camera.kick(ev.strength >= 3 ? 0.9 : 0.45);
          this.hud.flash(ev.strength >= 3 ? ev.color : '#ffffff', ev.strength >= 3 ? 0.55 : 0.25);
        }
        if (ev.strength >= 2) this.world.excite(0.25);
        break;
      case 'block':
        a.play('block');
        break;
      case 'perfect':
        a.play('counter');
        this.hud.callout('Perfect guard', '#ffffff', ev.victim!.index);
        break;
      case 'guard_break':
        a.play('clash');
        this.hud.callout('Guard break', '#ffd23a', ev.attacker!.index);
        this.camera.shake(0.35);
        break;
      case 'evade':
        this.hud.callout('Evaded', ev.color, ev.victim!.index);
        break;
      case 'projectile':
        a.play('projectile');
        break;
      case 'clash':
        a.play('clash');
        break;
      case 'break':
        a.play('clash');
        this.world.setBroken(ev.name!, true);
        this.camera.shake(0.2);
        this.world.excite(0.4);
        break;
      case 'ultimate_connect': {
        const at = ev.attacker!;
        this.camera.cinematic(at.chest().lerp(ev.victim!.chest(), 0.5), (at.move!.def.active + at.move!.def.recovery) / 60, at.yaw + Math.PI * 0.62, 4.2, 1.2, 1.4);
        this.world.excite(1);
        break;
      }
      case 'ko':
        this.camera.shake(0.7);
        break;
    }
  }

  /* ----------------------------------------------------------------- rendering */

  render(dt: number): void {
    if (this.phase === 'loading' || !this.world) return;
    const frozen = this.paused || !!this.hud?.paused;
    const camIn = frozen ? { yaw: 0, pitch: 0, zoom: 0 } : this.input.readCamera(dt);
    const [p, c] = this.fighters;
    const hitstopFreeze = p.hitstop > 0 && c.hitstop > 0;
    for (const v of this.views) v.sync(frozen ? 0 : dt * this.slow, this.world.floorY, frozen || v.f.hitstop > 0);
    this.camera.update(frozen ? 0 : dt, p, c, !!p.lockTarget && this.phase === 'fight', camIn, frozen);
    if (!frozen) {
      this.world.update(dt, this.camera.cam);
      this.fx.syncProjectiles(this.combat.projectiles);
      this.fx.update(hitstopFreeze ? dt * 0.25 : dt * this.slow);
      this.crowd?.set(0.1 + this.worldCheer() * 0.35);
      this.hud.speed(p.state === 'move' && p.sprinting ? Math.min(1, p.speed / p.stats.sprint) * 0.85 : 0);
    }
    this.hud.update(frozen ? 0 : dt, this.timer, this.round, this.wins, this.camera.cam, 0, !!p.lockTarget);
    if (this.composer && this.sceneRT) {
      const r = this.svc.renderer.three;
      r.setRenderTarget(this.sceneRT);
      r.render(this.scene, this.camera.cam);
      r.setRenderTarget(null);
      this.composer.render(dt);
    } else this.svc.renderer.render(this.scene, this.camera.cam);
  }

  private worldCheer(): number {
    return this.world.cheer.value;
  }

  resize(w: number, hh: number): void {
    this.camera.resize(w / hh);
    this.composer?.setSize(w, hh);
    this.bloom?.setSize(w / 2, hh / 2);
    if (this.sceneRT) {
      const size = this.svc.renderer.three.getDrawingBufferSize(new THREE.Vector2());
      this.sceneRT.setSize(size.x, size.y);
      this.ink?.uniforms.uTexel.value.set(1 / size.x, 1 / size.y);
      if (this.ink) this.ink.uniforms.uThick.value = Math.max(1, size.y / 900);
    }
  }

  pause(note = ''): void {
    if (this.phase === 'over' || this.phase === 'loading') return;
    this.paused = true;
    document.exitPointerLock?.();
    this.hud.showPause(
      {
        resume: () => this.resume(),
        restart: () => {
          this.paused = false;
          this.restart();
        },
        select: () => this.exits.select(),
        menu: () => this.exits.menu(),
        prefs: (pr) => {
          const qualityChanged = pr.quality !== this.prefs.quality;
          this.prefs = pr;
          saveArenaPrefs(pr);
          this.input.setPrefs(pr);
          this.hud.setPrefs(pr);
          if (qualityChanged) this.applyQuality();
        },
      },
      note,
    );
  }

  resume(): void {
    this.paused = false;
    this.hud.closeOverlay();
  }

  /** testing aid: a compact view of the match */
  snapshot(): Record<string, unknown> {
    return {
      phase: this.phase,
      round: this.round,
      wins: [...this.wins],
      timer: this.timer,
      lock: !!this.fighters[0].lockTarget,
      cam: this.camera.cam.position.toArray().map((v) => +v.toFixed(2)),
      camInCine: this.camera.inCinematic,
      boundaryR: this.world?.boundaryR,
      floorY: this.world?.floorY,
      obstacles: this.world?.obstacles.map((o) => ({ name: o.name, alive: o.alive, hp: o.hp })),
      projectiles: this.combat.projectiles.length,
      fighters: this.fighters.map((f, i) => ({
        id: f.def.id,
        x: +f.pos.x.toFixed(3),
        y: +f.pos.y.toFixed(3),
        z: +f.pos.z.toFixed(3),
        yaw: +f.yaw.toFixed(3),
        vx: +f.vel.x.toFixed(2),
        vz: +f.vel.z.toFixed(2),
        speed: +f.speed.toFixed(2),
        state: f.state,
        grounded: f.grounded,
        health: Math.round(f.health),
        energy: Math.round(f.energy),
        ult: Math.round(f.ult),
        move: f.move?.def.id ?? null,
        combo: f.comboHits,
        anim: this.views[i]?.current ?? '',
        visible: this.views[i]?.model.visible ?? false,
      })),
    };
  }

  dispose(): void {
    for (const f of this.off) f();
    this.input.dispose();
    this.crowd?.stop();
    this.water?.stop();
    this.svc.audio.stopAmbience();
    for (const v of this.views) v.dispose();
    this.fx.dispose();
    this.world?.dispose();
    this.hud?.dispose();
    this.composer?.dispose();
    this.sceneRT?.dispose();
    const r = this.svc.renderer;
    r.three.shadowMap.enabled = this.prevShadow;
    r.resize();
  }
}
