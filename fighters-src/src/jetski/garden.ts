import * as THREE from 'three';
import type { AssetLoader } from '../engine/asset-loader';
import { addRamps, type Marina } from './city';
import { fbm, rng } from './environment';
import type { Track } from './tracks';

/**
 * The first course as a temple garden (after the user's Byodo-In photos): the course runs as a
 * river through lawns with mossy boulders along the banks, tall Cook pines, round broadleaf trees,
 * clipped shrubs and stone lanterns; phoenix-hall temples (red pillars, white walls, swept-up dark
 * tile roofs) stand facing the water, a red arched bridge crosses it, and green, fluted mountains
 * with mist close the view all round.
 *
 * The buildings, trees, rocks and the bridge are a kit modelled in Blender
 * (blender/scripts/build_temple_garden.py -> assets/jetski/garden.glb) and drawn as instances; the
 * land, the grass, the mountains and the mist are generated here. The kit loads in the background:
 * the land is up at once and the kit appears when it arrives.
 */

const GROUND = 1.7;

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** close-up lawn detail: fine blades and clover, tinted by the vertex colours */
function lawnTexture(): THREE.CanvasTexture {
  const t = canvasTex(512, 512, (g) => {
    const r = rng(31);
    g.fillStyle = '#c9c9c9';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i++) {
      const x = r() * 512;
      const y = r() * 512;
      const l = 150 + r() * 105;
      g.strokeStyle = `rgba(${l},${l},${l},0.55)`;
      g.lineWidth = 1 + r();
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (r() - 0.5) * 6, y - 4 - r() * 8);
      g.stroke();
    }
    for (let i = 0; i < 2200; i++) {
      const l = 70 + r() * 60;
      g.fillStyle = `rgba(${l},${l},${l},0.35)`;
      g.fillRect(r() * 512, r() * 512, 2, 2);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** a clump of grass blades on transparent: drawn on crossed quads */
function tuftTexture(): THREE.CanvasTexture {
  return canvasTex(128, 128, (g) => {
    const r = rng(77);
    for (let i = 0; i < 46; i++) {
      const x = 14 + r() * 100;
      const h = 50 + r() * 74;
      const lean = (r() - 0.5) * 34;
      const l = 120 + r() * 120;
      const grd = g.createLinearGradient(0, 128, 0, 128 - h);
      grd.addColorStop(0, `rgb(${l * 0.45},${l * 0.6},${l * 0.25})`);
      grd.addColorStop(1, `rgb(${l * 0.8},${l},${l * 0.45})`);
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(x - 3, 128);
      g.quadraticCurveTo(x + lean * 0.3, 128 - h * 0.6, x + lean, 128 - h);
      g.quadraticCurveTo(x + lean * 0.3 + 2, 128 - h * 0.6, x + 3, 128);
      g.fill();
    }
  });
}

/** the dark grey kawara tile roof: rows of round tiles running down the slope, a groove between */
function roofMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x2a2d33, roughness: 0.55, metalness: 0.2 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoofPos;\nvarying vec3 vRoofN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoofPos = position;\nvRoofN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoofPos;\nvarying vec3 vRoofN;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          // the tile runs go down the slope: across x on the long faces, across z on the hip ends
          float across = abs(vRoofN.z) > abs(vRoofN.x) ? vRoofPos.x : vRoofPos.z;
          float ch = abs(fract(across * 3.2) - 0.5) * 2.0;
          float course = smoothstep(0.0, 0.12, fract(vRoofPos.y * 4.0));
          float tile = mix(0.55, 1.15, smoothstep(0.15, 0.9, ch)) * mix(0.7, 1.0, course);
          diffuseColor.rgb *= tile;
        }`,
      );
  };
  return m;
}

/**
 * Leaves and needles: the kit's foliage is low-poly lumps, so the detail is in the shading: dense
 * clusters of leaves (3D noise in the object's own space, so each instance differs), dark gaps
 * between them, and sunlight glowing through the edges.
 */
function foliageMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeafPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeafPos = (instanceMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vLeafPos;
        float lh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float ln(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(lh(i), lh(i + vec3(1,0,0)), f.x), mix(lh(i + vec3(0,1,0)), lh(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(lh(i + vec3(0,0,1)), lh(i + vec3(1,0,1)), f.x), mix(lh(i + vec3(0,1,1)), lh(i + vec3(1,1,1)), f.x), f.y), f.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float c1 = ln(vLeafPos * 2.6);
          float c2 = ln(vLeafPos * 7.5 + 3.1);
          float c3 = ln(vLeafPos * 19.0 + 7.7);
          float leaves = c1 * 0.5 + c2 * 0.32 + c3 * 0.18;
          diffuseColor.rgb *= mix(0.38, 1.3, smoothstep(0.28, 0.78, leaves));
          diffuseColor.rgb += vec3(0.05, 0.09, 0.0) * smoothstep(0.7, 0.95, c3);
        }`,
      );
  };
  return m;
}

