import * as THREE from 'three';

/**
 * Procedural "Robinhood Castle" courtyard: a stand-in until the official castle
 * assets are supplied (see ArenaDef.kind = 'gltf' | 'image').
 * Everything is generated from code + canvas textures, so it needs no downloads.
 */

export interface CastleOptions {
  time: 'night' | 'dusk';
  stageHalfWidth: number;
  quality: 'low' | 'high';
}

export interface BuiltArena {
  group: THREE.Group;
  /** called every render frame (after the camera is placed) */
  update(time: number, camera?: THREE.PerspectiveCamera): void;
  dispose(): void;
  sunLight: THREE.DirectionalLight;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

/** deterministic noise for textures */
function rand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function stoneTexture(base: string, mortar: string, rows: number, cols: number, seed: number, w = 512, h = 512): THREE.CanvasTexture {
  return canvasTexture(w, h, (g) => {
    const r = rand(seed);
    g.fillStyle = mortar;
    g.fillRect(0, 0, w, h);
    const bh = h / rows;
    for (let y = 0; y < rows; y++) {
      const bw = w / cols;
      const off = y % 2 ? bw / 2 : 0;
      for (let x = -1; x < cols + 1; x++) {
        const shade = 0.82 + r() * 0.3;
        const c = new THREE.Color(base).multiplyScalar(shade);
        g.fillStyle = `#${c.getHexString()}`;
        g.fillRect(x * bw + off + 2, y * bh + 2, bw - 4, bh - 4);
        // speckles
        for (let k = 0; k < 14; k++) {
          g.fillStyle = `rgba(0,0,0,${r() * 0.12})`;
          g.fillRect(x * bw + off + r() * bw, y * bh + r() * bh, 2 + r() * 5, 2 + r() * 5);
        }
      }
    }
  });
}

function floorTexture(seed: number): THREE.CanvasTexture {
  return canvasTexture(
    1024,
    1024,
    (g) => {
      const r = rand(seed);
      g.fillStyle = '#2a2f2b';
      g.fillRect(0, 0, 1024, 1024);
      const n = 8;
      const s = 1024 / n;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const v = 70 + r() * 30;
          g.fillStyle = `rgb(${v * 0.92},${v},${v * 0.9})`;
          g.fillRect(x * s + 3, y * s + 3, s - 6, s - 6);
          for (let k = 0; k < 40; k++) {
            g.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.06})`;
            g.beginPath();
            g.arc(x * s + r() * s, y * s + r() * s, 2 + r() * 10, 0, Math.PI * 2);
            g.fill();
          }
          // moss in the cracks
          g.fillStyle = 'rgba(70,110,60,0.35)';
          g.fillRect(x * s, y * s + s - 6, s, 4);
        }
      // central heraldic ring
      g.strokeStyle = 'rgba(230,194,107,0.35)';
      g.lineWidth = 10;
      g.beginPath();
      g.arc(512, 512, 300, 0, Math.PI * 2);
      g.stroke();
      g.lineWidth = 4;
      g.beginPath();
      g.arc(512, 512, 270, 0, Math.PI * 2);
      g.stroke();
    },
    [2, 1],
  );
}

/** FOX crest banner */
function bannerTexture(field: string, trim: string): THREE.CanvasTexture {
  return canvasTexture(256, 512, (g) => {
    g.fillStyle = field;
    g.fillRect(0, 0, 256, 512);
    g.fillStyle = trim;
    g.fillRect(0, 0, 256, 18);
    g.fillRect(12, 0, 8, 512);
    g.fillRect(236, 0, 8, 512);
    // fox head crest
    g.save();
    g.translate(128, 230);
    g.fillStyle = trim;
    g.beginPath();
    g.moveTo(-70, -70);
    g.lineTo(-40, -10);
    g.lineTo(-58, 10);
    g.lineTo(0, 90);
    g.lineTo(58, 10);
    g.lineTo(40, -10);
    g.lineTo(70, -70);
    g.lineTo(18, -30);
    g.lineTo(-18, -30);
    g.closePath();
    g.fill();
    g.fillStyle = field;
    g.beginPath();
    g.moveTo(-22, 8);
    g.lineTo(-8, 20);
    g.lineTo(-26, 22);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(22, 8);
    g.lineTo(8, 20);
    g.lineTo(26, 22);
    g.closePath();
    g.fill();
    g.restore();
  });
}

function skyTexture(time: 'night' | 'dusk'): THREE.CanvasTexture {
  return canvasTexture(1024, 512, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, 512);
    if (time === 'night') {
      grd.addColorStop(0, '#050d16');
      grd.addColorStop(0.55, '#0f2a32');
      grd.addColorStop(1, '#2b4a45');
    } else {
      grd.addColorStop(0, '#1a1638');
      grd.addColorStop(0.5, '#7a3c4e');
      grd.addColorStop(0.8, '#e0794a');
      grd.addColorStop(1, '#f6c27a');
    }
    g.fillStyle = grd;
    g.fillRect(0, 0, 1024, 512);
    const r = rand(time === 'night' ? 7 : 11);
    const stars = time === 'night' ? 420 : 90;
    for (let i = 0; i < stars; i++) {
      g.fillStyle = `rgba(255,255,240,${0.2 + r() * 0.7})`;
      const s = r() < 0.05 ? 2 : 1;
      g.fillRect(r() * 1024, r() * 300, s, s);
    }
  });
}

export function buildCastleArena(opt: CastleOptions): BuiltArena {
  const group = new THREE.Group();
  group.name = 'castle-arena';
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const night = opt.time === 'night';
  const W = opt.stageHalfWidth;

  // sky dome
  const skyTex = track(skyTexture(opt.time));
  const sky = new THREE.Mesh(track(new THREE.SphereGeometry(120, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2)), track(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false })));
  sky.position.y = -10;
  group.add(sky);

  // moon / sun
  const orbTex = track(
    canvasTexture(256, 256, (g) => {
      const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128);
      grd.addColorStop(0, night ? 'rgba(255,250,225,1)' : 'rgba(255,230,170,1)');
      grd.addColorStop(0.28, night ? 'rgba(240,240,210,0.95)' : 'rgba(255,190,110,0.9)');
      grd.addColorStop(0.32, night ? 'rgba(200,230,220,0.25)' : 'rgba(255,160,90,0.3)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 256);
    }),
  );
  const orb = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: orbTex, fog: false, depthWrite: false, transparent: true })));
  orb.scale.set(18, 18, 1);
  orb.position.set(night ? -22 : 26, night ? 26 : 9, -95);
  group.add(orb);

  // lighting
  const hemi = new THREE.HemisphereLight(night ? 0x9fc6d6 : 0xffd2a8, night ? 0x1b2a24 : 0x3a2a2a, night ? 0.9 : 1.1);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(night ? 0xcfe3ff : 0xffc48a, night ? 1.6 : 2.2);
  sun.position.set(night ? -6 : 7, 12, 8);
  sun.castShadow = opt.quality === 'high';
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -W - 2;
  sun.shadow.camera.right = W + 2;
  sun.shadow.camera.top = 6;
  sun.shadow.camera.bottom = -3;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 40;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  group.add(sun);
  group.add(sun.target);
  const fill = new THREE.DirectionalLight(night ? 0x5fe1d6 : 0xff8a5a, night ? 0.5 : 0.4);
  fill.position.set(5, 3, 6);
  group.add(fill);

  // courtyard floor
  const floorTex = track(floorTexture(3));
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(W * 2 + 14, 22)), track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.92, metalness: 0.0 })));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = -4;
  floor.receiveShadow = true;
  group.add(floor);

  // back wall with crenellations
  const wallTex = track(stoneTexture('#5b605a', '#2b2f2c', 6, 5, 21));
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  wallTex.repeat.set(8, 1.5);
  const wallMat = track(new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }));
  const wallZ = -6.5;
  const wall = new THREE.Mesh(track(new THREE.BoxGeometry(W * 2 + 16, 5.5, 1.2)), wallMat);
  wall.position.set(0, 2.75, wallZ);
  wall.receiveShadow = true;
  group.add(wall);
  const merlonGeo = track(new THREE.BoxGeometry(0.9, 0.9, 1.25));
  for (let x = -W - 7.5; x <= W + 7.5; x += 1.6) {
    const m = new THREE.Mesh(merlonGeo, wallMat);
    m.position.set(x, 5.95, wallZ);
    group.add(m);
  }
  // gate arch in the middle of the wall
  const gateMat = track(new THREE.MeshStandardMaterial({ color: 0x120d0a, roughness: 1 }));
  const gate = new THREE.Mesh(track(new THREE.CircleGeometry(1.6, 24, 0, Math.PI)), gateMat);
  gate.position.set(0, 2.4, wallZ + 0.62);
  group.add(gate);
  const gateRect = new THREE.Mesh(track(new THREE.PlaneGeometry(3.2, 2.4)), gateMat);
  gateRect.position.set(0, 1.2, wallZ + 0.62);
  group.add(gateRect);
  const portcullisMat = track(new THREE.MeshStandardMaterial({ color: 0x3a3226, metalness: 0.6, roughness: 0.5 }));
  for (let i = -3; i <= 3; i++) {
    const bar = new THREE.Mesh(track(new THREE.BoxGeometry(0.07, 3.6, 0.07)), portcullisMat);
    bar.position.set(i * 0.42, 1.95, wallZ + 0.66);
    group.add(bar);
  }

  // towers
  const towerTex = track(stoneTexture('#686c63', '#2d302c', 10, 6, 41));
  towerTex.wrapS = towerTex.wrapT = THREE.RepeatWrapping;
  towerTex.repeat.set(3, 2);
  const towerMat = track(new THREE.MeshStandardMaterial({ map: towerTex, roughness: 0.95 }));
  const roofMat = track(new THREE.MeshStandardMaterial({ color: night ? 0x1d4a3e : 0x6a2f24, roughness: 0.7, metalness: 0.1 }));
  const towers: Array<[number, number, number, number]> = [
    [-W - 2.5, -7.5, 1.9, 10],
    [W + 2.5, -7.5, 1.9, 10],
    [-4.5, -12, 1.5, 12.5],
    [5.5, -13, 1.6, 14],
  ];
  const windowMat = track(new THREE.MeshBasicMaterial({ color: 0xffc865 }));
  for (const [x, z, r, h] of towers) {
    const t = new THREE.Mesh(track(new THREE.CylinderGeometry(r, r * 1.06, h, 20)), towerMat);
    t.position.set(x, h / 2, z);
    t.castShadow = false;
    group.add(t);
    const roof = new THREE.Mesh(track(new THREE.ConeGeometry(r * 1.25, r * 2.4, 20)), roofMat);
    roof.position.set(x, h + r * 1.2, z);
    group.add(roof);
    for (let k = 0; k < 3; k++) {
      const win = new THREE.Mesh(track(new THREE.PlaneGeometry(0.28, 0.55)), windowMat);
      const a = -0.4 + k * 0.4;
      win.position.set(x + Math.sin(a) * (r + 0.01), h * (0.45 + k * 0.15), z + Math.cos(a) * (r + 0.01));
      win.rotation.y = a;
      group.add(win);
    }
  }

  // inner side walls framing the stage
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(track(new THREE.BoxGeometry(1.2, 4.2, 10)), wallMat);
    side.position.set(s * (W + 4.2), 2.1, -1.5);
    group.add(side);
  }

  // distant forest (Sherwood) and chain-city skyline
  const treeMat = track(new THREE.MeshStandardMaterial({ color: night ? 0x0d2620 : 0x1e2d1c, roughness: 1 }));
  const r = rand(77);
  for (let i = 0; i < 70; i++) {
    const x = -60 + r() * 120;
    const z = -20 - r() * 30;
    const h = 4 + r() * 6;
    const tree = new THREE.Mesh(track(new THREE.ConeGeometry(1 + r() * 1.4, h, 7)), treeMat);
    tree.position.set(x, h / 2 - 0.5, z);
    group.add(tree);
  }
  const cityMat = track(new THREE.MeshStandardMaterial({ color: night ? 0x0b1418 : 0x2a2230, roughness: 0.6, emissive: night ? 0x050a0c : 0x000000 }));
  const neon = [0x5fe1d6, 0xff8a2a, 0xe6c26b, 0x9b5cff];
  const neonMats = neon.map((c) => track(new THREE.MeshBasicMaterial({ color: c })));
  for (let i = 0; i < 26; i++) {
    const x = -70 + i * 5.5 + r() * 2;
    const h = 10 + r() * 22;
    const b = new THREE.Mesh(track(new THREE.BoxGeometry(3 + r() * 2, h, 3)), cityMat);
    b.position.set(x, h / 2 - 1, -58 - r() * 10);
    group.add(b);
    const strip = new THREE.Mesh(track(new THREE.BoxGeometry(0.15, h * 0.7, 0.1)), neonMats[i % neonMats.length]);
    strip.position.set(x + 1.4, h * 0.45, b.position.z + 1.6);
    group.add(strip);
  }

  // banners on the wall (FOX crest), they sway
  const banners: THREE.Mesh[] = [];
  const bannerFields = [
    ['#1f5a46', '#e6c26b'],
    ['#7a2e1a', '#e6c26b'],
    ['#1f5a46', '#ff8a2a'],
    ['#7a2e1a', '#e6c26b'],
  ];
  [-6.5, -2.6, 2.6, 6.5].forEach((x, i) => {
    const tex = track(bannerTexture(bannerFields[i][0], bannerFields[i][1]));
    const geo = track(new THREE.PlaneGeometry(1.3, 2.8, 6, 12));
    const m = new THREE.Mesh(geo, track(new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.85 })));
    m.position.set(x, 3.6, wallZ + 0.68);
    m.userData.base = Float32Array.from(geo.attributes.position.array as Float32Array);
    m.userData.phase = i * 1.3;
    group.add(m);
    banners.push(m);
  });

  // torches with flickering lights
  const torchLights: THREE.PointLight[] = [];
  const flameTex = track(
    canvasTexture(64, 128, (g) => {
      const grd = g.createRadialGradient(32, 90, 2, 32, 80, 60);
      grd.addColorStop(0, 'rgba(255,255,220,1)');
      grd.addColorStop(0.3, 'rgba(255,170,60,0.9)');
      grd.addColorStop(1, 'rgba(255,60,0,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 128);
    }),
  );
  const flames: THREE.Sprite[] = [];
  const bracketMat = track(new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.7, roughness: 0.4 }));
  for (const x of [-4.6, 4.6, -W - 1.2, W + 1.2]) {
    const bracket = new THREE.Mesh(track(new THREE.CylinderGeometry(0.06, 0.1, 0.6, 8)), bracketMat);
    bracket.position.set(x, 2.6, wallZ + 0.75);
    group.add(bracket);
    const flame = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })));
    flame.scale.set(0.5, 0.9, 1);
    flame.position.set(x, 3.15, wallZ + 0.8);
    group.add(flame);
    flames.push(flame);
    if (torchLights.length < (opt.quality === 'high' ? 4 : 2)) {
      const l = new THREE.PointLight(0xffa04a, night ? 9 : 4, 9, 1.8);
      l.position.set(x, 3.2, wallZ + 1.4);
      group.add(l);
      torchLights.push(l);
    }
  }

  // drifting embers / fireflies
  const emberCount = opt.quality === 'high' ? 140 : 60;
  const emberGeo = track(new THREE.BufferGeometry());
  const ep = new Float32Array(emberCount * 3);
  for (let i = 0; i < emberCount; i++) {
    ep[i * 3] = -W - 4 + r() * (W * 2 + 8);
    ep[i * 3 + 1] = r() * 6;
    ep[i * 3 + 2] = -6 + r() * 5;
  }
  emberGeo.setAttribute('position', new THREE.BufferAttribute(ep, 3));
  const embers = new THREE.Points(
    emberGeo,
    track(new THREE.PointsMaterial({ color: night ? 0xbaf5c0 : 0xffb070, size: 0.06, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })),
  );
  group.add(embers);

  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m !== floor) m.receiveShadow = false;
  });

  return {
    group,
    sunLight: sun,
    update(time: number) {
      for (const b of banners) {
        const pos = (b.geometry as THREE.BufferGeometry).attributes.position as THREE.BufferAttribute;
        const base = b.userData.base as Float32Array;
        for (let i = 0; i < pos.count; i++) {
          const y = base[i * 3 + 1];
          const sway = (1.4 - y) * 0.06 * Math.sin(time * 1.7 + base[i * 3] * 2 + b.userData.phase);
          pos.setZ(i, base[i * 3 + 2] + sway);
        }
        pos.needsUpdate = true;
      }
      torchLights.forEach((l, i) => (l.intensity = (night ? 9 : 4) * (0.8 + 0.2 * Math.sin(time * 13 + i * 2.1) * Math.sin(time * 7.3 + i))));
      flames.forEach((f, i) => f.scale.set(0.5 + 0.05 * Math.sin(time * 17 + i), 0.9 + 0.12 * Math.sin(time * 11 + i * 3), 1));
      const p = emberGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < emberCount; i++) {
        let y = p.getY(i) + 0.004;
        if (y > 6.5) y = 0;
        p.setY(i, y);
        p.setX(i, p.getX(i) + Math.sin(time + i) * 0.002);
      }
      p.needsUpdate = true;
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
