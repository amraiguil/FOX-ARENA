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

/** The FOX hub's line-up, left to right, with FOX in the middle (same order as foxarena.vercel.app). */
const LINEUP = ['mira', 'orin', 'nyx', 'fox', 'bastion', 'null', 'pip'];

/** metres tall every line-up model is scaled to (FOX a little taller), like the hub page */
const HUB_HEIGHT = 2.3;

interface LineupMember {
  /** pivot at the model's feet; sway and breathing are applied here */
  root: THREE.Group;
  width: number;
  x: number;
  phase: number;
}

/**
 * Living backdrop for menus: on the title screen, the FOX world artwork with the whole cast
 * standing in a line and idling (like the FOX hub home page); on character select, the castle
 * with a face-off of two fighters (P1 left, P2 right).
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
  /** 0 = attract framing, 1 = menu framing (line-up lower, under the mode carousel) */
  private menuBlend = 0;
  /** title-screen line-up */
  private lineup: (LineupMember | null)[] = LINEUP.map(() => null);
  private lineupGroup = new THREE.Group();
  private lineupLights = new THREE.Group();
  /** menu backdrop (FOX world) and first-page backdrop (key art) */
  private backdrop: THREE.Texture | null = null;
  private keyArt: THREE.Texture | null = null;
  private lineupLoading = false;
  private rowHalf = 3.6;
  private pointer = 0;

  constructor(
    private readonly renderer: Renderer,
    private readonly loader: AssetLoader,
    private quality: 'low' | 'high',
  ) {
    this.scene.add(this.lineupGroup, this.lineupLights);
    const hemi = new THREE.HemisphereLight(0xf2ffd8, 0x22301a, 2.2);
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(4, 6, 6);
    const rim = new THREE.DirectionalLight(0xc8ff3a, 1.6);
    rim.position.set(-5, 4, -4);
    const fill = new THREE.DirectionalLight(0xf5ffdc, 0.9);
    fill.position.set(-3, 2, 5);
    this.lineupLights.add(hemi, key, rim, fill);
    window.addEventListener('pointermove', (e) => (this.pointer = (e.clientX / window.innerWidth - 0.5) * 2), { passive: true });
  }

  /** Load the FOX world backdrop and the seven-fighter line-up (two models at a time, in the background). */
  async loadLineup(): Promise<void> {
    if (this.lineupLoading) return;
    this.lineupLoading = true;
    this.loader
      .texture('assets/ui/fox-world.webp')
      .then((t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        this.backdrop = t;
        this.fitBackdrop();
      })
      .catch((e) => console.warn('title backdrop', e));
    this.loader
      .texture('assets/ui/fox-castle-day.webp')
      .then((t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        this.keyArt = t;
        this.fitBackdrop();
      })
      .catch((e) => console.warn('key art', e));
    for (let i = 0; i < LINEUP.length; i += 2) {
      await Promise.all(
        LINEUP.slice(i, i + 2).map(async (id, k) => {
          const idx = i + k;
          try {
            // the original character models (the ones on the FOX hub home page), each with its colour map
            const [gltf, map] = await Promise.all([
              this.loader.loadGLTF(`assets/hub/${id}/model.glb`),
              this.loader.texture(`assets/hub/${id}/basecolor.jpg`),
            ]);
            map.colorSpace = THREE.SRGBColorSpace;
            map.flipY = false;
            const model = gltf.scene.clone(true);
            const metal = ['fox', 'nyx', 'null', 'bastion'].includes(id) ? 0.3 : 0.06;
            model.traverse((o) => {
              const mesh = o as THREE.Mesh;
              if (mesh.isMesh) mesh.material = new THREE.MeshStandardMaterial({ map, metalness: metal, roughness: 0.65, transparent: id !== 'fox' });
            });
            const raw = new THREE.Box3().setFromObject(model);
            const height = HUB_HEIGHT * (id === 'fox' ? 1.1 : 1);
            const k = height / (raw.max.y - raw.min.y);
            const centre = raw.getCenter(new THREE.Vector3());
            model.scale.setScalar(k);
            model.position.set(-centre.x * k, -raw.min.y * k, -centre.z * k);
            const root = new THREE.Group();
            root.add(model);
            const width = Math.max(0.6, Math.min(1.9, (raw.max.x - raw.min.x) * k));
            this.lineup[idx] = { root, width, x: 0, phase: idx * 1.3 };
            this.lineupGroup.add(root);
            // soft contact shadow so the fighters stand on the artwork rather than float over it
            const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.shadowMaterial());
            shadow.rotation.x = -Math.PI / 2;
            shadow.position.y = 0.01;
            shadow.scale.set(width * 1.25, width * 0.7, 1);
            shadow.renderOrder = -1;
            shadow.name = `shadow-${id}`;
            this.lineupGroup.add(shadow);
            this.layoutLineup();
          } catch (e) {
            console.warn('title line-up', id, e);
          }
        }),
      );
    }
  }

  private shadowMat: THREE.MeshBasicMaterial | null = null;
  private shadowMaterial(): THREE.MeshBasicMaterial {
    if (this.shadowMat) return this.shadowMat;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.75)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.3)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
    return this.shadowMat;
  }

  /** Place the line-up so FOX stays at x = 0 whatever the other silhouettes are. */
  private layoutLineup(): void {
    const gap = 0.12;
    const w = (i: number) => this.lineup[i]?.width ?? 1.05;
    const mid = LINEUP.indexOf('fox');
    let edge = w(mid) / 2;
    for (let i = mid - 1; i >= 0; i--) {
      const m = this.lineup[i];
      if (m) m.x = -(edge + gap + w(i) / 2);
      edge += gap + w(i);
    }
    const left = edge;
    edge = w(mid) / 2;
    for (let i = mid + 1; i < LINEUP.length; i++) {
      const m = this.lineup[i];
      if (m) m.x = edge + gap + w(i) / 2;
      edge += gap + w(i);
    }
    this.rowHalf = Math.max(left, edge);
  }

  /** Cover-fit the backdrop image to the viewport (like CSS background-size: cover). */
  private fitBackdrop(): void {
    for (const t of [this.backdrop, this.keyArt]) {
      const img = t?.image as { width: number; height: number } | undefined;
      if (!t || !img?.width) continue;
      const imgAspect = img.width / img.height;
      const aspect = this.camera.aspect;
      t.matrixAutoUpdate = true;
      const base = (t.userData.base ??= new THREE.Vector2()) as THREE.Vector2;
      if (aspect > imgAspect) base.set(1, imgAspect / aspect);
      else base.set(aspect / imgAspect, 1);
      t.repeat.copy(base);
      t.offset.set((1 - t.repeat.x) / 2, (1 - t.repeat.y) / 2);
    }
  }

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
    const wide = this.camera.aspect > 1.15;
    const title = this.mode === 'title';
    if (this.arena) this.arena.group.visible = !title;
    this.lineupGroup.visible = title;
    this.lineupLights.visible = title;
    this.scene.background = title ? this.backdrop : null;
    if (title) {
      this.scene.fog = null;
      this.renderTitle(dt, wide);
      return;
    } else {
      this.arena?.update(this.time);
      if (!this.scene.fog && this.arena) {
        const def = getArena(this.arenaId);
        this.scene.fog = new THREE.Fog(def.fog.color, def.fog.near, def.fog.far);
      }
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
    this.fitBackdrop();
  }

  /** Title framing: the whole line-up fits the screen; once the menu opens it slides to the right of it. */
  private renderTitle(dt: number, _wide: boolean): void {
    const stage = (document.querySelector('.title-screen') as HTMLElement | null)?.dataset.stage;
    this.menuBlend += ((stage === 'menu' ? 1 : 0) - this.menuBlend) * (1 - Math.exp(-dt * 5));
    const k = this.menuBlend;
    const aspect = this.camera.aspect;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const phone = aspect < 0.8;
    // first page: the whole line-up, large. Menu: the others step away and FOX stands alone,
    // centre stage and bigger, between the menu column and the news column
    const share = 0.94;
    const tallA = phone ? 0.3 : 0.62;
    const dA = phone ? (HUB_HEIGHT * 1.1) / (2 * tanHalf * tallA) : Math.max((this.rowHalf + 0.1) / (share * tanHalf * aspect), (HUB_HEIGHT * 1.1) / (2 * tanHalf * tallA));
    const feetA = phone ? -0.7 : -0.62;
    const dB = (HUB_HEIGHT * 1.1) / (2 * tanHalf * (phone ? 0.5 : 0.78));
    const feetB = phone ? -0.62 : -0.97;
    const d = dA + (dB - dA) * k;
    const feetY = feetA + (feetB - feetA) * k;
    const cy = -feetY * d * tanHalf;
    this.camera.position.set(this.pointer * 0.12 * (1 - k * 0.5), cy, d);
    this.camera.lookAt(0, cy, 0);
    // slow zoom and drift across the artwork so the world feels alive
    // first page: the key art; menu: the FOX world
    const t = stage === 'menu' ? this.backdrop : (this.keyArt ?? this.backdrop);
    this.scene.background = t;
    const base = t?.userData.base as THREE.Vector2 | undefined;
    if (t && base) {
      const zoom = 0.96 + Math.sin(this.time * 0.07) * 0.015;
      t.repeat.set(base.x * zoom, base.y * zoom);
      const slack = 1 - t.repeat.x;
      t.offset.set(slack / 2 + Math.sin(this.time * 0.05) * slack * 0.35 + this.pointer * slack * 0.1, (1 - t.repeat.y) / 2);
    }
    this.lineup.forEach((m, i) => {
      if (!m) return;
      const r = m.root;
      // hub-style motion: a slow individual sway and turn toward the pointer, plus breathing
      r.position.set(m.x, 0, LINEUP[i] === 'fox' ? 0.3 : 0);
      r.rotation.y = -0.1 + Math.sin(this.time * 0.5 + m.phase) * 0.07 + this.pointer * 0.1 + (m.x < -0.2 ? 0.08 : m.x > 0.2 ? -0.08 : 0);
      const breathe = 1 + Math.sin(this.time * 1.6 + m.phase) * 0.008;
      r.scale.set(1, breathe, 1);
      // in the menu everyone but FOX fades out of the scene
      if (LINEUP[i] !== 'fox') {
        const fade = Math.max(0, 1 - k * 1.8);
        r.visible = fade > 0.01;
        r.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (mat && 'opacity' in mat) {
            mat.opacity = fade;
            mat.depthWrite = fade > 0.99;
          }
        });
      } else {
        r.rotation.y = r.rotation.y * (1 - k) + k * (Math.sin(this.time * 0.4) * 0.12 + this.pointer * 0.25);
      }
      const sh = this.lineupGroup.getObjectByName(`shadow-${LINEUP[i]}`);
      if (sh) {
        sh.position.set(m.x, 0.01, r.position.z);
        sh.visible = r.visible;
      }
    });
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.slots.forEach((s) => s?.view.dispose());
    this.arena?.dispose();
    this.scene.clear();
  }
}
