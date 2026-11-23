import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Anime look for the 3D arena: cel-shaded (stepped) lighting with a coloured rim light on every
 * material, keeping each model's own textures, plus an ink-outline + colour-grading pass.
 */

let ramp: THREE.DataTexture | null = null;
/** Four tone bands: shadow, core shadow, mid, light. */
export function toonRamp(): THREE.DataTexture {
  if (ramp) return ramp;
  const tones = [92, 150, 214, 255];
  const data = new Uint8Array(tones.length * 4);
  tones.forEach((t, i) => data.set([t, t, t, 255], i * 4));
  ramp = new THREE.DataTexture(data, tones.length, 1, THREE.RGBAFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  return ramp;
}

export interface ToonOptions {
  rim?: THREE.ColorRepresentation;
  rimStrength?: number;
  /** keep these materials unchanged (by name prefix) */
  skip?: (m: THREE.Material) => boolean;
  /** convert per mesh instead of sharing (characters: each one flashes on its own) */
  unique?: boolean;
}

const cache = new WeakMap<THREE.Material, THREE.Material>();

function convert(src: THREE.MeshStandardMaterial, o: ToonOptions): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({
    name: src.name,
    color: src.color.clone(),
    map: src.map,
    gradientMap: toonRamp(),
    emissive: src.emissive.clone(),
    emissiveMap: src.emissiveMap,
    emissiveIntensity: src.emissiveIntensity,
    normalMap: src.normalMap,
    normalScale: src.normalScale?.clone(),
    aoMap: src.aoMap,
    alphaMap: src.alphaMap,
    alphaTest: src.alphaTest,
    transparent: src.transparent,
    opacity: src.opacity,
    side: src.side,
    vertexColors: src.vertexColors,
    depthWrite: src.depthWrite,
    fog: src.fog,
  });
  m.toneMapped = src.toneMapped;
  m.polygonOffset = src.polygonOffset;
  m.polygonOffsetFactor = src.polygonOffsetFactor;
  m.userData = { ...src.userData };
  const rim = { value: new THREE.Color(o.rim ?? 0xbfe4ff).multiplyScalar(o.rimStrength ?? 0.35) };
  m.userData.rim = rim;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = rim;
    sh.fragmentShader = 'uniform vec3 uRim;\n' + sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
      outgoingLight += uRim * smoothstep(0.35, 0.65, rimF);
      #include <opaque_fragment>`,
    );
  };
  return m;
}

/** Replace standard (PBR) materials under `root` with cel-shaded ones (shared per source material). */
export function toonify(root: THREE.Object3D, o: ToonOptions = {}): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (mat: THREE.Material): THREE.Material => {
      if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return mat;
      if (o.skip?.(mat)) return mat;
      if (o.unique) return convert(mat as THREE.MeshStandardMaterial, o);
      let t = cache.get(mat);
      if (!t) {
        t = convert(mat as THREE.MeshStandardMaterial, o);
        cache.set(mat, t);
      }
      return t;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
}

/**
 * Ink outlines from depth discontinuities (silhouettes and creases), plus colour grading:
 * a little more saturation and contrast, a warm highlight / cool shadow split and a soft vignette.
 */
export function inkPass(scene: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera): ShaderPass {
  const pass = new ShaderPass({
    uniforms: {
      tColor: { value: scene.texture },
      tDepth: { value: scene.depthTexture },
      tUnused: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uInk: { value: new THREE.Color(0x15101a) },
      uThick: { value: 1.0 },
    },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      #include <packing>
      uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uTexel;
      uniform float uNear; uniform float uFar; uniform vec3 uInk; uniform float uThick;
      varying vec2 vUv;
      float z(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).r, uNear, uFar); }
      float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
      void main() {
        vec4 base = texture2D(tColor, vUv);
        float zc = z(vUv);
        vec2 o = uTexel * uThick;
        float zl = z(vUv - vec2(o.x, 0.0)), zr = z(vUv + vec2(o.x, 0.0));
        float zd = z(vUv - vec2(0.0, o.y)), zu = z(vUv + vec2(0.0, o.y));
        // silhouette: a neighbour much closer than this pixel (outline drawn on the far side)
        float near = max(max(zc - zl, zc - zr), max(zc - zd, zc - zu));
        float sil = smoothstep(0.06, 0.16, near / max(zc, 0.5) * 6.0);
        // crease: second derivative of depth (folds, steps, block edges)
        float lap = abs(zl + zr + zd + zu - 4.0 * zc) / max(zc, 0.5);
        float crease = smoothstep(0.035, 0.08, lap);
        // colour edges (texture lines on characters)
        float cl = lum(texture2D(tColor, vUv - vec2(o.x, 0.0)).rgb), cr = lum(texture2D(tColor, vUv + vec2(o.x, 0.0)).rgb);
        float cd = lum(texture2D(tColor, vUv - vec2(0.0, o.y)).rgb), cu = lum(texture2D(tColor, vUv + vec2(0.0, o.y)).rgb);
        float cedge = smoothstep(0.32, 0.6, length(vec2(cr - cl, cu - cd)));
        float fade = 1.0 - smoothstep(55.0, 160.0, zc);
        float ink = clamp(max(sil, crease * 0.75) * fade + cedge * 0.25 * fade, 0.0, 0.85);
        vec3 c = base.rgb;
        // grading (linear space): saturation, gentle contrast, warm lights / cool shadows
        float l = lum(c);
        c = mix(vec3(l), c, 1.22);
        c = mix(c, c * vec3(1.04, 1.0, 0.94), smoothstep(0.35, 0.9, l));
        c = mix(c, c * vec3(0.92, 0.97, 1.08), 1.0 - smoothstep(0.02, 0.25, l));
        vec2 v = vUv - 0.5;
        c *= 1.0 - dot(v, v) * 0.42;
        c = mix(c, uInk, ink);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  }, 'tUnused');
  // ShaderPass clones its uniforms (textures included): point them back at the live render target
  pass.uniforms.tColor.value = scene.texture;
  pass.uniforms.tDepth.value = scene.depthTexture;
  return pass;
}
