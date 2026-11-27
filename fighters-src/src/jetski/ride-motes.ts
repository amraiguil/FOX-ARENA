import * as THREE from 'three';
import { GLSL_SWELL, NO_MIRROR, type Look } from './environment';

/**
 * Windborne motes the racer rides through: fine sea mist with a few drifting petals
 * (tropical) or warm pollen and dust (marina at golden hour).
 *
 * Built after the "ride particles and clouds" recipe:
 *  - one fixed pool of instanced quads, seeded once (station, altitude, wind phase, size, kind);
 *  - every mote lives in a bounded box that rides ahead of the camera; its position wraps with a
 *    positive modulo, so travelling forward carries motes past the rider and new ones appear ahead;
 *  - both ends of the wrap fade out (box edges in field coordinates, then very near and very far
 *    in camera depth), and the sideways offset is re-seeded at the hidden boundary;
 *  - motes ride the swell: their height is the sea at their own displaced position plus altitude;
 *  - streaks come from projecting last frame's and this frame's position through their own camera
 *    matrices; the history is reset after a camera cut;
 *  - highlights use the course's sun (direction and colour), so golden hour lights them warm;
 *  - transparent, depth-tested, no depth writes: a mote passes in front of or behind the jetski.
 */

/** the box the motes live in: width (x), height range (y), depth along travel */
export const MOTE_BOX = new THREE.Vector3(56, 7, 64);
/** how far ahead of the camera the box is centred */
export const MOTE_AHEAD = 22;

/** positive modulo, as the GPU code uses it */
export const pmod = (v: number, s: number) => ((v % s) + s) % s;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** visibility by camera depth: hidden right at the lens and at the far end of the box */
export const depthFade = (depth: number) => smooth(0.9, 2.6, depth) * (1 - smooth(34, 50, depth));
/** visibility by distance to the box edge, 0..0.5 of the box (0 = on the wrap seam) */
export const edgeFade = (fromEdge: number) => smooth(0.0, 0.1, fromEdge);

