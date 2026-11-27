import * as THREE from 'three';
import type { GameEvent } from '../combat/events';
import type { Projectile } from '../combat/projectile';
import type { Fighter } from '../characters/fighter';
import { AnimeFx, paletteFrom } from './anime-fx';
import { EclipseFx } from './eclipse-fx';
import { SignatureFx } from './signature-fx';
import { BloodMoonFx } from './blood-moon-fx';

/* ------------------------------------------------------------ textures */

function tex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const TEX = {
  glow: () =>
    tex(128, (g, s) => {
      const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.25, 'rgba(255,255,255,0.7)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, s, s);
    }),
  ring: () =>
    tex(128, (g, s) => {
      g.strokeStyle = 'white';
      g.lineWidth = 8;
      g.shadowColor = 'white';
      g.shadowBlur = 12;
      g.beginPath();
      g.arc(s / 2, s / 2, s / 2 - 14, 0, Math.PI * 2);
      g.stroke();
    }),
  spark: () =>
    tex(64, (g, s) => {
      const r = g.createLinearGradient(0, s / 2, s, s / 2);
      r.addColorStop(0, 'rgba(255,255,255,0)');
      r.addColorStop(0.5, 'rgba(255,255,255,1)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r;
      g.fillRect(0, s / 2 - 4, s, 8);
    }),
  star: () =>
    tex(128, (g, s) => {
      // sharp 8-point impact starburst (KOF-style hit spark)
      g.translate(s / 2, s / 2);
      const pts = 16;
      g.beginPath();
      for (let i = 0; i <= pts; i++) {
        const a = (i / pts) * Math.PI * 2;
        const r = i % 2 === 0 ? s * 0.48 : s * 0.13;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.48);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.95)');
      grad.addColorStop(1, 'rgba(255,255,255,0.15)');
      g.fillStyle = grad;
      g.fill();
    }),
  smoke: () =>
    tex(128, (g, s) => {
      for (let i = 0; i < 9; i++) {
        const x = s / 2 + (Math.sin(i * 2.3) * s) / 6;
        const y = s / 2 + (Math.cos(i * 1.7) * s) / 6;
        const r = g.createRadialGradient(x, y, 0, x, y, s / 3);
        r.addColorStop(0, 'rgba(255,255,255,0.35)');
        r.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = r;
        g.fillRect(0, 0, s, s);
      }
    }),
  feather: () =>
    tex(128, (g, s) => {
      g.translate(s / 2, s / 2);
      g.rotate(-Math.PI / 4);
      g.fillStyle = 'white';
      g.beginPath();
      g.ellipse(0, 0, s * 0.42, s * 0.12, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(-s * 0.45, 0);
      g.lineTo(s * 0.42, 0);
      g.stroke();
    }),
  crow: () =>
    tex(128, (g, s) => {
      g.translate(s / 2, s / 2);
      g.fillStyle = 'white';
      g.beginPath();
      g.moveTo(-50, -10);
      g.quadraticCurveTo(-20, -40, 0, -6);
      g.quadraticCurveTo(20, -40, 50, -10);
      g.quadraticCurveTo(20, -12, 8, 6);
      g.lineTo(16, 14);
      g.lineTo(0, 10);
      g.lineTo(-16, 14);
      g.lineTo(-8, 6);
      g.quadraticCurveTo(-20, -12, -50, -10);
      g.fill();
    }),
  cross: () =>
    tex(64, (g, s) => {
      g.fillStyle = 'white';
      g.fillRect(s * 0.4, s * 0.15, s * 0.2, s * 0.7);
      g.fillRect(s * 0.15, s * 0.4, s * 0.7, s * 0.2);
    }),
  swirl: () =>
    tex(128, (g, s) => {
      g.translate(s / 2, s / 2);
      g.strokeStyle = 'white';
      g.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        g.lineWidth = 6 - k * 1.5;
        g.beginPath();
        for (let a = 0; a < Math.PI * 3; a += 0.1) {
          const r = 6 + a * 8 + k * 4;
          const x = Math.cos(a + k * 2.1) * r;
          const y = Math.sin(a + k * 2.1) * r * 0.6;
          if (a === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
    }),
};

Object.assign(TEX, {
  // white jagged shard (torn-paper spike) pointing to +x
  shard: () =>
    tex(256, (g, s) => {
      g.translate(0, s / 2);
      g.fillStyle = 'white';
      g.beginPath();
      g.moveTo(s * 0.02, -s * 0.07);
      const teeth = [[0.2, -0.16], [0.28, -0.05], [0.45, -0.12], [0.52, -0.03], [0.72, -0.07], [0.98, 0], [0.7, 0.05], [0.55, 0.12], [0.46, 0.04], [0.3, 0.14], [0.22, 0.05], [0.06, 0.09]];
      for (const [x, y] of teeth) g.lineTo(x * s, y * s);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(200,210,225,0.9)';
      g.beginPath();
      g.moveTo(s * 0.3, 0.01 * s);
      g.lineTo(s * 0.9, 0.005 * s);
      g.lineTo(s * 0.5, 0.05 * s);
      g.closePath();
      g.fill();
    }),
  // long tapered speed line
  streak: () =>
    tex(256, (g, s) => {
      g.translate(0, s / 2);
      const grad = g.createLinearGradient(0, 0, s, 0);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.75, 'rgba(255,255,255,1)');
      grad.addColorStop(1, 'rgba(255,255,255,0.9)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(s * 0.8, -s * 0.018);
      g.lineTo(s, 0);
      g.lineTo(s * 0.8, s * 0.018);
      g.closePath();
      g.fill();
    }),
  // jagged lightning bolt pointing to +x
  bolt: () =>
    tex(256, (g, s) => {
      g.translate(0, s / 2);
      g.strokeStyle = 'white';
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.shadowColor = 'white';
      g.shadowBlur = 8;
      const pts: Array<[number, number]> = [[4, 0]];
      let y = 0;
      for (let x = 30; x < s; x += 24 + Math.random() * 20) {
        y = (Math.random() - 0.5) * s * 0.28;
        pts.push([x, y]);
      }
      for (const w of [7, 3]) {
        g.lineWidth = w;
        g.beginPath();
        pts.forEach(([x, yy], i) => (i ? g.lineTo(x, yy) : g.moveTo(x, yy)));
        g.stroke();
      }
    }),
  // dark angular rock chunk
  rock: () =>
    tex(64, (g, s) => {
      g.translate(s / 2, s / 2);
      const pts = [[-0.42, -0.1], [-0.1, -0.44], [0.3, -0.3], [0.44, 0.08], [0.15, 0.42], [-0.35, 0.3]];
      g.fillStyle = '#3a2f2a';
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x * s, y * s) : g.moveTo(x * s, y * s)));
      g.closePath();
      g.fill();
      g.fillStyle = '#7a6658';
      g.beginPath();
      g.moveTo(-0.1 * s, -0.44 * s);
      g.lineTo(0.3 * s, -0.3 * s);
      g.lineTo(0.05 * s, -0.05 * s);
      g.closePath();
      g.fill();
      g.strokeStyle = '#ff8a2a';
      g.lineWidth = 2;
      g.stroke();
    }),
} as Record<string, () => THREE.CanvasTexture>);

