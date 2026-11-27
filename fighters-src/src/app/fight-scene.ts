import * as THREE from 'three';
import { CpuController, DummyController, type Difficulty, type DummyMode, type InputSource } from '../ai/cpu-controller';
import { loadArena } from '../arenas/arena-loader';
import type { BuiltArena } from '../arenas/castle-arena';
import type { AudioSystem } from '../audio/audio';
import { FighterView } from '../characters/character-view';
import type { GameEvent } from '../combat/events';
import type { CharacterDef } from '../combat/types';
import type { ArenaDef } from '../data/arenas/arenas';
import type { AssetLoader } from '../engine/asset-loader';
import { FightCamera } from '../engine/camera';
import type { InputManager } from '../engine/input';
import type { Renderer } from '../engine/renderer';
import { MatchManager } from '../game-modes/match-manager';
import { Effects } from '../vfx/effects';

export type FightMode = 'cpu' | 'versus' | 'training';

export interface FightSetup {
  p1: CharacterDef;
  p2: CharacterDef;
  arena: ArenaDef;
  mode: FightMode;
  difficulty: Difficulty;
  roundSeconds: number;
}

export interface FightServices {
  renderer: Renderer;
  loader: AssetLoader;
  audio: AudioSystem;
  input: InputManager;
  quality: 'low' | 'high';
}

/** One match: owns the 3D scene, both fighter views, effects and the deterministic match simulation. */
export class FightScene {
  readonly scene = new THREE.Scene();
  readonly cam: FightCamera;
  match!: MatchManager;
  views!: [FighterView, FighterView];
  arena!: BuiltArena;
  readonly effects = new Effects();
  private sources: [InputSource | null, InputSource | null] = [null, null];
  /** test hook: per-frame input sequences that override the player's controls */
  readonly injected: [number[], number[]] = [[], []];
  /** testing aid: while true the CPU sends no input, so browser tests can check the player's own moves */
  cpuHeld = false;
  dummy: DummyController | null = null;
  paused = false;
  /** testing aid: when not null, the simulation only advances by this many more frames */
  stepBudget: number | null = null;
  private heldSteps = 0;
  /** stats for the results screen */
  stats = { maxCombo: [0, 0] as [number, number], damage: [0, 0] as [number, number], supers: [0, 0] as [number, number], specials: [0, 0] as [number, number] };
  /** UI hooks */
  onEvents: (ev: GameEvent[]) => void = () => undefined;
  private time = 0;
  private lastPhase = '';
  onPhase: (phase: string) => void = () => undefined;

  private constructor(
    readonly setup: FightSetup,
    private readonly svc: FightServices,
  ) {
    this.cam = new FightCamera(window.innerWidth / window.innerHeight);
  }

  static async create(setup: FightSetup, svc: FightServices, onProgress: (f: number, label: string) => void): Promise<FightScene> {
    const fs = new FightScene(setup, svc);
    const prog = [0, 0];
    const report = () => onProgress((prog[0] + prog[1]) / 2, `${setup.p1.displayName} vs ${setup.p2.displayName}`);
    const [m1, m2, arena] = await Promise.all([
      svc.loader.instance(setup.p1.modelPath, (f) => ((prog[0] = f), report())),
      svc.loader.instance(setup.p2.modelPath, (f) => ((prog[1] = f), report())),
      loadArena(setup.arena, svc.loader, svc.quality),
    ]);
    onProgress(1, 'Ready');
    fs.arena = arena;
    fs.scene.add(arena.group);
    fs.scene.fog = new THREE.Fog(setup.arena.fog.color, setup.arena.fog.near, setup.arena.fog.far);
    fs.views = [new FighterView(setup.p1, m1), new FighterView(setup.p2, m2)];
    fs.effects.anime.setViews(fs.views);
    fs.effects.eclipse.onCue = (kind, amount) => (kind === 'shake' ? fs.cam.shake(amount, 22) : fs.cam.punch(amount));
    fs.effects.signature.onCue = fs.effects.eclipse.onCue;
    fs.effects.bloodMoon.onCue = fs.effects.eclipse.onCue;
    fs.effects.bloodMoon.handPos = (i) => {
      const b = fs.views[i]?.boneWorld('Hand_R');
      return b ? new THREE.Vector3(b[0], b[1], b[2]) : null;
    };
    for (const v of fs.views) fs.scene.add(v.root);
    fs.scene.add(fs.effects.group);
    fs.match = new MatchManager(setup.p1, setup.p2, {
      training: setup.mode === 'training',
      roundSeconds: setup.roundSeconds,
    }, { stageHalfWidth: setup.arena.stageHalfWidth, maxSeparation: 6.6, startSeparation: 2.8 });
    fs.wireInputs();
    fs.syncViews(0);
    fs.cam.snap(fs.cameraTargets());
    return fs;
  }

  private wireInputs(): void {
    const w = this.match.world;
    if (this.setup.mode === 'cpu') this.sources = [null, new CpuController(w, 1, this.setup.difficulty, Date.now() & 0xffff)];
    else if (this.setup.mode === 'training') {
      this.dummy = new DummyController(w, 1);
      this.sources = [null, this.dummy];
    } else this.sources = [null, null];
  }

  setDummyMode(m: DummyMode): void {
    this.dummy?.setMode(m);
  }

  rematch(): void {
    this.match.rematch();
    this.effects.clear();
    this.stats = { maxCombo: [0, 0], damage: [0, 0], supers: [0, 0], specials: [0, 0] };
    for (const s of this.sources) s?.reset?.();
    this.cam.snap(this.cameraTargets());
  }

  resetTrainingPositions(): void {
    this.match.world.resetPositions(true);
    for (const f of this.match.world.fighters) {
      f.state = 'intro';
      f.setState('idle');
    }
    this.effects.clear();
  }

