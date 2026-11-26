import * as THREE from 'three';
import { assetUrl, type AssetLoader } from '../engine/asset-loader';
import type { Obstacle, WorldShape } from './fighter3d';
import { toonify, toonRamp } from './toon';
import { heightAt, type HeightGrid, type Poly } from './boundary';

export type Quality3D = 'low' | 'medium' | 'high';

export const ARENA_GLB = 'assets/arenas/fox_arena/fox_arena.glb';
/** floor outline, obstacles, ground and structure heights measured from the model in Blender */
export const ARENA_FLOOR = 'assets/arenas/fox_arena/fox_arena_floor.json';

interface FloorData {
  scale: number;
  offset: [number, number, number];
  floor_y: number;
  boundary_r: number;
  boundary: Poly;
  obstacles: Array<{ x: number; z: number; r: number }>;
  spawns: [[number, number, number], [number, number, number]];
  hgrid: HeightGrid;
  tops: HeightGrid;
}

const Q = {
  low: { petals: 140, grass: 700, flowers: 140, crowd: 0.5, shadows: 0 },
  medium: { petals: 320, grass: 2200, flowers: 380, crowd: 0.8, shadows: 1024 },
  high: { petals: 650, grass: 4200, flowers: 700, crowd: 1, shadows: 2048 },
};

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Small deterministic random generator so the scenery is the same on every visit. */
function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/**
 * The FOX Fighters arena in the scene: the Blender-built geometry (public/assets/arenas/fox_arena)
 * plus everything alive in it (waterfalls, falling petals, swaying grass and flowers, a cheering
 * crowd, pulsing crystals, sky and clouds), its lights, and the collision data the fighters and
 * the camera use (walkable floor, round boundary, obstacles, camera proxies).
 */
