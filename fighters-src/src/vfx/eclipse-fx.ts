import * as THREE from 'three';
import type { Fighter } from '../characters/fighter';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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

export type EmitFn = (o: {
  tex: 'glow' | 'star' | 'ring' | 'spark' | 'streak' | 'shard' | 'rock';
  /** false = normal blending (smoke, dust, rubble) */
  additive?: boolean;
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

/* ------------------------------------------------------------------ shaders */

// shared 3D value noise and fbm (cheap, smooth enough for fire and nebulae)
export const NOISE = /* glsl */ `
float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm3(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return s;
}`;

/**
 * Spirit flame: the arm's surface boils (vertices pushed out along the normal by moving noise,
 * more so toward the elbow, where flames trail back), and the colour runs from a deep core colour
 * through a bright middle to white-hot where the surface faces the viewer and the noise peaks.
 * The forearm burns away into tongues of flame past the elbow. `shell` is the outer, additive layer.
 */
const FLAME_VERT = /* glsl */ `
uniform float uTime;
uniform float uDisp;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
varying float vN0;
${NOISE}
void main() {
  vec3 p = position;
  float back = smoothstep(0.4, -2.9, p.x);
  float n = fbm3(p * 1.7 + vec3(uTime * 2.6, -uTime * 0.9, uTime * 0.4));
  p += normal * (n - 0.35) * uDisp * (0.35 + back * 1.2);
  // flames stream back along the forearm, away from the fist
  p.x -= back * n * uDisp * 1.6;
  vN0 = n;
  vP = position;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const FLAME_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uShell;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uHot;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
varying float vN0;
${NOISE}
void main() {
  float facing = abs(dot(normalize(vN), normalize(vV)));
  float rim = 1.0 - facing;
  // turbulence crawling back along the arm
  float t = fbm3(vP * 3.2 + vec3(uTime * 4.2, uTime * 1.3, 0.0));
  float back = smoothstep(0.4, -2.9, vP.x);
  float heat = facing * 0.75 + t * 0.55 + vN0 * 0.25 - back * 0.45 - uShell * 0.35;
  vec3 col = mix(uDeep, uMid, smoothstep(0.25, 0.62, heat));
  col = mix(col, uHot, smoothstep(0.72, 1.05, heat));
  // the forearm burns away into tongues past the elbow
  float burn = smoothstep(-3.3, -1.6, vP.x + (t - 0.5) * 1.6);
  float a;
  if (uShell > 0.5) {
    // outer flame: only the noisy tongues, strongest at the silhouette
    a = smoothstep(0.42, 0.75, t + rim * 0.35) * (0.35 + rim * 0.65) * 0.9;
  } else {
    a = (0.55 + 0.45 * rim) * (0.8 + 0.3 * t);
  }
  a *= burn * uOpacity;
  gl_FragColor = vec4(col * (1.0 + uShell * 0.6), clamp(a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

type Palette = { deep: string; mid: string; hot: string };
const FIRE_PAL: Palette = { deep: '#b50d06', mid: '#ff5e10', hot: '#fff3b0' };
const ICE_PAL: Palette = { deep: '#2a17c9', mid: '#2fa2ff', hot: '#eefcff' };

function flameMaterial(pal: Palette, shell: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uShell: { value: shell ? 1 : 0 },
      uDisp: { value: shell ? 0.32 : 0.12 },
      uDeep: { value: new THREE.Color(pal.deep) },
      uMid: { value: new THREE.Color(pal.mid) },
      uHot: { value: new THREE.Color(pal.hot) },
    },
    transparent: true,
    depthWrite: false,
    side: shell ? THREE.FrontSide : THREE.DoubleSide,
    blending: shell ? THREE.AdditiveBlending : THREE.NormalBlending,
    toneMapped: false,
  });
}

/** The beam: spiral bands twisting along a white-hot core, magenta to violet at the edge. */
export const BEAM_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
void main() {
  vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
export const BEAM_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform vec3 uCore;
uniform vec3 uEdge;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
${NOISE}
void main() {
  float facing = abs(dot(normalize(vN), normalize(vV)));
  float ang = atan(vP.z, vP.y);
  float along = vP.x;
  float spiral = 0.5 + 0.5 * sin(ang * 3.0 + along * 46.0 - uTime * 38.0);
  float t = fbm3(vec3(along * 9.0 - uTime * 7.0, ang * 1.5, uTime));
  float core = pow(facing, 2.2);
  vec3 col = mix(uEdge, uCore, clamp(core * 0.85 + spiral * 0.12 + t * 0.15, 0.0, 1.0));
  // soft at the start, full along the run
  float a = (pow(facing, 1.6) * (0.45 + 0.55 * spiral) * 0.55 + t * 0.08) * smoothstep(0.0, 0.03, along) * uOpacity;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
function beamMaterial(core: string, edge: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: BEAM_VERT,
    fragmentShader: BEAM_FRAG,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 }, uCore: { value: new THREE.Color(core) }, uEdge: { value: new THREE.Color(edge) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

/** World-space plane shaders: they work in metres from a centre point given as a uniform. */
export const PLANE_VERT = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** Deep space behind the climax: drifting red, blue and violet nebulae and twinkling stars. */
const NEBULA_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform vec2 uCenter;
varying vec3 vW;
${NOISE}
float stars(vec2 p, float scale, float t) {
  vec2 c = floor(p * scale);
  vec2 f = fract(p * scale) - 0.5;
  float h = h31(vec3(c, 3.0));
  if (h < 0.93) return 0.0;
  vec2 o = vec2(h31(vec3(c, 7.0)), h31(vec3(c, 11.0))) - 0.5;
  float d = length(f - o * 0.6);
  float tw = 0.6 + 0.4 * sin(t * (2.0 + h * 5.0) + h * 40.0);
  return smoothstep(0.08, 0.0, d) * tw * (h - 0.93) * 14.0;
}
void main() {
  vec2 p = vW.xy - uCenter;
  // a slow swirl around the centre
  float r = length(p);
  float a = atan(p.y, p.x) + 0.04 * uTime + 0.6 / (1.0 + r * 0.25);
  vec2 q = vec2(cos(a), sin(a)) * r;
  float n1 = fbm3(vec3(q * 0.12, uTime * 0.05));
  float n2 = fbm3(vec3(q * 0.22 + 5.0, uTime * 0.07 + 2.0));
  float n3 = fbm3(vec3(q * 0.5 + 11.0, uTime * 0.1));
  vec3 col = vec3(0.004, 0.003, 0.012);
  col += vec3(0.9, 0.05, 0.12) * pow(smoothstep(0.36, 0.72, n1), 1.4) * 1.1;
  col += vec3(0.07, 0.22, 1.0) * pow(smoothstep(0.38, 0.74, n2), 1.4) * 1.05;
  col += vec3(0.5, 0.12, 0.9) * smoothstep(0.4, 0.8, n1 * n2 * 1.9) * 0.6;
  col *= 0.6 + n3 * 0.9;
  col += vec3(1.0) * (stars(p, 1.6, uTime) + stars(p + 13.0, 3.2, uTime * 1.3) * 0.6);
  gl_FragColor = vec4(col, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The super flash: rays bursting from a point, blue-white or (uRainbow = 1) every colour. */
export const BURST_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
uniform float uRainbow;
uniform vec2 uCenter;
uniform vec3 uTint;
varying vec3 vW;
${NOISE}
vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
void main() {
  vec2 p = vW.xy - uCenter;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float rays = pow(vnoise(vec3(ang * 11.0, uTime * 3.0, 0.0)) * 0.6 + vnoise(vec3(ang * 29.0, uTime * 5.0, 4.0)) * 0.4, 4.0);
  float reach = 4.0 + uAmt * 14.0;
  float fall = pow(smoothstep(reach, 0.0, r), 1.5);
  float core = exp(-r * r * 1.2) * 0.9;
  vec3 col = mix(uTint, hue(ang / 6.2832 + uTime * 0.2) * 1.1, uRainbow);
  col = mix(col, vec3(1.0), clamp(core, 0.0, 1.0));
  float a = (rays * fall * 1.7 + core + fall * 0.08) * uAmt * 0.75;
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The vortex where the beam lands: spiral arms of blue, white and red winding inward. */
const VORTEX_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
uniform vec2 uCenter;
uniform float uSize;
varying vec3 vW;
${NOISE}
void main() {
  vec2 p = (vW.xy - uCenter) / uSize;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float arms = 0.5 + 0.5 * sin(ang * 3.0 + log(r + 0.02) * 7.0 - uTime * 9.0);
  float t = fbm3(vec3(p * 4.0, uTime * 1.5));
  vec3 col = mix(vec3(0.2, 0.45, 1.0), vec3(1.0, 0.25, 0.3), smoothstep(0.35, 0.75, t));
  col = mix(col, vec3(1.0), smoothstep(0.8, 1.0, arms) * 0.5 + exp(-r * r * 60.0) * 0.6);
  float a = (pow(arms, 2.0) * 0.75 + 0.1) * smoothstep(1.0, 0.3, r) * (0.5 + t * 0.6) * uAmt * 0.7;
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function planeMaterial(frag: string, uniforms: Record<string, THREE.IUniform>, additive: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: PLANE_VERT,
    fragmentShader: frag,
    uniforms,
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: additive ? THREE.CustomBlending : THREE.NormalBlending,
    // premultiplied additive: colour already carries its strength
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    toneMapped: false,
  });
}

/** A giant spirit forearm pointing along +x with the palm at the origin, as one smooth geometry. */
function armGeometry(kind: 'claw' | 'fist'): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rz = 0, sx = 1, sy = 1, sz = 1, rx = 0) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(sx, sy, sz));
    const g = geo.clone();
    g.applyMatrix4(m);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    parts.push(g.index ? g.toNonIndexed() : g);
    g.dispose();
  };
  // forearm, widening toward the elbow
  add(new THREE.CylinderGeometry(0.3, 0.46, 2.4, 28, 8, true), -1.55, 0, 0, Math.PI / 2);
  add(new THREE.SphereGeometry(0.48, 24, 16), -2.75, 0, 0, 0, 1.2, 1, 1);
  if (kind === 'claw') {
    add(new THREE.SphereGeometry(0.5, 28, 20), -0.1, 0, 0, 0, 1.05, 1.0, 0.7);
    const finger = new THREE.ConeGeometry(0.15, 1.2, 14, 4);
    [0.5, 0.2, -0.1, -0.4].forEach((a, i) => add(finger, 0.74 * Math.cos(a) + 0.12, 0.74 * Math.sin(a) + 0.08, (i - 1.5) * 0.14, a - Math.PI / 2));
    add(new THREE.ConeGeometry(0.14, 0.85, 14, 4), 0.3, -0.5, 0.22, -Math.PI / 2 - 0.75);
    const shard = new THREE.ConeGeometry(0.13, 0.8, 8, 3);
    for (let i = 0; i < 7; i++) {
      const a = (i * 2.4) % (Math.PI * 2);
      add(shard, -0.75 - i * 0.26, Math.cos(a) * 0.36, Math.sin(a) * 0.3, Math.cos(a) > 0 ? 0.5 : Math.PI - 0.5, 1, 0.8 + (i % 3) * 0.25, 1, Math.sin(a) * 0.6);
    }
  } else {
    add(new THREE.SphereGeometry(0.58, 28, 20), 0.05, 0.02, 0, 0, 1.0, 0.95, 0.82);
    const knuckle = new THREE.SphereGeometry(0.21, 16, 12);
    for (let i = 0; i < 4; i++) add(knuckle, 0.5, 0.36 - i * 0.24, 0.04, 0, 1.1, 1, 1.5);
    add(new THREE.CapsuleGeometry(0.15, 0.5, 6, 14), 0.3, -0.28, 0.42, Math.PI / 2 - 0.5);
  }
  const merged = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  return merged;
}

/** Arm = solid luminous body + a larger additive shell of flame tongues. */
function buildArm(kind: 'claw' | 'fist', body: THREE.Material, shell: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const geo = armGeometry(kind);
  const inner = new THREE.Mesh(geo, body);
  const outer = new THREE.Mesh(geo, shell);
  outer.scale.setScalar(1.14);
  inner.renderOrder = 12;
  outer.renderOrder = 13;
  g.add(inner, outer);
  return g;
}

/** [frame up, frame of the peak, frame gone, strength, rainbow?, centred on the attacker?] */
const BURSTS: Array<[number, number, number, number, boolean, boolean]> = [
  [90, 96, 116, 0.8, false, true],
  [186, 190, 212, 1, true, true],
  [259, 262, 274, 0.6, false, false],
  [389, 392, 424, 0.9, true, false],
];

export class EclipseFx {
  private readonly root = new THREE.Group();
  private readonly iceMat = flameMaterial(ICE_PAL, false);
  private readonly iceShell = flameMaterial(ICE_PAL, true);
  private readonly fireMat = flameMaterial(FIRE_PAL, false);
  private readonly fireShell = flameMaterial(FIRE_PAL, true);
  private readonly ice = buildArm('claw', this.iceMat, this.iceShell);
  private readonly fire = buildArm('fist', this.fireMat, this.fireShell);
  private readonly beam = new THREE.Group();
  private readonly beamMats = [beamMaterial('#ffffff', '#ffc8f2'), beamMaterial('#ffd6f6', '#ff2fc4'), beamMaterial('#ff8ae6', '#6a24ff')];
  /** the floor under the climax: near black */
  private readonly darkMat = new THREE.MeshBasicMaterial({ color: 0x04020a, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false });
  /** the wall behind it: deep space */
  private readonly nebulaMat = planeMaterial(NEBULA_FRAG, { uTime: { value: 0 }, uOpacity: { value: 0 }, uCenter: { value: new THREE.Vector2() } }, false);
  private readonly burstMat = planeMaterial(BURST_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uRainbow: { value: 0 }, uCenter: { value: new THREE.Vector2() }, uTint: { value: new THREE.Color('#5fb4ff') } }, true);
  private readonly vortexMat = planeMaterial(VORTEX_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uCenter: { value: new THREE.Vector2() }, uSize: { value: 3 } }, true);
  private readonly burst: THREE.Mesh;
  private readonly vortex: THREE.Mesh;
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
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(90, 40), this.nebulaMat);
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
      const geo = new THREE.CylinderGeometry(radii[i], radii[i] * 1.25, 1, 32, 1, true);
      geo.rotateZ(-Math.PI / 2);
      geo.translate(0.5, 0, 0);
      this.geos.push(geo);
      const mesh = new THREE.Mesh(geo, m);
      mesh.renderOrder = 13 + i;
      this.beam.add(mesh);
    });
    this.beam.visible = false;
    this.root.add(this.beam);
    // the super flash, just in front of the backdrop, behind the fighters
    this.burst = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), this.burstMat);
    this.burst.position.set(0, 8, -1.3);
    this.burst.renderOrder = 6;
    this.burst.visible = false;
    // the vortex where the beam strikes, in front of everything
    this.vortex = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), this.vortexMat);
    this.vortex.renderOrder = 16;
    this.vortex.visible = false;
    this.root.add(this.burst, this.vortex);
  }

  private place(arm: THREE.Group, mat: THREE.ShaderMaterial, keys: Key[], f: number, vx: number, dir: 1 | -1, glow: string): void {
    const k = sample(keys, f);
    arm.visible = !!k && k.op > 0.01;
    if (!k || !arm.visible) return;
    arm.position.set(vx + dir * k.u, k.y, 0.3);
    arm.scale.set(k.s * dir, k.s, k.s);
    arm.rotation.z = THREE.MathUtils.degToRad(k.ang) * dir;
    for (const m of [mat, mat === this.iceMat ? this.iceShell : this.fireShell]) {
      m.uniforms.uOpacity.value = k.op;
      m.uniforms.uTime.value = this.time;
    }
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
      this.ice.visible = this.fire.visible = this.beam.visible = this.burst.visible = this.vortex.visible = false;
      this.lastFrame = -1;
      this.darkness = Math.max(0, this.darkness - dt * 3);
      this.darkMat.opacity = this.darkness;
      this.nebulaMat.uniforms.uOpacity.value = this.darkness;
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
    this.nebulaMat.uniforms.uOpacity.value = Math.min(1, this.darkness / 0.9);
    this.nebulaMat.uniforms.uTime.value = this.time;
    this.nebulaMat.uniforms.uCenter.value.set(this.dark.position.x, 2.6);

    // super flashes: ray bursts behind the fighters
    let burst = 0;
    for (const [up, peak, gone, amt, rainbow, onAtt] of BURSTS) {
      if (f < up || f > gone) continue;
      const v = f < peak ? (f - up) / (peak - up) : 1 - (f - peak) / (gone - peak);
      if (v * amt > burst) {
        burst = v * amt;
        this.burstMat.uniforms.uRainbow.value = rainbow ? 1 : 0;
        const c = onAtt ? new THREE.Vector2(att.x, att.y + 1.2) : new THREE.Vector2(def.x, def.y + 1.2);
        this.burstMat.uniforms.uCenter.value.copy(c);
      }
    }
    this.burst.visible = burst > 0.01;
    this.burstMat.uniforms.uAmt.value = burst;
    this.burstMat.uniforms.uTime.value = this.time;
    this.burst.position.x = this.dark.position.x;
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
    this.vortex.visible = w > 0.01;
    if (this.vortex.visible) {
      this.vortex.position.set(core.x, core.y, 0.75);
      // radius of the swirl in metres; the 10 m plane is scaled to just contain it
      const size = 1.3 + Math.min(1.5, w) * 0.9;
      this.vortex.scale.setScalar(size / 4.5);
      this.vortexMat.uniforms.uSize.value = size;
      this.vortexMat.uniforms.uAmt.value = Math.min(1.2, w);
      this.vortexMat.uniforms.uTime.value = this.time;
      this.vortexMat.uniforms.uCenter.value.set(core.x, core.y);
    }
    if (this.beam.visible) {
      const to = core.clone().sub(hand);
      this.beam.position.copy(hand);
      this.beam.rotation.z = Math.atan2(to.y, to.x);
      const pulse = 1 + Math.sin(this.time * 55) * 0.08;
      this.beam.scale.set(22, w * pulse, w * pulse);
      // the white core carries the beam; the pink and violet sheaths only tint its edge
      this.beamMats.forEach((m, i) => {
        m.uniforms.uTime.value = this.time;
        m.uniforms.uOpacity.value = Math.min(1, w) * [1, 0.55, 0.35][i];
      });
      this.emit({ tex: 'glow', pos: hand.clone(), color: '#ffb8f0', life: 0.07, size: 0.9 * w, size1: 0.6 * w, opacity: 0.45, onTop: true });
      if (Math.random() < 0.5) this.emit({ tex: 'star', pos: core.clone().setZ(0.6), color: Math.random() < 0.5 ? '#ffffff' : '#ff7fe0', life: 0.12, size: 0.6 * w, size1: 1.3 * w, spin: (Math.random() - 0.5) * 9, opacity: 0.45, onTop: true });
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
      this.emit({ tex: 'glow', pos: core.clone(), color: '#ffd8f6', life: 0.3, size: 2.5, size1: 7, opacity: 0.7, onTop: true });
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
    this.ice.visible = this.fire.visible = this.beam.visible = this.dark.visible = this.burst.visible = this.vortex.visible = false;
    this.darkness = 0;
    this.nebulaMat.uniforms.uOpacity.value = 0;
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
    for (const m of [this.iceMat, this.iceShell, this.fireMat, this.fireShell, this.darkMat, this.nebulaMat, this.burstMat, this.vortexMat, ...this.beamMats]) m.dispose();
    this.root.removeFromParent();
  }
}
