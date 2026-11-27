import * as THREE from 'three';
import type { Fighter } from '../characters/fighter';
import type { FighterView } from '../characters/character-view';

/*
 * Anime-style fight effects (painted, hand-drawn look):
 *  - a ragged flame ribbon trailing the striking fist or foot during every attack
 *  - a crescent flame swoosh sweeping through the opponent on each hit
 * Colours come from each fighter's own colour. Purely cosmetic.
 */

/** Deterministic small random generator so painted textures look the same every run. */
function rng(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}

export interface Palette {
  dark: string;
  mid: string;
  light: string;
  core: string;
}

/** Four painted tones from one character colour: deep shadow, the colour itself, a bright tone and a near-white core. */
export function paletteFrom(color: string): Palette {
  const c = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  const tone = (dh: number, s: number, l: number) => '#' + new THREE.Color().setHSL((hsl.h + dh + 1) % 1, Math.min(1, s), l).getHexString();
  // like real fire: shadows shift warmer (toward red), highlights toward yellow-white
  return {
    dark: tone(-0.05, hsl.s * 1.1 + 0.25, 0.32),
    mid: tone(-0.02, hsl.s * 1.05 + 0.15, 0.5),
    light: tone(0.03, hsl.s * 0.95 + 0.1, 0.66),
    core: tone(0.05, hsl.s * 0.6 + 0.2, 0.9),
  };
}

/**
 * A torn, painted flame band, 512 x 128. u (x) runs from the tail (0) to the head (1), v (y) across it.
 * Layers from the outside in: deep shadow, colour, bright tone, white-hot core, with flame licks
 * flicking back off the edges and loose flecks breaking off the tail.
 */