export class ArenaWorld implements WorldShape {
  readonly group = new THREE.Group();
  boundaryR = 13.5;
  floorY = 0.065;
  readonly obstacles: Obstacle[] = [];
  boundary: Poly | null = null;
  private hgrid: HeightGrid | null = null;
  readonly cameraColliders: THREE.Object3D[] = [];
  readonly spawns: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(0, 0, 5.5), new THREE.Vector3(0, 0, -5.5)];
  readonly sun: THREE.DirectionalLight;
  private readonly breakables = new Map<string, THREE.Object3D>();
  private readonly shaders: Array<{ uniforms: Record<string, THREE.IUniform> }> = [];
  private readonly time = { value: 0 };
  readonly cheer = { value: 0 };
  private petals: THREE.InstancedMesh | null = null;
  private petalState: Float32Array | null = null;
  private crystals: THREE.MeshStandardMaterial[] = [];
  private readonly disposables: Array<{ dispose(): void }> = [];
  /** for tests and the loading report */
  readonly report = { meshes: 0, triangles: 0, colliders: 0, obstacles: 0, crowd: 0 };

  private constructor(readonly quality: Quality3D) {
    this.group.name = 'fox-arena-3d';
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
  }

  static async load(loader: AssetLoader, quality: Quality3D, onProgress?: (f: number) => void): Promise<ArenaWorld> {
    const w = new ArenaWorld(quality);
    const [gltf, floor] = await Promise.all([
      loader.loadGLTF(ARENA_GLB, onProgress),
      fetch(assetUrl(ARENA_FLOOR)).then((r) => (r.ok ? (r.json() as Promise<FloorData>) : null)).catch(() => null),
    ]);
    const scene = gltf.scene.clone(true);
    w.group.add(scene);
    if (floor) w.setupOriginal(scene, floor);
    else w.setup(scene);
    return w;
  }

  /**
   * The supplied arena model, shown exactly as supplied: it is only scaled and placed (its own
   * materials and textures, no cel shading, nothing added to it). The fighters use the floor data.
   */
  original = false;
  private tops: HeightGrid | null = null;
  private setupOriginal(root: THREE.Object3D, f: FloorData): void {
    this.original = true;
    root.scale.setScalar(f.scale);
    root.position.set(f.offset[0], f.offset[1], f.offset[2]);
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.receiveShadow = true;
      m.castShadow = false;
      this.report.meshes++;
      const g = m.geometry;
      this.report.triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    });
    this.floorY = f.floor_y;
    this.boundary = f.boundary;
    this.boundaryR = f.boundary_r;
    this.hgrid = f.hgrid;
    this.tops = f.tops;
    for (const [k, o] of f.obstacles.entries()) this.obstacles.push({ name: `post${k}`, x: o.x, z: o.z, r: o.r, breakable: false, hp: 1, maxHp: 1, alive: true });
    this.spawns[0].set(...f.spawns[0]);
    this.spawns[1].set(...f.spawns[1]);
    this.report.obstacles = this.obstacles.length;
    this.addLights(Q[this.quality].shadows);
    this.addSky();
  }

  /** Height of the arena's structures under a point (keeps the camera out of walls and statues). */
  topAt(x: number, z: number): number {
    return this.tops ? heightAt(this.tops, x, z, -50) : -50;
  }

  private setup(root: THREE.Object3D): void {
    const q = Q[this.quality];
    root.updateMatrixWorld(true);
    const toRemove: THREE.Object3D[] = [];
    const statues = new Map<string, { lod0?: THREE.Object3D; lod1?: THREE.Object3D }>();
    root.traverse((o) => {
      const name = o.name;
      const mesh = o as THREE.Mesh;
      if (name === 'COL_walk') {
        this.boundaryR = Number(o.userData.boundary_r ?? this.boundaryR);
        this.floorY = Number(o.userData.floor_y ?? this.floorY);
        try {
          if (o.userData.boundary) this.boundary = JSON.parse(String(o.userData.boundary)) as Poly;
          if (o.userData.hgrid) this.hgrid = JSON.parse(String(o.userData.hgrid)) as HeightGrid;
        } catch (e) {
          console.warn('[arena] floor data unreadable', e);
        }
        o.visible = false;
        this.report.colliders++;
        return;
      }
      if (name.startsWith('COL_cam')) {
        o.visible = false;
        this.cameraColliders.push(o);
        this.report.colliders++;
        return;
      }
      if (name.startsWith('OBST_')) {
        const p = o.getWorldPosition(new THREE.Vector3());
        const hp = Number(o.userData.hp ?? 3);
        this.obstacles.push({ name: name.replace('OBST_', ''), x: p.x, z: p.z, r: Number(o.userData.r ?? 0.9), breakable: !!o.userData.breakable, hp, maxHp: hp, alive: true });
        return;
      }
      if (name.startsWith('BREAK_')) this.breakables.set(name.replace('BREAK_', ''), o);
      if (name === 'SPAWN_P1') o.getWorldPosition(this.spawns[0]);
      if (name === 'SPAWN_P2') o.getWorldPosition(this.spawns[1]);
      if (name === 'CROWD') {
        try {
          const seats = JSON.parse(String(o.userData.seats ?? '[]')) as number[];
          if (seats.length) this.buildCrowd(seats, q.crowd);
        } catch (e) {
          console.warn('[arena] crowd data unreadable', e);
        }
      }
      const m = /^Statue_([LR])_(LOD[01])/.exec(name);
      if (m && mesh.isMesh) {
        const s = statues.get(m[1]) ?? {};
        if (m[2] === 'LOD0') s.lod0 = o;
        else s.lod1 = o;
        statues.set(m[1], s);
      }
      if (mesh.isMesh) {
        this.report.meshes++;
        const g = mesh.geometry;
        this.report.triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
        this.fixMaterial(mesh);
      }
    });
    for (const o of toRemove) o.removeFromParent();
    // anime cel shading on the whole arena (screens, neon and water keep their own look)
    toonify(root, { rim: 0xe8f4ff, rimStrength: 0.12, skip: (m) => /^(screen|neon|Water)/.test(m.name) });
    this.report.obstacles = this.obstacles.length;
    // statues: switch to the light model in the distance
    for (const { lod0, lod1 } of statues.values()) {
      if (!lod0 || !lod1) continue;
      const lod = new THREE.LOD();
      lod0.parent!.add(lod);
      lod.position.copy(lod0.position);
      lod.quaternion.copy(lod0.quaternion);
      lod.scale.copy(lod0.scale);
      lod0.position.set(0, 0, 0);
      lod0.quaternion.identity();
      lod0.scale.set(1, 1, 1);
      lod1.position.set(0, 0, 0);
      lod1.quaternion.identity();
      lod1.scale.set(1, 1, 1);
      lod.addLevel(lod0, 0);
      lod.addLevel(lod1, 34);
    }
    this.addLights(q.shadows);
    this.addSky();
    this.addPetals(q.petals);
    this.addGrass(q.grass, q.flowers);
    let falls = false;
    root.traverse((o) => (falls ||= o.name.startsWith('Waterfall')));
    if (falls) this.addMist();
  }

  private fixMaterial(mesh: THREE.Mesh): void {
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const n = mat.name;
    const castNames = ['Statue', 'Crystals', 'BREAK', 'Trees', 'Stand', 'Banner', 'Screen_frame', 'Bridge', 'Gate', 'Lantern', 'Rocks', 'Castle', 'Aqueduct'];
    mesh.castShadow = castNames.some((c) => mesh.name.startsWith(c));
    if (mesh.name.startsWith('Arena_main')) mesh.castShadow = true;
    mesh.receiveShadow = /^(Arena_main|Floor|Ground|Arena_band|Neon|Statue_pedestal|Rocks|Stand|Platform|Bridge|Lantern|Gate|Cliff)/.test(mesh.name);
    if (n.startsWith('neon')) {
      mat.emissiveIntensity = n === 'neon_emblem' ? 1.5 : 1.4;
      mat.toneMapped = false;
    }
    if (n === 'neon_emblem') {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -2;
      mesh.renderOrder = 2;
    }
    if (n.startsWith('crystal')) {
      mat.emissiveIntensity = 1.6;
      mat.transparent = true;
      mat.opacity = 0.92;
      this.crystals.push(mat);
    }
    if (n.startsWith('banner')) {
      mat.transparent = false;
      mat.alphaTest = 0.5;
      mat.side = THREE.DoubleSide;
    }
    if (n === 'screen_fox') {
      mat.emissiveIntensity = 1.25;
      mat.color.setRGB(0.05, 0.05, 0.05);
    }
    if (n === 'statue_stone') mat.emissiveIntensity = 1.6;
    if (n === 'window_glow') {
      mat.emissiveIntensity = 1.6;
      mat.toneMapped = false;
    }
    if (n === 'lantern_glow') mat.emissiveIntensity = 2.4;
    if (n === 'blossom_card' || n === 'leaves_card') {
      mat.transparent = false;
      mat.alphaTest = 0.45;
      mat.side = THREE.DoubleSide;
      mesh.castShadow = true;
    }
    if (n === 'window_dark') mesh.castShadow = false;
    // distant layers: flat colours with aerial perspective (bluer and lighter with distance)
    if (n === 'mountain_far' || n === 'mountain_mid' || n === 'forest_far') {
      const c = n === 'mountain_far' ? 0x8fa9d2 : n === 'mountain_mid' ? 0x6f9a9e : 0x4f8a5e;
      mesh.material = new THREE.MeshBasicMaterial({ color: c, fog: true });
      mesh.castShadow = mesh.receiveShadow = false;
    }
    if (n === 'Waterfall_mat') mesh.material = this.waterfallMaterial(mat.map);
    if (n === 'Water_pool') mesh.material = this.poolMaterial(mat.map);
  }

  private waterfallMaterial(map: THREE.Texture | null): THREE.Material {
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: this.time, uMap: { value: map } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform sampler2D uMap; varying vec2 vUv;
        void main() {
          float a = texture2D(uMap, vec2(vUv.x * 1.3, vUv.y * 2.0 + uTime * 1.6)).r;
          float b = texture2D(uMap, vec2(vUv.x * 2.1 + 0.3, vUv.y * 3.1 + uTime * 2.3)).g;
          float streak = smoothstep(0.45, 0.95, a * 0.6 + b * 0.6);
          // painted water: deep blue body, cyan mid-tones, white foam streaks and a foamy foot
          vec3 col = mix(vec3(0.12, 0.42, 0.85), vec3(0.45, 0.82, 1.0), smoothstep(0.2, 0.6, a));
          col = mix(col, vec3(1.0), streak);
          col = mix(col, vec3(1.0), smoothstep(0.18, 0.0, vUv.y));
          float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
          float foot = smoothstep(0.0, 0.12, vUv.y);
          gl_FragColor = vec4(col, (0.72 + 0.28 * streak) * edge * mix(0.6, 1.0, foot));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.disposables.push(m);
    return m;
  }

  private poolMaterial(map: THREE.Texture | null): THREE.Material {
    const m = new THREE.MeshStandardMaterial({ color: 0x5aa7d8, roughness: 0.08, metalness: 0.1, map, transparent: true, opacity: 0.9 });
    if (map) {
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      this.shaders.push({ uniforms: { tick: { value: 0 } } });
      m.userData.scroll = true;
    }
    this.disposables.push(m);
    return m;
  }

  private addLights(shadowSize: number): void {
    // sky / grass bounce, a warm late-morning sun with soft shadows, and a cool back light for rims
    const hemi = new THREE.HemisphereLight(0xa9d4ff, 0x6c8f3a, 1.1);
    this.group.add(hemi);
    const sun = this.sun;
    sun.color.set(0xffe9c4);
    sun.intensity = 2.5;
    sun.position.set(-26, 42, 22);
    sun.target.position.set(0, 0, 0);
    this.group.add(sun, sun.target);
    if (shadowSize > 0) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(shadowSize, shadowSize);
      const s = sun.shadow.camera;
      s.left = -30;
      s.right = 30;
      s.top = 30;
      s.bottom = -30;
      s.near = 5;
      s.far = 130;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.04;
      sun.shadow.radius = 3;
    }
    const back = new THREE.DirectionalLight(0xbcd8ff, 1.1);
    back.position.set(18, 20, -40);
    this.group.add(back);
    const glow = new THREE.PointLight(0xa8ff2a, 1.2, 6, 2);
    glow.position.set(0, 0.6, 0);
    this.group.add(glow);
  }

  private addSky(): void {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(520, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {},
        vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          void main(){
            float h = clamp(vDir.y, -0.2, 1.0);
            vec3 top = vec3(0.03, 0.16, 0.62);
            vec3 mid = vec3(0.16, 0.45, 0.95);
            vec3 hor = vec3(0.70, 0.86, 1.0);
            vec3 c = mix(hor, mid, smoothstep(0.0, 0.18, h));
            c = mix(c, top, smoothstep(0.18, 0.75, h));
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.group.add(sky);
    this.disposables.push(sky.geometry, sky.material as THREE.Material);
    // painted clouds on a ring of sprites
    const tex = canvasTex(256, 128, (g) => {
      const r = rng(5);
      for (let i = 0; i < 18; i++) {
        const x = 40 + r() * 176;
        const y = 50 + r() * 40;
        const rad = 18 + r() * 30;
        const grd = g.createRadialGradient(x, y, 2, x, y, rad);
        grd.addColorStop(0, 'rgba(255,255,255,0.95)');
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grd;
        g.beginPath();
        g.arc(x, y, rad, 0, Math.PI * 2);
        g.fill();
      }
    });
    this.disposables.push(tex);
    const r = rng(9);
    for (let i = 0; i < 22; i++) {
      const a = r() * Math.PI * 2;
      const d = 260 + r() * 120;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0.85 }));
      s.position.set(Math.cos(a) * d, 70 + r() * 90, Math.sin(a) * d);
      s.scale.set(140 + r() * 120, 60 + r() * 40, 1);
      this.group.add(s);
    }
  }

  private buildCrowd(seats: number[], density: number): void {
    const n = Math.floor(seats.length / 3);
    // spectators: torso + shoulders + head + two arms; arms are raised by the shader when the crowd cheers
    const torso = new THREE.CylinderGeometry(0.2, 0.25, 0.6, 7);
    torso.translate(0, 0.42, 0);
    const shoulders = new THREE.BoxGeometry(0.56, 0.14, 0.24);
    shoulders.translate(0, 0.7, 0);
    const head = new THREE.SphereGeometry(0.19, 8, 6);
    head.translate(0, 0.95, 0);
    // pointed ears: most of the fans are fox folk
    const earL = new THREE.ConeGeometry(0.07, 0.16, 4);
    earL.translate(0.11, 1.17, 0);
    const earR = earL.clone();
    earR.translate(-0.22, 0, 0);
    const armL = new THREE.BoxGeometry(0.09, 0.42, 0.09);
    armL.translate(0.31, 0.5, 0);
    const armR = armL.clone();
    armR.translate(-0.62, 0, 0);
    const geo = mergeSimple([torso, shoulders, armL, armR]);
    const headGeo = mergeSimple([head, earL, earR]);
    const mat = new THREE.MeshToonMaterial({ gradientMap: toonRamp() });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time;
      sh.uniforms.uCheer = this.cheer;
      sh.vertexShader = 'uniform float uTime; uniform float uCheer;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float ph = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.283;
        float bounce = max(0.0, sin(uTime * (3.0 + uCheer * 6.0) + ph));
        // arms (|x| > 0.26) swing up while cheering
        float arm = step(0.26, abs(position.x));
        float lift = arm * (0.25 + uCheer) * bounce * smoothstep(0.28, 0.72, position.y);
        transformed.y += lift * 0.55;
        transformed.x *= 1.0 - arm * lift * 0.25;
        transformed.y += bounce * (0.03 + uCheer * 0.18);`,
      );
    };
    const r = rng(3);
    const pick: number[] = [];
    for (let i = 0; i < n; i++) if (r() < density) pick.push(i);
    const mesh = new THREE.InstancedMesh(geo, mat, pick.length);
    const heads = new THREE.InstancedMesh(headGeo, mat, pick.length);
    // fur and skin tones for the fans' heads (FOX's world is full of animal folk)
    const tones = ['#f2c39a', '#d9935f', '#8a5a3c', '#e8772e', '#f4f1ea', '#7c7f8a', '#3a2c26', '#c98a5a'];
    const colors = ['#d94a3d', '#3b6fd8', '#f0cf3a', '#9b4fd1', '#3fa85a', '#f08a2e', '#f4f4f4', '#2d2d38', '#b6ff3b', '#ff8ac0', '#38c7d9'];
    const m4 = new THREE.Matrix4();
    const c = new THREE.Color();
    pick.forEach((i, k) => {
      const s = 0.9 + r() * 0.25;
      // face the arena centre
      const x = seats[i * 3] + (r() - 0.5) * 0.25;
      const z = seats[i * 3 + 2] + (r() - 0.5) * 0.25;
      m4.makeRotationY(Math.atan2(-x, -z)).scale(new THREE.Vector3(s, s, s)).setPosition(x, seats[i * 3 + 1], z);
      mesh.setMatrixAt(k, m4);
      mesh.setColorAt(k, c.set(colors[Math.floor(r() * colors.length)]));
      heads.setMatrixAt(k, m4);
      heads.setColorAt(k, c.set(tones[Math.floor(r() * tones.length)]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.name = 'Crowd';
    heads.name = 'Crowd_heads';
    heads.instanceMatrix.needsUpdate = true;
    this.group.add(mesh, heads);
    this.report.crowd = pick.length;
    this.disposables.push(geo, headGeo, mat);
  }

  private addPetals(n: number): void {
    if (n <= 0) return;
    const geo = new THREE.PlaneGeometry(0.09, 0.06);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffb3d1, side: THREE.DoubleSide, emissive: 0x552233 });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    const st = new Float32Array(n * 6);
    const r = rng(17);
    for (let i = 0; i < n; i++) {
      st[i * 6] = (r() - 0.5) * 60;
      st[i * 6 + 1] = r() * 14;
      st[i * 6 + 2] = (r() - 0.5) * 60;
      st[i * 6 + 3] = r() * 6.28;
      st[i * 6 + 4] = 0.5 + r() * 0.6;
      st[i * 6 + 5] = r() * 6.28;
    }
    this.petals = mesh;
    this.petalState = st;
    this.group.add(mesh);
    this.disposables.push(geo, mat);
  }

  private addGrass(nGrass: number, nFlowers: number): void {
    const r = rng(23);
    const place = (count: number, rMin: number, rMax: number) => {
      const out: Array<[number, number, number]> = [];
      let guard = 0;
      while (out.length < count && guard++ < count * 6) {
        const a = r() * Math.PI * 2;
        const d = rMin + Math.sqrt(r()) * (rMax - rMin);
        const x = Math.cos(a) * d;
        const z = Math.sin(a) * d;
        // keep clear of the castle pools and the stands' footprints roughly
        if (z < -24) continue;
        out.push([x, z, r()]);
      }
      return out;
    };
    // grass tufts: three crossed blades in one geometry, swaying in the wind
    const bladeTex = canvasTex(64, 64, (g) => {
      g.clearRect(0, 0, 64, 64);
      for (let i = 0; i < 7; i++) {
        const x = 6 + i * 8;
        g.fillStyle = i % 2 ? '#5f9e33' : '#7fbf45';
        g.beginPath();
        g.moveTo(x - 3, 64);
        g.quadraticCurveTo(x + 2, 30, x + (i % 3) * 3 - 3, 4 + (i % 3) * 8);
        g.lineTo(x + 3, 64);
        g.fill();
      }
    });
    const blades: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 3; k++) {
      const p = new THREE.PlaneGeometry(0.55, 0.45);
      p.translate(0, 0.22, 0);
      p.rotateY((k * Math.PI) / 3);
      blades.push(p);
    }
    const tuft = mergeSimple(blades);
    const sway = (m: THREE.Material) => {
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = this.time;
        sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
          transformed.x += sin(uTime * 1.7 + ip.x * 0.35 + ip.z * 0.2) * 0.07 * position.y * 2.0;`,
        );
      };
    };
    const gm = new THREE.MeshLambertMaterial({ map: bladeTex, alphaTest: 0.5, side: THREE.DoubleSide });
    sway(gm);
    const spots = place(nGrass, 15.7, 34);
    const grass = new THREE.InstancedMesh(tuft, gm, spots.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    spots.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(up, s * 6.28);
      const sc = 0.7 + s * 0.8;
      m4.compose(new THREE.Vector3(x, 0.02, z), q, new THREE.Vector3(sc, sc, sc));
      grass.setMatrixAt(i, m4);
    });
    grass.receiveShadow = true;
    this.group.add(grass);
    // flowers: pink and white blossoms on short stems
    const petalTex = canvasTex(64, 64, (g) => {
      g.translate(32, 32);
      for (let i = 0; i < 5; i++) {
        g.rotate((Math.PI * 2) / 5);
        g.fillStyle = '#ff9ec7';
        g.beginPath();
        g.ellipse(0, -13, 8, 14, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#ffe36b';
      g.beginPath();
      g.arc(0, 0, 6, 0, Math.PI * 2);
      g.fill();
    });
    const fg = new THREE.PlaneGeometry(0.32, 0.32);
    fg.rotateX(-Math.PI / 2.6);
    fg.translate(0, 0.28, 0);
    const fm = new THREE.MeshLambertMaterial({ map: petalTex, alphaTest: 0.5, side: THREE.DoubleSide });
    sway(fm);
    const fs = place(nFlowers, 15.6, 30);
    const flowers = new THREE.InstancedMesh(fg, fm, fs.length);
    const col = new THREE.Color();
    fs.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(up, s * 6.28);
      m4.compose(new THREE.Vector3(x, 0.02, z), q, new THREE.Vector3(1, 1, 1));
      flowers.setMatrixAt(i, m4);
      flowers.setColorAt(i, col.set(s < 0.6 ? '#ffffff' : '#ffd6ea'));
    });
    this.group.add(flowers);
    this.disposables.push(bladeTex, tuft, gm, petalTex, fg, fm);
  }

  private mist: THREE.Sprite[] = [];
  private addMist(): void {
    const tex = canvasTex(64, 64, (g) => {
      const grd = g.createRadialGradient(32, 32, 2, 32, 32, 31);
      grd.addColorStop(0, 'rgba(255,255,255,0.8)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
    });
    this.disposables.push(tex);
    for (const x of [-9, 9])
      for (let i = 0; i < 6; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.5 }));
        s.position.set(x + (i - 2.5) * 0.9, 1.5, -35.2);
        s.scale.set(5, 4, 1);
        s.userData.phase = i;
        this.group.add(s);
        this.mist.push(s);
      }
  }

  /** Ground height under a point (the supplied arena's floor is gently domed). */
  groundAt(x: number, z: number): number {
    return this.hgrid ? heightAt(this.hgrid, x, z, this.floorY) : this.floorY;
  }

  /** Make the crowd jump and cheer for a moment (big hits, KOs). */
  excite(amount: number): void {
    this.cheer.value = Math.min(1, this.cheer.value + amount);
  }

  setBroken(name: string, broken: boolean): void {
    const o = this.breakables.get(name);
    if (o) o.visible = !broken;
  }

  resetObstacles(): void {
    for (const o of this.obstacles) {
      o.alive = true;
      o.hp = o.maxHp;
      this.setBroken(o.name, false);
    }
  }

  update(dt: number, camera: THREE.Camera): void {
    this.time.value += dt;
    const t = this.time.value;
    this.cheer.value = Math.max(0, this.cheer.value - dt * 0.35);
    for (const m of this.crystals) m.emissiveIntensity = 1.4 + Math.sin(t * 2.2) * 0.45;
    // falling cherry petals, drifting with the wind, recycled around the camera
    if (this.petals && this.petalState) {
      const st = this.petalState;
      const m4 = new THREE.Matrix4();
      const e = new THREE.Euler();
      const q = new THREE.Quaternion();
      const one = new THREE.Vector3(1, 1, 1);
      const cx = camera.position.x;
      const cz = camera.position.z;
      for (let i = 0; i < this.petals.count; i++) {
        const k = i * 6;
        st[k + 1] -= st[k + 4] * dt;
        st[k] += (0.8 + Math.sin(t * 0.7 + st[k + 5]) * 0.6) * dt;
        st[k + 2] += Math.cos(t * 0.5 + st[k + 5]) * 0.3 * dt;
        if (st[k + 1] < 0.05) {
          st[k + 1] = 9 + Math.random() * 6;
          st[k] = cx + (Math.random() - 0.5) * 50;
          st[k + 2] = cz + (Math.random() - 0.5) * 50;
        }
        e.set(t * 2 + st[k + 3], t * 1.3 + st[k + 5], 0);
        q.setFromEuler(e);
        m4.compose(new THREE.Vector3(st[k], st[k + 1], st[k + 2]), q, one);
        this.petals.setMatrixAt(i, m4);
      }
      this.petals.instanceMatrix.needsUpdate = true;
    }
    for (const s of this.mist) {
      const p = (t * 0.4 + (s.userData.phase as number) * 0.17) % 1;
      s.position.y = 0.5 + p * 4;
      (s.material as THREE.SpriteMaterial).opacity = 0.45 * Math.sin(p * Math.PI);
    }
    this.group.traverse((o) => {
      const mm = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (mm?.userData?.scroll && mm.map) mm.map.offset.set(t * 0.02, t * 0.05);
    });
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.group.removeFromParent();
  }
}

/** Merge non-indexed copies of simple geometries (position / normal / uv) into one. */
function mergeSimple(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const total = parts.reduce((a, g) => a + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let o = 0;
  for (const g of parts) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array as Float32Array, o * 2);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}
