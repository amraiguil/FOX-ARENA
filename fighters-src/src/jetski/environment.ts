import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Track } from './tracks';

/**
 * The world around the jetski course, all generated with Three.js at load time:
 *  - Ocean: a rolling swell with layered moving ripples, a real mirror reflection of the sky and
 *    islands, fresnel, sun glitter, turquoise shallows and surf around every coast, white caps.
 *  - Sky: an atmosphere gradient, the sun, and drifting clouds that form and dissolve.
 *  - Islands: terrain meshes with beaches, rock cliffs and jungle, lit with baked sun shadows,
 *    plus palms, tree crowns and sea rocks.
 */

export const SUN_DIR = new THREE.Vector3(0.45, 0.62, 0.64).normalize();

/** The light, sky and water of a course. */
export interface Look {
  sun: THREE.Vector3;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sky: string;
  horizon: string;
  fogNear: number;
  fogFar: number;
  deep: string;
  shallow: string;
  sand: string;
  cloudLit: string;
  cloudDark: string;
  /** how much of the sky the clouds cover (0.5 = a few, 0.4 = many) */
  cloudCover: number;
  /** white caps on the swell (1 = open ocean) */
  foam: number;
  /** a third sky colour between the horizon and the top (a pink band at sunset) */
  skyMid?: string;
  /** how choppy the small waves are (1 = calm sea) */
  chop?: number;
  /** crystal-clear water: 0 = opaque, 1 = see the bed through it */
  clear?: number;
  /** depth of the bed under clear water (m) */
  bedDepth?: number;
}

export const LOOKS: Record<'tropical' | 'sunset', Look> = {
  tropical: {
    sun: SUN_DIR.clone(),
    sunColor: '#fff1d6',
    sunIntensity: 2.6,
    hemiSky: '#bfe3ff',
    hemiGround: '#1d5a66',
    hemiIntensity: 1.25,
    sky: '#1f7fe6',
    horizon: '#bfe6ff',
    fogNear: 320,
    fogFar: 1100,
    deep: '#023a5c',
    shallow: '#1ac4c4',
    sand: '#9fe6cf',
    cloudLit: '#fffdf5',
    cloudDark: '#94a8c7',
    cloudCover: 0.5,
    foam: 1,
  },
  // the marina at sunset, after the user's reference video: the sun sitting on the horizon at the
  // end of the course, a sky of pink and violet clouds over a gold horizon, and deep blue, choppy
  // water with white caps, a blazing sun path and big white wakes
  sunset: {
    sun: new THREE.Vector3(0.86, 0.06, 0.49).normalize(),
    sunColor: '#ffc27a',
    sunIntensity: 2.7,
    hemiSky: '#a08cc0',
    hemiGround: '#0e2f44',
    hemiIntensity: 0.85,
    sky: '#6f4fc0',
    skyMid: '#ff76ad',
    horizon: '#ffb469',
    fogNear: 300,
    fogFar: 1500,
    deep: '#0a6f8c',
    shallow: '#3fd6d0',
    sand: '#4f7d6b',
    cloudLit: '#ffa6d2',
    cloudDark: '#6a3a86',
    cloudCover: 0.36,
    foam: 0.55,
    chop: 1.25,
    clear: 1,
    bedDepth: 2.6,
  },
};

/* ------------------------------------------------------------------ swell */

/** The ocean swell: three long rolling waves (metres). The jetskis ride it and the shader draws the same waves. */
const W = [
  { kx: 0.034, kz: 0.008, w: 0.85, a: 0.62 },
  { kx: -0.012, kz: 0.05, w: -0.7, a: 0.5 },
  { kx: 0.07, kz: 0.062, w: 1.5, a: 0.2 },
];
export function swell(x: number, z: number, t: number): number {
  let y = 0;
  for (const k of W) y += Math.sin(x * k.kx + z * k.kz + t * k.w) * k.a;
  return y;
}
const f = (n: number) => n.toFixed(4);
export const GLSL_SWELL = `
float swell(vec2 p, float t) {
  return ${W.map((k) => `sin(p.x * ${f(k.kx)} + p.y * ${f(k.kz)} + t * ${f(k.w)}) * ${f(k.a)}`).join(' + ')};
}
vec2 swellGrad(vec2 p, float t) {
  vec2 g = vec2(0.0);
  ${W.map((k) => `g += vec2(${f(k.kx)}, ${f(k.kz)}) * cos(p.x * ${f(k.kx)} + p.y * ${f(k.kz)} + t * ${f(k.w)}) * ${f(k.a)};`).join('\n  ')}
  return g;
}`;

/* ------------------------------------------------------------------ noise */

