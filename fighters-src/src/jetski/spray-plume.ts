import * as THREE from 'three';
import { NO_MIRROR } from './environment';

/**
 * The big white water a jetski throws up at speed (the user's reference video): a rooster tail
 * of spray straight behind the stern and two billowing sheets of foam peeling off to the sides.
 *
 * One fixed pool of camera-facing puffs, drawn in a single instanced call. Each puff is a soft,
 * cauliflower-edged cloud of churned water: white where the sun catches its top, blue-grey
 * underneath, thinning to mist as it grows and falls. Depth-tested without depth writes, so the
 * rider and hull stay in front of the spray they make, and kept out of the water's mirror image.
 */
const VERT = /* glsl */ `
attribute vec4 aPos;   // xyz, size
attribute vec4 aData;  // age 0..1, rotation, seed, opacity
varying vec2 vUv;
varying vec4 vData;
varying float vDepth;
varying float vClear;
uniform vec3 uFocus; // the local jetski on screen: ndc x, y, and its distance from the camera
uniform float uAspect;
void main() {
  vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
  // never between the camera and the player's own jetski and rider: spray in front of them fades out
  vec4 cc = projectionMatrix * mv;
  vec2 ndc = cc.xy / max(cc.w, 1e-3);
  // an oval round the jetski and rider (seen from behind, all of the spray is nearer than they are)
  vec2 e = (ndc - uFocus.xy) * vec2(uAspect / 0.34, 1.0 / 0.6);
  float onJet = 1.0 - smoothstep(0.75, 1.35, length(e));
  float inFront = 1.0 - smoothstep(uFocus.z + 0.5, uFocus.z + 3.0, -mv.z);
  vClear = 1.0 - onJet * inFront;
  float c = cos(aData.y), s = sin(aData.y);
  vec2 corner = mat2(c, -s, s, c) * position.xy;
  mv.xy += corner * aPos.w;
  vUv = position.xy + 0.5;
  vData = aData;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSunCol;
uniform vec3 uShade;
varying vec2 vUv;
varying vec4 vData;
varying float vDepth;
varying float vClear;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += n2(p) * a; p = p * 2.07 + 3.1; a *= 0.5; } return v; }
void main() {
  vec2 c = vUv - 0.5;
  float age = vData.x;
  float seed = vData.z;
  // a lumpy, billowing outline that breaks up into mist as the puff ages
  float r = length(c) * 2.0;
  float b = fbm(c * 3.2 + seed * 17.0 + age * 1.3);
  float body = 1.0 - smoothstep(0.35 + b * 0.5 - age * 0.25, 0.95 + b * 0.2, r);
  float grain = fbm(c * 11.0 + seed * 5.0 - age * 2.0);
  float a = body * mix(0.95, 0.55, age) * (0.7 + 0.5 * grain) * vData.w * vClear;
  // fade the puffs right in front of the lens
  a *= smoothstep(0.6, 2.2, vDepth);
  if (a < 0.01) discard;
  // lit from above and from the sun side, blue-grey in its own shadow
  float top = clamp(0.5 - c.y * 1.4 + (grain - 0.5) * 0.6, 0.0, 1.0);
  vec3 col = mix(uShade, vec3(1.0), top);
  col += uSunCol * 0.25 * top;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.92));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Puff {
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  /** the share of the hull's speed the churned water keeps (fades slowly, no drag) */
  carry: THREE.Vector3;
  age: number;
  life: number;
  size0: number;
  size1: number;
  rot: number;
  spin: number;
  seed: number;
  op: number;
}

export class SprayPlume {
  readonly mesh: THREE.Mesh;
  private readonly puffs: Puff[] = [];
  private readonly aPos: THREE.InstancedBufferAttribute;
  private readonly aData: THREE.InstancedBufferAttribute;
  private readonly mat: THREE.ShaderMaterial;
  private next = 0;

  constructor(quality: 'low' | 'high') {
    const n = quality === 'high' ? 900 : 360;
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.aData = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aData.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aData', this.aData);
    geo.instanceCount = 0;
    for (let i = 0; i < n; i++) this.puffs.push({ alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), carry: new THREE.Vector3(), age: 0, life: 1, size0: 1, size1: 2, rot: 0, spin: 0, seed: Math.random(), op: 1 });
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uFocus: { value: new THREE.Vector3(0, -5, 0) }, uAspect: { value: 16 / 9 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color('#ffffff') }, uShade: { value: new THREE.Color('#8fa4b8') } },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(NO_MIRROR);
    this.mesh.renderOrder = 3;
  }

  /** Where the player's own jetski is on screen, so the spray never hides it. */
  setFocus(camera: THREE.PerspectiveCamera, at: THREE.Vector3): void {
    const v = at.clone().applyMatrix4(camera.matrixWorldInverse);
    const c = at.clone().project(camera);
    this.mat.uniforms.uFocus.value.set(c.x, c.y, -v.z);
    this.mat.uniforms.uAspect.value = camera.aspect;
  }

  setLight(sun: THREE.Vector3, sunColor: THREE.ColorRepresentation, shade: THREE.ColorRepresentation): void {
    this.mat.uniforms.uSun.value.copy(sun);
    this.mat.uniforms.uSunCol.value.set(sunColor);
    this.mat.uniforms.uShade.value.set(shade);
  }

  private spawn(pos: THREE.Vector3, vel: THREE.Vector3, carry: THREE.Vector3, life: number, s0: number, s1: number, op: number): void {
    // a ring buffer: the oldest puff is reused when the pool is full
    const p = this.puffs[this.next];
    this.next = (this.next + 1) % this.puffs.length;
    p.alive = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.carry.copy(carry);
    p.age = 0;
    p.life = life;
    p.size0 = s0;
    p.size1 = s1;
    p.rot = Math.random() * Math.PI * 2;
    p.spin = (Math.random() - 0.5) * 1.2;
    p.seed = Math.random();
    p.op = op;
  }

  /**
   * Throw up spray behind one jetski this frame.
   * @param stern the stern on the water (world); fwd/right unit vectors of the hull; k 0..1.3 speed;
   *        lean -1..1 (carving throws a sheet out of the outside of the turn); air: off the water
   */
  emit(stern: THREE.Vector3, fwd: THREE.Vector3, right: THREE.Vector3, hullVel: THREE.Vector3, k: number, lean: number, boosting: boolean, dt: number): void {
    if (k < 0.08) return;
    const power = Math.min(1.4, k) * (boosting ? 1.35 : 1);
    const rate = (power * 55 + Math.abs(lean) * 35) * Math.min(dt, 0.25);
    // the churned water is carried along a while by the hull, so the plume trails just behind it
    const carry = hullVel.clone().multiplyScalar(0.6);
    let count = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
    const tmp = new THREE.Vector3();
    while (count-- > 0) {
      const kind = Math.random();
      if (kind < 0.38) {
        // rooster tail: straight up and back from the stern
        tmp.copy(stern).addScaledVector(fwd, -0.3).addScaledVector(right, (Math.random() - 0.5) * 0.5);
        const v = fwd.clone().multiplyScalar(-(1 + Math.random() * 2) * power).add(new THREE.Vector3(0, (1.2 + Math.random() * 1.6) * power, 0)).addScaledVector(right, (Math.random() - 0.5) * 1.6);
        this.spawn(tmp, v, carry, 0.6 + Math.random() * 0.4, 0.35, 1.4 + power * 0.9, 0.6);
      } else {
        // the sheets peeling off both sides (more on the outside of a turn), rolling outward
        const side = Math.abs(lean) > 0.2 && Math.random() < 0.7 ? Math.sign(lean) : Math.random() < 0.5 ? -1 : 1;
        tmp.copy(stern).addScaledVector(fwd, 0.4 + Math.random() * 0.8).addScaledVector(right, side * (0.6 + Math.random() * 0.25));
        const v = right.clone().multiplyScalar(side * (1.6 + Math.random() * 2.4) * (0.6 + power * 0.5 + Math.abs(lean) * 0.8)).add(new THREE.Vector3(0, (0.6 + Math.random() * 1.2) * power, 0)).addScaledVector(fwd, -(0.3 + Math.random() * 0.8));
        this.spawn(tmp, v, carry, 0.55 + Math.random() * 0.5, 0.35, 1.2 + power * 0.9 + Math.abs(lean) * 0.9, 0.65);
      }
    }
  }

  update(dt: number, waterAt: (x: number, z: number) => number): void {
    // (a long hitch must not wipe the whole plume out in one frame)
    dt = Math.min(dt, 0.25);
    let n = 0;
    const P = this.aPos.array as Float32Array;
    const D = this.aData.array as Float32Array;
    for (const p of this.puffs) {
      if (!p.alive) continue;
      p.age += dt / p.life;
      if (p.age >= 1) {
        p.alive = false;
        continue;
      }
      // spray slows in the air and falls; it never sinks under the water, it spreads on it instead
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.1));
      p.vel.y -= 6.5 * dt;
      p.carry.multiplyScalar(Math.max(0, 1 - dt * 0.9));
      p.pos.addScaledVector(p.vel, dt).addScaledVector(p.carry, dt);
      const floor = waterAt(p.pos.x, p.pos.z) + 0.15;
      if (p.pos.y < floor) {
        p.pos.y = floor;
        p.vel.y = 0;
      }
      p.rot += p.spin * dt;
      const t = p.age;
      const size = p.size0 + (p.size1 - p.size0) * (1 - (1 - t) * (1 - t));
      P.set([p.pos.x, p.pos.y + size * 0.25, p.pos.z, size], n * 4);
      D.set([t, p.rot, p.seed, p.op * (1 - t * t) * Math.min(1, t * 12)], n * 4);
      n++;
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    this.aPos.needsUpdate = this.aData.needsUpdate = true;
  }

  clear(): void {
    for (const p of this.puffs) p.alive = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
