import * as THREE from 'three';
import type { Fighter } from '../characters/fighter';
import type { FighterLook } from '../characters/character-view';
import { BLOOD_MOON } from '../data/characters/null';
import { assetUrl } from '../engine/asset-loader';
import { NOISE, type EmitFn } from './eclipse-fx';

/**
 * NULL's climax, Blood Moon, staged after the user's reference animation:
 *
 *   seize      NULL grabs the opponent; the world drains to a blood-red night (a huge moon, clouds)
 *   blows      body hooks and a flurry, filmed close from behind the victim, then from the side
 *   wind-up    his right fist charges until it blazes like a rocket; the floor cracks red under him
 *   blackout   a cut to black
 *   lunge      the rocket fist lands; the opponent is flung the length of the world
 *   flight     the camera follows them tumbling through the air
 *   wall       they smash into a stone wall, crack it, and slide down to sit against it
 *   look back  over NULL's shoulder: the wall far away, the opponent slumped at its foot
 *
 * Everything is a function of NULL's move frame (hit-stop, slow motion and the test hold scrub it
 * for free). The flight and the wall are visual only: the simulation keeps the opponent held in
 * front of NULL, and the last hit puts them down there when the world comes back.
 * The climax drives the camera (`shot`), restyles the fighters (`looks`: offsets and a roll) and asks
 * the fight scene to hide the arena while its own world is up (`hideArena`).
 */

/** how far the wall stands from NULL (m) */
export const WALL_DIST = 13;