  private cameraTargets() {
    const [a, b] = this.match.world.fighters;
    const w = this.match.world;
    const sig = this.effects.signature.camFocus;
    const focus = w.freeze > 0 && w.freezeOwner !== null ? { x: w.fighters[w.freezeOwner].x, y: w.fighters[w.freezeOwner].y } : sig;
    // FOX's climax pulls the camera back while the giant hands are out
    const wide = Math.max(this.effects.eclipse.wide, this.effects.signature.wide) * 1.7;
    const s = a.x <= b.x ? 1 : -1;
    return { x1: a.x - s * wide, y1: a.y, x2: b.x + s * wide, y2: b.y, stageHalfWidth: this.setup.arena.stageHalfWidth, superFocus: focus };
  }

  /** One fixed simulation step (60 Hz). */
  simulate(): void {
    if (this.paused) return;
    if (this.stepBudget !== null) {
      if (this.stepBudget <= 0) return;
      this.stepBudget--;
      this.heldSteps++;
    }
    const inp = this.svc.input;
    let i0 = this.sources[0] ? this.sources[0].next() : inp.read(0);
    let i1 = this.sources[1] ? (this.cpuHeld ? 0 : this.sources[1].next()) : this.setup.mode === 'versus' ? inp.read(1) : 0;
    if (this.injected[0].length) i0 = this.injected[0].shift()!;
    if (this.injected[1].length) i1 = this.injected[1].shift()!;
    const events = this.match.step([i0, i1]);
    for (const ev of events) {
      this.effects.handle(ev, this.match.world.fighters);
      this.svc.audio.handle(ev);
      if (ev.type === 'hit') {
        if (ev.heavy) this.cam.shake(0.2, 14);
        else if (ev.counterHit || ev.punish) this.cam.shake(0.1, 8);
        else this.cam.shake(0.035, 4);
        if (ev.combo && ev.combo > this.stats.maxCombo[ev.by]) this.stats.maxCombo[ev.by] = ev.combo;
        this.stats.damage[ev.by] += ev.damage ?? 0;
      }
      if (ev.type === 'super') {
        this.stats.supers[ev.by]++;
        this.cam.punch(1);
      }
      if (ev.type === 'move-start' && ev.moveId && !/\.(5|2|j|6|throw)/.test(ev.moveId.slice(ev.moveId.indexOf('.')))) this.stats.specials[ev.by]++;
      if (ev.type === 'ko') {
        this.cam.shake(0.35, 26);
        this.cam.punch(0.8);
      }
      if (ev.type === 'clash') this.cam.shake(0.08, 6);
      if (ev.type === 'max-mode') {
        this.cam.shake(0.12, 12);
        this.cam.punch(0.6);
      }
      if (ev.type === 'super' && ev.climax) this.cam.shake(0.18, 30);
      if (ev.type === 'hit' && ev.vfx === 'quake') {
        this.cam.shake(ev.heavy ? 0.16 : 0.1, ev.heavy ? 14 : 8);
        if (ev.heavy) this.cam.punch(0.5);
      }
    }
    if (events.length) this.onEvents(events);
    if (this.match.phase !== this.lastPhase) {
      this.lastPhase = this.match.phase;
      this.onPhase(this.match.phase);
    }
  }

  private syncViews(dt: number): void {
    const w = this.match.world;
    const freeze = w.freeze > 0;
    this.views[0].sync(w.fighters[0], dt, freeze && w.freezeOwner !== 0, w.fighters[1]);
    this.views[1].sync(w.fighters[1], dt, freeze && w.freezeOwner !== 1, w.fighters[0]);
  }

  render(dt: number): void {
    this.time += dt;
    const w = this.match.world;
    // (a testing hold with no frames left freezes the visuals too, so screenshots catch short effects)
    const animDt = this.paused ? 0 : dt * this.match.slowmo;
    // a testing hold freezes effects (so screenshots catch them) but lets pose blends settle
    // under a testing hold, effects age by exactly the frames that were stepped
    const fxDt = this.stepBudget !== null ? this.heldSteps / 60 : animDt;
    this.heldSteps = 0;
    this.syncViews(animDt);
    this.effects.syncProjectiles(w.projectiles, fxDt);
    this.effects.update(fxDt, w.fighters);
    // a climax can restyle the fighters (hide, silhouette, X-ray, shift) for the frame
    const bm = this.effects.bloodMoon;
    this.views[0].applyLook(bm.looks[0] ?? this.effects.signature.looks[0]);
    this.views[1].applyLook(bm.looks[1] ?? this.effects.signature.looks[1]);
    this.effects.drawHitboxes(w.fighters, w.projectiles);
    this.cam.update(this.cameraTargets(), dt);
    // a climax that films itself (Blood Moon) takes the camera, and can put its own world up
    const shot = bm.shot;
    const cam = this.cam.camera;
    if (shot) {
      cam.position.copy(shot.pos);
      cam.lookAt(shot.look);
      if (cam.fov !== shot.fov) {
        cam.fov = shot.fov;
        cam.updateProjectionMatrix();
      }
    } else if (cam.fov !== 36) {
      cam.fov = 36;
      cam.updateProjectionMatrix();
    }
    this.arena.group.visible = !bm.hideArena;
    this.arena.update(this.time, this.cam.camera);
    this.svc.renderer.render(this.scene, this.cam.camera);
  }

  resize(w: number, h: number): void {
    this.cam.setAspect(w / h);
  }

  dispose(): void {
    for (const v of this.views) v.dispose();
    this.effects.dispose();
    this.arena.dispose();
    this.scene.clear();
  }
}
