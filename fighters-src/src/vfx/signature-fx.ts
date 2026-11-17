import * as THREE from 'three';
import type { Fighter } from '../characters/fighter';
import type { Projectile } from '../combat/projectile';
import type { FighterLook } from '../characters/character-view';
import { GEYSER_FRAMES } from '../data/characters/bastion';
import { BLOOM_ARROWS, PRISM_LANCE_FRAME } from '../data/characters/pip';
import { NIGHT_BLINKS, NIGHT_OPEN } from '../data/characters/nyx';
import { BEAM_FRAG, BEAM_VERT, BURST_FRAG, NOISE, planeMaterial, type EmitFn } from './eclipse-fx';

/**
 * Visuals for the signature supers and climaxes of BASTION, PIP, NYX, MIRA and NOVA.
 *
 * Every effect is a function of the attacker's current move frame, so hit-stop, slow motion and the
 * test hold freeze or scrub it for free. Each climax is staged around its own idea:
 *   BASTION  Leviathan Maelstrom  the arena floods; the current carries the opponent round a whirlpool
 *   PIP      Prism Bloom          PIP is unseen; arrows from every side stick, then all bloom at once
 *   NYX      Night Without Dawn   the world turns to ink; cuts hang in the air, then open together
 *   MIRA     Code Blue            an X-ray: target locks, a heart monitor, "CLEAR!", defibrillator shocks
 *   NOVA     Supernova Talon      the camera follows the opponent into the sky; an owl constellation;
 *                                 a comet dive back to a crater
 * Besides the shared particle emitter, a climax can restyle the fighters (`looks`: shift, hide,
 * silhouette, X-ray) and steer the camera (`camFocus`); the fight scene applies both every frame.
 */

/* ================================================================ shaders */

/** Plane shaders that work in the plane's own 0..1 UV square. */
const LOCAL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const STARS = /* glsl */ `
float stars(vec2 p, float scale, float t) {
  vec2 c = floor(p * scale);
  vec2 f = fract(p * scale) - 0.5;
  float h = h31(vec3(c, 3.0));
  if (h < 0.92) return 0.0;
  vec2 o = vec2(h31(vec3(c, 7.0)), h31(vec3(c, 11.0))) - 0.5;
  float d = length(f - o * 0.6);
  float tw = 0.6 + 0.4 * sin(t * (2.0 + h * 5.0) + h * 40.0);
  return smoothstep(0.09, 0.0, d) * tw * (h - 0.92) * 12.0;
}`;

/** A water (or light) column: an open cylinder whose surface rushes upward, foaming at the rim. */
const COLUMN_VERT = /* glsl */ `
uniform float uTime;
uniform float uWobble;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
${NOISE}
void main() {
  vUv = uv;
  vec3 p = position;
  float n = vnoise(vec3(uv.x * 6.0, uv.y * 4.0 - uTime * 6.0, uTime));
  p.xz *= 1.0 + (n - 0.5) * uWobble;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const COLUMN_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uSpeed;
uniform float uTwist;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uFoam;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
${NOISE}
void main() {
  float facing = abs(dot(normalize(vN), normalize(vV)));
  vec2 q = vec2(vUv.x * 3.0 + vUv.y * uTwist, vUv.y * 2.0 - uTime * uSpeed);
  float n = fbm3(vec3(q * vec2(2.0, 1.5), uTime * 0.6));
  float streak = vnoise(vec3(vUv.x * 26.0 + vUv.y * uTwist * 8.0, vUv.y * 3.0 - uTime * uSpeed * 2.0, 2.0));
  vec3 col = mix(uDeep, uMid, smoothstep(0.3, 0.7, n));
  float ribs = smoothstep(0.45, 0.8, vnoise(vec3(vUv.x * 40.0 + vUv.y * uTwist * 6.0, vUv.y * 1.5 - uTime * uSpeed * 1.5, 7.0)));
  float foam = smoothstep(0.55, 0.8, n + streak * 0.35) + ribs * 0.55 + pow(1.0 - facing, 2.0) * 0.6;
  col = mix(col, uFoam, clamp(foam, 0.0, 1.0));
  // ragged, frothing top; soft foot
  float rag = smoothstep(0.0, 0.14, (1.0 - vUv.y) - (n - 0.5) * 0.3);
  float a = (0.62 + 0.38 * clamp(foam, 0.0, 1.0)) * rag * smoothstep(0.0, 0.04, vUv.y) * uOpacity;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A whirlpool on the floor (world space): spiral arms of water winding into a dark eye. */
const WHIRL_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
uniform float uSize;
uniform vec2 uCenter;
uniform vec3 uA;
uniform vec3 uB;
varying vec3 vW;
${NOISE}
void main() {
  vec2 p = (vW.xz - uCenter) / uSize;
  float r = length(p);
  float a = atan(p.y, p.x);
  float arms = 0.5 + 0.5 * sin(a * 4.0 + log(r + 0.05) * 7.0 + uTime * 6.0);
  float n = fbm3(vec3(p * 4.0, uTime * 0.8));
  vec3 col = mix(uA, uB, smoothstep(0.35, 0.95, arms * 0.7 + n * 0.5));
  col += vec3(0.9) * smoothstep(0.82, 1.0, arms) * 0.5 * smoothstep(0.15, 0.6, r);
  float eye = smoothstep(0.06, 0.3, r);
  col *= mix(0.1, 1.0, eye);
  float al = smoothstep(1.0, 0.7, r) * (0.6 + 0.4 * arms) * uAmt;
  gl_FragColor = vec4(col, clamp(al, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A magic circle: rings, rotating runes, a hexagram and spokes (premultiplied additive). */
const SIGIL_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
uniform vec3 uColor;
uniform vec3 uHot;
varying vec2 vUv;
${NOISE}
float ring(float r, float c, float w) { return smoothstep(w, 0.0, abs(r - c)); }
vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float s = ring(r, 0.95, 0.025) + ring(r, 0.85, 0.012) + ring(r, 0.56, 0.016) + ring(r, 0.3, 0.02);
  float ra = a + uTime * 0.7;
  float band = step(0.875, r) * step(r, 0.925);
  float runes = step(0.55, vnoise(vec3(floor(ra * 56.0 / 6.2832), floor(r * 40.0), 1.0))) * band;
  s += runes * 0.9;
  float hex = 0.0;
  for (int i = 0; i < 6; i++) {
    float th = float(i) * 1.0472 - uTime * 0.35;
    vec2 d = vec2(cos(th), sin(th));
    hex += smoothstep(0.014, 0.0, abs(dot(p, d) - 0.425)) * step(r, 0.85);
  }
  s += hex * 0.8;
  float spokes = pow(abs(sin((a - uTime * 1.3) * 8.0)), 40.0) * step(0.3, r) * step(r, 0.56);
  s += spokes * 0.7;
  float glow = exp(-r * r * 3.0) * 0.22 + smoothstep(1.0, 0.9, r) * 0.05;
  vec3 col = mix(uColor, uHot, clamp(s * 0.55, 0.0, 1.0));
  col = mix(col, hue(a / 6.2832 + uTime * 0.15) * 1.2, 0.35 * band);
  float al = (s + glow) * uAmt * smoothstep(1.02, 0.97, r);
  gl_FragColor = vec4(col * al, al);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The backdrop: 1 the night sky above the clouds, 2 ink (flat crimson paper, a pale disc). */
const SKY_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uMode;
uniform vec2 uCenter;
varying vec3 vW;
${NOISE}
${STARS}
void main() {
  vec2 p = vW.xy - uCenter;
  vec3 col;
  if (uMode < 1.5) {
    // high night sky: indigo, the milky way, dense stars
    col = mix(vec3(0.0, 0.0, 0.03), vec3(0.04, 0.05, 0.16), clamp((p.y - 2.0) / 16.0, 0.0, 1.0));
    float band = exp(-pow((p.y - p.x * 0.3 - 12.0) * 0.3, 2.0));
    float n = fbm3(vec3(p * 0.3, uTime * 0.04));
    col += mix(vec3(0.2, 0.25, 0.9), vec3(1.0, 0.7, 0.3), n) * band * smoothstep(0.35, 0.75, n) * 0.7;
    col += vec3(1.0, 0.95, 0.85) * (stars(p, 1.6, uTime) + stars(p + 9.0, 3.4, uTime) * 0.7 + band * stars(p + 3.0, 6.0, uTime) * 0.6);
  } else {
    // ink: crimson paper with a dry-brush grain, and a pale disc that never rises
    float grain = fbm3(vec3(p * vec2(0.5, 5.0), 1.0));
    float fibre = vnoise(vec3(p * vec2(30.0, 2.0), 4.0));
    col = mix(vec3(0.5, 0.02, 0.04), vec3(0.78, 0.07, 0.06), grain) * (0.92 + 0.08 * fibre);
    float disc = smoothstep(1.5, 1.42, length(p - vec2(3.2, 3.4)));
    col = mix(col, vec3(0.96, 0.88, 0.78), disc);
    // a brush stroke of black across the bottom
    float stroke = smoothstep(0.1, -0.1, p.y - 0.4 - (grain - 0.5) * 1.2);
    col = mix(col, vec3(0.0), stroke);
  }
  gl_FragColor = vec4(col, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Flood water seen from above (world space): rolling swell, foam, and a swirl round the whirlpool. */
const SURF_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
uniform float uSwirl;
uniform vec2 uCenter;
varying vec3 vW;
${NOISE}
void main() {
  vec2 p = vW.xz;
  vec2 d = p - uCenter;
  float r = length(d);
  float a = atan(d.y, d.x);
  float sw = uSwirl * exp(-r * 0.4);
  vec2 q = p + vec2(-sin(a), cos(a)) * sw * (1.5 + sin(uTime * 2.0 + r));
  float n = fbm3(vec3(q * 0.9 + vec2(uTime * 0.3, 0.0), uTime * 0.3));
  float n2 = fbm3(vec3(q * 3.0 - vec2(0.0, uTime * 0.6), uTime * 0.6));
  float spiral = 0.5 + 0.5 * sin(a * 3.0 + log(r + 0.1) * 6.0 + uTime * 7.0);
  vec3 col = mix(vec3(0.0, 0.1, 0.17), vec3(0.04, 0.42, 0.56), n);
  col += vec3(0.85, 0.97, 1.0) * smoothstep(0.62, 0.82, n2) * 0.45;
  col += vec3(1.0) * smoothstep(0.7, 0.95, spiral * 0.6 + n2 * 0.5) * sw * 0.5;
  col += vec3(0.5, 0.7, 0.8) * pow(n2, 4.0) * 0.6;
  float edge = smoothstep(16.0, 10.0, abs(d.x));
  gl_FragColor = vec4(col, uAmt * 0.85 * edge);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The front of the flood (world space, in front of the fighters): tinted water up to the level, caustics, a bright surface line. */
const BODY_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
uniform float uLevel;
varying vec3 vW;
${NOISE}
void main() {
  vec2 p = vW.xy;
  float lv = uLevel + 0.05 * sin(p.x * 2.5 + uTime * 4.0) + 0.03 * sin(p.x * 7.0 - uTime * 6.0);
  float below = smoothstep(lv + 0.01, lv - 0.04, p.y);
  float surf = smoothstep(0.05, 0.0, abs(p.y - lv));
  float w = fbm3(vec3(p * 0.8, uTime * 0.4));
  float c = pow(1.0 - abs(sin((p.x + w * 2.0) * 4.0) * sin((p.y + w * 2.0) * 3.0 - uTime)), 8.0);
  vec3 col = mix(vec3(0.0, 0.2, 0.32), vec3(0.08, 0.55, 0.7), clamp(p.y / max(lv, 0.1), 0.0, 1.0));
  col += vec3(0.6, 0.95, 1.0) * c * 0.4;
  col = mix(col, vec3(0.9, 1.0, 1.0), surf);
  gl_FragColor = vec4(col, (below * 0.42 + surf * 0.85) * uAmt);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A lock-on target marker: broken rotating ring, inner ring, cross hairs (additive). */
const RETICLE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x) + uTime * 2.5;
  float ring = smoothstep(0.05, 0.0, abs(r - 0.82)) * step(0.3, fract(a * 4.0 / 6.2832));
  float inner = smoothstep(0.03, 0.0, abs(r - 0.36));
  float hair = (smoothstep(0.035, 0.0, abs(p.x)) * step(0.48, abs(p.y)) + smoothstep(0.035, 0.0, abs(p.y)) * step(0.48, abs(p.x))) * step(r, 1.0);
  float dotC = smoothstep(0.1, 0.0, r);
  float s = ring + inner + hair + dotC;
  gl_FragColor = vec4(uColor * s * uAmt, s * uAmt);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A sea of moonlit cloud seen from above (world space). */
const CLOUD_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
varying vec3 vW;
${NOISE}
void main() {
  vec2 p = vW.xz * 0.12 + vec2(uTime * 0.03, 0.0);
  float n = fbm3(vec3(p, uTime * 0.03));
  float n2 = fbm3(vec3(p * 3.0, 1.0));
  float d = smoothstep(0.33, 0.62, n * 0.8 + n2 * 0.35);
  vec3 col = mix(vec3(0.12, 0.14, 0.3), vec3(0.8, 0.82, 0.95), n2);
  col = mix(col, vec3(1.0, 0.88, 0.7), smoothstep(0.62, 0.9, n2) * 0.3);
  gl_FragColor = vec4(col, d * uAmt);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A crescent slash on the right half of its square, revealed bottom-to-top by uSweep (additive). */
const CRESCENT_FRAG = /* glsl */ `
uniform float uAmt;
uniform float uSweep;
uniform float uTime;
uniform float uThin;
uniform vec3 uColor;
uniform vec3 uHot;
varying vec2 vUv;
${NOISE}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float t = (a + 1.5) / 3.0;
  float inArc = step(0.0, t) * step(t, uSweep);
  float taper = sin(clamp(t, 0.0, 1.0) * 3.1416);
  float w = 0.01 + 0.14 * taper * (1.0 - uThin * 0.78);
  float d = abs(r - 0.74 - (vnoise(vec3(a * 8.0, uTime * 6.0, 0.0)) - 0.5) * 0.04);
  float core = smoothstep(w, 0.0, d);
  float glow = smoothstep(w * 3.2, 0.0, d) * 0.45 * (1.0 - uThin * 0.85);
  float lead = smoothstep(uSweep - 0.55, uSweep, t);
  float s = (core + glow) * inArc * (0.35 + 0.65 * lead);
  vec3 col = mix(uColor, uHot, clamp(core * lead, 0.0, 1.0));
  gl_FragColor = vec4(col * s * uAmt, s * uAmt);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A heart monitor trace: beats sweep left to right, fading behind the head; uFlat flattens it. */
