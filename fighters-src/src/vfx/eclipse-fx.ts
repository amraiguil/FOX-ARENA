import * as THREE from 'three';
import type { Fighter } from '../characters/fighter';
import { assetUrl } from '../engine/asset-loader';

/**
 * Visuals for FOX's scripted climax, Nine-Tail Eclipse (move id `*.nine_tail_eclipse_climax`).
 *
 * Everything here is a pure function of the attacker's current move frame, so hit-stop, slow motion
 * and the testing hold all freeze or scrub it for free:
 *   96-132   a giant ice claw thrusts twice from behind FOX
 *   130-158  a fire fist punches through
 *   160-206  the fire fist rises out of the floor and lifts the victim
 *   186-420  darkness (backdrop and floor fade to black, stars drift)
 *   188      face cut-in (DOM overlay)
 *   246-344  the two giant hands crush, then pummel in turn while red and blue speed lines converge
 *   346-398  spirit beam from FOX's fist through the victim, then a final burst
 */

type EmitFn = (o: {
  tex: 'glow' | 'star' | 'ring' | 'spark' | 'streak' | 'shard';
  pos: THREE.Vector3;
  vel?: THREE.Vector3;
  color: string;
  life: number;
  size: number;
  size1?: number;
  spin?: number;
  gravity?: number;
  opacity?: number;
  rot?: number;
  aspect?: number;
  onTop?: boolean;
}) => void;

/** [frame, forward offset from the victim (m), height (m), scale, opacity, angle (deg, 0 = pointing forward, 90 = up)] */
type Key = [number, number, number, number, number, number];

const ICE: Key[] = [
  [96, -3.3, 1.93, 0.78, 0, 0],
  [102, -2.7, 1.83, 0.78, 1, 0],
  [108, -0.95, 1.48, 0.78, 1, 0],
  [113, -1.7, 1.68, 0.78, 1, 0],
  [118, -0.9, 1.38, 0.82, 1, 0],
  [126, -1.1, 1.43, 0.86, 0.6, 0],
  [132, -1.4, 1.48, 0.9, 0, 0],
  // after the cut-in: from high on FOX's side
  [246, -4.6, 2.85, 1.36, 0, -12],
  [252, -3.7, 2.65, 1.36, 1, -12],
  [258, -3.5, 2.55, 1.36, 1, -12],
  [262, -1.25, 1.9, 1.36, 1, -6],
  [268, -2.3, 2.25, 1.36, 1, -10],
  [276, -1.2, 1.8, 1.36, 1, -6],
  [283, -2.4, 2.25, 1.36, 1, -10],
  [296, -2.4, 2.25, 1.36, 1, -10],
  [302, -1.2, 1.8, 1.36, 1, -6],
  [308, -2.4, 2.25, 1.36, 1, -10],
  [320, -2.4, 2.25, 1.36, 1, -10],
  [326, -1.2, 1.8, 1.36, 1, -6],
  [334, -1.8, 2.05, 1.4, 0.8, -8],
  [344, -2.8, 2.35, 1.48, 0, -10],
];

const FIRE: Key[] = [
  [130, -3.3, 1.27, 0.78, 0, 0],
  [135, -2.7, 1.32, 0.78, 1, 0],
  [142, -1, 1.32, 0.86, 1, 0],
  [150, -0.85, 1.37, 0.9, 0.7, 0],
  [158, -0.85, 1.42, 0.94, 0, 0],
  // rising fist: comes up out of the floor under the victim
  [160, 0.05, -1.5, 1.15, 0, 90],
  [164, 0.05, -0.9, 1.15, 1, 90],
  [172, 0.05, 0.35, 1.15, 1, 90],
  [180, 0.05, 0.6, 1.15, 1, 90],
  [196, 0.05, 0.6, 1.2, 0.6, 90],
  [206, 0.05, 0.45, 1.25, 0, 90],
  // after the cut-in: from the far side, pointing back at the victim
  [246, 4.6, 2.85, 1.36, 0, 192],
  [252, 3.7, 2.65, 1.36, 1, 192],
  [258, 3.5, 2.55, 1.36, 1, 192],
  [262, 1.25, 1.9, 1.36, 1, 186],
  [268, 2.4, 2.25, 1.36, 1, 190],
  [283, 2.4, 2.25, 1.36, 1, 190],
  [290, 1.2, 1.8, 1.36, 1, 186],
  [296, 2.4, 2.25, 1.36, 1, 190],
  [308, 2.4, 2.25, 1.36, 1, 190],
  [314, 1.2, 1.8, 1.36, 1, 186],
  [320, 2.4, 2.25, 1.36, 1, 190],
  [326, 1.2, 1.8, 1.36, 1, 186],
  [334, 1.8, 2.05, 1.4, 0.8, 188],
  [344, 2.8, 2.35, 1.48, 0, 190],
];