/** fluted green mountains in a ring, fading into haze; mist banks drift along their feet */
function mountains(group: THREE.Group, keep: <T extends { dispose(): void }>(x: T) => T, cx: number, cz: number): THREE.ShaderMaterial {
  const segA = 360;
  const segR = 26;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const r0 = 760;
  const r1 = 1500;
  for (let j = 0; j <= segR; j++) {
    for (let i = 0; i <= segA; i++) {
      const a = (i / segA) * Math.PI * 2;
      const u = j / segR;
      const rad = r0 + (r1 - r0) * u;
      const x = cx + Math.cos(a) * rad;
      const z = cz + Math.sin(a) * rad;
      // a ridge line that rises and falls round the ring, cut into steep flutes (the Ko'olau look)
      const ridge = 190 + 240 * (0.5 + 0.5 * fbm(a * 2.2, 3.1, 5, 4, 0)) + 45 * fbm(a * 9, 9.0, 11, 3, 0);
      // foothills first, then the steep green walls further back
      const prof = Math.sin(Math.min(1, u * 1.25) * Math.PI) ** 1.3;
      const flute = Math.abs(Math.sin(a * 75 + fbm(a * 20, u * 3, 4, 2, 0) * 5));
      const flutes = 1 - 0.16 * flute * (0.3 + u);
      const y = Math.max(0, ridge * prof * flutes) - 2;
      pos.push(x, y, z);
      // deep green, the flutes in shadow; aerial haze lightens and blues the far ridges
      const shade = (0.7 + 0.3 * (1 - flute)) * (0.85 + fbm(a * 30, u * 8, 2, 2, 0) * 0.2);
      const haze = 0.12 + 0.22 * u;
      const gc = [0.09 * shade, 0.25 * shade, 0.07 * shade];
      const hz = [0.55, 0.66, 0.78];
      col.push(gc[0] + (hz[0] - gc[0]) * haze, gc[1] + (hz[1] - gc[1]) * haze, gc[2] + (hz[2] - gc[2]) * haze);
    }
  }
  for (let j = 0; j < segR; j++)
    for (let i = 0; i < segA; i++) {
      const a = j * (segA + 1) + i;
      const b = a + segA + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = keep(new THREE.BufferGeometry());
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, fog: false })));
  m.frustumCulled = false;
  group.add(m);
  // mist: soft bands round the mountains' middle
  const mistMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#f4f7fa') } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main(){
          vec2 p = vec2(vUv.x * 60.0 + uTime * 0.02, vUv.y * 3.0);
          float c = n(p) * 0.6 + n(p * 2.3 + 4.0) * 0.4;
          float band = smoothstep(0.0, 0.45, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
          float a = smoothstep(0.35, 0.75, c) * band * 0.7;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  for (const [rad, y, h] of [
    [820, 120, 120],
    [1050, 190, 160],
  ]) {
    const cyl = keep(new THREE.CylinderGeometry(rad, rad, h, 128, 1, true));
    const mist = new THREE.Mesh(cyl, mistMat);
    mist.position.set(cx, y, cz);
    mist.renderOrder = 1;
    group.add(mist);
  }
  return mistMat;
}