const VERT = /* glsl */ `
uniform float uTime;
uniform float uPrevTime;
uniform vec3 uCenter;
uniform vec3 uPrevCenter;
uniform vec3 uBox;
uniform mat4 uPrevViewProj;
uniform vec3 uSun;
uniform vec2 uWind;
uniform float uFloorY;
attribute vec4 aSeed;   // x, z station in the box (0..1), altitude (0..1), wind phase
attribute vec2 aShape;  // size, kind (0 = grain, 1 = petal/seed)
varying vec2 vUv;
varying float vAlpha;
varying float vKind;
varying float vGlint;
#ifdef FLAT_FLOOR
float swell(vec2 p, float t) { return uFloorY; }
#else
${GLSL_SWELL}
#endif
float hh(float n) { return fract(sin(n * 91.345) * 47453.21); }
// where this mote is at time t with the box centred on c; w = fade, cell = which wrap it is on
vec3 motePos(float t, vec3 c, out float fade, out vec2 cell) {
  vec2 wind = uWind * t;
  float ph = aSeed.w * 6.2831;
  vec2 flutter = vec2(sin(t * 0.9 + ph), cos(t * 0.7 + ph * 1.3)) * (0.35 + aShape.y * 0.6);
  vec2 raw = aSeed.xy * uBox.xz + wind + flutter - (c.xz - uBox.xz * 0.5);
  cell = floor(raw / uBox.xz);
  vec2 local = raw - cell * uBox.xz; // positive modulo: 0..box
  // a new sideways place every time the mote comes round (the seam is faded, so it is never seen)
  local.x = mod(local.x + hh(cell.y * 7.13 + aSeed.w * 13.0) * uBox.x * 0.6, uBox.x);
  vec2 xz = c.xz - uBox.xz * 0.5 + local;
  vec2 fromEdge = min(local, uBox.xz - local) / uBox.xz;
  fade = smoothstep(0.0, 0.1, fromEdge.x) * smoothstep(0.0, 0.1, fromEdge.y);
  float alt = 0.25 + aSeed.z * aSeed.z * uBox.y + sin(t * 1.3 + ph) * 0.12;
  return vec3(xz.x, swell(xz, t) + alt, xz.y);
}
void main() {
  float fade, fadePrev;
  vec2 cell, cellPrev;
  vec3 p = motePos(uTime, uCenter, fade, cell);
  vec3 pp = motePos(uPrevTime, uPrevCenter, fadePrev, cellPrev);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  float vis = fade * smoothstep(0.9, 2.6, depth) * (1.0 - smoothstep(34.0, 50.0, depth));
  vec4 clip = projectionMatrix * mv;
  vec4 clipPrev = uPrevViewProj * vec4(pp, 1.0);
  // screen-space motion since last frame (none across a wrap)
  vec2 ndc = clip.xy / clip.w;
  vec2 ndcPrev = clipPrev.xy / clipPrev.w;
  // in square units (x scaled by the aspect) so the streak keeps its shape on any screen
  float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
  vec2 vel = (cell == cellPrev && clipPrev.w > 0.0) ? (ndc - ndcPrev) * vec2(aspect, 1.0) : vec2(0.0);
  float vl = length(vel);
  vec2 dir = vl > 1e-5 ? vel / vl : vec2(0.0, 1.0);
  vec2 side = vec2(-dir.y, dir.x);
  float size = aShape.x;
  // quad: across = size, along = size + the streak (capped)
  float streak = min(vl * 0.5, 0.06);
  vec2 corner = position.xy; // -0.5..0.5
  float sizeNdc = size * projectionMatrix[1][1] / max(depth, 0.5);
  vec2 off = side * corner.x * sizeNdc + dir * (corner.y * sizeNdc + (corner.y - 0.5) * streak * 0.5);
  off.x /= aspect;
  clip.xy += off * clip.w;
  gl_Position = clip;
  vUv = corner + 0.5;
  vKind = aShape.y;
  vAlpha = vis * (1.0 - min(streak * 6.0, 0.55));
  // glint: motes between the eye and the sun light up (forward scattering)
  vec3 toMote = normalize(p - cameraPosition);
  vGlint = pow(max(dot(toMote, uSun), 0.0), 6.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uGrain;
uniform vec3 uPetal;
uniform vec3 uSunCol;
uniform float uOpacity;
varying vec2 vUv;
varying float vAlpha;
varying float vKind;
varying float vGlint;
void main() {
  vec2 c = vUv - 0.5;
  float a;
  vec3 col;
  if (vKind < 0.5) {
    // a soft round grain
    a = 1.0 - smoothstep(0.0, 0.5, length(c));
    col = uGrain;
  } else {
    // a small seed or petal: an almond with a brighter vein
    vec2 q = c * vec2(2.2, 1.0);
    a = 1.0 - smoothstep(0.36, 0.5, length(q));
    col = mix(uPetal, uPetal * 1.25 + 0.08, 1.0 - smoothstep(0.0, 0.08, abs(c.x)));
  }
  col += uSunCol * vGlint * 0.9;
  float alpha = a * vAlpha * uOpacity * (0.85 + vGlint * 0.15);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface MoteLook {
  grain: string;
  petal: string;
  opacity: number;
}
const MOTE_LOOKS: Record<'tropical' | 'sunset', MoteLook> = {
  tropical: { grain: '#e9f7ff', petal: '#fff3d6', opacity: 0.8 },
  sunset: { grain: '#ffd9a0', petal: '#ffbf7a', opacity: 0.9 },
};

/** Options for places other than the open sea (a fight stage: flat floor, no travel). */
export interface MoteOptions {
  /** box size (width, height range, depth) */
  box?: THREE.Vector3;
  /** how far ahead of the camera the box sits (0 = use a fixed centre given to update) */
  ahead?: number;
  /** flat floor height instead of the sea swell */
  floorY?: number;
  /** wind drift (world units per second, x and z) */
  wind?: [number, number];
  /** instance counts (high, low) */
  counts?: [number, number];
  /** share of petals/seeds/leaves among the grains */
  petals?: number;
  /** size scale */
  scale?: number;
}

export class RideMotes {
  readonly mesh: THREE.Mesh;
  readonly count: number;
  private readonly mat: THREE.ShaderMaterial;
  private readonly prevViewProj = new THREE.Matrix4();
  private readonly prevCenter = new THREE.Vector3();
  private readonly lastCam = new THREE.Vector3();
  private prevTime = 0;
  private hasHistory = false;

  private readonly ahead: number;
  constructor(quality: 'low' | 'high', opts: MoteOptions = {}) {
    const counts = opts.counts ?? [920, 425];
    this.count = quality === 'high' ? counts[0] : counts[1];
    this.ahead = opts.ahead ?? MOTE_AHEAD;
    const sc = opts.scale ?? 1;
    const petalShare = opts.petals ?? 0.07;
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    const seed = new Float32Array(this.count * 4);
    const shape = new Float32Array(this.count * 2);
    let s = 1234567;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < this.count; i++) {
      seed.set([rnd(), rnd(), rnd(), rnd()], i * 4);
      // mostly tiny grains, a few recognisable petals or seeds
      const petal = rnd() < petalShare;
      shape.set([(petal ? 0.24 + rnd() * 0.12 : 0.065 + rnd() * rnd() * 0.15) * sc, petal ? 1 : 0], i * 2);
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 2));
    geo.instanceCount = this.count;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      defines: opts.floorY !== undefined ? { FLAT_FLOOR: 1 } : {},
      depthWrite: false,
      // the quad is laid out along the screen motion, so its winding can flip
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uPrevTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uPrevCenter: { value: new THREE.Vector3() },
        uBox: { value: (opts.box ?? MOTE_BOX).clone() },
        uWind: { value: new THREE.Vector2(...(opts.wind ?? [0.55, 0.22])) },
        uFloorY: { value: opts.floorY ?? 0 },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Color('#ffffff') },
        uGrain: { value: new THREE.Color(MOTE_LOOKS.tropical.grain) },
        uPetal: { value: new THREE.Color(MOTE_LOOKS.tropical.petal) },
        uOpacity: { value: MOTE_LOOKS.tropical.opacity },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    // never in the water's mirror image
    this.mesh.layers.set(NO_MIRROR);
    this.mesh.renderOrder = 2;
  }

  /** Share the course's sun and weather with the motes. */
  /** Colours and light directly (fight stages). */
  setColors(sun: THREE.Vector3, sunColor: THREE.ColorRepresentation, grain: THREE.ColorRepresentation, petal: THREE.ColorRepresentation, opacity: number): void {
    const u = this.mat.uniforms;
    u.uSun.value.copy(sun).normalize();
    u.uSunCol.value.set(sunColor);
    u.uGrain.value.set(grain);
    u.uPetal.value.set(petal);
    u.uOpacity.value = opacity;
  }

  setLook(look: Look, theme: 'tropical' | 'sunset'): void {
    const u = this.mat.uniforms;
    u.uSun.value.copy(look.sun);
    u.uSunCol.value.set(look.sunColor);
    const m = MOTE_LOOKS[theme];
    u.uGrain.value.set(m.grain);
    u.uPetal.value.set(m.petal);
    u.uOpacity.value = m.opacity;
  }

  /** The box centre for a camera: ahead of it along its view, on the sea. */
  static centerFor(camera: THREE.Camera, out: THREE.Vector3, ahead = MOTE_AHEAD): THREE.Vector3 {
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1);
    fwd.normalize();
    return out.copy(camera.position).addScaledVector(fwd, ahead).setY(0);
  }

  /** Call after the camera is placed for the frame. A jump of the camera counts as a cut. */
  update(time: number, camera: THREE.PerspectiveCamera, fixedCenter?: THREE.Vector3): void {
    const u = this.mat.uniforms;
    const center = fixedCenter ? (u.uCenter.value as THREE.Vector3).copy(fixedCenter) : RideMotes.centerFor(camera, u.uCenter.value as THREE.Vector3, this.ahead);
    const cut = !this.hasHistory || camera.position.distanceTo(this.lastCam) > 12;
    if (cut) this.resetHistory();
    u.uTime.value = time;
    u.uPrevTime.value = cut ? time : this.prevTime;
    (u.uPrevCenter.value as THREE.Vector3).copy(cut ? center : this.prevCenter);
    const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    (u.uPrevViewProj.value as THREE.Matrix4).copy(cut ? vp : this.prevViewProj);
    // remember this frame for the next one's streaks
    this.prevViewProj.copy(vp);
    this.prevCenter.copy(center);
    this.prevTime = time;
    this.lastCam.copy(camera.position);
    this.hasHistory = true;
  }

  /** Forget last frame's position (after a seek, a restart or a camera cut): no streak next frame. */
  resetHistory(): void {
    this.hasHistory = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