type TexKey = keyof typeof TEX | 'shard' | 'streak' | 'bolt' | 'rock';

interface Particle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size0: number;
  size1: number;
  spin: number;
  gravity: number;
  alive: boolean;
}

interface Emitter {
  fighter: Fighter;
  frames: number;
  color: THREE.Color;
  kind: 'aura' | 'trail' | 'heal' | 'max';
}

/** All gameplay visual effects. Purely cosmetic: never affects the simulation. */
export class Effects {
  readonly group = new THREE.Group();
  private textures = new Map<TexKey, THREE.Texture>();
  private pool: Particle[] = [];
  private projectiles = new Map<number, { obj: THREE.Object3D; spin: THREE.Object3D | null; color: THREE.Color; kind: string }>();
  private emitters: Emitter[] = [];
  private materialsByTex = new Map<string, THREE.SpriteMaterial>();
  private geo = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(0.02, 0.02, 1, 6),
    cone: new THREE.ConeGeometry(0.06, 0.16, 8),
    sphere: new THREE.IcosahedronGeometry(0.5, 1),
    dome: new THREE.SphereGeometry(0.5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    torus: new THREE.TorusGeometry(0.3, 0.05, 8, 20),
    tornado: new THREE.CylinderGeometry(0.7, 0.18, 1, 20, 1, true),
  };
  private hitboxGroup = new THREE.Group();
  readonly anime = new AnimeFx(this.group);
  /** FOX's scripted climax (phantom arms, darkness, beam) */
  readonly eclipse = new EclipseFx(this.group, (o) => this.emit(o));
  /** the signature supers and climaxes of BASTION, PIP, NYX, MIRA and NOVA */
  readonly signature = new SignatureFx(this.group, (o) => this.emit(o));
  /** NULL's climax, Blood Moon (its own world, camera and staging) */
  readonly bloodMoon = new BloodMoonFx(this.group, (o) => this.emit(o));
  showHitboxes = false;

  constructor(private readonly maxParticles = 600) {
    this.group.name = 'effects';
    this.group.add(this.hitboxGroup);
  }

  private texture(k: TexKey): THREE.Texture {
    let t = this.textures.get(k);
    if (!t) {
      t = (TEX as Record<string, () => THREE.CanvasTexture>)[k]();
      this.textures.set(k, t);
    }
    return t;
  }

  private particle(): Particle | null {
    let p = this.pool.find((x) => !x.alive);
    if (!p) {
      if (this.pool.length >= this.maxParticles) return null;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.group.add(sprite);
      p = { sprite, vel: new THREE.Vector3(), life: 0, maxLife: 1, size0: 1, size1: 1, spin: 0, gravity: 0, alive: false };
      this.pool.push(p);
    }
    return p;
  }