const SKY_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform vec3 uMoon;
varying vec3 vDir;
${NOISE}
float fbm2(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += vnoise(p) * a; p = p * 2.03 + 7.1; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(vec3(0.32, 0.03, 0.04), vec3(0.03, 0.01, 0.02), pow(h, 0.55));
  // the blood moon: a disc with dark maria, a red halo and a wide glow
  float m = dot(d, normalize(uMoon));
  float disc = smoothstep(0.9935, 0.9945, m);
  float maria = fbm2(d * 38.0);
  vec3 moon = mix(vec3(1.0, 0.36, 0.22), vec3(0.62, 0.08, 0.06), smoothstep(0.42, 0.66, maria));
  col += vec3(1.0, 0.18, 0.1) * (pow(max(m, 0.0), 220.0) * 0.9 + pow(max(m, 0.0), 18.0) * 0.28);
  col = mix(col, moon, disc);
  // clouds drifting across the moon: dark bodies, lit red at their edges
  vec2 uv = d.xz / (d.y + 0.25);
  float c = fbm2(vec3(uv * 1.3 + vec2(uTime * 0.03, 0.0), uTime * 0.02));
  float cloud = smoothstep(0.48, 0.72, c) * smoothstep(0.02, 0.25, d.y);
  float edge = smoothstep(0.48, 0.56, c) - smoothstep(0.56, 0.72, c);
  col = mix(col, vec3(0.05, 0.01, 0.02) + vec3(0.9, 0.15, 0.08) * edge * pow(max(m, 0.0), 6.0) * 1.6, cloud * 0.85);
  gl_FragColor = vec4(col, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const JET_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
varying vec2 vUv;
${NOISE}
void main() {
  // a cone of fire: v = 0 at the fist, 1 at the tail; u around the cone
  float v = vUv.y;
  float n = vnoise(vec3(vUv.x * 9.0, v * 6.0 - uTime * 14.0, uTime * 3.0));
  float core = smoothstep(1.0, 0.0, v) * (0.55 + 0.45 * n);
  float a = core * uAmt * smoothstep(0.0, 0.08, v + 0.04);
  vec3 col = mix(vec3(1.0, 0.95, 0.85), mix(vec3(1.0, 0.25, 0.12), vec3(0.45, 0.02, 0.05), v), smoothstep(0.0, 0.35, v));
  gl_FragColor = vec4(col * a, a);
}`;

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function rand(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** rough castle stone, drawn once */
function stoneTexture(): THREE.CanvasTexture {
  return canvasTex(512, 512, (g) => {
    const r = rand(5);
    g.fillStyle = '#2a2224';
    g.fillRect(0, 0, 512, 512);
    const rows = 8;
    for (let y = 0; y < rows; y++) {
      const off = (y % 2) * 32;
      for (let x = -1; x < 5; x++) {
        const l = 34 + r() * 22;
        g.fillStyle = `rgb(${l + 10},${l},${l + 2})`;
        g.fillRect(x * 128 + off + 3, y * 64 + 3, 122, 58);
        for (let k = 0; k < 30; k++) {
          g.fillStyle = `rgba(0,0,0,${r() * 0.25})`;
          g.fillRect(x * 128 + off + r() * 120, y * 64 + r() * 58, 2 + r() * 8, 2 + r() * 6);
        }
      }
    }
  });
}

/** radiating cracks with a red glow at the core (drawn on black for the glow, alpha for the dark) */
function crackTexture(): THREE.CanvasTexture {
  return canvasTex(512, 512, (g) => {
    const r = rand(17);
    g.translate(256, 256);
    const grd = g.createRadialGradient(0, 0, 4, 0, 0, 150);
    grd.addColorStop(0, 'rgba(10,2,4,0.95)');
    grd.addColorStop(0.5, 'rgba(10,2,4,0.55)');
    grd.addColorStop(1, 'rgba(10,2,4,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, 150, 0, Math.PI * 2);
    g.fill();
    g.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      let a = (i / 16) * Math.PI * 2 + r() * 0.3;
      let x = 0;
      let y = 0;
      g.beginPath();
      g.moveTo(0, 0);
      const len = 120 + r() * 120;
      for (let d = 0; d < len; d += 18) {
        a += (r() - 0.5) * 0.5;
        x += Math.cos(a) * 18;
        y += Math.sin(a) * 18;
        g.lineTo(x, y);
      }
      g.strokeStyle = 'rgba(5,0,2,0.95)';
      g.lineWidth = 7 - (i % 3) * 1.5;
      g.stroke();
      g.strokeStyle = 'rgba(255,60,40,0.55)';
      g.lineWidth = 1.6;
      g.stroke();
    }
  });
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ramp = (f: number, a: number, b: number) => clamp01((f - a) / (b - a));
const ease = (t: number) => t * t * (3 - 2 * t);

export interface Shot {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
}

export class BloodMoonFx {
  private readonly root = new THREE.Group();
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly sky: THREE.Mesh;
  private readonly floorMat = new THREE.MeshStandardMaterial({ color: 0x150608, roughness: 0.32, metalness: 0.35, transparent: true, opacity: 0 });
  private readonly floor: THREE.Mesh;
  private readonly crackFloorMat: THREE.MeshBasicMaterial;
  private readonly crackFloor: THREE.Mesh;
  private readonly wall = new THREE.Group();
  private readonly crackWallMat: THREE.MeshBasicMaterial;
  private readonly crackWall: THREE.Mesh;
  private readonly jetMat: THREE.ShaderMaterial;
  private readonly jet: THREE.Mesh;
  private readonly moonLight = new THREE.DirectionalLight(0xff5a48, 0);
  private readonly fill = new THREE.HemisphereLight(0x6a1c28, 0x060203, 0);
  private readonly rim = new THREE.DirectionalLight(0xffb0a0, 0);
  private readonly wallLight = new THREE.PointLight(0xff6a50, 0, 12, 1.2);
  private readonly disposables: Array<{ dispose(): void }> = [];
  private overlay: HTMLElement | null = null;
  private time = 0;
  private lastFrame = -1;
  private shakeAmt = 0;
  private wallX = 0;
  private dir: 1 | -1 = 1;
  /** how each fighter is restyled this frame */
  readonly looks: [FighterLook | null, FighterLook | null] = [null, null];
  /** the camera for this frame (null = the normal fight camera) */
  shot: Shot | null = null;
  /** the climax's own world is up: the arena should be hidden */
  hideArena = false;
  /** where a fighter's right hand is (set by the fight scene) */
  handPos: (i: number) => THREE.Vector3 | null = () => null;
  onCue: (kind: 'shake' | 'punch', amount: number) => void = () => undefined;

  constructor(group: THREE.Group, private readonly emit: EmitFn) {
    this.root.name = 'blood-moon-fx';
    this.root.visible = false;
    group.add(this.root);
    const track = <T extends { dispose(): void }>(x: T) => (this.disposables.push(x), x);
    this.skyMat = track(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        fog: false,
        uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uMoon: { value: new THREE.Vector3(0.6, 0.32, -0.73) } },
        vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: SKY_FRAG,
      }),
    );
    this.sky = new THREE.Mesh(track(new THREE.SphereGeometry(60, 48, 24)), this.skyMat);
    this.sky.renderOrder = -2;
    this.floor = new THREE.Mesh(track(new THREE.CircleGeometry(58, 48)), track(this.floorMat));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = 0.006;
    this.floor.receiveShadow = true;
    // the floor cracks under NULL while the fist charges
    this.crackFloorMat = track(new THREE.MeshBasicMaterial({ map: track(crackTexture()), transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.crackFloor = new THREE.Mesh(track(new THREE.PlaneGeometry(3.4, 3.4)), this.crackFloorMat);
    this.crackFloor.rotation.x = -Math.PI / 2;
    this.crackFloor.position.y = 0.012;
    // the wall: a block of castle stone across the far end, and the crater the opponent leaves
    const stone = track(stoneTexture());
    stone.wrapS = stone.wrapT = THREE.RepeatWrapping;
    stone.repeat.set(2, 1.6);
    // (lit a little from within so it reads against the dark world)
    const wallMesh = new THREE.Mesh(track(new THREE.BoxGeometry(1.2, 7, 9)), track(new THREE.MeshStandardMaterial({ map: stone, roughness: 0.9, color: 0xb8a8aa, emissive: 0x3a1418, emissiveMap: stone, emissiveIntensity: 1.6 })));
    wallMesh.position.y = 3.5;
    wallMesh.castShadow = wallMesh.receiveShadow = true;
    this.crackWallMat = track(new THREE.MeshBasicMaterial({ map: track(crackTexture()), transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.crackWall = new THREE.Mesh(track(new THREE.PlaneGeometry(3.6, 3.6)), this.crackWallMat);
    this.crackWall.position.set(-0.61, 1.2, 0);
    this.crackWall.rotation.y = -Math.PI / 2;
    this.wallLight.position.set(-3.5, 3, 2.5);
    this.wall.add(wallMesh, this.crackWall, this.wallLight);
    // the rocket fist: a cone of fire streaming back from the right hand
    this.jetMat = track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uAmt: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: JET_FRAG,
      }),
    );
    const cone = track(new THREE.ConeGeometry(0.2, 1, 24, 1, true));
    cone.rotateZ(Math.PI / 2); // tip toward -x... base toward +x
    cone.translate(-0.5, 0, 0); // base (wide end) at the fist, the tail along -x
    this.jet = new THREE.Mesh(cone, this.jetMat);
    this.jet.renderOrder = 12;
    this.jet.visible = false;
    this.moonLight.position.set(6, 5, 6);
    this.rim.position.set(-4, 3, -6);
    this.root.add(this.sky, this.floor, this.crackFloor, this.wall, this.jet, this.moonLight, this.moonLight.target, this.fill, this.rim);
  }

  /** a cinematic frame: letterbox bars, black-out and flashes, in the page over the canvas */
  private setOverlay(bars: number, black: number, flash: number, title: number): void {
    if (typeof document === 'undefined') return;
    if (!this.overlay) {
      const el = document.createElement('div');
      el.className = 'bm-overlay';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<i class="bm-bar bm-top"></i><i class="bm-bar bm-bot"></i><i class="bm-black"></i><i class="bm-flash"></i><div class="bm-title"><img alt="" draggable="false"><b>BLOOD MOON</b></div>';
      (el.querySelector('img') as HTMLImageElement).src = assetUrl('assets/ui/faces/null.webp');
      Object.assign(el.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '30', overflow: 'hidden' });
      const style = (sel: string, s: Partial<CSSStyleDeclaration>) => Object.assign((el.querySelector(sel) as HTMLElement).style, s);
      style('.bm-top', { position: 'absolute', left: '0', right: '0', top: '0', height: '11%', background: '#000', transformOrigin: 'top' });
      style('.bm-bot', { position: 'absolute', left: '0', right: '0', bottom: '0', height: '11%', background: '#000', transformOrigin: 'bottom' });
      style('.bm-black', { position: 'absolute', inset: '0', background: '#000' });
      style('.bm-flash', { position: 'absolute', inset: '0', background: '#fff3ee' });
      style('.bm-title', { position: 'absolute', left: '4%', bottom: '14%', display: 'flex', alignItems: 'center', gap: '1rem', color: '#ff3b4f', font: 'italic 900 clamp(1.6rem, 4.5vw, 3.6rem)/1 system-ui, sans-serif', letterSpacing: '0.06em', textShadow: '0 0 18px #ff1a33, 0 2px 0 #000' });
      style('.bm-title img', { width: 'clamp(3.5rem, 9vw, 7rem)', height: 'auto', borderRadius: '50%', border: '3px solid #ff3b4f', boxShadow: '0 0 24px #ff1a33' });
      (document.getElementById('app') ?? document.body).append(el);
      this.overlay = el;
    }
    const q = (sel: string) => this.overlay!.querySelector(sel) as HTMLElement;
    q('.bm-top').style.transform = `scaleY(${bars})`;
    q('.bm-bot').style.transform = `scaleY(${bars})`;
    q('.bm-black').style.opacity = String(black);
    q('.bm-flash').style.opacity = String(flash);
    q('.bm-title').style.opacity = String(title);
    q('.bm-title').style.transform = `translateX(${(1 - title) * -40}px)`;
    this.overlay.style.display = bars + black + flash + title > 0.001 ? 'block' : 'none';
  }

  private off(dt: number): void {
    this.root.visible = false;
    this.jet.visible = false;
    this.looks[0] = this.looks[1] = null;
    this.shot = null;
    this.hideArena = false;
    this.lastFrame = -1;
    if (this.overlay) this.setOverlay(0, 0, 0, 0);
    void dt;
  }

  update(dt: number, fighters: readonly Fighter[]): void {
    this.time += dt;
    const att = fighters.find((x) => x.state === 'attack' && x.move?.hitConfirmed && /\.blood_moon_climax$/.test(x.move.data.id));
    if (!att || !att.move) return this.off(dt);
    const def = fighters[1 - att.index];
    const f = att.move.frame;
    const T = BLOOD_MOON;
    const crossed = (at: number) => this.lastFrame < at && f >= at;
    if (this.lastFrame < 0) {
      this.dir = att.facing;
      this.wallX = att.x + this.dir * WALL_DIST;
    }
    const dir = this.dir;
    const H = def.def.stats.height;

    /* ---------------- the world: in after the seize, out at the end */
    // (a hard cut on the seize, under a red flash, rather than a slow cross-fade over the arena)
    const world = ramp(f, 17, 20) * (1 - ramp(f, T.end + 4, T.end + 8));
    this.root.visible = world > 0.001;
    this.hideArena = world > 0.98;
    const mid = (att.x + def.x) / 2;
    this.sky.position.set(mid, 0, 0);
    this.floor.position.x = mid + dir * 6;
    this.skyMat.uniforms.uOpacity.value = world;
    this.skyMat.uniforms.uTime.value = this.time;
    (this.skyMat.uniforms.uMoon.value as THREE.Vector3).set(dir * 0.62, 0.3, -0.72).normalize();
    this.floorMat.opacity = world;
    this.moonLight.intensity = 2.4 * world;
    this.moonLight.position.set(att.x + dir * 8, 6, -6);
    this.moonLight.target.position.set(att.x, 0, 0);
    this.fill.intensity = 1.0 * world;
    this.rim.intensity = 1.6 * world;
    this.rim.position.set(att.x - dir * 5, 3, 4);

    /* ---------------- the wall stands at the far end from the wind-up on */
    this.wall.visible = f >= 176;
    this.wallLight.intensity = 14 * world;
    this.wall.position.set(this.wallX, 0, 0);
    this.wall.rotation.y = dir === 1 ? 0 : Math.PI;
    const crack = f >= T.wall ? Math.min(1, (f - T.wall) / 4) : 0;
    this.crackWallMat.opacity = crack;
    this.crackWall.scale.setScalar(0.5 + 0.5 * crack);

    /* ---------------- the charging fist */
    const charge = ramp(f, 186, 260) * (1 - ramp(f, 320, 340));
    const hand = this.handPos(att.index);
    this.jet.visible = charge > 0.01 && !!hand;
    if (hand && this.jet.visible) {
      const lunging = f >= 280 && f < 330;
      this.jet.position.copy(hand);
      this.jet.rotation.set(0, dir === 1 ? 0 : Math.PI, (dir === 1 ? 1 : -1) * (lunging ? 0 : 0.35));
      const len = (lunging ? 3.2 : 0.8 + charge * 1.0) * (0.92 + Math.random() * 0.16);
      this.jet.scale.set(len, 0.7 + charge * 0.7, 0.7 + charge * 0.7);
      this.jetMat.uniforms.uAmt.value = charge;
      this.jetMat.uniforms.uTime.value = this.time;
      if (Math.random() < 0.8 * charge)
        this.emit({ tex: 'glow', pos: hand.clone().add(new THREE.Vector3(-dir * 0.2, 0, 0)), vel: new THREE.Vector3(-dir * (2 + Math.random() * 3), (Math.random() - 0.3) * 1.5, (Math.random() - 0.5)), color: Math.random() < 0.5 ? '#ff3a24' : '#ffb27a', life: 0.35, size: 0.14, size1: 0.02, onTop: false });
    }
    this.crackFloor.position.set(att.x, 0.012, 0);
    this.crackFloorMat.opacity = ramp(f, 210, 240) * (1 - ramp(f, 330, 350)) * world;
    // red embers rising round NULL while he charges
    if (f >= 200 && f < 290 && Math.random() < 0.7)
      this.emit({ tex: 'glow', pos: new THREE.Vector3(att.x + (Math.random() - 0.5) * 1.2, Math.random() * 0.3, (Math.random() - 0.5) * 0.8), vel: new THREE.Vector3(0, 1.2 + Math.random() * 1.6, 0), color: '#ff3a2a', life: 0.7, size: 0.1, size1: 0.02 });
    if (crossed(240)) this.onCue('shake', 0.12);

    /* ---------------- the victim: flung, tumbling, into the wall, down it */
    const reach = Math.abs(this.wallX - def.x) - 0.75;
    let look: FighterLook | null = null;
    if (f >= T.lunge) {
      if (f < T.wall) {
        const u = (f - T.lunge) / (T.wall - T.lunge);
        const d = 1 - (1 - u) * (1 - u) * 0.35 - 0.65 * (1 - u); // fast off the fist, still fast at the wall
        look = { dx: dir * reach * d, dy: Math.sin(Math.PI * u * 0.85) * 1.6 + u * 0.2, mode: 'normal', amt: 0, rz: -dir * u * Math.PI * 2.4 };
        // a red streak and smoke behind the body
        const p = new THREE.Vector3(def.x + look.dx, def.y + look.dy + H * 0.5, 0);
        this.emit({ tex: 'streak', pos: p, vel: new THREE.Vector3(-dir * 0.5, 0, 0), color: '#ff3a4a', life: 0.22, size: 0.22, size1: 0.12, aspect: 10, rot: dir === 1 ? Math.PI : 0, opacity: 0.6 });
        if (Math.random() < 0.6) this.emit({ tex: 'glow', pos: p.clone(), vel: new THREE.Vector3(0, 0.6, 0), color: '#3a2a2c', life: 0.8, size: 0.5, size1: 1.1, opacity: 0.4, additive: false });
      } else {
        // pinned flat against the wall a moment, then sliding down to sit at its foot
        const s = ease(ramp(f, T.wall + 6, T.wall + 30));
        look = { dx: dir * reach, dy: (1 - s) * 1.25, mode: 'normal', amt: 0, rz: -dir * (0.5 * (1 - s) + 0.22) };
      }
    }
    this.looks[def.index] = look;
    // NULL follows through: the lunge carries him a long step forward
    const lungeStep = ease(ramp(f, 280, 298)) * (1 - ease(ramp(f, 360, 384)));
    this.looks[att.index] = lungeStep > 0 ? { dx: dir * lungeStep * 1.1, dy: 0, mode: 'normal', amt: 0 } : null;

    /* ---------------- the big moments */
    if (crossed(16)) {
      this.onCue('shake', 0.15);
      this.emit({ tex: 'ring', pos: new THREE.Vector3(def.x, H * 0.6, 0.4), color: '#ff2b4a', life: 0.3, size: 0.3, size1: 2.4, onTop: true });
    }
    if (crossed(T.lunge)) {
      const p = new THREE.Vector3(def.x - dir * 0.3, H * 0.55, 0.5);
      this.emit({ tex: 'glow', pos: p, color: '#ffffff', life: 0.06, size: 0.6, size1: 1.0, onTop: true });
      for (let i = 0; i < 3; i++) this.emit({ tex: 'ring', pos: p.clone(), color: ['#ff2b4a', '#ffd0c0', '#5a0010'][i], life: 0.35 + i * 0.12, size: 0.3, size1: 3 + i * 1.6, onTop: true });
      for (let i = 0; i < 22; i++) {
        const a = (Math.random() - 0.5) * 1.6 + (dir === 1 ? 0 : Math.PI);
        this.emit({ tex: 'shard', pos: p.clone(), vel: new THREE.Vector3(Math.cos(a) * (6 + Math.random() * 8), Math.sin(a) * (6 + Math.random() * 8), (Math.random() - 0.5) * 3), color: Math.random() < 0.5 ? '#ff3a2a' : '#ffe0d0', life: 0.35, size: 0.35, size1: 0.1, rot: a, aspect: 3, onTop: true });
      }
      this.onCue('shake', 0.45);
      this.onCue('punch', 1);
    }
    if (crossed(T.wall)) {
      const p = new THREE.Vector3(this.wallX - dir * 0.7, 1.2, 0);
      this.emit({ tex: 'ring', pos: p.clone(), color: '#ffcfc0', life: 0.3, size: 0.4, size1: 3.2 });
      for (let i = 0; i < 26; i++)
        this.emit({ tex: 'rock', pos: p.clone().add(new THREE.Vector3(0, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.5)), vel: new THREE.Vector3(-dir * (1 + Math.random() * 4), 1 + Math.random() * 4, (Math.random() - 0.5) * 3), color: '#a89a9c', life: 1.1, size: 0.12 + Math.random() * 0.2, size1: 0.1, spin: (Math.random() - 0.5) * 10, gravity: 14, additive: false });
      for (let i = 0; i < 14; i++)
        this.emit({ tex: 'glow', pos: p.clone().add(new THREE.Vector3(0, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2)), vel: new THREE.Vector3(-dir * (0.5 + Math.random() * 1.5), Math.random() * 0.8, (Math.random() - 0.5)), color: '#5a4c4e', life: 1.4, size: 0.8, size1: 2.2, opacity: 0.5, additive: false });
      this.onCue('shake', 0.5);
    }
    // dust trickling down the wall while the body slides
    if (f > T.wall + 6 && f < T.wall + 40 && Math.random() < 0.5)
      this.emit({ tex: 'glow', pos: new THREE.Vector3(this.wallX - dir * 0.65, 0.3 + Math.random() * 1.2, (Math.random() - 0.5) * 0.8), vel: new THREE.Vector3(-dir * 0.2, -0.4, 0), color: '#6a5c5e', life: 1.0, size: 0.4, size1: 0.9, opacity: 0.35, additive: false });

    /* ---------------- camera */
    const vic = new THREE.Vector3(def.x + (look?.dx ?? 0), def.y + (look?.dy ?? 0), 0);
    const ax = att.x + (this.looks[att.index]?.dx ?? 0);
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    let shot: Shot | null = null;
    if (f >= 16 && f < 64) {
      // close, low, over the victim's shoulder onto NULL's face
      const u = ramp(f, 16, 64);
      shot = { pos: v(def.x + dir * 0.75, 1.45 - u * 0.15, 1.25 - u * 0.2), look: v(ax, 1.5, 0), fov: 42 };
    } else if (f >= 64 && f < 120) {
      // from the side, drifting round them
      const u = ramp(f, 64, 120);
      shot = { pos: v(mid - dir * (0.8 - u * 1.4), 1.05, 2.9 - u * 0.4), look: v(mid, 1.15, 0), fov: 40 };
    } else if (f >= 120 && f < 186) {
      // low in front of NULL as the flurry ends
      const u = ramp(f, 120, 186);
      shot = { pos: v(mid + dir * 0.2, 0.55, 2.6 + u * 0.6), look: v(mid, 1.25, 0), fov: 44 };
    } else if (f >= 186 && f < 236) {
      // the fist charging: close on NULL from his front, pushing in
      const u = ramp(f, 186, 236);
      shot = { pos: v(ax + dir * 1.5, 1.15, 1.8 - u * 0.5), look: v(ax, 1.25, 0), fov: 38 - u * 4 };
    } else if (f >= 236 && f < T.blackout[1]) {
      // low behind NULL, the opponent ahead of him
      shot = { pos: v(ax - dir * 2.4, 0.45, 1.3), look: v(def.x, 1.1, 0), fov: 46 };
    } else if (f >= T.blackout[1] && f < 312) {
      // the lunge, wide from the side
      shot = { pos: v(mid + dir * 0.8, 0.9, 5.6), look: v(mid + dir * 0.8, 1.0, 0), fov: 40 };
    } else if (f >= 312 && f < T.wall + 4) {
      // tracking the body through the air
      shot = { pos: v(vic.x - dir * 3.2, vic.y + 1.0, 4.6), look: v(vic.x + dir * 0.6, vic.y + 0.9, 0), fov: 44 };
    } else if (f >= T.wall + 4 && f < 400) {
      // at the wall
      const u = ramp(f, T.wall + 4, 400);
      shot = { pos: v(this.wallX - dir * (4.2 - u * 0.6), 1.3, 3.4 - u * 0.4), look: v(this.wallX - dir * 0.8, 0.9, 0), fov: 40 };
    } else if (f >= 400 && f <= T.total) {
      // over NULL's shoulder, down the length of the world to the wall
      const u = ramp(f, 400, T.end);
      shot = { pos: v(ax - dir * (2.3 + u * 0.3), 1.95, 1.75), look: v(ax + dir * 5.5, 1.25, -0.2), fov: 34 };
    }
    if (shot) {
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2);
      if (crossed(T.lunge) || crossed(T.wall)) this.shakeAmt = 0.12;
      shot.pos.x += (Math.random() - 0.5) * this.shakeAmt;
      shot.pos.y += (Math.random() - 0.5) * this.shakeAmt;
    }
    this.shot = world > 0.02 || (f >= 16 && f < T.end) ? shot : null;

    /* ---------------- page overlay */
    const bars = ramp(f, 16, 26) * (1 - ramp(f, T.end, T.end + 10));
    const [b0, b1] = T.blackout;
    const black = f >= b0 && f < b1 ? 1 : 0;
    const flash = Math.max(f >= T.lunge && f < T.lunge + 3 ? 0.85 : 0, f >= T.end && f < T.end + 8 ? 1 - Math.abs(f - T.end - 4) / 4 : 0);
    const red = f >= 16 && f < 24 ? 1 - (f - 16) / 8 : 0;
    if (this.overlay) (this.overlay.querySelector('.bm-flash') as HTMLElement).style.background = red > flash ? '#ff1030' : '#fff3ee';
    const title = ramp(f, 196, 206) * (1 - ramp(f, 250, 262));
    this.setOverlay(bars, black, Math.max(flash, red * 0.9), title);
    this.lastFrame = f;
  }

  clear(): void {
    this.off(0);
  }

  dispose(): void {
    this.off(0);
    this.overlay?.remove();
    this.overlay = null;
    for (const d of this.disposables) d.dispose();
    this.root.removeFromParent();
  }
}
