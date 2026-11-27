import * as THREE from 'three';
import { RideMotes } from '../jetski/ride-motes';
import type { BuiltArena } from './castle-arena';

/**
 * Atmosphere for the painted Robinhood castle stage, after the "ride particles and clouds" recipe:
 *  - windborne motes (pollen and a few leaves) seeded once in an instanced pool that the wind
 *    carries across the stage and wraps, faded at the seams and at the lens; depth-tested so a
 *    leaf passes in front of or behind a fighter;
 *  - the shadows of a moving cloud layer sweeping over the stone floor. The castle's sky is the
 *    painting, so it is left untouched: the clouds are felt through their shadows on the ground,
 *    moved by their own wind and cast along the stage's own sun direction.
 * Both share the stage light: the motes glint when they drift between the camera and the sun.
 */

export interface AtmosphereLook {
  lightColor: string;
  grain: string;
  petal: string;
  opacity: number;
  /** how dark a cloud shadow gets (0 = none) */
  shadow: number;
  /** how much of the sky the clouds cover (higher = fewer shadows) */
  cover: number;
}

export const ATMOSPHERES: Record<'day' | 'night', AtmosphereLook> = {
  day: { lightColor: '#fff1d6', grain: '#fff6d8', petal: '#9fcf6a', opacity: 0.7, shadow: 0.42, cover: 0.42 },
  // a night painting: cold motes, no cloud shadows (the moon is too weak to cast them)
  night: { lightColor: '#c9dcff', grain: '#cfe3ff', petal: '#6f8a5a', opacity: 0.55, shadow: 0, cover: 0.5 },
};

/** the stage box the motes drift through, centred behind the fighters */
const STAGE_CENTER = new THREE.Vector3(0, 0, -2.5);
/** height of the (unseen) cloud layer whose shadows cross the floor */
export const SHADOW_CLOUD_HEIGHT = 60;

/** Cloud shadows: the cloud field at SHADOW_CLOUD_HEIGHT, seen from each floor point along the sun. */
class CloudShadows {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  constructor(look: AtmosphereLook, sunDir: THREE.Vector3, width: number, depth: number, centerZ: number) {
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSun: { value: sunDir.clone().normalize() },
        uCover: { value: look.cover },
        uShadow: { value: look.shadow },
      },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uSun; uniform float uCover; uniform float uShadow;
        varying vec3 vW;
        float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          // where the ray from this floor point toward the sun crosses the cloud layer
          vec3 sun = normalize(uSun);
          vec2 at = vW.xz + sun.xz * (${SHADOW_CLOUD_HEIGHT.toFixed(1)} - vW.y) / max(sun.y, 0.2);
          // the clouds move with their own wind
          vec2 q = at * 0.085 + vec2(uTime * 0.06, uTime * 0.02);
          float d = n2(q) * 0.55 + n2(q * 2.07 + 3.1) * 0.27 + n2(q * 4.3 + 7.7) * 0.13;
          float density = clamp((d - uCover) * 3.2, 0.0, 1.0);
          // light through the cloud falls as exp(-density * thickness)
          float shade = 1.0 - exp(-density * 2.2);
          // soft edges toward the ends of the floor
          float edge = smoothstep(0.0, 0.08, 0.5 - abs(vW.x) / ${width.toFixed(1)}) * smoothstep(0.0, 0.15, 0.5 - abs(vW.z - (${centerZ.toFixed(2)})) / ${depth.toFixed(1)});
          float a = shade * uShadow * edge;
          if (a < 0.004) discard;
          gl_FragColor = vec4(0.06, 0.08, 0.14, a);
        }`,
    });
    const geo = new THREE.PlaneGeometry(width, depth);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.set(0, 0.012, centerZ);
    this.mesh.renderOrder = 1;
  }
  update(time: number): void {
    this.mat.uniforms.uTime.value = time;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/**
 * Add the stage atmosphere to the painted arena (returns the same arena with its update and dispose extended).
 * `floor` is the stone floor's depth and the z of its centre.
 */
export function withAtmosphere(arena: BuiltArena, kind: 'day' | 'night', quality: 'low' | 'high', stageHalfWidth: number, floor: { depth: number; centerZ: number }): BuiltArena {
  const look = ATMOSPHERES[kind];
  const lightDir = arena.sunLight.position.clone().sub(arena.sunLight.target.position).normalize();
  const motes = new RideMotes(quality, {
    box: new THREE.Vector3(stageHalfWidth * 2 + 14, 5.5, 12),
    floorY: 0,
    wind: [0.42, 0.06],
    counts: [260, 120],
    petals: 0.12,
    scale: 0.55,
  });
  motes.setColors(lightDir, look.lightColor, look.grain, look.petal, look.opacity);
  arena.group.add(motes.mesh);
  // a fight stage has no mirror pass: draw the motes on the default layer
  motes.mesh.layers.set(0);
  const shadows = look.shadow > 0 ? new CloudShadows(look, lightDir, stageHalfWidth * 2 + 30, floor.depth, floor.centerZ) : null;
  if (shadows) arena.group.add(shadows.mesh);
  const baseUpdate = arena.update.bind(arena);
  const baseDispose = arena.dispose.bind(arena);
  return {
    ...arena,
    update(time: number, camera?: THREE.PerspectiveCamera) {
      baseUpdate(time, camera);
      shadows?.update(time);
      if (camera) motes.update(time, camera, STAGE_CENTER);
    },
    dispose() {
      baseDispose();
      motes.dispose();
      shadows?.dispose();
    },
  };
}