export function buildGarden(track: Track, quality: 'low' | 'high', loader: AssetLoader): Marina & { update(time: number): void } {
  const group = new THREE.Group();
  group.name = 'temple-garden';
  const floats: THREE.Object3D[] = [];
  const trash: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
  const r = rng(1053);
  const hw = track.halfWidth;
  const high = quality === 'high';
  const pt = (i: number, off: number) => new THREE.Vector3(track.xs[i] + track.tz[i] * off, 0, track.zs[i] - track.tx[i] * off);

  /* ------------------------------------------------ distance to the river */
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < track.n; i++) {
    minX = Math.min(minX, track.xs[i]);
    maxX = Math.max(maxX, track.xs[i]);
    minZ = Math.min(minZ, track.zs[i]);
    maxZ = Math.max(maxZ, track.zs[i]);
  }
  const M = 230;
  const X0 = Math.floor(minX - M), X1 = Math.ceil(maxX + M), Z0 = Math.floor(minZ - M), Z1 = Math.ceil(maxZ + M);
  const cx = (X0 + X1) / 2, cz = (Z0 + Z1) / 2;
  // a coarse lookup grid of the distance to the centreline (bilinear between 4 m cells)
  const C = 4;
  const gw = Math.ceil((X1 - X0) / C) + 1, gh = Math.ceil((Z1 - Z0) / C) + 1;
  const dist = new Float32Array(gw * gh);
  const sub: number[] = [];
  for (let i = 0; i < track.n; i += 1) sub.push(i);
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const x = X0 + i * C, z = Z0 + j * C;
      let best = Infinity;
      for (const k of sub) {
        const d = (track.xs[k] - x) ** 2 + (track.zs[k] - z) ** 2;
        if (d < best) best = d;
      }
      dist[j * gw + i] = Math.sqrt(best);
    }
  const distAt = (x: number, z: number) => {
    const fx = Math.min(gw - 1.001, Math.max(0, (x - X0) / C)), fz = Math.min(gh - 1.001, Math.max(0, (z - Z0) / C));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = dist[j * gw + i], b = dist[j * gw + i + 1], c = dist[(j + 1) * gw + i], d = dist[(j + 1) * gw + i + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  /** height of the land: the riverbed, a bank of boulders, then rolling lawns */
  const flat: Array<{ x: number; z: number; w: number; d: number; yaw: number }> = [];
  const heightAt = (x: number, z: number) => {
    const e = distAt(x, z) - hw;
    let h: number;
    if (e < 2.5) h = -2.6;
    else if (e < 6.5) {
      const t = (e - 2.5) / 4;
      h = -2.6 + (GROUND + 2.6) * (t * t * (3 - 2 * t));
    } else h = GROUND + Math.min(1, (e - 6.5) / 30) * (0.9 * fbm(x * 0.012, z * 0.012, 9, 3, 0)) + Math.max(0, e - 90) * 0.03;
    for (const f of flat) {
      const dx = x - f.x, dz = z - f.z;
      const lx = Math.abs(dx * Math.cos(f.yaw) - dz * Math.sin(f.yaw)), lz = Math.abs(dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw));
      const k = Math.max(0, Math.min(1, 1 - Math.max((lx - f.w) / 8, (lz - f.d) / 8)));
      if (k > 0) h = h + (GROUND - h) * k;
    }
    return h;
  };
  const edge = (x: number, z: number) => distAt(x, z) - hw;

  /* ------------------------------------------------ where the buildings stand */
  // kit name, half-width and half-depth of the plinth (m), how close its front may come to the
  // water's edge, how far from other buildings, and how many to place
  type Kind = { name: string; hw: number; hd: number; minEdge: number; room: number; want: number; offs: number[] };
  const KINDS: Kind[] = [
    { name: 'Temple', hw: 33, hd: 12, minEdge: 10, room: 48, want: high ? 10 : 6, offs: [hw + 26, hw + 34, hw + 46] },
    { name: 'Gate', hw: 8.5, hd: 5, minEdge: 7, room: 16, want: high ? 8 : 5, offs: [hw + 14, hw + 20] },
    { name: 'Pagoda', hw: 7, hd: 7, minEdge: 12, room: 18, want: high ? 9 : 5, offs: [hw + 22, hw + 34, hw + 52] },
    { name: 'Pavilion', hw: 6, hd: 5, minEdge: 6.5, room: 14, want: high ? 18 : 10, offs: [hw + 12, hw + 15] },
  ];
  const buildings: Array<{ name: string; x: number; z: number; yaw: number; rad: number }> = [];
  const temples = buildings; // (the groves and shrubs below gather round every building)
  const fits = (k: Kind, x: number, z: number, yaw: number) => {
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    const W = k.hw + 1, D = k.hd + 1;
    for (const [lx, lz] of [[-W, -D], [W, -D], [-W, D], [W, D], [0, -D], [-W / 2, -D], [W / 2, -D], [0, 0]]) {
      const x2 = x + lx * ca + lz * sa, z2 = z - lx * sa + lz * ca;
      if (edge(x2, z2) < k.minEdge) return false;
      if (x2 < X0 + 10 || x2 > X1 - 10 || z2 < Z0 + 10 || z2 > Z1 - 10) return false;
    }
    const rad = Math.hypot(k.hw, k.hd);
    return buildings.every((b) => Math.hypot(b.x - x, b.z - z) > b.rad + rad + k.room * 0.5);
  };
  for (const k of KINDS) {
    let n = 0;
    // walk round the lap from a different start for each kind, trying both banks
    const steps = 48;
    const start = Math.floor(r() * steps);
    for (let s2 = 0; s2 < steps && n < k.want; s2++) {
      const i = Math.round((((start + s2 * 7) % steps) / steps) * track.n) % track.n;
      for (const side of r() < 0.5 ? [1, -1] : [-1, 1]) {
        if (n >= k.want) break;
        let ok = false;
        for (const off of k.offs) {
          const p = pt(i, side * off);
          const yaw = Math.atan2(track.xs[i] - p.x, track.zs[i] - p.z);
          if (!fits(k, p.x, p.z, yaw)) continue;
          buildings.push({ name: k.name, x: p.x, z: p.z, yaw, rad: Math.hypot(k.hw, k.hd) });
          flat.push({ x: p.x, z: p.z, w: k.hw + 3, d: k.hd + 3, yaw });
          n++;
          ok = true;
          break;
        }
        if (ok) break;
      }
    }
  }

  /* ------------------------------------------------ the land */
  const S = high ? 3 : 5;
  const nx = Math.ceil((X1 - X0) / S) + 1, nz = Math.ceil((Z1 - Z0) / S) + 1;
  const pos = new Float32Array(nx * nz * 3);
  const col = new Float32Array(nx * nz * 3);
  const uv = new Float32Array(nx * nz * 2);
  const grassA = new THREE.Color('#4f7f23'), grassB = new THREE.Color('#86b23a'), moss = new THREE.Color('#3d4a22'), mud = new THREE.Color('#5e5440'), gravel = new THREE.Color('#bdb6a6');
  const c = new THREE.Color();
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = X0 + i * S, z = Z0 + j * S;
      const h = heightAt(x, z);
      const k = j * nx + i;
      pos.set([x, h, z], k * 3);
      uv.set([x / 5, z / 5], k * 2);
      const e = edge(x, z);
      const n = fbm(x * 0.03, z * 0.03, 3, 3, 0) * 0.5 + 0.5;
      c.copy(grassA).lerp(grassB, Math.min(1, Math.max(0, n * 1.2 - 0.1)));
      if (e < 9) c.lerp(moss, Math.max(0, Math.min(1, (9 - e) / 4)));
      if (e < 4.2) c.lerp(mud, Math.max(0, Math.min(1, (4.2 - e) / 1.5)));
      for (const f of flat) {
        const dx = x - f.x, dz = z - f.z;
        const lx = Math.abs(dx * Math.cos(f.yaw) - dz * Math.sin(f.yaw)), lz = Math.abs(dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw));
        if (lx < f.w + 2 && lz < f.d + 3) c.lerp(gravel, 0.85);
      }
      col.set([c.r, c.g, c.b], k * 3);
    }
  const idx: number[] = [];
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  const landGeo = keep(new THREE.BufferGeometry());
  landGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  landGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  landGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  landGeo.setIndex(idx);
  landGeo.computeVertexNormals();
  const lawn = keep(lawnTexture());
  const landMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, map: lawn, roughness: 0.95 }));
  const land = new THREE.Mesh(landGeo, landMat);
  land.receiveShadow = true;
  group.add(land);
  // the plain beyond: a frame of lawn round the detailed land, out to the mountains
  const farMat = keep(new THREE.MeshStandardMaterial({ color: new THREE.Color('#5d8a2c'), map: lawn, roughness: 1 }));
  const R = 1700;
  for (const [x0, x1, z0, z1] of [
    [cx - R, cx + R, Z1, cz + R],
    [cx - R, cx + R, cz - R, Z0],
    [cx - R, X0, Z0, Z1],
    [X1, cx + R, Z0, Z1],
  ]) {
    const g = keep(new THREE.PlaneGeometry(x1 - x0, z1 - z0));
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, farMat);
    m.position.set((x0 + x1) / 2, GROUND, (z0 + z1) / 2);
    group.add(m);
  }
  const mistMat = mountains(group, keep, cx, cz);

  /* ------------------------------------------------ grass tufts on the lawns */
  const tuftTex = keep(tuftTexture());
  const tuftMat = keep(new THREE.MeshStandardMaterial({ map: tuftTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 }));
  const tuftParts = [0, 1, 2].map((k) => {
    const p = new THREE.PlaneGeometry(1.1, 0.75);
    p.translate(0, 0.37, 0);
    p.rotateY((k * Math.PI) / 3);
    return p;
  });
  const tuftGeo = keep(mergeQuads(tuftParts));
  const tuftN = high ? 16000 : 5000;
  const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftN);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  let placed = 0;
  for (let tries = 0; tries < tuftN * 4 && placed < tuftN; tries++) {
    // mostly along the banks (thick near the water), the rest scattered over the lawns
    let x: number, z: number;
    if (r() < 0.6) {
      const i = Math.floor(r() * track.n);
      const p = pt(i, (r() < 0.5 ? -1 : 1) * (hw + 5.2 + r() * r() * 26));
      x = p.x + (r() - 0.5) * 2;
      z = p.z + (r() - 0.5) * 2;
    } else {
      x = X0 + r() * (X1 - X0);
      z = Z0 + r() * (Z1 - Z0);
    }
    const e = edge(x, z);
    if (e < 5.2 || e > 120) continue;
    const h = heightAt(x, z);
    if (h < GROUND - 0.3 && e < 8) continue;
    const s = 0.7 + r() * 0.9;
    tufts.setMatrixAt(placed, m4.compose(new THREE.Vector3(x, h - 0.05, z), q.setFromAxisAngle(up, r() * 6.3), new THREE.Vector3(s, s * (0.8 + r() * 0.5), s)));
    tufts.setColorAt(placed, c.setHSL(0.24 + r() * 0.05, 0.55, 0.38 + r() * 0.16));
    placed++;
  }
  tufts.count = placed;
  group.add(tufts);

  /* ------------------------------------------------ the kit from Blender */
  const kitGroup = new THREE.Group();
  group.add(kitGroup);
  let disposed = false;
  void loader
    .loadGLTF('assets/jetski/garden.glb')
    .then((gltf) => {
      if (disposed) return;
      const meshes = new Map<string, THREE.Mesh[]>();
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        // the exporter names each primitive's node after the object (Temple, Temple_1, ...)
        let n: THREE.Object3D | null = mesh;
        while (n && n.parent && n.parent !== gltf.scene) n = n.parent;
        const key = (n?.name || mesh.name).replace(/[_.]\d+$/, '');
        if (!meshes.has(key)) meshes.set(key, []);
        meshes.get(key)!.push(mesh);
      });
      const roof = keep(roofMaterial());
      const foliage = keep(foliageMaterial());
      const fixMat = (m: THREE.Material): THREE.Material => {
        const sm = m as THREE.MeshStandardMaterial;
        if (sm.name === 'roof') return roof;
        sm.vertexColors = true;
        if (sm.name === 'foliage') return foliage;
        if (sm.name === 'lacquer') {
          sm.roughness = 0.38;
          sm.color.set('#c0140c').convertSRGBToLinear();
        }
        keep(sm);
        return sm;
      };
      /** instance every part of kit object `name` at `mats` */
      const place = (name: string, mats: THREE.Matrix4[], shadow = true) => {
        const parts = meshes.get(name);
        if (!parts || !mats.length) return;
        for (const p of parts) {
          keep(p.geometry);
          const im = new THREE.InstancedMesh(p.geometry, fixMat(p.material as THREE.Material), mats.length);
          mats.forEach((mm, i) => im.setMatrixAt(i, mm));
          im.castShadow = shadow;
          im.receiveShadow = true;
          im.computeBoundingSphere();
          kitGroup.add(im);
        }
      };
      const at = (x: number, y: number, z: number, yaw: number, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(s, s, s));
      // the temples (the kit is modelled facing -y in Blender, which arrives as +z here)
      for (const k of KINDS) place(k.name, buildings.filter((b) => b.name === k.name).map((b) => at(b.x, GROUND - 0.6, b.z, b.yaw)));
      const busy = (x: number, z: number, room: number) => buildings.some((t) => Math.hypot(t.x - x, t.z - z) < room * 0.3 + t.rad);
      // boulders all along both banks, half sunk at the waterline
      const rocks: THREE.Matrix4[] = [];
      for (let i = 0; i < track.n; i++)
        for (const side of [1, -1]) {
          if (r() < 0.25) continue;
          const p = pt(i, side * (hw + 3.1 + r() * 1.4));
          const s = 0.9 + r() * 1.3;
          rocks.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, heightAt(p.x, p.z) - 0.35 * s, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.4, r() * 6.3, (r() - 0.5) * 0.4)), new THREE.Vector3(s * (0.9 + r() * 0.5), s, s)));
        }
      place('Rock', rocks, false);
      // Cook pines: a row along each bank, groves behind the temples, and stands across the lawns
      const pines: THREE.Matrix4[] = [];
      const broad: THREE.Matrix4[] = [];
      const shrubs: THREE.Matrix4[] = [];
      const lanterns: THREE.Matrix4[] = [];
      const spot = (x: number, z: number, minE: number, room = 30) => edge(x, z) > minE && !busy(x, z, room) && x > X0 + 4 && x < X1 - 4 && z > Z0 + 4 && z < Z1 - 4;
      for (let i = 0; i < track.n; i += 1) {
        for (const side of [1, -1]) {
          if (r() < (high ? 0.72 : 0.84)) continue;
          const p = pt(i, side * (hw + 11 + r() * 10));
          if (!spot(p.x, p.z, 9, 40)) continue;
          pines.push(at(p.x, heightAt(p.x, p.z) - 0.2, p.z, r() * 6.3, 0.75 + r() * 0.55));
        }
        if (i % 3 === 0)
          for (const side of [1, -1]) {
            if (r() < 0.55) continue;
            const p = pt(i, side * (hw + 7 + r() * 3));
            if (!spot(p.x, p.z, 6, 34)) continue;
            shrubs.push(at(p.x, heightAt(p.x, p.z) - 0.1, p.z, r() * 6.3, 0.8 + r() * 0.8));
          }
        if (i % 22 === 11)
          for (const side of [1, -1]) {
            const p = pt(i, side * (hw + 7.5));
            if (!spot(p.x, p.z, 6, 36)) continue;
            lanterns.push(at(p.x, heightAt(p.x, p.z), p.z, Math.atan2(track.xs[i] - p.x, track.zs[i] - p.z)));
          }
      }
      for (const t of temples.filter((b) => b.name === 'Temple')) {
        // a grove of pines behind each temple, clipped shrubs before it
        const ca = Math.cos(t.yaw), sa = Math.sin(t.yaw);
        for (let k = 0; k < 16; k++) {
          const lx = (r() - 0.5) * 90, lz = -24 - r() * 30;
          const x = t.x + lx * ca + lz * sa, z = t.z - lx * sa + lz * ca;
          if (edge(x, z) < 10) continue;
          (k % 3 ? pines : broad).push(at(x, heightAt(x, z) - 0.2, z, r() * 6.3, 0.8 + r() * 0.6));
        }
        for (const lx of [-24, -14, 14, 24]) {
          const lz = 15;
          const x = t.x + lx * ca + lz * sa, z = t.z - lx * sa + lz * ca;
          shrubs.push(at(x, GROUND, z, r() * 6.3, 1.1 + r() * 0.4));
        }
      }
      for (let k = 0; k < (high ? 700 : 300); k++) {
        const x = X0 + r() * (X1 - X0), z = Z0 + r() * (Z1 - Z0);
        if (!spot(x, z, 22, 40)) continue;
        if (r() < 0.55) pines.push(at(x, heightAt(x, z) - 0.2, z, r() * 6.3, 0.8 + r() * 0.6));
        else broad.push(at(x, heightAt(x, z) - 0.2, z, r() * 6.3, 0.8 + r() * 0.7));
      }
      place('Pine', pines);
      place('Broadleaf', broad);
      place('Shrub', shrubs);
      place('Lantern', lanterns);
      // the red arched bridge over the start straight (the old road bridge's place)
      if (track.canal) {
        const [c0, c1] = track.canal;
        const i = Math.round(c0 + (c1 - c0) * 0.66);
        // the kit's span runs along its x: turn it square across the river
        const yaw = Math.atan2(track.tx[i], track.tz[i]);
        place('Bridge', [at(track.xs[i], GROUND - 1.6, track.zs[i], yaw)]);
      }
    })
    .catch((e) => console.warn('[jetski] garden kit failed to load', e));

  addRamps(track, group, floats, keep, keep(new THREE.MeshStandardMaterial({ color: 0x2c3035, roughness: 0.45, metalness: 0.6 })));

  return {
    group,
    floats,
    update(time: number) {
      mistMat.uniforms.uTime.value = time;
    },
    dispose() {
      disposed = true;
      for (const t of trash) t.dispose();
    },
  };
}

/** merge plain (non-indexed after conversion) geometries that all have position/normal/uv */
function mergeQuads(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const ps: number[] = [], ns: number[] = [], us: number[] = [];
  for (const p of parts) {
    const g = p.index ? p.toNonIndexed() : p;
    ps.push(...(g.attributes.position.array as Float32Array));
    ns.push(...(g.attributes.normal.array as Float32Array));
    us.push(...(g.attributes.uv.array as Float32Array));
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(ns, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(us, 2));
  return g;
}