const ECG_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
uniform float uFlat;
uniform float uBeats;
uniform vec3 uColor;
varying vec2 vUv;
float ecg(float x) {
  float t = fract(x);
  float y = 0.12 * exp(-pow((t - 0.18) / 0.035, 2.0));
  y -= 0.15 * exp(-pow((t - 0.37) / 0.012, 2.0));
  y += 1.0 * exp(-pow((t - 0.4) / 0.013, 2.0));
  y -= 0.32 * exp(-pow((t - 0.43) / 0.012, 2.0));
  y += 0.25 * exp(-pow((t - 0.65) / 0.05, 2.0));
  return y;
}
float trace(float x) { return mix(ecg(x * uBeats), 0.0, uFlat) * 0.4 + 0.35; }
void main() {
  float d = 1.0;
  for (int i = -5; i <= 5; i++) {
    float o = float(i) * 0.0016;
    vec2 q = vec2(vUv.x + o, trace(vUv.x + o));
    d = min(d, length((vUv - q) * vec2(6.0, 1.0)));
  }
  float head = fract(uTime * 0.45);
  float age = fract(head - vUv.x);
  float bright = exp(-age * 2.5) * smoothstep(0.0, 0.015, age);
  float line = smoothstep(0.03, 0.0, d) + smoothstep(0.12, 0.0, d) * 0.35;
  float hot = exp(-pow(age / 0.006, 2.0));
  vec3 col = mix(uColor, vec3(1.0), clamp(hot * 1.5 + line * bright * 0.3, 0.0, 1.0));
  float al = line * (0.15 + bright) * uAmt + hot * smoothstep(0.2, 0.0, d) * uAmt;
  gl_FragColor = vec4(col * al, al);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A glowing orb: fresnel rim and boiling light (comet heads, the supernova, the heartbeat). */
const ORB_VERT = /* glsl */ `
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
const ORB_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAmt;
uniform vec3 uColor;
uniform vec3 uHot;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
${NOISE}
void main() {
  float facing = abs(dot(normalize(vN), normalize(vV)));
  float rim = pow(1.0 - facing, 2.2);
  float n = fbm3(vP * 3.0 + vec3(0.0, -uTime * 2.0, uTime));
  vec3 col = mix(uColor, uHot, clamp(facing * 0.7 + n * 0.5, 0.0, 1.0));
  float al = (rim * 0.9 + pow(facing, 3.0) * 0.5 * n + 0.08) * uAmt;
  gl_FragColor = vec4(col * al, al);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/* ============================================================ materials */

const ADDITIVE = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const;

function localMaterial(frag: string, uniforms: Record<string, THREE.IUniform>, additive: boolean, vert = LOCAL_VERT): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false,
    ...(additive ? ADDITIVE : { blending: THREE.NormalBlending }),
  });
}

const col = (c: string) => new THREE.Color(c);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 0 -> 1 between a and b */
const ramp = (f: number, a: number, b: number) => clamp01((f - a) / (b - a));
/** up over [a, b], held, down over [c, d] */
const env = (f: number, a: number, b: number, c: number, d: number) => Math.min(ramp(f, a, b), 1 - ramp(f, c, d));
const easeOut = (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);
const pick = <T>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
const RAINBOW = ['#ff5f8f', '#ffd84a', '#8dff6a', '#5fd8ff', '#b88aff'];

/* ============================================================ the class */

interface Ctx {
  f: number;
  crossed: (at: number) => boolean;
  att: Fighter;
  def: Fighter;
  dir: 1 | -1;
  /** attacker's body height (m) */
  H: number;
  /** centre of the victim's body, slightly in front of the fighters */
  core: THREE.Vector3;
}

interface Director {
  /** after this frame the cinematic only plays if the opening hit landed */
  confirmAt?: number;
  run: (c: Ctx) => void;
}

export class SignatureFx {
  private readonly root = new THREE.Group();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly skyMat = planeMaterial(SKY_FRAG, { uTime: { value: 0 }, uOpacity: { value: 0 }, uMode: { value: 1 }, uCenter: { value: new THREE.Vector2() } }, false);
  private readonly floorMat = new THREE.MeshBasicMaterial({ color: 0x020205, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false });
  private readonly sky = new THREE.Group();
  private readonly burstMat = planeMaterial(BURST_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uRainbow: { value: 0 }, uCenter: { value: new THREE.Vector2() }, uTint: { value: new THREE.Color('#5fb4ff') } }, true);
  private readonly burst: THREE.Mesh;
  private readonly whirlMat = planeMaterial(WHIRL_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uSize: { value: 2 }, uCenter: { value: new THREE.Vector2() }, uA: { value: col('#03263f') }, uB: { value: col('#4fd8ff') } }, false);
  private readonly whirl: THREE.Mesh;
  private readonly columns: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial }> = [];
  private readonly sigils: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial }> = [];
  private readonly slashes: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial }> = [];
  private readonly surfMat = planeMaterial(SURF_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uSwirl: { value: 0 }, uCenter: { value: new THREE.Vector2() } }, false);
  private readonly surf: THREE.Mesh;
  private readonly bodyMat = planeMaterial(BODY_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uLevel: { value: 0 } }, false);
  private readonly body: THREE.Mesh;
  private readonly cloudMat = planeMaterial(CLOUD_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 } }, false);
  private readonly clouds: THREE.Mesh;
  private readonly reticles: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial }> = [];
  /** PIP's stuck arrows */
  private readonly arrows: THREE.Group[] = [];
  /** NOVA's owl constellation: one thin glowing bar per edge */
  private readonly owl = new THREE.Group();
  private readonly owlMat = new THREE.MeshBasicMaterial({ color: '#ffd98a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false });
  private floorK = 1;
  /** the dark glass behind Code Blue's heart monitor */
  private readonly panelMat = new THREE.MeshBasicMaterial({ color: '#00140f', transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false });
  private readonly panel: THREE.Mesh;
  private word: HTMLElement | null = null;
  /** how each fighter is restyled this frame (null = as normal) */
  readonly looks: [FighterLook | null, FighterLook | null] = [null, null];
  /** camera override this frame: look at (x, y) from `dist` metres */
  camFocus: { x: number; y: number; dist: number } | null = null;
  private readonly ecgMat = localMaterial(ECG_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uFlat: { value: 0 }, uBeats: { value: 4 }, uColor: { value: col('#36ff9a') } }, true);
  private readonly ecg: THREE.Mesh;
  private readonly orbMat = localMaterial(ORB_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uColor: { value: col('#ff8a2a') }, uHot: { value: col('#fff6d0') } }, true, ORB_VERT);
  private readonly orb: THREE.Mesh;
  private readonly beam = new THREE.Group();
  private readonly beamMats: THREE.ShaderMaterial[] = [];
  private readonly directors: Record<string, Director>;
  private projectiles: readonly Projectile[] = [];
  private time = 0;
  private lastFrame = -1;
  private lastMove = '';
  private darkness = 0;
  private darkTarget = 0;
  /** 0..1: how far the camera should pull back */
  wide = 0;
  private wideTarget = 0;
  /** camera kicks for the big moments (set by the fight scene) */
  onCue: (kind: 'shake' | 'punch', amount: number) => void = () => undefined;

  constructor(group: THREE.Group, private readonly emit: EmitFn) {
    this.root.name = 'signature-fx';
    group.add(this.root);
    this.mats.push(this.skyMat, this.floorMat, this.burstMat, this.whirlMat, this.surfMat, this.bodyMat, this.cloudMat, this.owlMat, this.ecgMat, this.orbMat);

    // the backdrop: a wall behind the fighters and a sheet darkening the floor
    const wall = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(90, 40)), this.skyMat);
    wall.position.set(0, 12, -1.7);
    const floor = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(90, 30)), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.011, 6);
    wall.renderOrder = floor.renderOrder = 5;
    this.sky.add(wall, floor);
    this.root.add(this.sky);

    this.burst = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(60, 30)), this.burstMat);
    this.burst.position.set(0, 8, -1.35);
    this.burst.renderOrder = 6;
    this.root.add(this.burst);

    this.whirl = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(1, 1)), this.whirlMat);
    this.whirl.rotation.x = -Math.PI / 2;
    this.whirl.renderOrder = 7;
    this.root.add(this.whirl);

    const colGeo = this.geo(new THREE.CylinderGeometry(1, 1.15, 1, 28, 12, true).translate(0, 0.5, 0));
    for (let i = 0; i < 3; i++) {
      const mat = localMaterial(
        COLUMN_FRAG,
        { uTime: { value: 0 }, uOpacity: { value: 0 }, uWobble: { value: 0.25 }, uSpeed: { value: 2.5 }, uTwist: { value: 0 }, uDeep: { value: col('#03466b') }, uMid: { value: col('#24b8e8') }, uFoam: { value: col('#effcff') } },
        false,
        COLUMN_VERT,
      );
      const mesh = new THREE.Mesh(colGeo, mat);
      mesh.renderOrder = 11;
      this.columns.push({ mesh, mat });
      this.mats.push(mat);
      this.root.add(mesh);
    }

    const quad = this.geo(new THREE.PlaneGeometry(1, 1));
    for (let i = 0; i < 2; i++) {
      const mat = localMaterial(SIGIL_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uColor: { value: col('#5dff8a') }, uHot: { value: col('#ffffff') } }, true);
      const mesh = new THREE.Mesh(quad, mat);
      mesh.renderOrder = 12;
      this.sigils.push({ mesh, mat });
      this.mats.push(mat);
      this.root.add(mesh);
    }
    for (let i = 0; i < 6; i++) {
      const mat = localMaterial(CRESCENT_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uSweep: { value: 1 }, uThin: { value: 0 }, uColor: { value: col('#b26bff') }, uHot: { value: col('#ffffff') } }, true);
      const mesh = new THREE.Mesh(quad, mat);
      mesh.renderOrder = 17;
      this.slashes.push({ mesh, mat });
      this.mats.push(mat);
      this.root.add(mesh);
    }

    // the flood: the surface seen from above, and its front face in front of the fighters
    this.surf = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(40, 9)), this.surfMat);
    this.surf.rotation.x = -Math.PI / 2;
    this.surf.renderOrder = 8;
    this.body = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(40, 6).translate(0, 3, 0)), this.bodyMat);
    this.body.renderOrder = 18;
    // the cloud sea runs from the backdrop wall toward the camera (so it never draws over the sky)
    this.clouds = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(120, 30).translate(0, -15, 0)), this.cloudMat);
    this.clouds.rotation.x = -Math.PI / 2;
    this.clouds.renderOrder = 6;
    this.root.add(this.surf, this.body, this.clouds);

    for (let i = 0; i < 4; i++) {
      const mat = localMaterial(RETICLE_FRAG, { uTime: { value: 0 }, uAmt: { value: 0 }, uColor: { value: col('#5fffd0') } }, true);
      const mesh = new THREE.Mesh(quad, mat);
      mesh.renderOrder = 19;
      this.reticles.push({ mesh, mat });
      this.mats.push(mat);
      this.root.add(mesh);
    }

    // arrows: tip at the origin pointing +x
    const shaft = this.geo(new THREE.CylinderGeometry(0.022, 0.022, 0.7, 6).rotateZ(Math.PI / 2).translate(-0.42, 0, 0));
    const head = this.geo(new THREE.ConeGeometry(0.06, 0.16, 8).rotateZ(-Math.PI / 2).translate(-0.06, 0, 0));
    const fletch = this.geo(new THREE.PlaneGeometry(0.16, 0.12).translate(-0.72, 0, 0));
    BLOOM_ARROWS.forEach((_, i) => {
      const c = RAINBOW[i % RAINBOW.length];
      const m = new THREE.MeshBasicMaterial({ color: c, fog: false, toneMapped: false });
      const sh = new THREE.MeshBasicMaterial({ color: '#fff6e0', fog: false, toneMapped: false });
      const fl = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, fog: false, toneMapped: false });
      this.mats.push(m, sh, fl);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(shaft, sh), new THREE.Mesh(head, m), new THREE.Mesh(fletch, fl));
      g.renderOrder = 17;
      this.arrows.push(g);
      this.root.add(g);
    });

    // the owl constellation (metres, centred on the owl's chest)
    const bar = this.geo(new THREE.PlaneGeometry(1, 0.035).translate(0.5, 0, 0));
    for (let i = 0; i < OWL_EDGES.length; i++) {
      const m = new THREE.Mesh(bar, this.owlMat);
      m.renderOrder = 7;
      this.owl.add(m);
    }
    this.root.add(this.owl);

    this.panel = new THREE.Mesh(quad, this.panelMat);
    this.panel.renderOrder = 5;
    this.root.add(this.panel);
    this.mats.push(this.panelMat);

    this.ecg = new THREE.Mesh(quad, this.ecgMat);
    this.ecg.renderOrder = 6;
    this.root.add(this.ecg);

    this.orb = new THREE.Mesh(this.geo(new THREE.SphereGeometry(1, 32, 20)), this.orbMat);
    this.orb.renderOrder = 16;
    this.root.add(this.orb);

    // beam: two nested tubes along +x, one unit long
    [0.16, 0.38].forEach((r, i) => {
      const geo = this.geo(new THREE.CylinderGeometry(r, r * 1.2, 1, 28, 1, true));
      geo.rotateZ(-Math.PI / 2);
      geo.translate(0.5, 0, 0);
      const m = new THREE.ShaderMaterial({
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 }, uCore: { value: col('#ffffff') }, uEdge: { value: col('#8dff6a') } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      this.beamMats.push(m);
      this.mats.push(m);
      const mesh = new THREE.Mesh(geo, m);
      mesh.renderOrder = 14 + i;
      this.beam.add(mesh);
    });
    this.root.add(this.beam);

    this.hideAll();
    this.directors = {
      'bastion.abyssal_geyser': { run: (c) => this.geyserSuper(c) },
      'bastion.leviathan_maelstrom_climax': { confirmAt: 22, run: (c) => this.leviathan(c) },
      'pip.prism_piercer': { run: (c) => this.prismSuper(c) },
      'pip.prism_bloom_climax': { confirmAt: 18, run: (c) => this.bloom(c) },
      'nyx.raven_requiem': { run: (c) => this.requiemSuper(c) },
      'nyx.night_without_dawn_climax': { confirmAt: 20, run: (c) => this.nightWithoutDawn(c) },
      'mira.adrenaline_rush': { run: (c) => this.adrenalineSuper(c) },
      'mira.code_blue_climax': { confirmAt: 23, run: (c) => this.codeBlue(c) },
      'nova.gale_crescent': { run: (c) => this.galeSuper(c) },
      'nova.supernova_talon_climax': { confirmAt: 26, run: (c) => this.supernova(c) },
    };
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  /** Move ids this module draws. */
  get moveIds(): string[] {
    return Object.keys(this.directors);
  }

  setProjectiles(list: readonly Projectile[]): void {
    this.projectiles = list;
  }

  private hideAll(): void {
    this.burst.visible = this.whirl.visible = this.ecg.visible = this.orb.visible = this.beam.visible = false;
    this.surf.visible = this.body.visible = this.clouds.visible = this.owl.visible = this.panel.visible = false;
    for (const x of [...this.columns, ...this.sigils, ...this.slashes, ...this.reticles]) x.mesh.visible = false;
    for (const a of this.arrows) a.visible = false;
  }

  /* ---------------------------------------------------------- primitives */

  private dark(amount: number, mode: number, floor = 1): void {
    this.darkTarget = Math.max(this.darkTarget, amount);
    this.skyMat.uniforms.uMode.value = mode;
    this.floorK = floor;
  }

  private column(i: number, x: number, y: number, height: number, radius: number, op: number, twist = 0, pal?: [string, string, string]): void {
    const c = this.columns[i];
    c.mesh.visible = op > 0.01 && height > 0.02;
    if (!c.mesh.visible) return;
    c.mesh.position.set(x, y, 0.25);
    c.mesh.scale.set(radius, height, radius * 0.7);
    const u = c.mat.uniforms;
    u.uOpacity.value = op;
    u.uTime.value = this.time;
    u.uTwist.value = twist;
    if (pal) {
      u.uDeep.value.set(pal[0]);
      u.uMid.value.set(pal[1]);
      u.uFoam.value.set(pal[2]);
    }
  }

  private sigil(i: number, pos: THREE.Vector3, size: number, amt: number, color: string, hot = '#ffffff', tiltX = 0): void {
    const s = this.sigils[i];
    s.mesh.visible = amt > 0.01 && size > 0.01;
    if (!s.mesh.visible) return;
    s.mesh.position.copy(pos);
    s.mesh.scale.setScalar(size);
    s.mesh.rotation.set(tiltX, 0, 0);
    s.mat.uniforms.uAmt.value = amt;
    s.mat.uniforms.uTime.value = this.time;
    s.mat.uniforms.uColor.value.set(color);
    s.mat.uniforms.uHot.value.set(hot);
  }

  private slash(i: number, pos: THREE.Vector3, angleDeg: number, size: number, sweep: number, amt: number, color: string, hot = '#ffffff', flip = 1, thin = 0): void {
    const s = this.slashes[i];
    s.mesh.visible = amt > 0.01;
    if (!s.mesh.visible) return;
    s.mesh.position.copy(pos);
    s.mesh.scale.set(size * flip, size, 1);
    s.mesh.rotation.set(0, 0, THREE.MathUtils.degToRad(angleDeg) * flip);
    const u = s.mat.uniforms;
    u.uAmt.value = amt;
    u.uSweep.value = sweep;
    u.uThin.value = thin;
    u.uTime.value = this.time;
    u.uColor.value.set(color);
    u.uHot.value.set(hot);
  }

  /** A slash that sweeps open over 3 frames from `at` and fades out over the next 8. */
  private timedSlash(i: number, f: number, at: number, pos: THREE.Vector3, angle: number, size: number, color: string, flip: number, hot = '#ffffff'): void {
    const t = f - at;
    if (t < 0 || t > 12) return;
    this.slash(i, pos, angle, size, easeOut(clamp01(t / 3)), t < 4 ? 1 : 1 - (t - 4) / 8, color, hot, flip);
  }

  private beamTo(from: THREE.Vector3, to: THREE.Vector3, width: number, core: string, edge: string): void {
    this.beam.visible = width > 0.01;
    if (!this.beam.visible) return;
    const d = to.clone().sub(from);
    this.beam.position.copy(from);
    this.beam.rotation.set(0, 0, Math.atan2(d.y, d.x));
    const pulse = 1 + Math.sin(this.time * 55) * 0.08;
    this.beam.scale.set(Math.max(0.01, d.length()), width * pulse, width * pulse);
    this.beamMats.forEach((m, i) => {
      m.uniforms.uTime.value = this.time;
      m.uniforms.uOpacity.value = Math.min(1, width * 2) * [1, 0.5][i];
      m.uniforms.uCore.value.set(core);
      m.uniforms.uEdge.value.set(edge);
    });
  }

  private orbAt(pos: THREE.Vector3, radius: number, amt: number, color: string, hot: string): void {
    this.orb.visible = amt > 0.01 && radius > 0.01;
    if (!this.orb.visible) return;
    this.orb.position.copy(pos);
    this.orb.scale.setScalar(radius);
    this.orbMat.uniforms.uAmt.value = amt;
    this.orbMat.uniforms.uTime.value = this.time;
    this.orbMat.uniforms.uColor.value.set(color);
    this.orbMat.uniforms.uHot.value.set(hot);
  }

  private burstAt(x: number, y: number, amt: number, tint: string, rainbow = false): void {
    if (amt <= this.burstMat.uniforms.uAmt.value && this.burst.visible) return;
    this.burst.visible = amt > 0.01;
    this.burst.position.x = x;
    this.burstMat.uniforms.uAmt.value = amt;
    this.burstMat.uniforms.uCenter.value.set(x, y);
    this.burstMat.uniforms.uTint.value.set(tint);
    this.burstMat.uniforms.uRainbow.value = rainbow ? 1 : 0;
    this.burstMat.uniforms.uTime.value = this.time;
  }

  private sparks(pos: THREE.Vector3, colors: readonly string[], n: number, speed: number, life = 0.5, gravity = 5, tex: 'spark' | 'shard' | 'glow' = 'spark'): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.8);
      this.emit({ tex, pos: pos.clone(), vel: new THREE.Vector3(Math.cos(a) * sp, Math.sin(a) * sp, 0), color: pick(colors), life: life * (0.6 + Math.random() * 0.6), size: tex === 'glow' ? 0.3 : 0.4, size1: 0.06, spin: 8, gravity, onTop: true });
    }
  }

  private impact(pos: THREE.Vector3, color: string, big = 1): void {
    this.emit({ tex: 'glow', pos: pos.clone(), color: '#ffffff', life: 0.14, size: 1.2 * big, size1: 2.6 * big, opacity: 0.8, onTop: true });
    this.emit({ tex: 'star', pos: pos.clone(), color, life: 0.25, size: 1 * big, size1: 3 * big, spin: (Math.random() - 0.5) * 6, onTop: true });
    this.emit({ tex: 'ring', pos: pos.clone(), color, life: 0.35, size: 0.3, size1: 3.5 * big, onTop: true });
  }

  /** A jagged bolt of lightning drawn as short streaks, with a few branches. */
  private bolt(from: THREE.Vector3, to: THREE.Vector3, color: string, jag = 0.35, branches = 2): void {
    const pts: THREE.Vector3[] = [from.clone()];
    const n = 9;
    const d = to.clone().sub(from);
    const perp = new THREE.Vector3(-d.y, d.x, 0).normalize();
    for (let i = 1; i < n; i++) {
      const p = from.clone().addScaledVector(d, i / n).addScaledVector(perp, (Math.random() - 0.5) * jag * 2);
      pts.push(p);
    }
    pts.push(to.clone());
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const seg = b.clone().sub(a);
      const mid = a.clone().add(b).multiplyScalar(0.5).setZ(0.7);
      const len = seg.length();
      this.emit({ tex: 'streak', pos: mid, color: i % 3 ? color : '#ffffff', life: 0.07, size: len * 0.5, size1: len * 0.5, aspect: 6, rot: Math.atan2(seg.y, seg.x), onTop: true });
      if (branches > 0 && Math.random() < 0.18) {
        branches--;
        const end = a.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, (Math.random() - 0.3) * 1.2, 0));
        this.bolt(a, end, color, jag * 0.5, 0);
      }
    }
  }

  /** A one-word shout ("CLEAR!") in the combo counter's lettering, over the attacker's side. */
  private showWord(text: string, side: number): void {
    if (typeof document === 'undefined') return;
    this.word?.remove();
    const el = document.createElement('div');
    el.className = `sig-word side-${side}`;
    el.setAttribute('aria-hidden', 'true');
    el.textContent = text;
    (document.querySelector('.hud') ?? document.getElementById('app') ?? document.body).append(el);
    this.word = el;
    window.setTimeout(() => {
      el.remove();
      if (this.word === el) this.word = null;
    }, 1300);
  }

  /* ---------------------------------------------------------- update */

  update(dt: number, fighters: readonly Fighter[]): void {
    this.time += dt;
    this.hideAll();
    this.darkTarget = 0;
    this.wideTarget = 0;
    this.burstMat.uniforms.uAmt.value = 0;
    this.looks[0] = this.looks[1] = null;
    this.camFocus = null;
    const att = fighters.find((x) => x.state === 'attack' && x.move && this.directors[x.move.data.id]);
    const d = att?.move ? this.directors[att.move.data.id] : undefined;
    if (att?.move && d && !(d.confirmAt !== undefined && att.move.frame > d.confirmAt && !att.move.hitConfirmed)) {
      const f = att.move.frame;
      if (att.move.data.id !== this.lastMove) this.lastFrame = -1;
      this.lastMove = att.move.data.id;
      const def = fighters[1 - att.index];
      const H = att.def.stats.height;
      const ctx: Ctx = {
        f,
        crossed: (at: number) => this.lastFrame < at && f >= at,
        att,
        def,
        dir: att.facing,
        H,
        core: new THREE.Vector3(def.x, def.y + def.def.stats.height * 0.55, 0.55),
      };
      d.run(ctx);
      this.lastFrame = f;
    } else {
      this.lastFrame = -1;
      this.lastMove = '';
    }
    // the backdrop eases toward its target, so cut-short climaxes lift the darkness gently
    const k = this.darkTarget > this.darkness ? 1 : Math.min(1, dt * 3);
    this.darkness += (this.darkTarget - this.darkness) * k;
    this.wide += (this.wideTarget - this.wide) * Math.min(1, dt * 4);
    this.sky.visible = this.darkness > 0.01;
    this.skyMat.uniforms.uOpacity.value = this.darkness;
    this.skyMat.uniforms.uTime.value = this.time;
    this.floorMat.opacity = this.darkness * this.floorK;
    if (att) {
      const mid = (att.x + fighters[1 - att.index].x) / 2;
      this.sky.position.x = mid;
      this.skyMat.uniforms.uCenter.value.set(mid, 0);
    }
  }

  /* ============================================================ BASTION */

  private geyserSuper(c: Ctx): void {
    const { f, att, dir, H } = c;
    if (f < 18 && Math.random() < 0.7) {
      this.emit({ tex: 'glow', pos: new THREE.Vector3(att.x + (Math.random() - 0.5) * 1.2, att.y + Math.random() * H, 0.3), vel: new THREE.Vector3(0, 2 + Math.random() * 2, 0), color: pick(['#5fe0ff', '#bff6ff']), life: 0.45, size: 0.45, size1: 0.05, opacity: 0.7 });
    }
    if (c.crossed(19)) {
      const p = new THREE.Vector3(att.x + dir * 0.7, 0.1, 0.4);
      this.onCue('shake', 0.18);
      this.emit({ tex: 'ring', pos: p, color: '#9ff2ff', life: 0.4, size: 0.4, size1: 5 });
      this.sparks(p, ['#bff6ff', '#5fe0ff'], 18, 7, 0.6, 12);
    }
    GEYSER_FRAMES.forEach((at, i) => this.geyser(i, f, at, att.x + dir * (1.3 + i * 1.45), c.crossed(at), i === 2 ? 1.2 : 1));
  }

  /** One geyser: bubbles at the foot (4 frames), erupts (6), stands, then collapses. */
  private geyser(i: number, f: number, at: number, x: number, erupt: boolean, big: number): void {
    const t = f - at;
    if (t < -5 || t > 26) return;
    if (t < 0) {
      if (Math.random() < 0.8) this.emit({ tex: 'glow', pos: new THREE.Vector3(x + (Math.random() - 0.5) * 0.9, 0.08, 0.35), vel: new THREE.Vector3(0, 1.5, 0), color: '#bff6ff', life: 0.25, size: 0.3, size1: 0.05 });
      return;
    }
    const h = (0.4 + 3.4 * easeOut(clamp01(t / 6))) * big;
    const op = t < 16 ? 0.95 : 0.95 * (1 - (t - 16) / 10);
    this.column(i, x, 0, h, 0.42 * big * (t > 16 ? 1 + (t - 16) * 0.05 : 1), op, 1.2);
    if (erupt) {
      this.onCue('shake', 0.12);
      this.emit({ tex: 'ring', pos: new THREE.Vector3(x, 0.1, 0.4), color: '#9ff2ff', life: 0.4, size: 0.3, size1: 3.2 * big });
    }
    if (t < 18) {
      for (let k = 0; k < 3; k++) {
        const a = Math.PI / 2 + (Math.random() - 0.5) * 1.6;
        const sp = 3 + Math.random() * 5;
        this.emit({ tex: 'spark', pos: new THREE.Vector3(x + (Math.random() - 0.5) * 0.5, h, 0.4), vel: new THREE.Vector3(Math.cos(a) * sp, Math.sin(a) * sp, 0), color: pick(['#ffffff', '#bff6ff', '#5fe0ff']), life: 0.6, size: 0.25, size1: 0.08, gravity: 14 });
      }
    }
  }

  private leviathan(c: Ctx): void {
    const { f, att, def, dir, H, core } = c;
    // shell-spin charge: a ring of water whirling round the shell
    if (f <= 16) {
      for (let k = 0; k < 2; k++) {
        const a = this.time * 20 + k * Math.PI;
        this.emit({ tex: 'glow', pos: new THREE.Vector3(att.x + Math.cos(a) * 0.7, att.y + 0.6 + Math.sin(a) * 0.6, 0.45), vel: new THREE.Vector3(-dir * 3, 0, 0), color: pick(['#5fe0ff', '#e6fdff']), life: 0.25, size: 0.5, size1: 0.1, opacity: 0.8 });
      }
    }
    if (c.crossed(15)) {
      this.impact(core, '#7ff0ff');
      this.sparks(core, ['#ffffff', '#7ff0ff'], 20, 8, 0.5, 12);
    }
    // the stomp: water bursts up out of the floor all along the stage
    if (c.crossed(32)) {
      this.onCue('shake', 0.3);
      for (let k = -8; k <= 8; k++) {
        const x = att.x + k * 1.1;
        for (let j = 0; j < 3; j++) this.emit({ tex: 'spark', pos: new THREE.Vector3(x + (Math.random() - 0.5), 0.05, 0.6), vel: new THREE.Vector3((Math.random() - 0.5) * 2, 4 + Math.random() * 5, 0), color: pick(['#ffffff', '#bff6ff', '#5fe0ff']), life: 0.7, size: 0.3, size1: 0.1, gravity: 12 });
      }
    }
    // the flood: the water level rises to chest height, holds while Bastion spins, then drains
    const level = 1.7 * (f < 122 ? easeOut(ramp(f, 30, 48)) : 1 - ramp(f, 122, 148));
    const centre = att.x + dir * 1.9;
    if (level > 0.02) {
      const sw = env(f, 40, 56, 118, 140);
      this.surf.visible = this.body.visible = true;
      this.surf.position.set(centre, level, 2);
      this.surfMat.uniforms.uAmt.value = 1;
      this.surfMat.uniforms.uSwirl.value = 1.6 * sw;
      this.surfMat.uniforms.uTime.value = this.time;
      this.surfMat.uniforms.uCenter.value.set(f < 122 ? centre : def.x, 0.3);
      this.body.position.set(centre, 0, 1.25);
      this.bodyMat.uniforms.uAmt.value = 1;
      this.bodyMat.uniforms.uLevel.value = level;
      this.bodyMat.uniforms.uTime.value = this.time;
      // the whirlpool on the surface: round the current while Bastion spins, then a drain under the victim
      const wa = f < 122 ? sw : env(f, 120, 126, 140, 150);
      if (wa > 0.01) {
        const size = f < 122 ? 2.2 : 1.2 + 1.6 * ramp(f, 122, 146);
        this.whirl.visible = true;
        this.whirl.position.set(f < 122 ? centre : def.x, level + 0.02, 0.3);
        this.whirl.scale.setScalar(size * 2.1);
        const u = this.whirlMat.uniforms;
        u.uAmt.value = wa * 0.85;
        u.uSize.value = size;
        u.uTime.value = this.time * (f < 122 ? 1 : 2);
        u.uCenter.value.set(this.whirl.position.x, 0.3);
      }
      // bubbles under the water
      if (Math.random() < 0.6) this.emit({ tex: 'glow', pos: new THREE.Vector3(centre + (Math.random() - 0.5) * 12, Math.random() * level, 1.3), vel: new THREE.Vector3(0, 1.2 + Math.random(), 0), color: '#cff8ff', life: 0.6, size: 0.06 + Math.random() * 0.08, size1: 0.12, opacity: 0.8 });
    }
    // the turbine: water whipped round Bastion's spinning shell, and the victim's wake in the current
    if (f >= 40 && f < 122) {
      for (let k = 0; k < 2; k++) {
        const a = this.time * 24 + k * Math.PI;
        this.emit({ tex: 'spark', pos: new THREE.Vector3(att.x + Math.cos(a) * 0.9, 0.5 + Math.random() * 0.6, 0.4 + Math.sin(a) * 0.3), vel: new THREE.Vector3(-Math.sin(a) * 6, 1.5, 0), color: pick(['#ffffff', '#bff6ff']), life: 0.35, size: 0.25, size1: 0.08, gravity: 8 });
      }
      this.emit({ tex: 'glow', pos: core.clone(), vel: new THREE.Vector3(0, 0, 0), color: '#e6fdff', life: 0.4, size: 0.7, size1: 0.1, opacity: 0.5 });
      if (Math.random() < 0.7) this.emit({ tex: 'spark', pos: core.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.8, 0)), vel: new THREE.Vector3((Math.random() - 0.5) * 3, 2, 0), color: '#ffffff', life: 0.4, size: 0.22, size1: 0.06, gravity: 9 });
    }
    for (const at of [44, 54, 64, 74, 84, 94, 104, 114]) {
      if (c.crossed(at)) {
        this.onCue('shake', 0.1);
        this.emit({ tex: 'ring', pos: core.clone(), color: '#bff6ff', life: 0.3, size: 0.3, size1: 2.2, onTop: true });
        this.sparks(core, ['#ffffff', '#9ff2ff'], 10, 6, 0.4, 9);
      }
    }
    // the drain bursts up as one geyser and throws them
    if (f >= 140 && f < 150 && Math.random() < 0.9) this.emit({ tex: 'glow', pos: new THREE.Vector3(def.x + (Math.random() - 0.5) * 1.2, 0.08, 0.4), vel: new THREE.Vector3(0, 2.5, 0), color: '#e6fdff', life: 0.25, size: 0.4, size1: 0.05 });
    const g = env(f, 148, 152, 182, 198);
    if (g > 0.01) {
      this.column(0, def.x, 0, 8.5 * easeOut(ramp(f, 148, 156)), 0.85 + 0.08 * Math.sin(this.time * 12), g, 4);
      this.column(1, def.x, 0, 8 * easeOut(ramp(f, 148, 158)), 1.25, g * 0.4, -3);
      if (Math.random() < 0.9) {
        const h = 8.5 * easeOut(ramp(f, 148, 156));
        for (let k = 0; k < 3; k++) {
          const a = Math.PI / 2 + (Math.random() - 0.5) * 2;
          this.emit({ tex: 'spark', pos: new THREE.Vector3(def.x + (Math.random() - 0.5), h * (0.4 + Math.random() * 0.6), 0.6), vel: new THREE.Vector3(Math.cos(a) * 6, Math.sin(a) * 4, 0), color: pick(['#ffffff', '#bff6ff', '#5fe0ff']), life: 0.7, size: 0.3, size1: 0.1, gravity: 12 });
        }
      }
    }
    if (c.crossed(150) || c.crossed(162)) {
      this.onCue('shake', 0.25);
      this.impact(core, '#9ff2ff', 1);
    }
    if (c.crossed(176)) {
      this.onCue('shake', 0.45);
      this.onCue('punch', 1);
      this.impact(core, '#7ff0ff', 1.8);
      this.sparks(core, ['#ffffff', '#bff6ff', '#5fe0ff'], 44, 14, 0.9, 12);
      // the last of the flood comes down as rain
      for (let k = 0; k < 40; k++) this.emit({ tex: 'streak', pos: new THREE.Vector3(def.x + (Math.random() - 0.5) * 10, 6 + Math.random() * 3, 0.5), vel: new THREE.Vector3(0, -12 - Math.random() * 6, 0), color: '#cff8ff', life: 0.8, size: 0.12, size1: 0.1, aspect: 10, rot: -Math.PI / 2 });
    }
    void H;
  }

  /* ============================================================ PIP */

  private bowHand(c: Ctx, lift = 0): THREE.Vector3 {
    return new THREE.Vector3(c.att.x + c.dir * 0.55, c.att.y + c.H * (0.68 + lift), 0.5);
  }

  private prismSuper(c: Ctx): void {
    const { f, att } = c;
    for (const at of [13, 19, 25]) {
      if (c.crossed(at)) {
        const h = this.bowHand(c);
        this.emit({ tex: 'ring', pos: h, color: RAINBOW[(at / 6) % 5 | 0], life: 0.25, size: 0.2, size1: 1.6, onTop: true });
        this.sparks(h, RAINBOW, 8, 5, 0.35, 0);
      }
    }
    // the charge: a sigil opens at the bow and light gathers into it
    const ch = env(f, 26, 36, PRISM_LANCE_FRAME, PRISM_LANCE_FRAME + 6);
    if (ch > 0.01) {
      const h = this.bowHand(c).setZ(0.7);
      this.sigil(0, h.clone().add(new THREE.Vector3(c.dir * 0.4, 0, 0)), 1.6 * easeOut(ramp(f, 26, 36)), ch, '#8dff6a');
      if (f < PRISM_LANCE_FRAME) {
        const a = Math.random() * Math.PI * 2;
        const from = h.clone().add(new THREE.Vector3(Math.cos(a) * 1.8, Math.sin(a) * 1.8, 0));
        this.emit({ tex: 'spark', pos: from, vel: h.clone().sub(from).multiplyScalar(6), color: pick(RAINBOW), life: 0.16, size: 0.3, size1: 0.05, onTop: true });
      }
    }
    if (c.crossed(PRISM_LANCE_FRAME)) {
      this.onCue('punch', 0.5);
      this.impact(this.bowHand(c), '#ffffff', 0.9);
    }
    // the lance: a beam from the bow to the arrow while it flies
    const lance = this.projectiles.find((p) => p.owner === att.index && p.spec.visual === 'sig_lance');
    if (lance && f >= PRISM_LANCE_FRAME) {
      const from = this.bowHand(c).setZ(0.5);
      const to = new THREE.Vector3(lance.x, lance.y, 0.5);
      this.beamTo(from, to, 0.5 * (1 - ramp(f, PRISM_LANCE_FRAME + 18, PRISM_LANCE_FRAME + 30)) + 0.1, '#ffffff', pick(RAINBOW));
      this.emit({ tex: 'star', pos: to.clone().setZ(0.6), color: pick(RAINBOW), life: 0.12, size: 0.8, size1: 1.4, spin: 6, onTop: true });
    }
    for (const p of this.projectiles) {
      if (p.owner === att.index && p.spec.visual === 'sig_prism' && Math.random() < 0.8) this.emit({ tex: 'glow', pos: new THREE.Vector3(p.x - p.vx * 3, p.y, 0.3), color: pick(RAINBOW), life: 0.3, size: 0.35, size1: 0.05, opacity: 0.8 });
    }
  }

  private bloom(c: Ctx): void {
    const { f, att, def, dir, H, core } = c;
    if (c.crossed(11)) this.impact(core, '#8dff6a');
    // PIP fades from sight (chameleon), and comes back for the last arrow
    const hide = env(f, 16, 26, 112, 122);
    if (hide > 0.01) this.looks[att.index] = { dx: 0, dy: 0, mode: 'hidden', amt: hide };
    if (f >= 16 && f < 30 && Math.random() < 0.8) this.emit({ tex: 'glow', pos: new THREE.Vector3(att.x + (Math.random() - 0.5) * 0.8, att.y + Math.random() * H, 0.4), vel: new THREE.Vector3(0, 0.6, 0), color: pick(RAINBOW), life: 0.4, size: 0.18, size1: 0.02, opacity: 0.8 });
    // ten arrows from every side; each one stays stuck where it struck
    BLOOM_ARROWS.forEach((at, i) => {
      const arrow = this.arrows[i];
      const ang = THREE.MathUtils.degToRad(BLOOM_ANGLES[i]);
      const from = new THREE.Vector3(Math.cos(ang), Math.sin(ang), 0);
      const pop = BLOOM_POPS[i];
      // a shimmer where the unseen archer stands before each shot
      if (f >= at - 14 && f < at - 7 && Math.random() < 0.7) this.emit({ tex: 'glow', pos: core.clone().addScaledVector(from, 6.5).setZ(0.4), color: pick(RAINBOW), life: 0.25, size: 0.35, size1: 0.05, opacity: 0.7 });
      if (f < at - 7 || f >= pop) {
        if (c.crossed(pop)) {
          const p = core.clone().addScaledVector(from, 0.3);
          const cc = RAINBOW[i % RAINBOW.length];
          this.emit({ tex: 'star', pos: p, color: cc, life: 0.3, size: 0.6, size1: 2.4, spin: 5, onTop: true });
          this.emit({ tex: 'ring', pos: p.clone(), color: cc, life: 0.35, size: 0.2, size1: 2, onTop: true });
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            this.emit({ tex: 'glow', pos: p.clone(), vel: new THREE.Vector3(Math.cos(a) * 4, Math.sin(a) * 4, 0), color: k % 2 ? cc : '#ffffff', life: 0.45, size: 0.35, size1: 0.05, gravity: 2, onTop: true });
          }
        }
        return;
      }
      arrow.visible = true;
      const u = clamp01((f - (at - 7)) / 7);
      const tip = core.clone().addScaledVector(from, 0.28 + (1 - u) * 7).setZ(0.62);
      arrow.position.copy(tip);
      arrow.rotation.set(0, 0, ang + Math.PI);
      const wob = f > at && f < at + 8 ? Math.sin((f - at) * 2.4) * 0.12 * (1 - (f - at) / 8) : 0;
      arrow.rotation.z += wob;
      if (u < 1) this.emit({ tex: 'streak', pos: tip.clone().addScaledVector(from, 0.5), color: RAINBOW[i % RAINBOW.length], life: 0.1, size: 0.3, size1: 0.1, aspect: 10, rot: ang, onTop: true });
      if (c.crossed(at)) this.sparks(tip, [RAINBOW[i % RAINBOW.length], '#ffffff'], 6, 4, 0.3, 4);
      // a faint glow from each stuck arrow, growing as the bloom nears
      if (f > at && Math.random() < 0.25 + ramp(f, 120, 150) * 0.6) this.emit({ tex: 'glow', pos: tip.clone(), color: RAINBOW[i % RAINBOW.length], life: 0.15, size: 0.3 + ramp(f, 120, 150) * 0.4, size1: 0.1, opacity: 0.7, onTop: true });
    });
    // the last arrow
    if (f >= 137 && f < 141) {
      const from = this.bowHand(c);
      const p = from.clone().lerp(core, (f - 137) / 3);
      this.emit({ tex: 'streak', pos: p, color: '#ffffff', life: 0.12, size: 0.4, size1: 0.2, aspect: 14, rot: dir > 0 ? 0 : Math.PI, onTop: true });
    }
    if (c.crossed(140)) {
      this.onCue('punch', 0.5);
      this.impact(core, '#ffffff', 1);
    }
    for (const at of [152, 160, 168]) if (c.crossed(at)) this.onCue('shake', 0.15);
    if (c.crossed(180)) {
      this.onCue('shake', 0.45);
      this.onCue('punch', 1);
      this.impact(core, '#ffffff', 1.8);
      RAINBOW.forEach((cc, i) => this.emit({ tex: 'ring', pos: core.clone(), color: cc, life: 0.5 + i * 0.06, size: 0.4, size1: 4 + i * 1.6, onTop: true }));
      for (let k = 0; k < 40; k++) {
        const a = (k / 40) * Math.PI * 2;
        const sp = 6 + (k % 3) * 3;
        this.emit({ tex: 'glow', pos: core.clone(), vel: new THREE.Vector3(Math.cos(a) * sp, Math.sin(a) * sp, 0), color: RAINBOW[k % RAINBOW.length], life: 0.8, size: 0.45, size1: 0.05, gravity: 3, onTop: true });
      }
    }
    if (f >= 180 && f < 194) this.burstAt(def.x, core.y, (1 - (f - 180) / 14) * 0.42, '#ffffff', true);
  }

  /* ============================================================ NYX */

  private requiemSuper(c: Ctx): void {
    const { f, att, dir, H, core } = c;
    if (c.crossed(7)) {
      const p = new THREE.Vector3(att.x, att.y + H * 0.5, 0.5);
      this.sparks(p, ['#120618', '#2a0d3a', '#b26bff'], 26, 7, 0.7, -1, 'shard');
      this.emit({ tex: 'glow', pos: p, color: '#7a2aff', life: 0.3, size: 1.5, size1: 3, opacity: 0.6 });
    }
    if (c.crossed(9)) this.sparks(new THREE.Vector3(att.x, att.y + H * 0.5, 0.5), ['#120618', '#b26bff'], 16, 5, 0.6, -1, 'shard');
    const angles = [-30, 200, 25, 160, -65, 95];
    for (let k = 0; k < 6; k++) {
      const at = 11 + k * 5;
      this.timedSlash(k, f, at, core.clone().setZ(0.7), angles[k], 2.2, '#b26bff', -dir);
      if (c.crossed(at)) this.sparks(core, ['#e2c4ff', '#7a2aff'], 6, 5, 0.3, 0);
    }
    if (f >= 10 && f < 40 && Math.random() < 0.7) {
      this.emit({ tex: 'glow', pos: core.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6, -0.3)), vel: new THREE.Vector3(0, 0.8, 0), color: '#2a0d3a', life: 0.6, size: 0.8, size1: 1.5, opacity: 0.5 });
    }
    if (c.crossed(36)) {
      this.onCue('punch', 0.5);
      this.burstAt(core.x, core.y, 0.5, '#9b5cff');
    }
    if (f >= 36 && f < 44) this.burstAt(core.x, core.y, 0.5 * (1 - (f - 36) / 8), '#9b5cff');
  }

  private nightWithoutDawn(c: Ctx): void {
    const { f, att, def, dir, H, core } = c;
    if (f < 14 && Math.random() < 0.9) {
      this.emit({ tex: 'streak', pos: new THREE.Vector3(att.x - dir * 0.4, att.y + H * (0.3 + Math.random() * 0.5), 0.3), vel: new THREE.Vector3(-dir * 8, 0, 0), color: pick(['#2a0d3a', '#9b5cff']), life: 0.2, size: 0.4, size1: 0.1, aspect: 10, rot: 0 });
    }
    this.timedSlash(0, f, 13, core.clone().setZ(0.7), -20, 2.2, '#ff3a5a', -dir);
    // the ink world: crimson paper behind, the floor and both fighters in black
    const ink = env(f, 18, 24, NIGHT_OPEN, NIGHT_OPEN + 12);
    if (f >= 18) this.dark(ink, 2, 1);
    if (c.crossed(18)) this.onCue('punch', 0.4);
    // Nyx blinks to a new spot before each cut (visual only: her real position is unchanged)
    let spot = -1;
    NIGHT_BLINKS.forEach((at, k) => {
      if (f >= at - 4) spot = k;
    });
    let dx = 0;
    let dy = 0;
    if (spot >= 0 && f < 100) {
      const [ox, oy] = NIGHT_SPOTS[spot];
      dx = def.x + ox * dir - att.x;
      dy = oy;
    } else if (f >= 100 && f < NIGHT_OPEN + 20) {
      // after the last cut she stands on the far side with her back to them
      dx = def.x + dir * 1.7 - att.x;
    }
    const lookAmt = ink;
    this.looks[att.index] = { dx, dy, mode: 'silhouette', amt: lookAmt };
    this.looks[def.index] = { dx: 0, dy: 0, mode: 'silhouette', amt: lookAmt };
    NIGHT_BLINKS.forEach((at, k) => {
      if (c.crossed(at - 4)) {
        // a splash of ink where she leaves and where she lands
        const [ox, oy] = NIGHT_SPOTS[k];
        const p = new THREE.Vector3(def.x + ox * dir, oy + H * 0.5, 0.6);
        this.sparks(p, ['#000000', '#120404'], 14, 6, 0.5, 6, 'shard');
      }
    });
    if (c.crossed(100)) this.sparks(new THREE.Vector3(def.x + dir * 1.7, H * 0.5, 0.6), ['#000000'], 16, 6, 0.5, 6, 'shard');
    // each cut hangs in the air, unopened, until NIGHT_OPEN
    NIGHT_BLINKS.forEach((at, k) => {
      if (f < at || f > NIGHT_OPEN + 12) return;
      const pos = core.clone().add(new THREE.Vector3(NIGHT_CUTS[k][0], NIGHT_CUTS[k][1], 0.2 + k * 0.01));
      const t = f - at;
      if (f < NIGHT_OPEN) {
        const flick = 0.75 + 0.15 * Math.sin(this.time * 30 + k * 2);
        this.slash(k, pos, NIGHT_CUTS[k][2], 2.2, easeOut(clamp01(t / 3)), t < 3 ? 1.2 : flick, '#ffffff', '#ffffff', k % 2 ? 1 : -1, 1);
      } else {
        const o = f - NIGHT_OPEN;
        this.slash(k, pos, NIGHT_CUTS[k][2], 2.2 * (1 + o * 0.1), 1, 1.6 * (1 - o / 12), '#ff2a3a', '#ffffff', k % 2 ? 1 : -1, 0.4);
      }
      if (c.crossed(at)) this.onCue('shake', 0.08);
    });
    // the silence: a few drops of ink fall
    if (f >= 100 && f < NIGHT_OPEN && Math.random() < 0.2) this.emit({ tex: 'glow', pos: core.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.2) * 1.6, 0.3)), vel: new THREE.Vector3(0, -1.5, 0), color: '#000000', life: 0.7, size: 0.09, size1: 0.05, gravity: 6 });
    if (c.crossed(NIGHT_OPEN)) {
      this.onCue('shake', 0.5);
      this.onCue('punch', 1);
      this.impact(core, '#ff2a3a', 1.8);
      this.sparks(core, ['#000000', '#120404', '#ff2a3a'], 50, 13, 0.9, 6, 'shard');
      for (const [cc, s] of [['#ffffff', 7], ['#ff2a3a', 10], ['#000000', 13]] as Array<[string, number]>) this.emit({ tex: 'ring', pos: core.clone(), color: cc, life: 0.55, size: 0.5, size1: s, onTop: true });
    }
    if (f >= NIGHT_OPEN && f < NIGHT_OPEN + 14) this.burstAt(def.x, core.y, (1 - (f - NIGHT_OPEN) / 14) * 0.8, '#ff2a3a');
  }

  /* ============================================================ MIRA */

  private fist(c: Ctx): THREE.Vector3 {
    return new THREE.Vector3(c.att.x + c.dir * 0.75, c.att.y + c.H * 0.62, 0.6);
  }

  private adrenalineSuper(c: Ctx): void {
    const { f, att, H, core } = c;
    const a = env(f, 1, 8, 50, 62);
    if (a > 0.01) {
      this.ecg.visible = true;
      this.ecg.position.set((att.x + c.def.x) / 2, 2.6, -1.1);
      this.ecg.scale.set(12, 2.2, 1);
      this.ecgMat.uniforms.uAmt.value = a;
      this.ecgMat.uniforms.uFlat.value = 0;
      this.ecgMat.uniforms.uBeats.value = 5;
      this.ecgMat.uniforms.uTime.value = this.time * 1.6;
      this.ecgMat.uniforms.uColor.value.set('#ff5fa2');
    }
    for (const at of [9, 17, 25, 33]) {
      if (c.crossed(at)) {
        this.bolt(this.fist(c), core, '#7fe7ff');
        this.impact(core, at === 33 ? '#ff5fa2' : '#7fe7ff', at === 33 ? 1.2 : 0.7);
        if (at === 33) this.onCue('punch', 0.5);
      }
    }
    if (f >= 9 && f < 34 && Math.random() < 0.5) this.bolt(this.fist(c), this.fist(c).add(new THREE.Vector3((Math.random() - 0.5) * 1, (Math.random() - 0.5) * 1, 0)), '#bff6ff', 0.15, 0);
    if (c.crossed(48)) {
      const p = new THREE.Vector3(att.x, att.y + H * 0.6, 0.5);
      for (let i = 0; i < 3; i++) this.emit({ tex: 'ring', pos: p.clone(), color: ['#ff5fa2', '#ffffff', '#7fe7ff'][i], life: 0.4 + i * 0.1, size: 0.3, size1: 2.5 + i, onTop: true });
      this.sparks(p, ['#ff5fa2', '#ffb0d0'], 14, 4, 0.8, -2, 'glow');
    }
  }

  private codeBlue(c: Ctx): void {
    const { f, att, def, dir, H, core } = c;
    // the X-ray: the victim turns into a glowing scan from the first hit on
    const xr = env(f, 18, 26, 232, 246);
    if (xr > 0.01) this.looks[def.index] = { dx: 0, dy: 0, mode: 'xray', amt: xr };
    if (c.crossed(16)) this.impact(core, '#7fe7ff', 0.7);
    // target locks: a marker closes on a weak point, then the punch lands on it
    CODE_LOCKS.forEach(([at, ox, oy], k) => {
      const t = f - (at - 9);
      if (t < 0 || t > 12) return;
      const r = this.reticles[k % 4];
      const pos = core.clone().add(new THREE.Vector3(ox * dir, oy, 0.3));
      r.mesh.visible = true;
      r.mesh.position.copy(pos);
      r.mesh.scale.setScalar(t < 9 ? 1.6 - 1.05 * easeOut(t / 9) : 0.55 + (t - 9) * 0.25);
      r.mat.uniforms.uAmt.value = t < 9 ? 0.4 + 0.6 * (t / 9) : 1.4 * (1 - (t - 9) / 3);
      r.mat.uniforms.uTime.value = this.time;
      r.mat.uniforms.uColor.value.set(t < 9 ? '#5fffd0' : '#ff5fa2');
      if (c.crossed(at)) {
        this.bolt(this.fist(c), pos, '#7fe7ff', 0.2, 1);
        this.emit({ tex: 'star', pos: pos.clone(), color: '#ffffff', life: 0.18, size: 0.6, size1: 1.8, spin: 6, onTop: true });
      }
    });
    // the heart monitor over their head
    const mon = env(f, 20, 30, 236, 248);
    if (mon > 0.01) {
      this.ecg.visible = true;
      this.ecg.position.set(def.x, def.y + def.def.stats.height + 0.6, 0.7);
      this.ecg.scale.set(1.7, 0.55, 1);
      this.panel.visible = true;
      this.panel.position.set(def.x, def.y + def.def.stats.height + 0.6, 0.68);
      this.panel.scale.set(1.85, 0.66, 1);
      this.panelMat.opacity = 0.72 * mon;
      const u = this.ecgMat.uniforms;
      const shock = (f >= 186 && f < 194) || (f >= 206 && f < 214);
      u.uAmt.value = mon;
      u.uBeats.value = 3;
      u.uTime.value = this.time * (f < 110 ? 2.4 : 1);
      u.uFlat.value = f >= 228 ? 0 : shock ? 0 : ramp(f, 120, 160);
      u.uColor.value.set(f >= 228 ? '#ff5fa2' : ramp(f, 120, 160) > 0.6 && !shock ? '#ff3a3a' : '#36ff9a');
    }
    // charging the paddles: lightning crackles between her hands
    const hands = [new THREE.Vector3(att.x + dir * 0.45, att.y + H * 0.66, 0.6), new THREE.Vector3(att.x - dir * 0.15, att.y + H * 0.6, 0.6)];
    if (f >= 122 && f < 186) {
      const g = ramp(f, 122, 182);
      if (Math.random() < 0.4 + g * 0.6) this.bolt(hands[0], hands[1], '#7fe7ff', 0.2 + g * 0.2, 0);
      for (const hp of hands) this.emit({ tex: 'glow', pos: hp.clone(), color: '#7fe7ff', life: 0.08, size: 0.4 + g * 0.8, size1: 0.3 + g * 0.6, opacity: 0.8, onTop: true });
      if (Math.random() < g) this.bolt(hands[0], hands[0].clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.5, Math.random() * 2, 0)), '#bff6ff', 0.3, 0);
    }
    if (c.crossed(176)) this.showWord('CLEAR!', att.index);
    for (const at of [186, 206]) {
      if (f >= at && f < at + 6) {
        for (let k = 0; k < 3; k++) this.bolt(hands[k % 2], core.clone().add(new THREE.Vector3(0, (Math.random() - 0.5) * 1.2, 0)), k ? '#7fe7ff' : '#ffffff', 0.45, 2);
        // the shock lights the whole skeleton up
        this.looks[def.index] = { dx: (Math.random() - 0.5) * 0.08, dy: 0, mode: 'xray', amt: 1 };
      }
      if (c.crossed(at)) {
        this.onCue('shake', 0.35);
        this.onCue('punch', 0.8);
        this.impact(core, '#ffffff', 1.4);
        this.sparks(core, ['#ffffff', '#7fe7ff'], 24, 10, 0.4, 6);
      }
    }
    // the heartbeat burst
    const ob = env(f, 222, 228, 232, 246);
    if (ob > 0.01) this.orbAt(core, 0.4 + 1.9 * easeOut(ramp(f, 224, 244)), ob * 0.55, '#ff2a7a', '#ff9cc8');
    if (c.crossed(228)) {
      this.onCue('shake', 0.45);
      this.onCue('punch', 1);
      for (const [cc, s] of [['#ffffff', 6], ['#ff5fa2', 9], ['#7fe7ff', 12]] as Array<[string, number]>) this.emit({ tex: 'ring', pos: core.clone(), color: cc, life: 0.55, size: 0.5, size1: s, onTop: true });
      this.sparks(core, ['#ff5fa2', '#ffb0d0', '#ffffff'], 36, 11, 0.9, 3, 'glow');
      const me = new THREE.Vector3(att.x, att.y + H * 0.6, 0.5);
      this.emit({ tex: 'ring', pos: me, color: '#5dff8a', life: 0.6, size: 0.4, size1: 3.5, onTop: true });
    }
  }

  /* ============================================================ NOVA */

  private galeSuper(c: Ctx): void {
    const { f, att } = c;
    for (const at of [9, 16, 23, 30]) {
      if (c.crossed(at)) {
        const p = this.fist(c);
        this.emit({ tex: 'ring', pos: p, color: '#e6faff', life: 0.25, size: 0.2, size1: 1.8, onTop: true });
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          this.emit({ tex: 'streak', pos: p.clone(), vel: new THREE.Vector3(Math.cos(a) * 6, Math.sin(a) * 6, 0), color: '#c9f3ff', life: 0.18, size: 0.25, size1: 0.1, aspect: 8, rot: a, onTop: true });
        }
      }
    }
    // the crescent of wind
    const cr = this.projectiles.find((p) => p.owner === att.index && p.spec.visual === 'sig_crescent');
    if (cr) {
      const pos = new THREE.Vector3(cr.x, cr.y, 0.6);
      this.slash(0, pos, 0, 2.1, 1, Math.min(1, cr.age / 4), '#9fe4ff', '#ffffff', cr.facing);
      this.slash(1, pos.clone().add(new THREE.Vector3(-cr.facing * 0.35, 0, -0.05)), 0, 1.7, 1, 0.5, '#5fb4ff', '#e6faff', cr.facing);
      for (let k = 0; k < 2; k++) {
        this.emit({ tex: 'streak', pos: pos.clone().add(new THREE.Vector3(-cr.facing * 0.6, (Math.random() - 0.5) * 1.6, 0)), vel: new THREE.Vector3(-cr.facing * 4, 0, 0), color: '#c9f3ff', life: 0.2, size: 0.3, size1: 0.1, aspect: 10, rot: 0 });
      }
    }
    void f;
  }

  private supernova(c: Ctx): void {
    const { f, att, def, dir, H, core } = c;
    for (const at of [19, 32, 44]) if (c.crossed(at)) this.impact(core, '#ffd36a', 0.7);
    if (c.crossed(56)) {
      this.onCue('shake', 0.3);
      this.onCue('punch', 0.7);
      this.impact(core, '#ffd36a', 1.3);
      this.emit({ tex: 'ring', pos: new THREE.Vector3(def.x, 0.08, 0.4), color: '#ffffff', life: 0.4, size: 0.4, size1: 4 });
    }
    // NOVA flies after them: up beside them, then above, then the comet dive (visual only)
    let dy = 0;
    if (f >= 58 && f < 146) dy = Math.max(0, def.y - 0.9) * ramp(f, 58, 70);
    else if (f >= 146 && f < 178) dy = def.y + 1.4 * (1 - ramp(f, 150, 176));
    if (dy > 0.01) this.looks[att.index] = { dx: 0, dy, mode: 'normal', amt: 0 };
    const me = new THREE.Vector3(att.x + dir * 0.2, att.y + dy + H * 0.5, 0.5);
    if (dy > 0.3 && f < 146 && Math.random() < 0.9) this.emit({ tex: 'glow', pos: me.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, -0.6, 0)), vel: new THREE.Vector3(0, -3, 0), color: pick(['#ffd36a', '#ffffff', '#9fd0ff']), life: 0.5, size: 0.4, size1: 0.05, opacity: 0.8 });
    // the camera follows them into the sky
    if (f >= 56 && f < 186) {
      const top = Math.max(def.y + 0.9, att.y + dy + H * 0.6);
      this.camFocus = { x: (att.x + def.x) / 2, y: Math.max(0.6, top - 0.6), dist: 6.6 };
    }
    // speed lines streaming down past them on the way up
    if (f >= 58 && f < 100) {
      for (let k = 0; k < 2; k++) this.emit({ tex: 'streak', pos: new THREE.Vector3(def.x + (Math.random() - 0.5) * 7, def.y + 2 + Math.random() * 2, 0.8), vel: new THREE.Vector3(0, -26, 0), color: '#e6f2ff', life: 0.18, size: 0.12, size1: 0.08, aspect: 18, rot: -Math.PI / 2 });
    }
    // above the clouds: the night sky behind, the cloud sea below
    const alt = ramp(def.y, 2.5, 7);
    if (f < 190) this.dark(alt, 1, 0);
    const cl = ramp(def.y, 4.5, 6.5) * (1 - ramp(f, 150, 166));
    if (cl > 0.01) {
      this.clouds.visible = true;
      this.clouds.position.set(def.x, 5.6, -1.7);
      this.cloudMat.uniforms.uAmt.value = cl;
      this.cloudMat.uniforms.uTime.value = this.time;
    }
    for (const at of [76, 96]) {
      if (c.crossed(at)) {
        this.onCue('shake', 0.15);
        this.impact(core, '#ffd36a', 0.9);
        this.sparks(core, ['#ffffff', '#ffd36a'], 12, 7, 0.4, 0);
      }
    }
    // the owl constellation: stars appear, then the lines join them
    const oa = env(f, 98, 106, 140, 150);
    if (oa > 0.01) {
      const ctr = new THREE.Vector3(def.x, def.y + 1.5, -1.2);
      const sc = 1.0;
      this.owl.visible = true;
      this.owl.position.copy(ctr);
      this.owlMat.opacity = oa * 0.75;
      const drawn = ramp(f, 104, 126) * OWL_EDGES.length;
      OWL_EDGES.forEach(([a, b], i) => {
        const m = this.owl.children[i] as THREE.Mesh;
        const pa = OWL_POINTS[a];
        const pb = OWL_POINTS[b];
        const dxl = (pb[0] - pa[0]) * sc;
        const dyl = (pb[1] - pa[1]) * sc;
        const len = Math.hypot(dxl, dyl);
        const k = clamp01(drawn - i);
        m.visible = k > 0;
        m.position.set(pa[0] * sc, pa[1] * sc, 0);
        m.rotation.z = Math.atan2(dyl, dxl);
        m.scale.set(Math.max(0.001, len * k), 1, 1);
      });
      for (const pt of OWL_POINTS) this.emit({ tex: 'glow', pos: ctr.clone().add(new THREE.Vector3(pt[0] * sc, pt[1] * sc, 0.04)), color: '#fff3c0', life: 0.05, size: 0.28, size1: 0.28, opacity: oa });
      if (Math.random() < 0.8) {
        const pt = OWL_POINTS[Math.floor(Math.random() * OWL_POINTS.length)];
        this.emit({ tex: 'star', pos: ctr.clone().add(new THREE.Vector3(pt[0] * sc, pt[1] * sc, 0.05)), color: pick(['#ffffff', '#ffe6a0']), life: 0.25, size: 0.35, size1: 0.6, spin: 3, opacity: oa });
      }
      // the owl's eyes strike
      for (const at of [112, 128]) {
        if (f >= at - 6 && f <= at) {
          for (const e of [4, 5]) {
            const from = ctr.clone().add(new THREE.Vector3(OWL_POINTS[e][0] * sc, OWL_POINTS[e][1] * sc, 0.3));
            this.emit({ tex: 'streak', pos: from.lerp(core, (f - (at - 6)) / 6), color: '#fff3c0', life: 0.1, size: 0.4, size1: 0.2, aspect: 12, rot: Math.atan2(core.y - ctr.y, core.x - ctr.x), onTop: true });
          }
        }
        if (c.crossed(at)) {
          this.impact(core, '#fff3c0', 1);
          this.onCue('shake', 0.15);
        }
      }
    }
    // the comet: NOVA wrapped in fire from above, down onto them and into the floor
    const cm = env(f, 144, 150, 174, 178);
    if (cm > 0.01) {
      this.orbAt(me, 1.0, cm * 0.45, '#ff5a10', '#ffd36a');
      for (let k = 0; k < 3; k++) this.emit({ tex: 'glow', pos: me.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, Math.random() * 1.5, 0)), vel: new THREE.Vector3(0, 7, 0), color: pick(['#ffd36a', '#ff7a1a', '#ffffff']), life: 0.35, size: 0.7, size1: 0.1, opacity: 0.85, onTop: true });
      this.emit({ tex: 'streak', pos: new THREE.Vector3(me.x + (Math.random() - 0.5) * 6, me.y + Math.random() * 3, 0.8), vel: new THREE.Vector3(0, 30, 0), color: '#ffe6c0', life: 0.15, size: 0.12, size1: 0.08, aspect: 18, rot: Math.PI / 2 });
    }
    if (c.crossed(150)) {
      this.onCue('punch', 0.6);
      this.impact(core, '#ffd36a', 1.2);
    }
    // the crater
    if (c.crossed(176)) {
      this.onCue('shake', 0.55);
      this.onCue('punch', 1);
      const g = new THREE.Vector3(def.x, 0.1, 0.5);
      this.emit({ tex: 'glow', pos: g.clone().setY(0.6), color: '#ffffff', life: 0.3, size: 3, size1: 8, opacity: 0.85, onTop: true });
      for (const [cc, s] of [['#ffffff', 7], ['#ffd36a', 11], ['#ff7a1a', 15]] as Array<[string, number]>) this.emit({ tex: 'ring', pos: g.clone(), color: cc, life: 0.6, size: 0.5, size1: s });
      for (let k = 0; k < 40; k++) {
        const a = Math.PI * (0.05 + Math.random() * 0.9);
        const sp = 5 + Math.random() * 9;
        this.emit({ tex: k % 2 ? 'shard' : 'spark', pos: g.clone(), vel: new THREE.Vector3(Math.cos(a) * sp, Math.sin(a) * sp, 0), color: k % 2 ? '#8a6a48' : pick(['#ffd36a', '#ffffff']), life: 0.9, size: 0.35, size1: 0.1, spin: 6, gravity: 14 });
      }
    }
    if (f >= 176 && f < 190) this.burstAt(def.x, 0.8, (1 - (f - 176) / 14) * 0.5, '#ffd36a');
  }

  /* ---------------------------------------------------------- lifecycle */

  clear(): void {
    this.hideAll();
    this.darkness = this.darkTarget = 0;
    this.skyMat.uniforms.uOpacity.value = 0;
    this.floorMat.opacity = 0;
    this.sky.visible = false;
    this.wide = this.wideTarget = 0;
    this.lastFrame = -1;
    this.lastMove = '';
    this.word?.remove();
    this.word = null;
    this.looks[0] = this.looks[1] = null;
    this.camFocus = null;
  }

  dispose(): void {
    this.clear();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.root.removeFromParent();
  }
}

/** Prism Bloom: the direction (deg, 0 = in front of the victim) each unseen arrow comes from, and the frame it blooms. */
const BLOOM_ANGLES = [175, 5, 135, 40, 205, 150, 330, 95, 165, 20];
const BLOOM_POPS = [152, 152, 152, 160, 160, 160, 168, 168, 180, 180];

/** Night Without Dawn: where Nyx stands for each cut ([metres toward her facing from the victim, height]),
 * and each hanging cut ([x, y offset from the victim's centre, angle in degrees]). */
const NIGHT_SPOTS: Array<[number, number]> = [[1.3, 0], [-1.3, 0.9], [1.0, 1.7], [-1.2, 0], [1.4, 1.1], [-1.0, 1.9]];
const NIGHT_CUTS: Array<[number, number, number]> = [[0, 0.1, -35], [0.1, 0.3, 200], [-0.1, -0.2, 35], [0.05, 0.25, 150], [0, -0.1, -80], [-0.05, 0.2, 100]];

/** Code Blue: the weak points the target locks find ([hit frame, x toward Mira's facing, y from the victim's centre]). */
const CODE_LOCKS: Array<[number, number, number]> = [[30, 0, 0.55], [42, 0.05, 0.12], [52, -0.05, -0.25], [66, 0.1, 0.4], [80, 0, -0.05], [92, 0.05, 0.3], [104, 0, 0.6]];

/** Supernova Talon: the owl constellation (metres from its chest) and the lines joining its stars. */
const OWL_POINTS: Array<[number, number]> = [
  [-0.9, 1.7], [0.9, 1.7], // ear tufts
  [-0.6, 1.2], [0.6, 1.2], // crown
  [-0.42, 0.82], [0.42, 0.82], // eyes
  [0, 0.5], // beak
  [-1.0, 0.15], [1.0, 0.15], // shoulders
  [-2.5, 0.75], [2.5, 0.75], // wing tips
  [-0.7, -1.0], [0.7, -1.0], // belly
  [0, -1.6], // tail
];
const OWL_EDGES: Array<[number, number]> = [
  [0, 2], [1, 3], [2, 3], [2, 4], [3, 5], [4, 6], [5, 6], [2, 7], [3, 8], [7, 9], [8, 10], [9, 11], [10, 12], [7, 11], [8, 12], [11, 13], [12, 13],
];