/** [frame, value] */
const DARK: Array<[number, number]> = [
  [186, 0],
  [198, 0.9],
  [392, 0.9],
  [396, 0.55],
  [424, 0],
];
const BEAM: Array<[number, number]> = [
  [352, 0],
  [357, 1],
  [388, 1],
  [392, 1.5],
  [400, 0],
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function track(keys: Array<[number, number]>, f: number): number {
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (f <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (f - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
  }
  return keys[keys.length - 1][1];
}

/** Sample a key track; null outside it or in the gap between two phases (both ends at opacity 0). */
function sample(keys: Key[], f: number): { u: number; y: number; s: number; op: number; ang: number } | null {
  if (f < keys[0][0] || f > keys[keys.length - 1][0]) return null;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (f > b[0]) continue;
    if (a[4] === 0 && b[4] === 0) return null;
    let t = (f - a[0]) / (b[0] - a[0]);
    t = t * t * (3 - 2 * t);
    return { u: lerp(a[1], b[1], t), y: lerp(a[2], b[2], t), s: lerp(a[3], b[3], t), op: lerp(a[4], b[4], t), ang: lerp(a[5], b[5], t) };
  }
  return null;
}

const VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  vP = position;
  gl_Position = projectionMatrix * mv;
}`;

// spirit matter: a saturated body with a bright rim and bands of light flowing along it;
// uSoft = 1 turns it inside out (bright core, soft edge) for the beam
const FRAG = /* glsl */ `
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uOpacity;
uniform float uTime;
uniform float uSoft;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float rim = pow(f, 1.5);
  float flow = 0.5 + 0.5 * sin(vP.x * 8.0 - uTime * 16.0 + sin(vP.y * 9.0 + vP.z * 7.0 + uTime * 6.0) * 2.2);
  vec3 body = mix(uCore, uRim, clamp(rim * 1.25 + flow * 0.22, 0.0, 1.0));
  float aBody = (0.62 + 0.38 * rim) * (0.86 + 0.14 * flow);
  float aBeam = pow(1.0 - f, 1.7) * (0.8 + 0.2 * flow);
  vec3 col = mix(body, mix(uRim, uCore, pow(1.0 - f, 3.0)), uSoft);
  gl_FragColor = vec4(col, mix(aBody, aBeam, uSoft) * uOpacity);
}`;

function spiritMaterial(core: string, rim: string, soft = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uCore: { value: new THREE.Color(core) },
      uRim: { value: new THREE.Color(rim) },
      uOpacity: { value: 1 },
      uTime: { value: 0 },
      uSoft: { value: soft ? 1 : 0 },
    },
    transparent: true,
    depthWrite: false,
    side: soft ? THREE.FrontSide : THREE.DoubleSide,
    blending: soft ? THREE.AdditiveBlending : THREE.NormalBlending,
    toneMapped: false,
  });
}

/** A giant spirit forearm pointing along +x, with the palm at the origin: an open clawed hand or a fist. */
function buildArm(kind: 'claw' | 'fist', mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rz = 0, sx = 1, sy = 1, sz = 1, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, 0, rz);
    m.scale.set(sx, sy, sz);
    m.renderOrder = 12;
    g.add(m);
    return m;
  };
  // forearm, widening toward the elbow and fading out past it
  add(new THREE.CylinderGeometry(0.3, 0.44, 2.3, 14, 1, true), -1.5, 0, 0, Math.PI / 2);
  add(new THREE.SphereGeometry(0.46, 14, 10), -2.7, 0, 0, 0, 1.2, 1, 1);
  if (kind === 'claw') {
    // palm and four spread, pointed fingers, plus a thumb underneath; ice shards along the forearm
    add(new THREE.SphereGeometry(0.5, 16, 12), -0.1, 0, 0, 0, 1.05, 1.0, 0.7);
    const finger = new THREE.ConeGeometry(0.15, 1.15, 8);
    const spread = [0.5, 0.2, -0.1, -0.4];
    spread.forEach((a, i) => add(finger, 0.72 * Math.cos(a) + 0.12, 0.72 * Math.sin(a) + 0.08, (i - 1.5) * 0.14, a - Math.PI / 2, 1, 1, 1));
    add(new THREE.ConeGeometry(0.14, 0.8, 8), 0.3, -0.5, 0.22, -Math.PI / 2 - 0.75);
    const shard = new THREE.ConeGeometry(0.13, 0.75, 5);
    for (let i = 0; i < 7; i++) {
      const a = (i * 2.4) % (Math.PI * 2);
      add(shard, -0.75 - i * 0.26, Math.cos(a) * 0.36, Math.sin(a) * 0.3, Math.cos(a) > 0 ? 0.5 : Math.PI - 0.5, 1, 0.8 + (i % 3) * 0.25, 1, Math.sin(a) * 0.6);
    }
  } else {
    // clenched fist: a block of knuckles, a curled-finger ridge in front, the thumb across it
    add(new THREE.SphereGeometry(0.56, 16, 12), 0.05, 0.02, 0, 0, 1.0, 0.95, 0.82);
    const knuckle = new THREE.SphereGeometry(0.2, 10, 8);
    for (let i = 0; i < 4; i++) add(knuckle, 0.5, 0.36 - i * 0.24, 0.04, 0, 1.1, 1, 1.5);
    add(new THREE.CapsuleGeometry(0.15, 0.5, 4, 8), 0.3, -0.28, 0.42, Math.PI / 2 - 0.5);
    // flame tongues licking back along the forearm
    const tongue = new THREE.ConeGeometry(0.2, 0.9, 6);
    for (let i = 0; i < 6; i++) {
      const a = (i * 2.1) % (Math.PI * 2);
      add(tongue, -0.6 - i * 0.3, Math.cos(a) * 0.38, Math.sin(a) * 0.3, Math.PI / 2 + Math.cos(a) * 0.45, 1, 1 + (i % 2) * 0.4, 1);
    }
  }
  return g;
}

export class EclipseFx {
  private readonly root = new THREE.Group();
  private readonly iceMat = spiritMaterial('#1f7dff', '#d8fbff');
  private readonly fireMat = spiritMaterial('#ff4a12', '#ffe06a');
  private readonly ice = buildArm('claw', this.iceMat);
  private readonly fire = buildArm('fist', this.fireMat);
  private readonly beam = new THREE.Group();
  private readonly beamMats = [spiritMaterial('#ffffff', '#ffd0f4', true), spiritMaterial('#ff9be6', '#ff36c8', true), spiritMaterial('#c84bff', '#7a2bff', true)];
  private readonly darkMat = new THREE.MeshBasicMaterial({ color: 0x04020a, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false });
  private readonly dark = new THREE.Group();
  private readonly geos: THREE.BufferGeometry[] = [];
  private time = 0;
  private lastFrame = -1;
  private darkness = 0;
  private cutin: HTMLElement | null = null;
  /** 0..1: how far the camera should pull back (follows the darkness) */
  wide = 0;
  /** camera kicks for the big moments (set by the fight scene) */
  onCue: (kind: 'shake' | 'punch', amount: number) => void = () => undefined;

  constructor(group: THREE.Group, private readonly emit: EmitFn) {
    this.root.name = 'eclipse-fx';
    group.add(this.root);
    this.ice.visible = this.fire.visible = false;
    this.root.add(this.ice, this.fire);
    // darkness: a wall behind the fighters and a sheet over the floor
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(90, 40), this.darkMat);
    wall.position.set(0, 12, -1.6);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 30), this.darkMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.012, 6);
    wall.renderOrder = floor.renderOrder = 5;
    this.dark.add(wall, floor);
    this.dark.visible = false;
    this.root.add(this.dark);
    // beam: three nested tubes along +x, one unit long
    const radii = [0.16, 0.34, 0.58];
    this.beamMats.forEach((m, i) => {
      const geo = new THREE.CylinderGeometry(radii[i], radii[i] * 1.25, 1, 20, 1, true);
      geo.rotateZ(-Math.PI / 2);
      geo.translate(0.5, 0, 0);
      this.geos.push(geo);
      const mesh = new THREE.Mesh(geo, m);
      mesh.renderOrder = 13 + i;
      this.beam.add(mesh);
    });
    this.beam.visible = false;
    this.root.add(this.beam);
  }

  private place(arm: THREE.Group, mat: THREE.ShaderMaterial, keys: Key[], f: number, vx: number, dir: 1 | -1, glow: string): void {
    const k = sample(keys, f);
    arm.visible = !!k && k.op > 0.01;
    if (!k || !arm.visible) return;
    arm.position.set(vx + dir * k.u, k.y, 0.3);
    arm.scale.set(k.s * dir, k.s, k.s);
    arm.rotation.z = THREE.MathUtils.degToRad(k.ang) * dir;
    mat.uniforms.uOpacity.value = k.op;
    mat.uniforms.uTime.value = this.time;
    // spirit mist streaming off the hand
    if (Math.random() < 0.9 * k.op) {
      const a = THREE.MathUtils.degToRad(k.ang);
      const back = -(0.4 + Math.random() * 2.2) * k.s;
      const px = arm.position.x + dir * Math.cos(a) * back + (Math.random() - 0.5) * 0.5 * k.s;
      const py = k.y + Math.sin(a) * back + (Math.random() - 0.5) * 0.6 * k.s;
      this.emit({ tex: 'glow', pos: new THREE.Vector3(px, py, 0.34), vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.6 + Math.random() * 1.6, 0), color: glow, life: 0.3 + Math.random() * 0.2, size: 0.55 * k.s, size1: 0.08, opacity: 0.55 });
    }
  }

  private showCutin(side: 0 | 1): void {
    if (typeof document === 'undefined') return;
    this.cutin?.remove();
    const el = document.createElement('div');
    el.className = `eclipse-cutin side-${side}`;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<div class="ec-rays"></div><div class="ec-band"><i class="ec-lines"></i><img alt="" draggable="false"></div><div class="ec-flash"></div>';
    (el.querySelector('img') as HTMLImageElement).src = assetUrl('assets/ui/faces/fox.webp');
    (document.getElementById('app') ?? document.body).append(el);
    this.cutin = el;
    window.setTimeout(() => {
      el.remove();
      if (this.cutin === el) this.cutin = null;
    }, 1250);
  }

  update(dt: number, fighters: readonly Fighter[]): void {
    this.time += dt;
    const att = fighters.find((x) => x.state === 'attack' && x.move?.hitConfirmed && /\.nine_tail_eclipse_climax$/.test(x.move.data.id));
    if (!att || !att.move) {
      // not running (or cut short): put everything away, let the darkness lift
      this.ice.visible = this.fire.visible = this.beam.visible = false;
      this.lastFrame = -1;
      this.darkness = Math.max(0, this.darkness - dt * 3);
      this.darkMat.opacity = this.darkness;
      this.dark.visible = this.darkness > 0.01;
      this.wide = this.darkness;
      return;
    }
    const f = att.move.frame;
    const def = fighters[1 - att.index];
    const dir = att.facing;
    const crossed = (at: number) => this.lastFrame < at && f >= at;

    this.place(this.ice, this.iceMat, ICE, f, def.x, dir, Math.random() < 0.5 ? '#6fd8ff' : '#dffaff');
    this.place(this.fire, this.fireMat, FIRE, f, def.x, dir, Math.random() < 0.5 ? '#ff7a1a' : '#ffd23a');

    // FOX's own aura while the arms act for him: blue, then red
    if (f >= 96 && f < 206 && Math.random() < 0.6) {
      const c = f < 130 ? '#59c8ff' : '#ff6a2a';
      this.emit({ tex: 'glow', pos: new THREE.Vector3(att.x + (Math.random() - 0.5) * 0.8, att.y + Math.random() * 1.7, 0.2), vel: new THREE.Vector3(0, 1.6 + Math.random(), 0), color: c, life: 0.45, size: 0.5, size1: 0.06, opacity: 0.7 });
    }

    // darkness and drifting stars
    this.darkness = track(DARK, f);
    this.wide = this.darkness;
    this.darkMat.opacity = this.darkness;
    this.dark.visible = this.darkness > 0.01;
    this.dark.position.x = (att.x + def.x) / 2;
    if (this.darkness > 0.5 && Math.random() < 0.5) {
      const c = ['#ffffff', '#9fd0ff', '#ffb0e8', '#ffd98a'][Math.floor(Math.random() * 4)];
      this.emit({ tex: 'star', pos: new THREE.Vector3(this.dark.position.x + (Math.random() - 0.5) * 16, Math.random() * 6.5, -1.2), vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.2, 0), color: c, life: 0.7 + Math.random() * 0.6, size: 0.1 + Math.random() * 0.16, size1: 0.02, spin: 2 });
    }
    if (crossed(188)) this.showCutin(att.index);

    // the pummelling: red and blue speed lines converging on the victim
    const core = new THREE.Vector3(def.x, def.y + def.def.stats.height * 0.55, 0.5);
    if (f >= 258 && f <= 336) {
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = 4.2 + Math.random() * 2.5;
        const from = new THREE.Vector3(core.x + Math.cos(a) * r, core.y + Math.sin(a) * r * 0.7, 0.55);
        const to = core.clone().sub(from);
        const ang = Math.atan2(to.y, to.x);
        this.emit({ tex: 'streak', pos: from, vel: to.normalize().multiplyScalar(26), color: Math.cos(a) * dir < 0 ? '#49b4ff' : '#ff4a2a', life: 0.16, size: 0.3, size1: 0.2, aspect: 16, rot: ang, onTop: true });
      }
    }
    if (crossed(262)) {
      // the two hands clap shut on the victim
      this.onCue('shake', 0.3);
      this.onCue('punch', 0.9);
      this.emit({ tex: 'glow', pos: core.clone(), color: '#ffffff', life: 0.22, size: 3, size1: 6, onTop: true });
      this.emit({ tex: 'ring', pos: core.clone(), color: '#8fd8ff', life: 0.4, size: 0.5, size1: 7, onTop: true });
      this.emit({ tex: 'ring', pos: core.clone(), color: '#ff8a3a', life: 0.5, size: 0.3, size1: 9, onTop: true });
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 4 + Math.random() * 9;
        this.emit({ tex: i % 2 ? 'shard' : 'spark', pos: core.clone(), vel: new THREE.Vector3(Math.cos(a) * sp, Math.sin(a) * sp, 0), color: i % 2 ? '#bfeeff' : '#ffb04a', life: 0.5, size: 0.4, size1: 0.1, spin: 8, gravity: 6, onTop: true });
      }
    }
    if (crossed(172)) {
      this.onCue('shake', 0.22);
      this.emit({ tex: 'ring', pos: new THREE.Vector3(def.x, 0.1, 0.4), color: '#ff7a2a', life: 0.4, size: 0.4, size1: 5 });
    }

    // spirit beam from FOX's fist through the victim
    const w = track(BEAM, f);
    const hand = new THREE.Vector3(att.x + dir * 0.7, att.y + 1.32, 0.32);
    if (f >= 340 && f < 357) {
      // gathering light
      const t = (f - 340) / 17;
      this.emit({ tex: 'glow', pos: hand.clone(), color: '#ff7fe0', life: 0.1, size: 0.6 + t * 1.6, size1: 0.4 + t * 1.2, opacity: 0.8, onTop: true });
      const a = Math.random() * Math.PI * 2;
      const from = hand.clone().add(new THREE.Vector3(Math.cos(a) * 1.6, Math.sin(a) * 1.6, 0));
      this.emit({ tex: 'spark', pos: from, vel: hand.clone().sub(from).multiplyScalar(6), color: '#ffc4f3', life: 0.16, size: 0.3, size1: 0.05, onTop: true });
    }
    this.beam.visible = w > 0.01;
    if (this.beam.visible) {
      const to = core.clone().sub(hand);
      this.beam.position.copy(hand);
      this.beam.rotation.z = Math.atan2(to.y, to.x);
      const pulse = 1 + Math.sin(this.time * 55) * 0.08;
      this.beam.scale.set(22, w * pulse, w * pulse);
      for (const m of this.beamMats) {
        m.uniforms.uTime.value = this.time * 2.5;
        m.uniforms.uOpacity.value = Math.min(1, w);
      }
      this.emit({ tex: 'glow', pos: hand.clone(), color: '#ffd9f7', life: 0.07, size: 1.1 * w, size1: 0.8 * w, opacity: 0.8, onTop: true });
      if (Math.random() < 0.5) this.emit({ tex: 'star', pos: core.clone().setZ(0.6), color: Math.random() < 0.5 ? '#ffffff' : '#ff7fe0', life: 0.12, size: 0.8 * w, size1: 1.7 * w, spin: (Math.random() - 0.5) * 9, opacity: 0.8, onTop: true });
      const n = to.clone().normalize();
      for (let i = 0; i < 2; i++) {
        const along = Math.random() * 9;
        const side = (Math.random() - 0.5) * 1.1;
        const p = hand.clone().addScaledVector(n, along).add(new THREE.Vector3(-n.y * side, n.x * side, 0.3));
        this.emit({ tex: 'streak', pos: p, vel: n.clone().multiplyScalar(30), color: Math.random() < 0.5 ? '#ffffff' : '#ffa8ee', life: 0.12, size: 0.16, size1: 0.1, aspect: 14, rot: Math.atan2(n.y, n.x), onTop: true });
      }
    }
    if (crossed(354)) {
      this.onCue('shake', 0.25);
      this.onCue('punch', 0.7);
    }
    if (crossed(392)) {
      // final burst
      this.onCue('shake', 0.45);
      this.onCue('punch', 1);
      this.emit({ tex: 'glow', pos: core.clone(), color: '#ffffff', life: 0.35, size: 4, size1: 11, onTop: true });
      this.emit({ tex: 'star', pos: core.clone(), color: '#ff8ae6', life: 0.4, size: 2, size1: 9, spin: 3, onTop: true });
      for (const [c, s] of [['#ffffff', 8], ['#ff6ad8', 11], ['#8a5bff', 14]] as Array<[string, number]>) this.emit({ tex: 'ring', pos: core.clone(), color: c, life: 0.55, size: 0.5, size1: s, onTop: true });
      for (let i = 0; i < 34; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 5 + Math.random() * 12;
        this.emit({ tex: 'spark', pos: core.clone(), vel: new THREE.Vector3(Math.cos(a) * sp, Math.sin(a) * sp, 0), color: ['#ffffff', '#ff9be6', '#b58bff'][i % 3], life: 0.6, size: 0.5, size1: 0.08, gravity: 5, onTop: true });
      }
    }
    this.lastFrame = f;
  }

  clear(): void {
    this.ice.visible = this.fire.visible = this.beam.visible = this.dark.visible = false;
    this.darkness = 0;
    this.wide = 0;
    this.darkMat.opacity = 0;
    this.lastFrame = -1;
    this.cutin?.remove();
    this.cutin = null;
  }

  dispose(): void {
    this.clear();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    for (const m of [this.iceMat, this.fireMat, this.darkMat, ...this.beamMats]) m.dispose();
    this.root.removeFromParent();
  }
}