  emit(o: { tex: TexKey; pos: THREE.Vector3; vel?: THREE.Vector3; color: THREE.Color | string; life: number; size: number; size1?: number; spin?: number; gravity?: number; additive?: boolean; opacity?: number; rot?: number; aspect?: number; onTop?: boolean }): void {
    const p = this.particle();
    if (!p) return;
    p.alive = true;
    p.sprite.visible = true;
    const m = p.sprite.material as THREE.SpriteMaterial;
    m.map = this.texture(o.tex);
    m.color.set(o.color as THREE.ColorRepresentation);
    m.blending = o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending;
    m.opacity = o.opacity ?? 1;
    m.rotation = o.rot ?? Math.random() * Math.PI * 2;
    m.depthTest = !o.onTop;
    p.sprite.renderOrder = o.onTop ? 21 : 0;
    m.needsUpdate = true;
    p.sprite.userData.aspect = o.aspect ?? 1;
    p.sprite.position.copy(o.pos);
    p.vel.copy(o.vel ?? new THREE.Vector3());
    p.life = p.maxLife = o.life;
    p.size0 = o.size;
    p.size1 = o.size1 ?? o.size;
    p.spin = o.spin ?? 0;
    p.gravity = o.gravity ?? 0;
    p.sprite.scale.set(o.size * (o.aspect ?? 1), o.size, 1);
    p.sprite.userData.baseOpacity = o.opacity ?? 1;
  }

