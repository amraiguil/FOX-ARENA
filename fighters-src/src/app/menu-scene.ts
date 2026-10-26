import * as THREE from 'three';
import { loadArena } from '../arenas/arena-loader';
import type { BuiltArena } from '../arenas/castle-arena';
import { FighterView } from '../characters/character-view';
import { Fighter } from '../characters/fighter';
import type { CharacterDef } from '../combat/types';
import { getArena, type ArenaDef } from '../data/arenas/arenas';
import type { AssetLoader } from '../engine/asset-loader';
import type { Renderer } from '../engine/renderer';

interface Slot {
  view: FighterView;
  fighter: Fighter;
  id: string;
  /** 0..1 entrance animation */
  enter: number;
}

/**
 * Living backdrop for menus: the castle with a slow camera drift on the title screen,
 * and a face-off of two fighters (P1 left, P2 right) on character select.
 */
export class MenuScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 300);
  private arena: BuiltArena | null = null;
  private arenaId = '';
  private slots: [Slot | null, Slot | null] = [null, null];
  private loading: [string, string] = ['', ''];
  private time = 0;
  mode: 'title' | 'select' = 'title';

  constructor(
    private readonly renderer: Renderer,
    private readonly loader: AssetLoader,
    private quality: 'low' | 'high',
  ) {}

  async setArena(def: ArenaDef = getArena('robinhood_castle')): Promise<void> {
    if (this.arenaId === def.id && this.arena) return;
    const built = await loadArena(def, this.loader, this.quality);
    if (this.arena) {
      this.arena.group.removeFromParent();
      this.arena.dispose();
    }
    this.arena = built;
    this.arenaId = def.id;
    this.scene.add(built.group);
    this.scene.fog = new THREE.Fog(def.fog.color, def.fog.near, def.fog.far);
  }

  /** Put a fighter in slot 0 (left, P1) or 1 (right, P2). Loads on demand, cached by the loader. */
  async showCharacter(def: CharacterDef | null, slot: 0 | 1 = 0): Promise<void> {
    if (!def) {
      this.slots[slot]?.view.dispose();
      this.slots[slot] = null;
      this.loading[slot] = '';
      return;
    }
    if (this.slots[slot]?.id === def.id) return;
    this.loading[slot] = def.id;
    const model = await this.loader.instance(def.modelPath);
    if (this.loading[slot] !== def.id) return; // the player moved on while it loaded
    this.slots[slot]?.view.dispose();
    const view = new FighterView(def, model);
    const fighter = new Fighter(def, slot);
    fighter.state = 'idle';
    fighter.facing = slot === 0 ? 1 : -1;
    this.slots[slot] = { view, fighter, id: def.id, enter: 0 };
    this.scene.add(view.root);
  }

  clearCharacters(): void {
    this.showCharacter(null, 0);
    this.showCharacter(null, 1);
  }

  render(dt: number): void {
    this.time += dt;
    this.arena?.update(this.time);
    const wide = this.camera.aspect > 1.15;
    if (this.mode === 'title') {
      const a = this.time * 0.05;
      this.camera.position.set(Math.sin(a) * 2.2, 1.7 + Math.sin(this.time * 0.2) * 0.15, 7.5);
      this.camera.lookAt(Math.sin(a) * 1.2, 2.6, -6);
    } else {
      // face-off framing: both fighters full height, castle gate between them
      const d = wide ? 6.4 : 8.6;
      this.camera.position.set(Math.sin(this.time * 0.15) * 0.15, 1.35, d);
      this.camera.lookAt(0, 1.2, 0);
    }
    const spread = wide ? 1.35 : 1.0;
    this.slots.forEach((s, i) => {
      if (!s) return;
      s.enter = Math.min(1, s.enter + dt * 3.2);
      const e = 1 - Math.pow(1 - s.enter, 3);
      const side = i === 0 ? -1 : 1;
      const f = s.fighter;
      f.animClock++;
      f.x = side * (spread + (1 - e) * 1.2);
      s.view.root.visible = this.mode === 'select';
      s.view.sync(f, dt, false);
    });
    this.renderer.render(this.scene, this.camera);
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.slots.forEach((s) => s?.view.dispose());
    this.arena?.dispose();
    this.scene.clear();
  }
}