export function rng(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}
function hash(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** smooth value noise; `period` > 0 makes it tile */
function vnoise(x: number, z: number, seed: number, period = 0): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const w = (a: number) => (period ? ((a % period) + period) % period : a);
  const a = hash(w(ix), w(iz), seed);
  const b = hash(w(ix + 1), w(iz), seed);
  const c = hash(w(ix), w(iz + 1), seed);
  const d = hash(w(ix + 1), w(iz + 1), seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
export function fbm(x: number, z: number, seed: number, oct = 4, period = 0): number {
  let s = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    s += vnoise(x, z, seed + o * 17, period) * amp;
    norm += amp;
    amp *= 0.5;
    x *= 2;
    z *= 2;
    period *= 2;
  }
  return s / norm;
}
export const sstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* --------------------------------------------------------------- textures */

/** Tileable ripple slopes (RG) from a sum of periodic waves, for the water's fine detail. */
function rippleTexture(size: number): THREE.DataTexture {
  const r = rng(9173);
  const waves = Array.from({ length: 34 }, () => {
    const kx = Math.round((r() - 0.5) * 22);
    const ky = Math.round((r() - 0.5) * 22) || 1;
    const k = Math.hypot(kx, ky);
    return { kx, ky, ph: r() * Math.PI * 2, a: 1 / Math.pow(k, 1.15) };
  });
  const data = new Uint8Array(size * size * 4);
  const TAU = Math.PI * 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let sx = 0;
      let sy = 0;
      for (const w of waves) {
        const c = Math.cos((TAU * (w.kx * x + w.ky * y)) / size + w.ph) * w.a;
        sx += c * w.kx;
        sy += c * w.ky;
      }
      const i = (y * size + x) * 4;
      data[i] = Math.max(0, Math.min(255, 128 + sx * 26));
      data[i + 1] = Math.max(0, Math.min(255, 128 + sy * 26));
      data[i + 2] = 255;
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Tileable foam pattern: the webbing between cells, broken up with noise. */
function foamTexture(size: number): THREE.DataTexture {
  const G = 9;
  const pts: Array<[number, number]> = [];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) pts.push([(i + hash(i, j, 5)) / G, (j + hash(i, j, 6)) / G]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const ci = Math.floor(u * G);
      const cj = Math.floor(v * G);
      let f1 = 9;
      let f2 = 9;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const p = pts[((cj + dj + G) % G) * G + ((ci + di + G) % G)];
          const px = p[0] + Math.floor((ci + di) / G);
          const py = p[1] + Math.floor((cj + dj) / G);
          const d = Math.hypot(u - px, v - py);
          if (d < f1) {
            f2 = f1;
            f1 = d;
          } else if (d < f2) f2 = d;
        }
      const web = 1 - sstep(0, 0.045, f2 - f1);
      const n = fbm(u * 8, v * 8, 31, 4, 8);
      const val = Math.max(0, Math.min(1, web * 0.75 + n * 0.5 - 0.12));
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = val * 255;
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Tileable rock grain (used as colour detail and as a bump map). */
export function grainTexture(size: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x / size) * 8;
      const v = (y / size) * 8;
      const n = fbm(u, v, 71, 5, 8);
      const crack = 1 - Math.abs(2 * fbm(u * 0.5 + 3, v * 1.5, 91, 4, 4) - 1);
      const val = 0.62 + n * 0.4 - Math.pow(crack, 6) * 0.35;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.max(0, Math.min(1, val)) * 255;
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/* -------------------------------------------------------------------- sky */

const SKY_GLSL = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uHorizon;
uniform vec3 uSkyMid;
uniform float uHasMid;
uniform float uChop;
uniform vec3 uSunCol;
uniform vec3 uCloudLit;
uniform vec3 uCloudDark;
uniform float uCloudCover;
uniform float uTime;
float shash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float snoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(shash(i), shash(i + vec2(1.0, 0.0)), f.x), mix(shash(i + vec2(0.0, 1.0)), shash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float sfbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += snoise(p) * a; p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; }
  return s;
}
// the sky without clouds (cheap: the water uses it where it has no mirror image)
vec3 skyBase(vec3 d) {
  float h = max(d.y, 0.0);
  // horizon -> a middle band -> the top of the sky
  vec3 col = mix(uHorizon, uSky, pow(clamp(h * 1.25 + 0.03, 0.0, 1.0), 0.55));
  if (uHasMid > 0.5) {
    col = mix(uHorizon, uSkyMid, smoothstep(0.0, 0.16, h));
    col = mix(col, uSky, smoothstep(0.1, 0.62, h));
  }
  float s = max(dot(d, uSun), 0.0);
  // the glow round the sun, wider and stronger when it is low
  float low = 1.0 - clamp(uSun.y * 2.5, 0.0, 1.0);
  return col + uSunCol * (pow(s, 40.0) * (0.3 + low * 0.5) + pow(s, 6.0) * (0.1 + low * 0.35));
}
// the colour of the sky in direction d: atmosphere, sun, and a layer of drifting clouds
vec3 skyColor(vec3 d) {
  vec3 col = skyBase(d);
  float s = max(dot(d, uSun), 0.0);
  // clouds on a high flat layer, moving with the wind and slowly changing shape
  if (d.y > 0.012) {
    vec2 uv = d.xz / (d.y + 0.12) * 0.9;
    vec2 wind = uTime * vec2(0.012, 0.005);
    float base = sfbm(uv * 0.8 + wind);
    float detail = sfbm(uv * 2.6 + wind * 1.9 + base * 0.6 + uTime * 0.004);
    float cover = smoothstep(uCloudCover, uCloudCover + 0.3, base * 0.72 + detail * 0.38);
    // lit from the sun's side: brighter where the cloud thins toward the sun
    float toward = sfbm(uv * 0.8 + wind + uSun.xz * 0.07);
    float lightAmt = clamp(0.62 + (base - toward) * 2.4, 0.0, 1.0);
    vec3 cloud = mix(uCloudDark, uCloudLit, lightAmt) + uSunCol * pow(s, 8.0) * 0.35;
    col = mix(col, cloud, cover * smoothstep(0.012, 0.16, d.y) * 0.94);
  }
  col += uSunCol * pow(s, 1400.0) * 9.0;
  return col;
}`;

/*
 * 3D clouds (high quality): a real cloud layer between CLOUD_BASE and CLOUD_TOP world units.
 * Each view ray is marched through the layer; density comes from 3D noise in world coordinates
 * that the wind moves on its own (independent of the racers). At every step the light scattered
 * toward the eye is added, then transmittance falls by exp(-density * stepLength). Light comes
 * from the same sun as the sea, the jetskis and the ride particles. The dome is drawn behind all
 * geometry, so islands and towers hide the cloud banks behind them.
 */
export const CLOUD_BASE = 230;
export const CLOUD_TOP = 470;
/**
 * GLSL for a marched cloud layer between `base` and `top` (world units). `scale` sets the size of
 * the cloud shapes (noise frequency per world unit), `reach` how far a ray marches through the layer.
 * Needs uniforms uSun, uSunCol, uCloudLit, uCloudDark, uCloudCover, uTime and the define CLOUD_STEPS.
 */
export function cloudGlsl(base: number, top: number, scale = 0.0021, reach = 1600, density = 0.011, horizon: [number, number] = [0.015, 0.11]): string {
  const B = base.toFixed(2);
  const D = (top - base).toFixed(2);
  const k = 240 / (top - base); // light steps and opacity keep the same look at any layer size
  return /* glsl */ `
float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float n3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
// cloud density at world point p (0 = clear air)
float cloudDensity(vec3 p, int oct) {
  float hgt = clamp((p.y - ${B}) / ${D}, 0.0, 1.0);
  // rounded bottoms, softer tops
  float profile = smoothstep(0.0, 0.18, hgt) * (1.0 - smoothstep(0.45, 1.0, hgt));
  vec3 q = p * ${scale.toFixed(5)} + vec3(uTime * 0.011, 0.0, uTime * 0.0045);
  float base = n3(q) * 0.55 + n3(q * 2.07 + 3.1) * 0.27;
  if (oct > 2) base += n3(q * 4.3 + 7.7 + uTime * 0.004) * 0.13 + n3(q * 9.1 + 1.3) * 0.05;
  float d = (base - uCloudCover * 0.98 - (1.0 - profile) * 0.32) * 3.2;
  return clamp(d, 0.0, 1.0) * ${(density * k).toFixed(5)};
}
// march the cloud layer along ray (o, d); returns scattered colour (rgb) and transmittance (a)
vec4 marchClouds(vec3 o, vec3 d) {
  if (d.y < ${horizon[0].toFixed(3)}) return vec4(0.0, 0.0, 0.0, 1.0);
  float t0 = max(0.0, (${B} - o.y) / d.y);
  float t1 = (${B} + ${D} - o.y) / d.y;
  t1 = min(t1, t0 + ${reach.toFixed(1)});
  float stepLen = (t1 - t0) / float(CLOUD_STEPS);
  // a per-pixel offset hides the step bands
  float t = t0 + stepLen * h3(vec3(gl_FragCoord.xy, 0.0));
  float T = 1.0;
  vec3 acc = vec3(0.0);
  float sunDot = max(dot(d, uSun), 0.0);
  // forward scattering: the silver edge when looking toward the sun
  float phase = 0.55 + pow(sunDot, 8.0) * 1.4;
  for (int i = 0; i < CLOUD_STEPS; i++) {
    vec3 p = o + d * t;
    float dens = cloudDensity(p, 4);
    if (dens > 0.0) {
      // light reaching this point: two short steps toward the sun
      float toSun = cloudDensity(p + uSun * ${(28 / k).toFixed(2)}, 2) + cloudDensity(p + uSun * ${(70 / k).toFixed(2)}, 2);
      float lit = exp(-toSun * ${(70 / k).toFixed(2)});
      float hgt = clamp((p.y - ${B}) / ${D}, 0.0, 1.0);
      vec3 col = mix(uCloudDark, uCloudLit, clamp(lit * 0.85 + hgt * 0.25, 0.0, 1.0)) + uSunCol * lit * phase * 0.32;
      float a = 1.0 - exp(-dens * stepLen);
      acc += T * a * col;
      T *= 1.0 - a;
      if (T < 0.03) break;
    }
    t += stepLen;
  }
  // far banks melt into the haze at the horizon
  float far = smoothstep(${horizon[0].toFixed(3)}, ${horizon[1].toFixed(3)}, d.y);
  return vec4(acc * far, mix(1.0, T, far));
}
`;
}
const CLOUD3D_GLSL = cloudGlsl(CLOUD_BASE, CLOUD_TOP) + /* glsl */ `
vec3 skyColor3D(vec3 o, vec3 d) {
  vec3 col = skyBase(d);
  vec4 c = marchClouds(o, d);
  col = col * c.a + c.rgb;
  col += uSunCol * pow(max(dot(d, uSun), 0.0), 1400.0) * 9.0 * c.a;
  return col;
}`;

function lookUniforms(sky: THREE.Color, horizon: THREE.Color): Record<string, THREE.IUniform> {
  const t = LOOKS.tropical;
  return {
    uSun: { value: t.sun.clone() },
    uSky: { value: sky },
    uHorizon: { value: horizon },
    uSkyMid: { value: horizon.clone().lerp(sky, 0.5) },
    uChop: { value: 1 },
    uHasMid: { value: 0 },
    uSunCol: { value: new THREE.Color(t.sunColor) },
    uCloudLit: { value: new THREE.Color(t.cloudLit) },
    uCloudDark: { value: new THREE.Color(t.cloudDark) },
    uCloudCover: { value: t.cloudCover },
    uTime: { value: 0 },
  };
}
function applyLook(u: Record<string, THREE.IUniform>, look: Look): void {
  u.uSun.value.copy(look.sun);
  u.uSky.value.set(look.sky);
  u.uHorizon.value.set(look.horizon);
  if (look.skyMid) u.uSkyMid.value.set(look.skyMid);
  else u.uSkyMid.value.set(look.horizon).lerp(new THREE.Color(look.sky), 0.5);
  u.uChop.value = look.chop ?? 1;
  u.uHasMid.value = look.skyMid ? 1 : 0;
  u.uSunCol.value.set(look.sunColor);
  u.uCloudLit.value.set(look.cloudLit);
  u.uCloudDark.value.set(look.cloudDark);
  u.uCloudCover.value = look.cloudCover;
  if (u.uDeep) {
    u.uDeep.value.set(look.deep);
    u.uShallow.value.set(look.shallow);
    u.uSand.value.set(look.sand);
    u.uFoamAmt.value = look.foam;
    u.uClear.value = look.clear ?? 0;
    u.uBedDepth.value = look.bedDepth ?? 3;
  }
}

export class Sky {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  /** true when the sky draws the marched 3D cloud layer (high quality) */
  readonly clouds3D: boolean;
  constructor(sky: THREE.Color, horizon: THREE.Color, quality: 'low' | 'high' = 'high') {
    this.clouds3D = quality === 'high';
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      defines: { CLOUD_STEPS: 18 },
      uniforms: lookUniforms(sky, horizon),
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${SKY_GLSL}
        ${this.clouds3D ? CLOUD3D_GLSL : ''}
        varying vec3 vDir;
        void main() {
          // the dome is centred on the camera, so cameraPosition is the ray's origin in the world
          gl_FragColor = vec4(${this.clouds3D ? 'skyColor3D(cameraPosition, normalize(vDir))' : 'skyColor(normalize(vDir))'}, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1800, 48, 24), this.mat);
    this.mesh.frustumCulled = false;
  }
  update(time: number, at: THREE.Vector3): void {
    this.mat.uniforms.uTime.value = time;
    this.mesh.position.copy(at);
  }
  setLook(look: Look): void {
    applyLook(this.mat.uniforms, look);
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/* ------------------------------------------------------------------ ocean */

const OCEAN_VERT = /* glsl */ `
uniform float uTime;
uniform mat4 uMirror;
varying vec3 vWorld;
varying float vH;
varying vec4 vMirror;
${GLSL_SWELL}
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vMirror = uMirror * vec4(w.x, 0.0, w.z, 1.0);
  vH = swell(w.xz, uTime);
  w.y += vH;
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const OCEAN_FRAG = /* glsl */ `
uniform sampler2D uRipple;
uniform sampler2D uFoam;
uniform sampler2D uReflect;
uniform sampler2D uShore;
uniform vec4 uShoreRect;
uniform float uHasReflect;
uniform float uHasShore;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSand;
uniform float uFoamAmt;
uniform float uClear;
uniform float uBedDepth;
varying vec3 vWorld;
varying float vH;
varying vec4 vMirror;
${GLSL_SWELL}
${SKY_GLSL}
void main() {
  vec2 p = vWorld.xz;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 v = toCam / dist;
  // fine detail: three layers of ripples sliding over each other in different directions
  vec2 r1 = texture2D(uRipple, p * 0.021 + uTime * vec2(0.011, 0.017)).xy * 2.0 - 1.0;
  vec2 r2 = texture2D(uRipple, p * 0.067 + uTime * vec2(-0.031, 0.019)).yx * 2.0 - 1.0;
  vec2 r3 = texture2D(uRipple, p * 0.21 - uTime * vec2(0.05, 0.043)).xy * 2.0 - 1.0;
  float near = 1.0 / (1.0 + dist * 0.02);
  vec2 det = (r1 * 0.34 + r2 * 0.26 * (0.35 + 0.65 * near) + r3 * 0.2 * near) * uChop;
  vec2 big = swellGrad(p, uTime);
  vec3 n = normalize(vec3(-big.x - det.x, 1.0, -big.y - det.y));
  float ndv = max(dot(n, v), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  // what the surface mirrors: the scene rendered upside down, or the sky alone
  vec3 r = reflect(-v, n);
  r.y = abs(r.y);
  vec3 refl = skyBase(r);
  if (uHasReflect > 0.5) {
    vec2 uv = vMirror.xy / vMirror.w + det * 0.045 * clamp(40.0 / dist, 0.12, 1.0);
    refl = mix(texture2D(uReflect, clamp(uv, 0.001, 0.999)).rgb, refl, 0.25);
  }
  // the water itself: deep blue-green offshore, turquoise over sand near the islands
  float shore = 0.0;
  if (uHasShore > 0.5) {
    vec2 suv = (p - uShoreRect.xy) * uShoreRect.zw;
    if (suv.x > 0.0 && suv.x < 1.0 && suv.y > 0.0 && suv.y < 1.0) shore = texture2D(uShore, suv).r;
  }
  float diff = clamp(dot(n, uSun), 0.0, 1.0);
  // deep blue in the troughs and far out, turquoise where the sun lights the wave faces and over sand
  float lift = clamp(0.08 + vH * 0.22 + shore * 1.2 + max(0.0, dot(n, uSun) - 0.7) * 0.6, 0.0, 1.0);
  vec3 body = mix(uDeep, uShallow, lift * lift * (3.0 - 2.0 * lift));
  body = mix(body, uSand, smoothstep(0.5, 0.95, shore) * 0.7);
  // sunlight passing through the backs of the waves
  float through = pow(clamp(dot(v, -uSun) * 0.5 + 0.5, 0.0, 1.0), 2.0) * clamp(vH * 0.7 + 0.45, 0.0, 1.0);
  body += uShallow * through * 0.35;
  body *= 0.5 + 0.62 * diff;
  // (choppy water mirrors less: the deep blue body shows through between the bright faces)
  float reflAmt = clamp(fres, 0.0, 0.86) / (1.0 + (uChop - 1.0) * 0.9);
  if (uClear > 0.0) {
    // crystal-clear water: follow the refracted ray down to the bed, light it with dancing
    // caustics, and let the water tint it only as much as the path through it is long
    vec3 rd = refract(-v, n, 1.0 / 1.33);
    float depth = uBedDepth + vH;
    float t = depth / max(0.12, -rd.y);
    vec2 bp = p + rd.xz * t;
    // pale sand with soft ripples and a few darker stones
    float sr = sin(bp.x * 1.7 + sin(bp.y * 0.6) * 2.0) * 0.5 + 0.5;
    vec3 sand = mix(vec3(0.72, 0.68, 0.56), vec3(0.86, 0.82, 0.7), sr);
    float stone = texture2D(uFoam, bp * 0.045).r;
    // patches of darker stone and weed, so the bed reads as it slides past
    sand = mix(sand, vec3(0.32, 0.4, 0.36), smoothstep(0.55, 0.85, stone) * 0.6);
    float tile = texture2D(uFoam, bp * 0.012 + 0.3).r;
    sand *= 0.8 + 0.35 * tile;
    // caustics: two ripple layers crossing, sharpened into bright filaments
    vec2 c1 = texture2D(uRipple, bp * 0.09 + uTime * vec2(0.03, 0.02)).xy;
    vec2 c2 = texture2D(uRipple, bp * 0.13 - uTime * vec2(0.025, 0.035)).yx;
    float caus = pow(1.0 - abs(c1.x + c2.y - 1.0), 9.0) * 2.4;
    vec3 bed = sand * (0.55 + 0.45 * clamp(uSun.y * 3.0 + 0.4, 0.0, 1.0)) + uSunCol * caus * 0.55;
    // absorption along the path: red goes first, then green, so deep water turns turquoise
    float path = t + depth;
    vec3 trans = exp(-vec3(0.26, 0.06, 0.045) * path);
    vec3 seen = bed * trans + mix(uShallow, uDeep, 0.45) * 0.85 * (1.0 - trans);
    // fades back to the water's own colour far away, where the bed can no longer be made out
    float clarity = uClear * (1.0 - smoothstep(25.0, 90.0, dist));
    body = mix(body, seen, clarity);
    reflAmt *= 1.0 - clarity * 0.45;
  }
  vec3 col = mix(body, refl, reflAmt);
  // sun glitter
  vec3 rs = reflect(-v, n);
  float s = max(dot(rs, uSun), 0.0);
  col += vec3(1.0, 0.94, 0.8) * (pow(s, 520.0) * 9.0 + pow(s, 48.0) * 0.4);
  // foam: white caps on the crests, and surf running up every shore
  float f1 = texture2D(uFoam, p * 0.035 + uTime * vec2(0.012, 0.007)).r;
  float f2 = texture2D(uFoam, p * 0.11 - uTime * vec2(0.02, 0.014)).r;
  float caps = smoothstep(0.95, 1.35, vH + (f1 - 0.5) * 0.7) * smoothstep(0.55, 0.85, f2);
  float lap = sin(shore * 26.0 - uTime * 1.5) * 0.035;
  float surf = smoothstep(0.52, 0.8, shore + lap + (f2 - 0.5) * 0.22) * (1.0 - smoothstep(0.93, 1.0, shore) * 0.4);
  float wash = smoothstep(0.45, 0.7, shore) * smoothstep(0.62, 0.92, f1 * 0.6 + f2 * 0.6) * 0.35;
  // choppy water: small breaking crests scattered everywhere, streaked along the wind
  float chopCaps = smoothstep(0.62, 0.9, f1 * 0.55 + f2 * 0.65 + (r2.x + r3.y) * 0.22) * max(0.0, uChop - 1.0) * 0.55 * (0.4 + 0.6 * near);
  float foam = clamp(caps * 0.6 * uFoamAmt + chopCaps * uFoamAmt + surf + wash, 0.0, 1.0);
  col = mix(col, vec3(0.95, 0.99, 1.0) * (0.72 + 0.4 * diff), foam);
  col = mix(col, uHorizon, smoothstep(380.0, 1150.0, dist));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Layer for things the water must not mirror (the water itself, wakes, spray, HUD markers). */
export const NO_MIRROR = 1;

export class Ocean {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly target: THREE.WebGLRenderTarget | null;
  private readonly mirror = new THREE.PerspectiveCamera();
  private readonly texMatrix = new THREE.Matrix4();
  private readonly textures: THREE.Texture[];

  constructor(quality: 'low' | 'high', sky: THREE.Color, horizon: THREE.Color) {
    const ripple = rippleTexture(quality === 'high' ? 256 : 128);
    const foam = foamTexture(256);
    this.textures = [ripple, foam];
    this.target = quality === 'high' ? new THREE.WebGLRenderTarget(1024, 512, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true }) : null;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERT,
      fragmentShader: OCEAN_FRAG,
      uniforms: {
        ...lookUniforms(sky, horizon),
        uDeep: { value: new THREE.Color('#023a5c') },
        uShallow: { value: new THREE.Color('#1ac4c4') },
        uSand: { value: new THREE.Color('#9fe6cf') },
        uFoamAmt: { value: 1 },
        uClear: { value: 0 },
        uBedDepth: { value: 3 },
        uRipple: { value: ripple },
        uFoam: { value: foam },
        uReflect: { value: this.target?.texture ?? null },
        uHasReflect: { value: this.target ? 1 : 0 },
        uShore: { value: null },
        uShoreRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uHasShore: { value: 0 },
        uMirror: { value: this.texMatrix },
      },
    });
    const seg = quality === 'high' ? 240 : 120;
    const g = new THREE.PlaneGeometry(2400, 2400, seg, seg);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(NO_MIRROR);
  }

  setLook(look: Look): void {
    applyLook(this.mat.uniforms, look);
  }

  /** Where the land is (0 open water .. 1 on the coast), for shallows and surf. */
  setShore(tex: THREE.Texture | null, minX = 0, minZ = 0, size = 1): void {
    this.mat.uniforms.uShore.value = tex;
    this.mat.uniforms.uHasShore.value = tex ? 1 : 0;
    this.mat.uniforms.uShoreRect.value.set(minX, minZ, 1 / size, 1 / size);
  }

  update(time: number, camera: THREE.Camera): void {
    this.mat.uniforms.uTime.value = time;
    this.mesh.position.set(Math.round(camera.position.x / 20) * 20, 0, Math.round(camera.position.z / 20) * 20);
  }

  /** Render the scene mirrored in the water plane (call before the main render). */
  renderReflection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (!this.target) return;
    const m = this.mirror;
    const pos = camera.getWorldPosition(new THREE.Vector3());
    if (pos.y < 0.2) return;
    const rot = new THREE.Matrix4().extractRotation(camera.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(pos);
    m.position.set(pos.x, -pos.y, pos.z);
    m.up.set(0, 1, 0).applyMatrix4(rot);
    m.up.y *= -1;
    m.lookAt(look.x, -look.y, look.z);
    m.near = camera.near;
    m.far = camera.far;
    m.updateMatrixWorld();
    m.projectionMatrix.copy(camera.projectionMatrix);
    this.texMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.texMatrix.multiply(m.projectionMatrix);
    this.texMatrix.multiply(m.matrixWorldInverse);
    // clip everything under the water line out of the mirror image (oblique near plane)
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -0.4, 0)).applyMatrix4(m.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = m.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1;
    e[14] = clip.w;
    const prev = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, m);
    renderer.setRenderTarget(prev);
    renderer.shadowMap.autoUpdate = shadows;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.target?.dispose();
    for (const t of this.textures) t.dispose();
  }
}

/* ---------------------------------------------------------------- islands */

interface Isle {
  x: number;
  z: number;
  R: number;
  H: number;
  seed: number;
  beach: boolean;
  ph: number[];
}

const coast = (s: Isle, th: number) => s.R * (1 + 0.16 * Math.sin(2 * th + s.ph[0]) + 0.09 * Math.sin(3 * th + s.ph[1]) + 0.05 * Math.sin(5 * th + s.ph[2]) + 0.03 * Math.sin(9 * th + s.ph[3]));

/** Terrain height of an island at a point given relative to its centre (0 = sea level at the coast). */
function isleHeight(s: Isle, lx: number, lz: number): number {
  const u = Math.hypot(lx, lz) / coast(s, Math.atan2(lz, lx));
  const fq = 1.1 / Math.sqrt(s.R);
  const n1 = fbm(lx * fq * 0.22 + 7, lz * fq * 0.22 - 3, s.seed, 4);
  const n2 = fbm(lx * fq * 0.8, lz * fq * 0.8, s.seed + 11, 4);
  const foot = (s.beach ? 0.76 : 0.94) + (n1 - 0.5) * 0.1;
  const shore = u >= 1 ? -6 * sstep(1, 1.4, u) : 1.7 * sstep(1, foot, u);
  const face = sstep(foot, foot - 0.17 - n2 * 0.05, u);
  const dome = Math.sqrt(Math.max(0, 1 - (u / foot) * (u / foot)));
  let y = shore + face * s.H * (0.42 + 0.36 * n1 + 0.22 * dome);
  // rock relief across the cliff face, softer bumps over the top
  const ridge = 1 - Math.abs(2 * fbm(lx * fq * 0.55 + 40, lz * fq * 0.55, s.seed + 23, 4) - 1);
  y += face * (1 - face) * 4 * (ridge - 0.55) * s.H * 0.24;
  y += face * (n2 - 0.5) * s.H * 0.14;
  return y;
}

const C = (hex: string) => new THREE.Color(hex);
const SAND = C('#ead9a6');
const SAND_WET = C('#b9a070');
const ROCK_A = C('#6b6258');
const ROCK_B = C('#a39582');
const ROCK_DARK = C('#3d3832');
const GRASS_A = C('#2f7a2c');
const GRASS_B = C('#5a9f35');
const GRASS_C = C('#1d5a2a');

function isleMesh(s: Isle, N: number, mat: THREE.Material): { mesh: THREE.Mesh; height: (lx: number, lz: number) => number; slope: (lx: number, lz: number) => number } {
  const half = s.R * 1.5;
  const step = (half * 2) / N;
  const V = N + 1;
  const hts = new Float32Array(V * V);
  const pos = new Float32Array(V * V * 3);
  const uv = new Float32Array(V * V * 2);
  for (let j = 0; j < V; j++)
    for (let i = 0; i < V; i++) {
      const lx = -half + i * step;
      const lz = -half + j * step;
      const y = isleHeight(s, lx, lz);
      const k = j * V + i;
      hts[k] = y;
      pos.set([lx, y, lz], k * 3);
      // skewed projection: never degenerate on flat ground or on cliffs
      uv.set([(lx + lz) * 0.09, y * 0.16 + (lx - lz) * 0.045], k * 2);
    }
  const idx: number[] = [];
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const a = j * V + i;
      // skip quads that are entirely deep under water
      if (hts[a] < -3.5 && hts[a + 1] < -3.5 && hts[a + V] < -3.5 && hts[a + V + 1] < -3.5) continue;
      idx.push(a, a + V, a + 1, a + 1, a + V, a + V + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const at = (i: number, j: number) => hts[Math.max(0, Math.min(N, j)) * V + Math.max(0, Math.min(N, i))];
  const height = (lx: number, lz: number) => {
    const gx = (lx + half) / step;
    const gz = (lz + half) / step;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    return at(i, j) * (1 - fx) * (1 - fz) + at(i + 1, j) * fx * (1 - fz) + at(i, j + 1) * (1 - fx) * fz + at(i + 1, j + 1) * fx * fz;
  };
  const slope = (lx: number, lz: number) => Math.hypot(height(lx + step, lz) - height(lx - step, lz), height(lx, lz + step) - height(lx, lz - step)) / (2 * step);
  // colour by height and steepness, with sun shadows and crevice shading baked in
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(V * V * 3);
  const c = new THREE.Color();
  const tmp = new THREE.Color();
  const sunH = Math.hypot(SUN_DIR.x, SUN_DIR.z);
  for (let j = 0; j < V; j++)
    for (let i = 0; i < V; i++) {
      const k = j * V + i;
      const y = hts[k];
      const lx = pos[k * 3];
      const lz = pos[k * 3 + 2];
      const steep = 1 - nrm.getY(k);
      const n = fbm(lx * 0.35 + 9, lz * 0.35, s.seed + 5, 3);
      const strata = 0.5 + 0.5 * Math.sin(y * 1.25 + n * 5);
      c.copy(ROCK_A).lerp(ROCK_B, strata * 0.75 + n * 0.25);
      c.lerp(ROCK_DARK, sstep(0.55, 0.9, steep) * 0.35);
      const grass = sstep(0.42, 0.2, steep) * sstep(2.4, 4.2, y);
      tmp.copy(GRASS_A).lerp(GRASS_B, n).lerp(GRASS_C, sstep(0.55, 0.85, fbm(lx * 0.12, lz * 0.12, s.seed + 9, 3)));
      c.lerp(tmp, grass);
      const sand = sstep(2.6, 1.5, y) * sstep(0.5, 0.25, steep);
      tmp.copy(SAND).lerp(SAND_WET, sstep(0.9, 0.1, y));
      c.lerp(tmp, sand);
      // wet, darker rock along the water line
      c.multiplyScalar(1 - 0.3 * sstep(1.1, 0, y) * (1 - sand));
      // crevices: lower than the ground around them
      const around = (at(i - 2, j) + at(i + 2, j) + at(i, j - 2) + at(i, j + 2)) / 4;
      const ao = 1 - Math.max(0, Math.min(0.45, (around - y) / (step * 2.2)));
      // sun shadow: march toward the sun over the terrain
      let lit = 1;
      for (let m = 1; m <= 10; m++) {
        const d = m * step * 1.4;
        const hh = height(lx + (SUN_DIR.x / sunH) * d, lz + (SUN_DIR.z / sunH) * d);
        const ray = y + 0.4 + (SUN_DIR.y / sunH) * d;
        if (hh > ray) {
          lit = Math.min(lit, 1 - Math.min(1, (hh - ray) / 2.5) * 0.5);
        }
      }
      c.multiplyScalar(ao * lit);
      col.set([c.r, c.g, c.b], k * 3);
    }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.set(s.x, 0, s.z);
  return { mesh, height, slope };
}

/** A palm: bent trunk and a crown of drooping fronds, one geometry (atlas texture: fronds left, bark right). */
export function palmGeometry(): THREE.BufferGeometry {
  const top = new THREE.Vector3(1.3, 7, 0);
  const trunk = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, -0.6, 0), new THREE.Vector3(0.3, 3.6, 0), top), 10, 0.21, 7, false);
  const tu = trunk.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < tu.count; i++) tu.setXY(i, 0.8 + tu.getY(i) * 0.18, tu.getX(i) * 5);
  const parts: THREE.BufferGeometry[] = [trunk.toNonIndexed()];
  const r = rng(515);
  const F = 13;
  for (let k = 0; k < F; k++) {
    const L = 3.4 + r() * 1.1;
    const lift = 0.5 + r() * 0.9;
    const S = 8;
    const p: number[] = [];
    const u: number[] = [];
    for (let s2 = 0; s2 <= S; s2++) {
      const t = s2 / S;
      const out = t * L * (1 - t * 0.12);
      const y = Math.sin(t * 2.1) * lift - t * t * (1.9 + lift);
      const w = 0.75;
      // a shallow V along the rib
      p.push(out, y + 0.14, -w, out, y, 0, out, y + 0.14, w);
      u.push(t * 0.75, 0, t * 0.75, 0.5, t * 0.75, 1);
    }
    const ix: number[] = [];
    for (let s2 = 0; s2 < S; s2++) {
      const a = s2 * 3;
      ix.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    fg.setIndex(ix);
    fg.rotateY((k / F) * Math.PI * 2 + r() * 0.3);
    fg.translate(top.x, top.y - 0.05, top.z);
    fg.computeVertexNormals();
    parts.push(fg.toNonIndexed());
  }
  const out = mergeGeometries(parts, false)!;
  for (const g of parts) g.dispose();
  trunk.dispose();
  return out;
}

export function palmTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  // frond: a rib with rows of pointed leaflets
  const r = rng(88);
  for (let i = 0; i < 46; i++) {
    const t = i / 45;
    const x = 6 + t * 370;
    const len = 60 * Math.pow(Math.sin(Math.min(1, t * 1.08 + 0.06) * Math.PI), 0.55);
    for (const dir of [-1, 1]) {
      const sh = 60 + r() * 50;
      g.fillStyle = `rgb(${Math.round(sh * 0.45)}, ${Math.round(90 + sh)}, ${Math.round(sh * 0.4)})`;
      g.beginPath();
      g.moveTo(x - 4, 64);
      g.lineTo(x + 14 + r() * 6, 64 + dir * len);
      g.lineTo(x + 5, 64);
      g.fill();
    }
  }
  g.strokeStyle = '#8fae4a';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 64);
  g.lineTo(380, 64);
  g.stroke();
  // bark: rings up the trunk
  g.fillStyle = '#7a5c3c';
  g.fillRect(400, 0, 112, 128);
  for (let y = 0; y < 128; y += 9) {
    g.fillStyle = y % 18 ? '#5e452c' : '#94714a';
    g.fillRect(400, y, 112, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** A lumpy tree crown (jungle canopy seen from the water). */
function crownGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 0.72 + fbm(x * 2.2 + 5, z * 2.2 + y * 2.2, 3, 3) * 0.6;
    p.setXYZ(i, x * k, y * k * 0.78, z * k);
    const sh = 0.45 + 0.55 * sstep(-0.6, 0.8, y) * (0.75 + 0.5 * fbm(x * 6, z * 6 + y * 6, 8, 2));
    col.set([sh, sh, sh], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** A sea rock: a boulder shaped with layered noise. */
export function rockGeometry(seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 5);
  const p = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  const uv = new Float32Array(p.count * 2);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const a = fbm(x * 1.3 + 3, z * 1.3 + y * 0.9, seed, 4);
    const ridge = 1 - Math.abs(2 * fbm(x * 2.4 + y * 2.1, z * 2.4 - y, seed + 7, 4) - 1);
    const k = 0.62 + a * 0.6 + ridge * 0.2;
    p.setXYZ(i, x * k, y * k * 1.25, z * k);
    c.copy(ROCK_A).lerp(ROCK_B, a * 0.7 + 0.3 * Math.sin(y * 5 + a * 6) * 0.5 + 0.2).lerp(ROCK_DARK, (1 - ridge) * 0.3);
    col.set([c.r, c.g, c.b], i * 3);
    uv.set([(x + z) * 0.9, y * 1.3 + (x - z) * 0.4], i * 2);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export interface Islands {
  group: THREE.Group;
  shore: THREE.Texture;
  /** world rectangle the shore texture covers */
  minX: number;
  minZ: number;
  size: number;
  dispose(): void;
}

/** Islands, palms, jungle and sea rocks around a course (never on it), and the map of where the coasts are. */
export function buildIslands(track: Track, quality: 'low' | 'high'): Islands {
  const group = new THREE.Group();
  const trash: Array<{ dispose(): void }> = [];
  const r = rng(track.n * 7919);
  const hw = track.halfWidth;
  const clear = (x: number, z: number, need: number) => {
    for (let i = 0; i < track.n; i += 3) if (Math.hypot(track.xs[i] - x, track.zs[i] - z) < need) return false;
    return true;
  };
  const grain = grainTexture(256);
  const land = new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, bumpMap: grain, bumpScale: 2.2, roughness: 0.93, metalness: 0 });
  trash.push(grain, land);

  const isles: Isle[] = [];
  for (let tries = 0; tries < 900 && isles.length < 17; tries++) {
    const far = isles.length >= 9;
    const x = (r() - 0.5) * (far ? 1500 : 720);
    const z = (r() - 0.5) * (far ? 1500 : 720);
    const R = far ? 70 + r() * 90 : 20 + r() * 34;
    if (!clear(x, z, hw + R * 1.45 + 10)) continue;
    if (isles.some((o) => Math.hypot(o.x - x, o.z - z) < (o.R + R) * 1.5)) continue;
    isles.push({ x, z, R, H: R * (0.34 + r() * 0.34), seed: Math.floor(r() * 1e6), beach: r() < 0.65, ph: [r() * 6.3, r() * 6.3, r() * 6.3, r() * 6.3] });
  }
  // sea rocks standing in open water outside the buoy lines
  const stacks: Isle[] = [];
  for (let tries = 0; tries < 500 && stacks.length < 12; tries++) {
    const x = (r() - 0.5) * 760;
    const z = (r() - 0.5) * 760;
    const R = 2.2 + r() * 4.5;
    if (!clear(x, z, hw + R + 7) || clear(x, z, hw + 70)) continue;
    if (isles.some((o) => Math.hypot(o.x - x, o.z - z) < o.R * 1.5 + R)) continue;
    stacks.push({ x, z, R, H: R * (1 + r() * 1.3), seed: Math.floor(r() * 1e6), beach: false, ph: [0, 0, 0, 0] });
  }

  const palmSpots: THREE.Matrix4[] = [];
  const crownSpots: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  isles.forEach((s, n) => {
    const near = n < 9;
    const N = quality === 'high' ? (near ? 120 : 84) : near ? 64 : 44;
    const { mesh, height, slope } = isleMesh(s, N, land);
    group.add(mesh);
    // palms lean out over the beaches
    if (near && s.beach) {
      const want = 5 + Math.floor(s.R / 5);
      for (let k = 0, tries = 0; k < want && tries < want * 12; tries++) {
        const th = r() * Math.PI * 2;
        const d = coast(s, th) * (0.8 + r() * 0.17);
        const lx = Math.cos(th) * d;
        const lz = Math.sin(th) * d;
        const y = height(lx, lz);
        if (y < 0.5 || y > 2.6 || slope(lx, lz) > 0.5) continue;
        const sc = 0.8 + r() * 0.55;
        e.set((r() - 0.5) * 0.3, r() * Math.PI * 2, (r() - 0.5) * 0.3);
        palmSpots.push(new THREE.Matrix4().compose(new THREE.Vector3(s.x + lx, y, s.z + lz), q.setFromEuler(e), new THREE.Vector3(sc, sc, sc)));
        k++;
      }
    }
    // jungle canopy over the high ground
    const want = Math.min(near ? 90 : 60, Math.floor((s.R * s.R) / (near ? 26 : 150)));
    for (let k = 0, tries = 0; k < want && tries < want * 8; tries++) {
      const th = r() * Math.PI * 2;
      const d = coast(s, th) * Math.sqrt(r()) * 0.8;
      const lx = Math.cos(th) * d;
      const lz = Math.sin(th) * d;
      const y = height(lx, lz);
      if (y < 3.6 || slope(lx, lz) > 0.55) continue;
      const sc = (near ? 2.4 : 6) + r() * (near ? 2.6 : 6);
      m4.compose(new THREE.Vector3(s.x + lx, y + sc * 0.42, s.z + lz), q.setFromEuler(e.set(0, r() * 6.3, 0)), new THREE.Vector3(sc, sc * (0.8 + r() * 0.4), sc));
      const shade = 0.7 + r() * 0.5;
      crownSpots.push({ m: m4.clone(), c: new THREE.Color().setRGB(0.1 * shade + r() * 0.06, 0.36 * shade + r() * 0.08, 0.1 * shade) });
      k++;
    }
  });
  if (palmSpots.length) {
    const pg = palmGeometry();
    const pt = palmTexture();
    const pm = new THREE.MeshStandardMaterial({ map: pt, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
    const palms = new THREE.InstancedMesh(pg, pm, palmSpots.length);
    palmSpots.forEach((m, i) => palms.setMatrixAt(i, m));
    group.add(palms);
    trash.push(pg, pt, pm);
  }
  if (crownSpots.length) {
    const cg = crownGeometry();
    const cm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    const crowns = new THREE.InstancedMesh(cg, cm, crownSpots.length);
    crownSpots.forEach((s, i) => {
      crowns.setMatrixAt(i, s.m);
      crowns.setColorAt(i, s.c);
    });
    group.add(crowns);
    trash.push(cg, cm);
  }
  const rockGeos = [rockGeometry(11), rockGeometry(29), rockGeometry(47)];
  trash.push(...rockGeos);
  stacks.forEach((s, i) => {
    const rock = new THREE.Mesh(rockGeos[i % 3], land);
    rock.position.set(s.x, s.H * 0.18, s.z);
    rock.scale.set(s.R, s.H, s.R * (0.8 + r() * 0.4));
    rock.rotation.y = r() * 6.3;
    group.add(rock);
  });

  // shore map: how close each patch of water is to land (drives shallows and surf in the ocean shader)
  const xs = track.xs;
  const zs = track.zs;
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const size = 920;
  const minX = cx - size / 2;
  const minZ = cz - size / 2;
  const P = quality === 'high' ? 1024 : 512;
  const px = size / P;
  const data = new Uint8Array(P * P);
  const stamp = (s: Isle, reach: number) => {
    const rad = s.R * 1.3 * reach;
    const i0 = Math.max(0, Math.floor((s.x - rad - minX) / px));
    const i1 = Math.min(P - 1, Math.ceil((s.x + rad - minX) / px));
    const j0 = Math.max(0, Math.floor((s.z - rad - minZ) / px));
    const j1 = Math.min(P - 1, Math.ceil((s.z + rad - minZ) / px));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const lx = minX + (i + 0.5) * px - s.x;
        const lz = minZ + (j + 0.5) * px - s.z;
        const u = Math.hypot(lx, lz) / coast(s, Math.atan2(lz, lx));
        const v = Math.round(sstep(reach, 0.97, u) * 255);
        if (v > data[j * P + i]) data[j * P + i] = v;
      }
  };
  for (const s of isles) stamp(s, 1.75);
  for (const s of stacks) stamp(s, 2.6);
  const shore = new THREE.DataTexture(data, P, P, THREE.RedFormat);
  shore.minFilter = shore.magFilter = THREE.LinearFilter;
  shore.needsUpdate = true;
  trash.push(shore);

  return {
    group,
    shore,
    minX,
    minZ,
    size,
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && !rockGeos.includes(m.geometry)) m.geometry.dispose();
      });
      for (const t of trash) t.dispose();
    },
  };
}