  burst(pos: THREE.Vector3, color: THREE.Color | string, n: number, speed: number, size: number, life = 0.35): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(a), Math.sin(a), (Math.random() - 0.5) * 0.6).multiplyScalar(speed * (0.4 + Math.random()));
      this.emit({ tex: 'spark', pos: pos.clone(), vel: v, color, life: life * (0.6 + Math.random() * 0.6), size, size1: size * 0.3, spin: 0 });
    }
  }

  dust(x: number, color = '#b9b29a', amount = 6): void {
    for (let i = 0; i < amount; i++) {
      this.emit({
        tex: 'smoke',
        pos: new THREE.Vector3(x + (Math.random() - 0.5) * 0.5, 0.12, (Math.random() - 0.5) * 0.4),
        vel: new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.4 + Math.random() * 0.5, 0),
        color,
        life: 0.6,
        size: 0.5,
        size1: 1.3,
        additive: false,
        opacity: 0.45,
      });
    }
  }

  /** Anime-style impact: crescent flame swoosh, white jagged shards, speed lines and embers. */
  private animeImpact(ev: GameEvent, fighters: [Fighter, Fighter], pos: THREE.Vector3, heavy: boolean): void {
    const att = fighters[ev.by];
    const def = ev.target !== undefined ? fighters[ev.target] : fighters[1 - ev.by];
    const facing: 1 | -1 = def.x >= att.x ? 1 : -1;
    const color = ev.color ?? att.def.color;
    const pal = paletteFrom(color);
    const big = !!ev.moveId && /_climax$/.test(ev.moveId) || (ev.combo ?? 0) >= 6;
    const sup = big || !!ev.moveId && att.def.supers.some((m) => m.id === ev.moveId);
    this.anime.swoosh(pos, facing, color, heavy || sup, big);
    const dir = facing === 1 ? 0 : Math.PI;
    // fiery burst: an orange-yellow flash and starburst, set a little toward the attacker so the
    // struck fighter's face and body stay visible (a big disc over the target hides the reaction)
    const fire = new THREE.Vector3(pos.x - facing * 0.3, pos.y, 0.68);
    this.emit({ tex: 'glow', pos: fire, color: '#ff8a1a', life: sup ? 0.26 : heavy ? 0.16 : 0.11, size: sup ? 2.0 : heavy ? 0.7 : 0.5, size1: sup ? 3.0 : heavy ? 1.05 : 0.75, opacity: 0.75, onTop: true });
    this.emit({ tex: 'star', pos: fire.clone(), color: '#ffd23a', life: sup ? 0.2 : heavy ? 0.14 : 0.1, size: sup ? 1.4 : heavy ? 0.6 : 0.4, size1: sup ? 2.8 : heavy ? 1.2 : 0.8, spin: (Math.random() - 0.5) * 5, opacity: 0.8, onTop: true });
    // lightning bolts crackling out of the hit: supers only (on every normal they read as electric)
    const nBolt = sup ? 8 : 0;
    for (let i = 0; i < nBolt; i++) {
      const a = dir + (Math.random() - 0.5) * 2.4;
      const len = (sup ? 1.8 : heavy ? 1.3 : 0.9) * (0.6 + Math.random() * 0.6);
      const c = new THREE.Vector3(pos.x + Math.cos(a) * len * 0.5, pos.y + Math.sin(a) * len * 0.5, 0.7);
      this.emit({ tex: 'bolt', pos: c, color: Math.random() < 0.5 ? '#ffe27a' : '#ff9a2a', life: 0.13 + Math.random() * 0.08, size: len / 4, size1: len / 4.5, aspect: 4, rot: a, onTop: true });
    }
    // rocks torn out of the floor under the target: supers only (a standing punch does not break stone)
    if (!sup && heavy && def.y < 0.05) {
      // a heavy normal kicks up a low, dark puff at the target's feet instead
      for (let i = 0; i < 5; i++) {
        this.emit({ tex: 'glow', pos: new THREE.Vector3(def.x + (Math.random() - 0.5) * 0.7, 0.12, 0.45), vel: new THREE.Vector3(facing * (0.6 + Math.random() * 1.2), 0.25 + Math.random() * 0.4, 0), color: '#6f6250', life: 0.45, size: 0.35 + Math.random() * 0.2, size1: 0.7, opacity: 0.35, additive: false });
      }
    }
    if (sup) {
      const n = sup ? 14 : 8;
      for (let i = 0; i < n; i++) {
        const v = new THREE.Vector3(facing * (1 + Math.random() * 4), 3 + Math.random() * 5, (Math.random() - 0.5) * 1.5);
        this.emit({ tex: 'rock', pos: new THREE.Vector3(def.x + (Math.random() - 0.3) * 0.8 * facing, 0.15, 0.4), vel: v, color: '#ffffff', life: 0.7 + Math.random() * 0.3, size: 0.14 + Math.random() * 0.22, size1: 0.1, spin: (Math.random() - 0.5) * 14, gravity: 22, additive: false });
      }
      for (let i = 0; i < 6; i++) {
        this.emit({ tex: 'glow', pos: new THREE.Vector3(def.x + (Math.random() - 0.5) * 1.2, 0.18, 0.5), vel: new THREE.Vector3((Math.random() - 0.5) * 2, 1.5 + Math.random() * 2, 0), color: Math.random() < 0.5 ? '#ff6a10' : '#ffc23a', life: 0.4, size: 0.5 + Math.random() * 0.4, size1: 0.1, onTop: true });
      }
    }
    // long speed lines streaking through the hit
    // (normals get a couple of short, faint lines; long white dashes across the body wash it out)
    const nLine = sup ? 7 : 0;
    for (let i = 0; i < nLine; i++) {
      const a = dir + (Math.random() - 0.5) * 0.5;
      const off = new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 1.2, 0.75);
      const len = (sup ? 7 : heavy ? 2.6 : 1.8) * (0.6 + Math.random() * 0.5);
      this.emit({ tex: 'streak', pos: pos.clone().add(off), vel: new THREE.Vector3(Math.cos(a) * 14, Math.sin(a) * 14, 0), color: i % 2 ? '#ffffff' : pal.light, life: sup ? 0.16 : 0.1, size: len / 3.2 * 0.18, size1: len / 3.2 * 0.12, aspect: 18, rot: a, opacity: sup ? 1 : 0.55, onTop: true });
    }
    // embers spraying out with gravity
    const nEmber = sup ? 22 : heavy ? 14 : 7;
    for (let i = 0; i < nEmber; i++) {
      const a = dir + (Math.random() - 0.5) * 2.2;
      const sp = 3 + Math.random() * 6;
      this.emit({ tex: 'glow', pos: pos.clone().setZ(0.65), vel: new THREE.Vector3(Math.cos(a) * sp, Math.sin(a) * sp + 1.5, 0), color: Math.random() < 0.5 ? pal.light : pal.core, life: 0.35 + Math.random() * 0.3, size: 0.09 + Math.random() * 0.07, size1: 0.02, gravity: 9, onTop: true });
    }
  }

  /** One hit of Nine-Tail Eclipse: a tight star and ring in that phase's colour (ice, fire, spirit pink). */
  private eclipseHit(pos: THREE.Vector3, n: number): void {
    const c = n <= 5 ? '#fff0b0' : n <= 7 ? '#7fd6ff' : n <= 9 ? '#ff8a3a' : n <= 15 ? (n % 2 ? '#7fd6ff' : '#ff8a3a') : '#ff8ae6';
    const p = pos.clone().setZ(0.6);
    this.emit({ tex: 'glow', pos: p, color: '#ffffff', life: 0.07, size: 0.9, size1: 1.3, opacity: 0.85, onTop: true });
    this.emit({ tex: 'star', pos: p.clone(), color: c, life: 0.16, size: 0.8, size1: 2.0, spin: (Math.random() - 0.5) * 6, onTop: true });
    this.emit({ tex: 'ring', pos: p.clone(), color: c, life: 0.22, size: 0.2, size1: 2.2, onTop: true });
    this.burst(p, c, 10, 8, 0.4, 0.3);
  }

  /** Simulation events -> visuals */
  handle(ev: GameEvent, fighters: [Fighter, Fighter]): void {
    const pos = new THREE.Vector3(ev.x, ev.y, 0.35);
    const color = new THREE.Color(ev.color ?? '#ffffff');
    switch (ev.type) {
      case 'hit': {
        if (ev.vfx === 'sig') {
          // signature climaxes stage their own show: each hit is a tight flash in the move's colour
          const p = pos.clone().setZ(0.6);
          this.emit({ tex: 'glow', pos: p, color: '#ffffff', life: 0.07, size: 0.8, size1: 1.2, opacity: 0.8, onTop: true });
          this.emit({ tex: 'star', pos: p.clone(), color, life: 0.16, size: 0.7, size1: 1.8, spin: (Math.random() - 0.5) * 6, onTop: true });
          this.burst(p, color, 8, 7, 0.35, 0.3);
          break;
        }
        if (ev.vfx === 'bloodmoon') {
          // Blood Moon stages its own big moments: each blow is a tight crimson spark at the contact
          const p = pos.clone().setZ(0.6);
          this.emit({ tex: 'glow', pos: p, color: '#ffffff', life: 0.05, size: 0.45, size1: 0.7, opacity: 0.7, onTop: true });
          this.emit({ tex: 'star', pos: p.clone(), color: '#ff2b4a', life: 0.12, size: 0.5, size1: 1.2, spin: (Math.random() - 0.5) * 6, opacity: 0.8, onTop: true });
          this.burst(p, '#ff5a5a', 6, 7, 0.22, 0.2);
          break;
        }
        if (ev.vfx === 'eclipse') {
          // FOX's scripted climax has its own show (phantom arms, beam): keep each hit spark small
          this.eclipseHit(pos, ev.combo ?? 1);
          break;
        }
        const heavy = !!ev.heavy;
        const hot = ev.counterHit || ev.punish;
        const c = hot ? new THREE.Color('#ff5a3a') : color.clone().lerp(new THREE.Color('#fff6d0'), 0.35);
        const k = heavy ? 1 : 0.6;
        // a small white-hot core (3 frames) at the contact point, then a coloured starburst that
        // spins open and streaks flying out. Kept small so the struck fighter stays readable.
        this.emit({ tex: 'glow', pos, color: '#ffffff', life: 0.05, size: 0.55 * k, size1: 0.8 * k, opacity: 0.75 });
        this.emit({ tex: 'star', pos: pos.clone().setZ(0.34), color: c, life: heavy ? 0.16 : 0.12, size: 0.7 * k, size1: 1.5 * k, spin: (Math.random() - 0.5) * 4, opacity: 0.6 });
        this.emit({ tex: 'ring', pos, color: c, life: heavy ? 0.24 : 0.16, size: 0.2, size1: heavy ? 2.2 : 1.2, opacity: 0.75 });
        // fewer, smaller sparks: a cloud of big additive sparks washes the struck fighter out
        this.burst(pos, c, heavy ? 12 : 7, heavy ? 12 : 7, heavy ? 0.34 : 0.24, heavy ? 0.26 : 0.2);
        if (ev.counterHit) this.emit({ tex: 'ring', pos, color: '#ffd35a', life: 0.4, size: 0.5, size1: 4.2 });
        this.animeImpact(ev, fighters, pos, heavy);
        if (ev.vfx === 'quake') {
          // heavy impact: red damage flare on the victim, a ground shockwave, flying debris and dust
          const victim = ev.target !== undefined ? fighters[ev.target] : null;
          const body = new THREE.Vector3(victim ? victim.x : ev.x, (victim ? victim.y : 0) + 1, 0.38);
          this.emit({ tex: 'glow', pos: body, color: '#ff2a1a', life: 0.18, size: 1.2, size1: 1.9, opacity: 0.5 });
          this.emit({ tex: 'star', pos: body, color: '#ff7a2a', life: 0.16, size: 0.9, size1: 2, spin: (Math.random() - 0.5) * 8, opacity: 0.7 });
          this.emit({ tex: 'ring', pos: new THREE.Vector3(ev.x, 0.08, 0.3), color: '#ffb347', life: 0.35, size: 0.4, size1: 3.6 });
          this.burst(body, '#ff6a2a', 18, 10, 0.6, 0.35);
          this.burst(new THREE.Vector3(ev.x, 0.15, 0.3), '#8a6a48', 14, 7, 0.55, 0.4);
          this.dust(ev.x, '#9a8466', 10);
        }
        break;
      }
      case 'block':
        this.emit({ tex: 'ring', pos, color: '#8fe6ff', life: 0.22, size: 0.6, size1: 1.4 });
        this.burst(pos, '#cfefff', 8, 5, 0.35, 0.2);
        break;
      case 'armor':
        this.emit({ tex: 'ring', pos, color: '#ffd36a', life: 0.25, size: 0.8, size1: 1.8 });
        this.burst(pos, '#ffd36a', 10, 6, 0.4, 0.25);
        break;
      case 'clash':
        this.emit({ tex: 'glow', pos, color: '#ffffff', life: 0.25, size: 1.5, size1: 3 });
        this.burst(pos, '#ffffff', 26, 10, 0.5, 0.4);
        break;
      case 'counter':
        this.emit({ tex: 'ring', pos, color, life: 0.35, size: 0.4, size1: 3 });
        this.emit({ tex: 'glow', pos, color, life: 0.3, size: 2, size1: 1 });
        break;
      case 'projectile-end':
        this.emit({ tex: 'glow', pos: new THREE.Vector3(ev.x, ev.y, 0.2), color, life: 0.25, size: 1, size1: 1.8 });
        this.burst(new THREE.Vector3(ev.x, ev.y, 0.2), color, 10, 5, 0.35, 0.3);
        break;
      case 'projectile-spawn':
      case 'trap-set':
        this.emit({ tex: 'glow', pos: new THREE.Vector3(ev.x, ev.y, 0.2), color, life: 0.18, size: 0.6, size1: 1.6 });
        break;
      case 'land':
        this.dust(ev.x, '#a8a089', 4);
        break;
      case 'dash':
        this.dust(ev.x, '#a8a089', 5);
        break;
      case 'knockdown':
        this.dust(ev.x, '#a8a089', 12);
        break;
      case 'teleport':
        this.emit({ tex: 'glow', pos: new THREE.Vector3(ev.x, 1, 0.3), color, life: 0.3, size: 2.2, size1: 0.3 });
        this.burst(new THREE.Vector3(ev.x, 1, 0.3), color, 14, 4, 0.4, 0.35);
        break;
      case 'heal':
        this.emitters.push({ fighter: fighters[ev.by], frames: 40, color: new THREE.Color('#7dffb0'), kind: 'heal' });
        break;
      case 'super':
        this.emitters.push({ fighter: fighters[ev.by], frames: 70, color, kind: 'aura' });
        this.emit({ tex: 'ring', pos: new THREE.Vector3(fighters[ev.by].x, 1, 0.3), color, life: 0.6, size: 0.5, size1: 5 });
        break;
      case 'max-mode': {
        const f = fighters[ev.by];
        this.emitters = this.emitters.filter((e) => !(e.kind === 'max' && e.fighter === f));
        this.emitters.push({ fighter: f, frames: 1e6, color: new THREE.Color('#ffc23a'), kind: 'max' });
        const c = new THREE.Vector3(f.x, 1, 0.3);
        this.emit({ tex: 'glow', pos: c, color: '#fff2c0', life: 0.35, size: 2, size1: 5 });
        this.emit({ tex: 'ring', pos: c, color: '#ffc23a', life: 0.6, size: 0.5, size1: 6 });
        this.emit({ tex: 'ring', pos: c, color: '#ff5a3a', life: 0.8, size: 0.3, size1: 8 });
        this.burst(c, '#ffd36a', 30, 9, 0.5, 0.5);
        break;
      }
      case 'guard-cancel':
        this.emit({ tex: 'ring', pos: new THREE.Vector3(ev.x, 1, 0.3), color: '#eaf2ff', life: 0.3, size: 0.4, size1: 2.6 });
        this.burst(new THREE.Vector3(ev.x, 1, 0.3), '#eaf2ff', 14, 6, 0.4, 0.3);
        break;
      case 'move-start':
        if (ev.ex) {
          const f = fighters[ev.by];
          this.emit({ tex: 'star', pos: new THREE.Vector3(f.x, f.y + 1.1, 0.4), color: '#4fd8ff', life: 0.25, size: 1, size1: 3.2, spin: 3 });
          this.emitters.push({ fighter: f, frames: 24, color: new THREE.Color('#4fd8ff'), kind: 'aura' });
        }
        if (ev.vfx === 'trail' || ev.vfx === 'arc' || ev.vfx === 'kitsune' || ev.vfx === 'moon') this.emitters.push({ fighter: fighters[ev.by], frames: 26, color, kind: 'trail' });
        if (ev.vfx === 'aura' || ev.vfx === 'charge' || ev.vfx === 'wind' || ev.vfx === 'sparks') this.emitters.push({ fighter: fighters[ev.by], frames: 14, color, kind: 'aura' });
        if (ev.vfx === 'afterimage') this.burst(new THREE.Vector3(fighters[ev.by].x, 1, 0.2), color, 12, 3, 0.5, 0.4);
        break;
      case 'ko':
        this.emit({ tex: 'glow', pos, color: '#ffffff', life: 0.6, size: 3, size1: 8 });
        this.emit({ tex: 'star', pos, color: '#ffffff', life: 0.5, size: 2, size1: 7, spin: 1.5 });
        this.emit({ tex: 'ring', pos, color: '#ffcf6a', life: 0.8, size: 0.5, size1: 9 });
        this.emit({ tex: 'ring', pos, color: color, life: 1, size: 0.5, size1: 12 });
        this.burst(pos, '#ffffff', 40, 14, 0.9, 0.7);
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------- projectiles */

  private projectileVisual(p: Projectile): { obj: THREE.Object3D; spin: THREE.Object3D | null } {
    const color = new THREE.Color(p.spec.color);
    const g = new THREE.Group();
    const glow = (s: number, c = color) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture('glow'), color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.scale.setScalar(s);
      return sp;
    };
    const emissive = (c: THREE.ColorRepresentation, e = 1.5) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: e, roughness: 0.4 });
    let spin: THREE.Object3D | null = null;
    const w = p.spec.w;
    const h = p.spec.h;
    switch (p.spec.visual) {
      case 'bolt': {
        const core = glow(h * 1.6, new THREE.Color('#ffffff'));
        const outer = glow(w * 2.2);
        outer.scale.set(w * 2.6, h * 1.8, 1);
        g.add(outer, core);
        break;
      }
      case 'feather':
      case 'crow': {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture(p.spec.visual === 'crow' ? 'crow' : 'feather'), color: p.spec.visual === 'crow' ? new THREE.Color('#1a0f2a') : color, transparent: true, depthWrite: false }));
        sp.scale.set(w * 1.5, w * 1.5, 1);
        g.add(glow(w * 1.8), sp);
        spin = p.spec.visual === 'feather' ? sp : null;
        break;
      }
      case 'lantern': {
        const body = new THREE.Mesh(this.geo.box, emissive('#ffcf4a', 2));
        body.scale.set(0.22, 0.32, 0.22);
        g.add(body, glow(1.0));
        spin = body;
        break;
      }
      case 'shell': {
        const m = new THREE.Mesh(this.geo.sphere, new THREE.MeshStandardMaterial({ color: '#3b4a20', emissive: color, emissiveIntensity: 0.6, roughness: 0.5, metalness: 0.3 }));
        m.scale.set(w * 0.9, h * 0.8, w * 0.9);
        g.add(m, glow(w * 1.8));
        spin = m;
        break;
      }
      case 'sig_geyser':
      case 'sig_lance':
      case 'sig_crescent':
        // drawn by SignatureFx
        break;
      case 'sig_prism':
      case 'dart':
      case 'arrow':
      case 'arrow_up':
      case 'arrow_down': {
        const shaft = new THREE.Mesh(this.geo.cyl, emissive(p.spec.visual === 'dart' ? '#e8ffff' : '#d9c79a', 0.6));
        shaft.rotation.z = Math.PI / 2;
        shaft.scale.set(1, Math.max(0.35, w * 0.9), 1);
        const head = new THREE.Mesh(this.geo.cone, emissive(color, 2));
        head.rotation.z = -Math.PI / 2;
        head.position.x = Math.max(0.35, w * 0.9) / 2;
        const trail = glow(0.6);
        trail.scale.set(w * 1.6, 0.25, 1);
        trail.position.x = -w * 0.3;
        g.add(trail, shaft, head);
        break;
      }
      case 'wave':
      case 'wave_red': {
        const m = new THREE.Mesh(this.geo.dome, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        m.scale.set(w * 1.2, h * 1.6, 0.9);
        m.position.y = -h / 2;
        g.add(m, glow(h * 1.6));
        spin = m;
        break;
      }
      case 'gale': {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture('swirl'), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        sp.scale.setScalar(w * 1.8);
        g.add(sp, glow(w * 1.4));
        spin = sp;
        break;
      }
      case 'tornado': {
        const m = new THREE.Mesh(this.geo.tornado, new THREE.MeshBasicMaterial({ map: this.texture('swirl'), color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        m.scale.set(w, h, w);
        g.add(m, glow(w * 2));
        spin = m;
        break;
      }
      case 'snare': {
        const m = new THREE.Mesh(this.geo.torus, emissive('#8a8a8a', 0.3));
        m.rotation.x = Math.PI / 2;
        m.scale.setScalar(w * 1.4);
        const tell = glow(0.5, new THREE.Color('#ff6a2a'));
        tell.position.y = 0.1;
        g.add(m, tell);
        break;
      }
      default:
        g.add(glow(Math.max(w, h) * 1.6));
    }
    return { obj: g, spin };
  }

  syncProjectiles(list: readonly Projectile[], dt: number): void {
    this.signature.setProjectiles(list);
    const seen = new Set<number>();
    for (const p of list) {
      seen.add(p.id);
      let v = this.projectiles.get(p.id);
      if (!v) {
        const made = this.projectileVisual(p);
        v = { ...made, color: new THREE.Color(p.spec.color), kind: p.spec.visual };
        this.projectiles.set(p.id, v);
        this.group.add(v.obj);
      }
      v.obj.position.set(p.x, p.y, 0.15);
      const ang = Math.atan2(p.vy, p.vx === 0 ? p.facing * 0.001 : p.vx);
      if (v.kind.startsWith('arrow') || v.kind === 'sig_prism' || v.kind === 'dart' || v.kind === 'bolt') v.obj.rotation.z = ang;
      if (v.spin) {
        if (v.kind === 'tornado' || v.kind === 'wave' || v.kind === 'wave_red') v.spin.rotation.y += dt * 8;
        else v.spin.rotation.z += dt * 10 * -p.facing;
      }
      // trail particles
      if (Math.random() < 0.6 && !p.spec.trap && !/^sig_(geyser|lance|crescent)$/.test(p.spec.visual)) {
        this.emit({ tex: 'glow', pos: new THREE.Vector3(p.x - p.vx * 2, p.y + (Math.random() - 0.5) * p.spec.h * 0.5, 0.1), color: v.color, life: 0.25, size: p.spec.h * 0.8, size1: 0.05, opacity: 0.7 });
      }
    }
    for (const [id, v] of this.projectiles) {
      if (!seen.has(id)) {
        v.obj.removeFromParent();
        v.obj.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.material) (m.material as THREE.Material).dispose();
        });
        this.projectiles.delete(id);
      }
    }
  }

  /* ------------------------------------------------------------ update */

  update(dt: number, fighters?: readonly Fighter[]): void {
    if (fighters) {
      this.anime.update(dt, fighters);
      this.eclipse.update(dt, fighters);
      this.signature.update(dt, fighters);
      this.bloodMoon.update(dt, fighters);
    }
    for (const p of this.pool) {
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        p.sprite.visible = false;
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      p.vel.y -= p.gravity * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - dt * 3);
      const sz = p.size0 + (p.size1 - p.size0) * t;
      p.sprite.scale.set(sz * (p.sprite.userData.aspect as number), sz, 1);
      const m = p.sprite.material as THREE.SpriteMaterial;
      m.opacity = (p.sprite.userData.baseOpacity as number) * (1 - t);
      m.rotation += p.spin * dt;
    }
    for (const e of this.emitters) {
      e.frames--;
      const f = e.fighter;
      const h = f.def.stats.height;
      if (e.kind === 'aura') {
        for (let i = 0; i < 2; i++)
          this.emit({ tex: 'glow', pos: new THREE.Vector3(f.x + (Math.random() - 0.5) * 0.8, f.y + Math.random() * h, (Math.random() - 0.5) * 0.6), vel: new THREE.Vector3(0, 1.5 + Math.random(), 0), color: e.color, life: 0.5, size: 0.35, size1: 0.05 });
      } else if (e.kind === 'trail') {
        this.emit({ tex: 'glow', pos: new THREE.Vector3(f.x, f.y + h * (0.3 + Math.random() * 0.5), 0.1), color: e.color, life: 0.35, size: 0.7, size1: 0.1, opacity: 0.6 });
      } else if (e.kind === 'max') {
        if (f.maxMode <= 0) { e.frames = 0; continue; }
        // flickering gold flames rising off the fighter for the whole of MAX Mode
        this.emit({ tex: 'glow', pos: new THREE.Vector3(f.x + (Math.random() - 0.5) * 0.9, f.y + Math.random() * h * 0.9, (Math.random() - 0.5) * 0.5), vel: new THREE.Vector3(0, 2 + Math.random() * 1.5, 0), color: Math.random() < 0.3 ? '#ff5a3a' : e.color, life: 0.5, size: 0.62, size1: 0.06, opacity: 0.9 });
      } else if (e.kind === 'heal') {
        if (Math.random() < 0.5)
          this.emit({ tex: 'cross', pos: new THREE.Vector3(f.x + (Math.random() - 0.5) * 0.8, f.y + Math.random() * h, 0.4), vel: new THREE.Vector3(0, 1.2, 0), color: e.color, life: 0.8, size: 0.2, size1: 0.12 });
      }
    }
    this.emitters = this.emitters.filter((e) => e.frames > 0);
  }

  /** Debug overlay: hurtboxes (blue), hitboxes (red), projectile boxes (yellow). */
  drawHitboxes(fighters: [Fighter, Fighter], projectiles: readonly Projectile[]): void {
    this.hitboxGroup.clear();
    if (!this.showHitboxes) return;
    const add = (r: { x0: number; y0: number; x1: number; y1: number }, color: number) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(r.x0, r.y0, 0.5),
        new THREE.Vector3(r.x1, r.y0, 0.5),
        new THREE.Vector3(r.x1, r.y1, 0.5),
        new THREE.Vector3(r.x0, r.y1, 0.5),
        new THREE.Vector3(r.x0, r.y0, 0.5),
      ]);
      this.hitboxGroup.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color, depthTest: false })));
    };
    for (const f of fighters) {
      for (const r of f.hurtboxes()) add(r, 0x3fa9ff);
      for (const r of f.activeHitboxes()) add(r, 0xff3344);
    }
    for (const p of projectiles) add(p.rect(), 0xffdd33);
  }

  clear(): void {
    this.anime.clear();
    this.eclipse.clear();
    this.signature.clear();
    this.bloodMoon.clear();
    for (const p of this.pool) {
      p.alive = false;
      p.sprite.visible = false;
    }
    this.emitters = [];
    for (const v of this.projectiles.values()) v.obj.removeFromParent();
    this.projectiles.clear();
  }

  dispose(): void {
    this.clear();
    this.anime.dispose();
    this.eclipse.dispose();
    this.signature.dispose();
    this.bloodMoon.dispose();
    for (const t of this.textures.values()) t.dispose();
    for (const g of Object.values(this.geo)) g.dispose();
    for (const m of this.materialsByTex.values()) m.dispose();
    this.group.removeFromParent();
  }
}