export function flameTexture(p: Palette, seed: number): THREE.CanvasTexture {
  const W = 512;
  const H = 128;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const r = rng(seed);
  const band = (color: string, scale: number, jag: number) => {
    const top: Array<[number, number]> = [];
    const bot: Array<[number, number]> = [];
    for (let x = 0; x <= W; x += 8) {
      const u = x / W;
      // the band only fills ~60% of the height so the ragged licks have room around it
      const hw = (H / 2) * 0.58 * scale * (0.1 + 0.9 * Math.pow(u, 0.7)) * (0.85 + 0.15 * Math.sin(u * 19));
      // flame licks: occasional long spikes pulled back toward the tail
      const lickT = r() < 0.25 ? jag * 3.2 : jag;
      const lickB = r() < 0.25 ? jag * 3.2 : jag;
      top.push([x - (lickT > jag ? 14 : 0), H / 2 - hw - r() * lickT]);
      bot.push([x - (lickB > jag ? 14 : 0), H / 2 + hw + r() * lickB]);
    }
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(top[0][0], top[0][1]);
    for (const [x, y] of top) g.lineTo(x, y);
    for (let i = bot.length - 1; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1]);
    g.closePath();
    g.fill();
  };
  g.filter = 'blur(1.2px)';
  band(p.dark, 1, 9);
  band(p.mid, 0.82, 6);
  band(p.light, 0.55, 5);
  band(p.core, 0.26, 3);
  g.filter = 'none';
  // flecks breaking off the tail
  for (let i = 0; i < 46; i++) {
    const x = Math.pow(r(), 1.6) * W * 0.55;
    const y = H / 2 + (r() - 0.5) * H * 0.85;
    const s = 2 + r() * 7;
    g.fillStyle = r() < 0.5 ? p.mid : p.light;
    g.beginPath();
    g.moveTo(x, y - s);
    g.lineTo(x + s * 1.8, y);
    g.lineTo(x, y + s * 0.6);
    g.lineTo(x - s, y);
    g.closePath();
    g.fill();
  }
  // dry-brush streaks running along the flame (darker and lighter strokes)
  for (let i = 0; i < 18; i++) {
    const y = H / 2 + (r() - 0.5) * H * 0.62;
    const x0 = W * (0.1 + r() * 0.5);
    const len = W * (0.15 + r() * 0.4);
    g.strokeStyle = r() < 0.55 ? p.dark : p.core;
    g.globalAlpha = 0.35 + r() * 0.4;
    g.lineWidth = 1 + r() * 3;
    g.beginPath();
    g.moveTo(x0, y);
    g.quadraticCurveTo(x0 + len / 2, y + (r() - 0.5) * 8, x0 + len, y + (r() - 0.5) * 6);
    g.stroke();
  }
  g.globalAlpha = 1;
  // fade in from the tail
  g.globalCompositeOperation = 'destination-in';
  const fade = g.createLinearGradient(0, 0, W, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.3, 'rgba(0,0,0,0.85)');
  fade.addColorStop(0.55, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = fade;
  g.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  // premultiplied alpha: no dark fringes where the paint meets transparency
  t.premultiplyAlpha = true;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * Glowing energy band for additive blending (black = invisible), 512 x 128: a white-hot core, the
 * fighter's colour around it, thin bright streaks running along it and sparks crackling off the
 * edges. u (x) runs from the tail (0) to the head (1).
 */
function energyTexture(color: string, seed: number): THREE.CanvasTexture {
  const W = 512;
  const H = 128;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const r = rng(seed);
  const p = paletteFrom(color);
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  const across = g.createLinearGradient(0, 0, 0, H);
  across.addColorStop(0, 'rgba(0,0,0,0)');
  across.addColorStop(0.18, p.dark);
  across.addColorStop(0.36, p.mid);
  across.addColorStop(0.47, p.light);
  across.addColorStop(0.5, '#ffffff');
  across.addColorStop(0.53, p.light);
  across.addColorStop(0.64, p.mid);
  across.addColorStop(0.82, p.dark);
  across.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = across;
  g.fillRect(0, 0, W, H);
  // streaks along the band
  for (let i = 0; i < 26; i++) {
    const y = H * (0.2 + r() * 0.6);
    const x0 = r() * W * 0.6;
    g.strokeStyle = r() < 0.5 ? '#ffffff' : p.light;
    g.globalAlpha = 0.25 + r() * 0.5;
    g.lineWidth = 1 + r() * 2.5;
    g.beginPath();
    g.moveTo(x0, y);
    g.lineTo(x0 + W * (0.2 + r() * 0.5), y + (r() - 0.5) * 4);
    g.stroke();
  }
  // crackling sparks off the edges
  g.strokeStyle = p.light;
  for (let i = 0; i < 14; i++) {
    let x = W * (0.3 + r() * 0.7);
    let y = r() < 0.5 ? H * 0.2 : H * 0.8;
    const dir = y < H / 2 ? -1 : 1;
    g.globalAlpha = 0.6 + r() * 0.4;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += (r() - 0.6) * 22;
      y += dir * (3 + r() * 6);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
  // fade in from the tail (multiply toward black)
  g.globalCompositeOperation = 'multiply';
  const fade = g.createLinearGradient(0, 0, W, 0);
  fade.addColorStop(0, '#000');
  fade.addColorStop(0.35, '#777');
  fade.addColorStop(0.7, '#fff');
  fade.addColorStop(1, '#fff');
  g.fillStyle = fade;
  g.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A triangle-strip ribbon through a list of points, widened in the screen (XY) plane. */
class Ribbon {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos: Float32Array;
  private readonly uv: Float32Array;
  readonly mat: THREE.MeshBasicMaterial;

  constructor(private readonly max: number, map: THREE.Texture) {
    this.pos = new Float32Array(max * 2 * 3);
    this.uv = new Float32Array(max * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < max - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }

  /** points ordered tail -> head; widths per point (metres) */
  set(points: THREE.Vector3[], widths: number[]): void {
    const n = Math.min(points.length, this.max);
    if (n < 2) {
      this.mesh.visible = false;
      return;
    }
    const d = new THREE.Vector2();
    for (let i = 0; i < n; i++) {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(n - 1, i + 1)];
      d.set(b.x - a.x, b.y - a.y);
      if (d.lengthSq() < 1e-8) d.set(1, 0);
      d.normalize();
      const nx = -d.y;
      const ny = d.x;
      const w = widths[i] / 2;
      const p = points[i];
      this.pos.set([p.x + nx * w, p.y + ny * w, p.z, p.x - nx * w, p.y - ny * w, p.z], i * 6);
      const u = i / (n - 1);
      this.uv.set([u, 1, u, 0], i * 4);
    }
    this.geo.setDrawRange(0, (n - 1) * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.uv.needsUpdate = true;
    this.geo.computeBoundingSphere();
    this.mesh.visible = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

interface Trail {
  ribbon: Ribbon;
  samples: Array<{ p: THREE.Vector3; age: number }>;
  width: number;
}

interface Swoosh {
  ribbon: Ribbon;
  /** horizontal stretch of the arc (the reference arcs are wide ellipses) */
  sx: number;
  delay: number;
  center: THREE.Vector3;
  radius: number;
  a0: number;
  a1: number;
  width: number;
  life: number;
  maxLife: number;
}

const TRAIL_SECONDS = 0.2;
const TRAIL_SAMPLES = 24;

export class AnimeFx {
  private readonly textures = new Map<string, THREE.CanvasTexture>();
  private readonly trails = new Map<FighterView, Trail>();
  private swooshes: Swoosh[] = [];
  private views: FighterView[] = [];
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly group: THREE.Group) {}

  private tex(color: string, seed: number): THREE.CanvasTexture {
    const key = `${color}|${seed}`;
    let t = this.textures.get(key);
    if (!t) {
      t = energyTexture(color, seed);
      this.textures.set(key, t);
    }
    return t;
  }

  setViews(views: FighterView[]): void {
    this.views = views;
    for (const v of views) {
      if (this.trails.has(v)) continue;
      const ribbon = new Ribbon(TRAIL_SAMPLES, this.tex(v.def.color, 11 + v.def.id.length));
      this.group.add(ribbon.mesh);
      this.trails.set(v, { ribbon, samples: [], width: 0.3 });
    }
  }

  /** The striking end (fist or foot) of an attacking fighter: whichever is furthest toward the opponent. */
  private strikePoint(v: FighterView, f: Fighter, out: THREE.Vector3): boolean {
    const anim = f.move?.data.anim ?? '';
    const kick = /(^|_)(l|m|h)k$|kick|sweep|cr_lk|cr_mk|cr_hk|hop|flurry|wheel|cartwheel|storm/.test(anim) || /K$/.test(f.move?.data.id ?? '');
    const toes = ['LeftToeBase', 'RightToeBase'].filter((n) => v.rig.bones.has(n));
    const names = kick ? (toes.length ? toes : ['Foot_L', 'Foot_R']) : ['Hand_L', 'Hand_R'];
    let best = -Infinity;
    let found = false;
    for (const n of names) {
      const b = v.rig.bones.get(n);
      if (!b) continue;
      b.getWorldPosition(this.tmp);
      const s = this.tmp.x * f.facing;
      if (s > best) {
        best = s;
        out.copy(this.tmp);
        found = true;
      }
    }
    return found;
  }

  /** Called each render frame after the fighter views have posed their models. */
  update(dt: number, fighters: readonly Fighter[]): void {
    this.views.forEach((v, i) => {
      const f = fighters[i];
      const tr = this.trails.get(v);
      if (!tr || !f) return;
      for (const s of tr.samples) s.age += dt;
      const m = f.state === 'attack' ? f.move : null;
      if (m) {
        const d = m.data;
        const live = m.frame >= d.startup - 3 && m.frame <= d.startup + d.active + 2;
        // (Blood Moon is a fist fight on camera: no blade ribbons over it)
        if (live && d.category !== 'throw' && d.vfx !== 'bloodmoon' && this.strikePoint(v, f, this.tmp)) {
          const p = this.tmp.clone();
          p.z += 0.15;
          const last = tr.samples[tr.samples.length - 1];
          if (!last || last.p.distanceToSquared(p) > 1e-5) tr.samples.push({ p, age: 0 });
          const tier = d.tier ?? (d.category === 'normal' ? 2 : 3);
          tr.width = d.category === 'super' ? 0.95 : tier >= 3 ? 0.75 : tier === 2 ? 0.58 : 0.44;
        }
      }
      tr.samples = tr.samples.filter((s) => s.age < TRAIL_SECONDS).slice(-TRAIL_SAMPLES);
      if (tr.samples.length < 2) {
        tr.ribbon.mesh.visible = false;
        return;
      }
      const pts = tr.samples.map((s) => s.p);
      const n = pts.length;
      const widths = tr.samples.map((s, k) => tr.width * (0.25 + 0.75 * (k / (n - 1))) * (1 - (s.age / TRAIL_SECONDS) * 0.5));
      tr.ribbon.set(pts, widths);
      const newest = tr.samples[n - 1].age;
      tr.ribbon.mat.opacity = Math.max(0, 1 - newest / TRAIL_SECONDS);
    });

    for (const s of this.swooshes) {
      if (s.delay > 0) {
        s.delay -= dt;
        s.ribbon.mesh.visible = false;
        continue;
      }
      s.life -= dt;
      const t = 1 - s.life / s.maxLife;
      // the head sweeps round quickly, then the tail chases it
      const head = Math.min(1, t / 0.35);
      const tail = Math.max(0, (t - 0.3) / 0.7);
      const steps = 22;
      const pts: THREE.Vector3[] = [];
      const ws: number[] = [];
      for (let k = 0; k < steps; k++) {
        const q = tail + (head - tail) * (k / (steps - 1));
        const a = s.a0 + (s.a1 - s.a0) * q;
        pts.push(new THREE.Vector3(s.center.x + Math.cos(a) * s.radius * s.sx, s.center.y + Math.sin(a) * s.radius * 0.55, s.center.z));
        ws.push(s.width * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, (k / (steps - 1)) * 0.9 + 0.1))));
      }
      if (head - tail < 0.02) s.ribbon.mesh.visible = false;
      else s.ribbon.set(pts, ws);
      s.ribbon.mat.opacity = Math.min(1, s.life / (s.maxLife * 0.35));
    }
    for (const s of this.swooshes) {
      if (s.life <= 0) {
        s.ribbon.mesh.removeFromParent();
        s.ribbon.dispose();
      }
    }
    this.swooshes = this.swooshes.filter((s) => s.life > 0);
  }

  /** Wide glowing energy arcs sweeping from behind the attacker round into the hit point. */
  swoosh(contact: THREE.Vector3, facing: 1 | -1, color: string, heavy: boolean, big = false): void {
    if (this.swooshes.length > 12) return;
    const radius = big ? 1.5 : heavy ? 1.2 : 0.85;
    const sx = big ? 1.9 : heavy ? 1.7 : 1.5;
    // ellipse centred behind the hit point; the arc ends just past the target
    const center = new THREE.Vector3(contact.x - facing * radius * sx * 0.9, contact.y + radius * 0.05, 0.6);
    const a0 = facing === 1 ? 2.5 : Math.PI - 2.5;
    const a1 = facing === 1 ? -0.25 : Math.PI + 0.25;
    const layers = big ? 3 : 2;
    for (let k = 0; k < layers; k++) {
      const ribbon = new Ribbon(22, this.tex(color, 77 + k));
      this.group.add(ribbon.mesh);
      const f = [1, 0.8, 1.18][k];
      this.swooshes.push({
        ribbon,
        center,
        radius: radius * f,
        sx,
        delay: k * 0.025,
        a0,
        a1,
        width: (big ? 1.0 : heavy ? 0.5 : 0.38) * (k === 0 ? 1 : 0.55),
        // short for normals: a crescent that lingers reads as a laser, not a blow
        life: big ? 0.45 : heavy ? 0.09 : 0.07,
        maxLife: big ? 0.45 : heavy ? 0.09 : 0.07,
      });
    }
  }

  clear(): void {
    for (const t of this.trails.values()) {
      t.samples = [];
      t.ribbon.mesh.visible = false;
    }
    for (const s of this.swooshes) {
      s.ribbon.mesh.removeFromParent();
      s.ribbon.dispose();
    }
    this.swooshes = [];
  }

  dispose(): void {
    this.clear();
    for (const t of this.trails.values()) {
      t.ribbon.mesh.removeFromParent();
      t.ribbon.dispose();
    }
    this.trails.clear();
    for (const t of this.textures.values()) t.dispose();
  }
}
