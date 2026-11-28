import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { grainTexture, palmGeometry, palmTexture, rng } from './environment';
import { RAMP_HALF, type Track } from './tracks';

/**
 * The marina for round 1, generated at load time: the canal's two quays with a promenade, palms,
 * street lamps and railings; glass towers with lit windows behind them and a city stretching inland;
 * cranes, a road bridge over the canal, moored yachts, marker spars and ships out at sea, plus the
 * course's own jump ramps and signs. Everything is plain geometry and canvas textures.
 */

/* ------------------------------------------------------------------ textures */

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Window grid for the towers: 16 x 16 panes, each 2 m wide and one 3.5 m storey tall. */
const CELL_W = 2;
const CELL_H = 3.5;
const CELLS = 16;
function windowTextures(): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
  const r = rng(4711);
  const S = 512;
  const c = S / CELLS;
  // which panes are lit: a few scattered ones, and now and then a whole office floor
  const lit: number[] = [];
  for (let y = 0; y < CELLS; y++) {
    const floor = r() < 0.1 ? 0.55 + r() * 0.3 : 0;
    for (let x = 0; x < CELLS; x++) lit.push(floor || (r() < 0.13 ? 0.45 + r() * 0.55 : 0));
  }
  const map = canvas(S, S, (g) => {
    // aluminium mullions and spandrels
    g.fillStyle = '#a4a9b0';
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < CELLS; y++) {
      for (let x = 0; x < CELLS; x++) {
        // glass: lighter at the top of each pane where it catches the sky, a shade per column
        const v = 118 + Math.floor(r() * 26) + (x % 4 === 0 ? 10 : 0);
        const gr = g.createLinearGradient(0, y * c, 0, (y + 1) * c);
        gr.addColorStop(0, `rgb(${v + 46},${v + 52},${v + 60})`);
        gr.addColorStop(0.55, `rgb(${v},${v + 6},${v + 14})`);
        gr.addColorStop(1, `rgb(${v - 34},${v - 30},${v - 22})`);
        g.fillStyle = gr;
        g.fillRect(x * c + 2, y * c + 3, c - 4, c - 9);
        if (lit[y * CELLS + x]) {
          g.fillStyle = 'rgba(255,220,170,0.25)';
          g.fillRect(x * c + 2, y * c + 3, c - 4, c - 9);
        }
      }
      // spandrel band between floors
      g.fillStyle = '#6c7178';
      g.fillRect(0, y * c + c - 6, S, 4);
    }
  });
  const glow = canvas(S, S, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < CELLS; y++)
      for (let x = 0; x < CELLS; x++) {
        const k = lit[y * CELLS + x];
        if (!k) continue;
        g.fillStyle = `rgb(${Math.round(255 * k)},${Math.round(196 * k)},${Math.round(128 * k)})`;
        g.fillRect(x * c + 2, y * c + 3, c - 4, c - 9);
      }
  });
  for (const t of [map, glow]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
  }
  return { map, glow };
}

/** The start / finish banner: race title between yellow chevrons. */
export function marinaBanner(title: string, sub: string): THREE.CanvasTexture {
  return canvas(1024, 192, (g) => {
    const W = 1024;
    const H = 192;
    g.fillStyle = '#0b1220';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffd21f';
    g.fillRect(0, 0, W, 8);
    g.fillRect(0, H - 8, W, 8);
    const chevrons = (x0: number, dir: number) => {
      g.fillStyle = '#ffd21f';
      for (let k = 0; k < 4; k++) {
        const x = x0 + dir * k * 42;
        g.beginPath();
        g.moveTo(x, 40);
        g.lineTo(x + dir * 22, 40);
        g.lineTo(x + dir * 52, 96);
        g.lineTo(x + dir * 22, 152);
        g.lineTo(x, 152);
        g.lineTo(x + dir * 30, 96);
        g.closePath();
        g.fill();
      }
    };
    chevrons(24, 1);
    chevrons(W - 24, -1);
    g.textAlign = 'center';
    g.fillStyle = '#ffffff';
    g.font = 'italic 900 78px "Anybody Variable", "Arial Black", sans-serif';
    g.fillText(title, W / 2, 104);
    g.fillStyle = '#ffd21f';
    g.font = '800 34px "Barlow", "Arial", sans-serif';
    g.fillText(sub, W / 2, 152);
  });
}

function signTexture(lines: [string, string], accent = '#ffd21f'): THREE.CanvasTexture {
  return canvas(512, 256, (g) => {
    g.fillStyle = '#121a33';
    g.fillRect(0, 0, 512, 256);
    g.strokeStyle = '#e8ecf5';
    g.lineWidth = 10;
    g.strokeRect(5, 5, 502, 246);
    g.fillStyle = accent;
    for (let k = 0; k < 3; k++) {
      const x = 34 + k * 46;
      g.beginPath();
      g.moveTo(x, 40);
      g.lineTo(x + 24, 40);
      g.lineTo(x + 60, 100);
      g.lineTo(x + 24, 160);
      g.lineTo(x, 160);
      g.lineTo(x + 36, 100);
      g.closePath();
      g.fill();
    }
    g.textAlign = 'left';
    g.fillStyle = accent;
    g.font = 'italic 900 84px "Anybody Variable", "Arial Black", sans-serif';
    g.fillText(lines[0], 200, 130);
    g.fillStyle = '#ffffff';
    g.font = '800 36px "Barlow", "Arial", sans-serif';
    g.textAlign = 'center';
    g.fillText(lines[1], 256, 222);
  });
}

function chevronTexture(): THREE.CanvasTexture {
  const t = canvas(128, 128, (g) => {
    g.fillStyle = '#16181c';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#ffd21f';
    for (let k = 0; k < 2; k++) {
      const y = 12 + k * 60;
      g.beginPath();
      g.moveTo(0, y + 40);
      g.lineTo(64, y);
      g.lineTo(128, y + 40);
      g.lineTo(128, y + 56);
      g.lineTo(64, y + 16);
      g.lineTo(0, y + 56);
      g.closePath();
      g.fill();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/* ------------------------------------------------------------------ geometry */

const ROOF_UV = 0.004;

/** A box tower with its window grid at true scale; roofs and undersides take the frame colour. */
function towerBox(w: number, h: number, d: number, x: number, y0: number, z: number, rotY: number, tint: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // face order: +x, -x, +y, -y, +z, -z; four vertices each
  const faceW = [d, d, 0, 0, w, w];
  for (let f = 0; f < 6; f++)
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      if (faceW[f] === 0) uv.setXY(i, ROOF_UV, ROOF_UV);
      else uv.setXY(i, (uv.getX(i) * faceW[f]) / (CELL_W * CELLS), (uv.getY(i) * h) / (CELL_H * CELLS));
    }
  paint(g, tint);
  g.rotateY(rotY);
  g.translate(x, y0 + h / 2, z);
  return g;
}

function towerRound(rad: number, h: number, x: number, y0: number, z: number, tint: THREE.Color): THREE.BufferGeometry {
  const seg = 22;
  const g = new THREE.CylinderGeometry(rad, rad, h, seg, 1, false);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const side = (seg + 1) * 2;
  for (let i = 0; i < uv.count; i++) {
    if (i < side) uv.setXY(i, (uv.getX(i) * Math.PI * 2 * rad) / (CELL_W * CELLS), (uv.getY(i) * h) / (CELL_H * CELLS));
    else uv.setXY(i, ROOF_UV, ROOF_UV);
  }
  paint(g, tint);
  g.translate(x, y0 + h / 2, z);
  return g.index ? g : g;
}

function paint(g: THREE.BufferGeometry, c: THREE.Color): void {
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** A strip of ground following the course between two sideways offsets (one per side), at height y. */
function ribbon(track: Track, from: number, to: number, side: number, o1: number, o2: number, y: number, color: THREE.Color, wall = false, y2 = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const at = (i: number, off: number) => [track.xs[i] + track.tz[i] * side * off, track.zs[i] - track.tx[i] * side * off];
  let k = 0;
  for (let i = from; i <= to; i++) {
    const a = at(i, o1);
    const b = at(i, o2);
    if (wall) {
      pos.push(a[0], y, a[1], a[0], y2, a[1]);
    } else pos.push(a[0], y, a[1], b[0], y, b[1]);
    const shade = 0.94 + ((i * 7919) % 13) / 13 * 0.06;
    col.push(color.r * shade, color.g * shade, color.b * shade, color.r * (wall ? 0.55 : shade), color.g * (wall ? 0.55 : shade), color.b * (wall ? 0.6 : shade));
    if (i > from) {
      const p = (k - 1) * 2;
      // keep the faces pointing up / out toward the water whichever side this is
      if (side > 0 !== wall) idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
      else idx.push(p, p + 2, p + 1, p + 1, p + 2, p + 3);
    }
    k++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const uvs: number[] = [];
  for (let i = 0; i < pos.length / 3; i++) uvs.push(pos[i * 3] * 0.08, pos[i * 3 + 2] * 0.08 + pos[i * 3 + 1] * 0.08);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A yacht: tapered white hull, two decks of superstructure with a dark window band. */
function yacht(len: number, seed: number): THREE.Group {
  const r = rng(seed);
  const grp = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b2430, roughness: 0.2, metalness: 0.4 });
  const w = len * 0.24;
  const hull = new THREE.BoxGeometry(w, len * 0.12, len, 1, 1, 4);
  const p = hull.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i) / len + 0.5; // 0 stern .. 1 bow
    const taper = z > 0.6 ? 1 - ((z - 0.6) / 0.4) ** 1.6 * 0.92 : 1;
    p.setX(i, p.getX(i) * taper * (p.getY(i) < 0 ? 0.8 : 1));
    if (z > 0.7 && p.getY(i) > 0) p.setY(i, p.getY(i) + (z - 0.7) * len * 0.08);
  }
  hull.computeVertexNormals();
  const h = new THREE.Mesh(hull, white);
  h.position.y = len * 0.03;
  grp.add(h);
  const decks = 1 + Math.floor(r() * 2);
  for (let k = 0; k <= decks; k++) {
    const dl = len * (0.5 - k * 0.12);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w * (0.82 - k * 0.12), len * 0.06, dl), k === decks ? white : white);
    deck.position.set(0, len * (0.12 + k * 0.065), -len * 0.06 - k * len * 0.03);
    grp.add(deck);
    const band = new THREE.Mesh(new THREE.BoxGeometry(w * (0.83 - k * 0.12), len * 0.022, dl * 0.92), dark);
    band.position.copy(deck.position).setY(deck.position.y + len * 0.004);
    grp.add(band);
  }
  return grp;
}

/** A tower crane: mast, jib and counterweight, with a red light on top. */
function crane(h: number, jib: number, mat: THREE.Material, light: THREE.Material): THREE.Group {
  const grp = new THREE.Group();
  const mast = new THREE.Mesh(new THREE.BoxGeometry(2.2, h, 2.2), mat);
  mast.position.y = h / 2;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.8, jib), mat);
  arm.position.set(0, h + 1, jib * 0.32);
  const cw = new THREE.Mesh(new THREE.BoxGeometry(3, 2.6, 5), new THREE.MeshStandardMaterial({ color: 0x55585e }));
  cw.position.set(0, h - 0.2, -jib * 0.14);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.4, 2.6), mat);
  cab.position.set(0, h - 1.4, 1.8);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1, 6, 1), mat);
  top.position.y = h + 4;
  const red = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), light);
  red.position.y = h + 7.2;
  grp.add(mast, arm, cw, cab, top, red);
  return grp;
}

/* ------------------------------------------------------------------ the marina */

export interface Marina {
  group: THREE.Group;
  /** things that float and bob on the swell (yachts, spars, ramps, sign pontoons) */
  floats: THREE.Object3D[];
  dispose(): void;
}

export function buildMarina(track: Track, quality: 'low' | 'high'): Marina {
  const group = new THREE.Group();
  const floats: THREE.Object3D[] = [];
  const trash: Array<{ dispose(): void }> = [];
  const r = rng(90210);
  const hw = track.halfWidth;
  const [c0, c1] = track.canal ?? [0, 0];
  const QUAY = hw + 4;
  const STRIP = { s: 72, n: 56 }; // depth of the land behind each quay (south side +1, north side -1)
  const GROUND_Y = 1.6;
  const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
  const pt = (i: number, off: number) => new THREE.Vector3(track.xs[i] + track.tz[i] * off, 0, track.zs[i] - track.tx[i] * off);

  // materials
  const grain = keep(grainTexture(256));
  const ground = keep(new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.92 }));
  const concrete = keep(new THREE.MeshStandardMaterial({ color: 0xb9b2a6, map: grain, roughness: 0.85 }));
  const metal = keep(new THREE.MeshStandardMaterial({ color: 0x2c3035, roughness: 0.45, metalness: 0.6 }));
  const lampGlow = keep(new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  const redLight = keep(new THREE.MeshBasicMaterial({ color: 0xff3020 }));
  const win = windowTextures();
  keep(win.map);
  keep(win.glow);
  const glass = keep(new THREE.MeshStandardMaterial({ vertexColors: true, map: win.map, emissiveMap: win.glow, emissive: new THREE.Color('#ffc887'), emissiveIntensity: 1.1, roughness: 0.25, metalness: 0.35 }));

  /* quays: promenade, garden strip, road and plaza, with the quay wall dropping into the canal */
  if (track.canal) {
    const a = Math.max(0, c0 - 1);
    const b = Math.min(track.n - 1, c1 + 1);
    const parts: THREE.BufferGeometry[] = [];
    for (const side of [1, -1]) {
      const depth = side > 0 ? STRIP.s : STRIP.n;
      parts.push(ribbon(track, a, b, side, QUAY, QUAY + 10, GROUND_Y, new THREE.Color('#d8cdb6')));
      parts.push(ribbon(track, a, b, side, QUAY + 10, QUAY + 14, GROUND_Y + 0.05, new THREE.Color('#4d7a3a')));
      parts.push(ribbon(track, a, b, side, QUAY + 14, QUAY + 25, GROUND_Y, new THREE.Color('#3b3e44')));
      parts.push(ribbon(track, a, b, side, QUAY + 25, QUAY + depth, GROUND_Y, new THREE.Color('#c7b9a0')));
      // the quay wall, darker toward the waterline
      parts.push(ribbon(track, a, b, side, QUAY, QUAY, GROUND_Y, new THREE.Color('#a39b8e'), true, -3));
      // end walls where the canal opens to the sea
      for (const i of [a, b]) {
        const p0 = pt(i, side * QUAY);
        const p1 = pt(i, side * (QUAY + depth));
        const wall = new THREE.PlaneGeometry(p0.distanceTo(p1), GROUND_Y + 3);
        paint(wall, new THREE.Color('#8f877b'));
        wall.rotateY(Math.atan2(-(p1.z - p0.z), p1.x - p0.x));
        wall.translate((p0.x + p1.x) / 2, (GROUND_Y - 3) / 2, (p0.z + p1.z) / 2);
        parts.push(wall.toNonIndexed());
      }
    }
    const merged = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => {
      if (!g.attributes.uv) {
        const n = g.attributes.position.count;
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      }
      return g;
    }));
    const quays = new THREE.Mesh(merged!, ground);
    quays.material.side = THREE.DoubleSide;
    group.add(quays);
    trash.push(merged!);

    // inland: the mainland behind the south quay (a big plaza the city stands on)
    const southEdge = pt(Math.round((c0 + c1) / 2), QUAY + STRIP.s).z;
    const land = new THREE.Mesh(new THREE.BoxGeometry(2200, 6, 1400), concrete);
    land.position.set(0, GROUND_Y - 3, southEdge - 700 + 0.5);
    group.add(land);
    trash.push(land.geometry);

    /* railings along the quay edge, palms and street lamps along the promenade */
    const posts: THREE.Matrix4[] = [];
    const palms: THREE.Matrix4[] = [];
    const lamps: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (const side of [1, -1]) {
      for (let i = a; i <= b; i++) {
        const p = pt(i, side * (QUAY + 0.3));
        posts.push(m.compose(p.clone().setY(GROUND_Y + 0.55), q.identity(), new THREE.Vector3(1, 1, 1)).clone());
        if ((i - a) % 4 === 0) {
          const pp = pt(i, side * (QUAY + 6.5));
          const sc = 1.1 + r() * 0.35;
          palms.push(new THREE.Matrix4().compose(pp.setY(GROUND_Y), q.setFromEuler(new THREE.Euler((r() - 0.5) * 0.15, r() * 6.3, (r() - 0.5) * 0.15)), new THREE.Vector3(sc, sc, sc)));
        }
        if ((i - a) % 4 === 2) {
          const lp = pt(i, side * (QUAY + 1.6));
          lamps.push(new THREE.Matrix4().compose(lp.setY(GROUND_Y), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(track.tx[i], track.tz[i]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2)), new THREE.Vector3(1, 1, 1)));
        }
      }
      // the top rail
      const rail = ribbon(track, a, b, side, QUAY + 0.3, QUAY + 0.3, GROUND_Y + 1.15, new THREE.Color('#3a3f45'), true, GROUND_Y + 1.05);
      const railMesh = new THREE.Mesh(rail, keep(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.4 })));
      group.add(railMesh);
      trash.push(rail);
    }
    const postGeo = keep(new THREE.BoxGeometry(0.12, 1.1, 0.12));
    const postMesh = new THREE.InstancedMesh(postGeo, metal, posts.length);
    posts.forEach((p, i) => postMesh.setMatrixAt(i, p));
    group.add(postMesh);
    const pg = keep(palmGeometry());
    const ptx = keep(palmTexture());
    const pm = keep(new THREE.MeshStandardMaterial({ map: ptx, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 }));
    const palmMesh = new THREE.InstancedMesh(pg, pm, palms.length);
    palms.forEach((p, i) => palmMesh.setMatrixAt(i, p));
    group.add(palmMesh);
    // street lamp: pole, arm, and a warm glowing head
    const lampParts = [
      (() => {
        const g = new THREE.CylinderGeometry(0.09, 0.14, 7, 6);
        g.translate(0, 3.5, 0);
        return g;
      })(),
      (() => {
        const g = new THREE.BoxGeometry(0.1, 0.1, 1.6);
        g.translate(0, 6.9, 0.75);
        return g;
      })(),
    ];
    const lampGeo = keep(mergeGeometries(lampParts.map((g) => g.toNonIndexed()))!);
    const lampMesh = new THREE.InstancedMesh(lampGeo, metal, lamps.length);
    const headGeo = keep(new THREE.BoxGeometry(0.5, 0.18, 0.8));
    headGeo.translate(0, 6.8, 1.5);
    const headMesh = new THREE.InstancedMesh(headGeo, lampGlow, lamps.length);
    lamps.forEach((p, i) => {
      lampMesh.setMatrixAt(i, p);
      headMesh.setMatrixAt(i, p);
    });
    group.add(lampMesh, headMesh);

    /* a few low pavilions on the promenade with signs */
    const signs: Array<[string, string]> = [
      ['FOX', 'ARENA · JETSKI CLUB'],
      ['WAKE', 'MARINA WALK'],
      ['FOX', 'RACE DAY · LIVE'],
    ];
    signs.forEach((lines, k) => {
      const i = Math.round(c0 + ((k + 0.7) / (signs.length + 0.4)) * (c1 - c0));
      const side = k % 2 ? -1 : 1;
      const p = pt(i, side * (QUAY + 18));
      const yaw = Math.atan2(track.tx[i], track.tz[i]) + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
      const hut = new THREE.Mesh(new THREE.BoxGeometry(16, 6, 9), keep(new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.7 })));
      hut.position.set(p.x, GROUND_Y + 3, p.z);
      hut.rotation.y = yaw;
      const tex = keep(signTexture(lines));
      const board = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), keep(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })));
      board.position.set(0, 5.6, 4.6);
      hut.add(board);
      group.add(hut);
    });
  }

  /* towers: along both quays, and the city stretching inland, plus a far skyline */
  const geos: THREE.BufferGeometry[] = [];
  const tints = ['#7d93ad', '#93a6b8', '#a8957c', '#6d8196', '#86999d', '#b9bfc6', '#9aa9b8'].map((c) => new THREE.Color(c));
  const tint = () => tints[Math.floor(r() * tints.length)];
  const used: Array<[number, number, number]> = [];
  const free = (x: number, z: number, rad: number) => used.every(([ux, uz, ur]) => Math.hypot(ux - x, uz - z) > ur + rad + 6);
  const tops: THREE.Vector3[] = [];
  const tower = (x: number, z: number, foot: number, h: number, yaw: number, round = false) => {
    used.push([x, z, foot]);
    const t = tint();
    if (round) geos.push(towerRound(foot * 0.5, h, x, GROUND_Y, z, t));
    else {
      // setbacks: the upper floors step in once or twice
      const steps = h > 90 ? 1 + Math.floor(r() * 2) : 0;
      let y = GROUND_Y;
      let w = foot;
      let d = foot * (0.7 + r() * 0.5);
      for (let s = 0; s <= steps; s++) {
        const sh = s === steps ? h - (y - GROUND_Y) : h * (0.45 + r() * 0.2);
        geos.push(towerBox(w, sh, d, x, y, z, yaw, t));
        y += sh;
        w *= 0.78;
        d *= 0.78;
      }
    }
    tops.push(new THREE.Vector3(x, GROUND_Y + h, z));
  };
  if (track.canal) {
    // a row of towers behind each quay, set back over the road
    for (const side of [1, -1]) {
      const depth = side > 0 ? STRIP.s : STRIP.n;
      for (let i = c0 + 3; i < c1 - 2; i += 6 + Math.floor(r() * 3)) {
        const off = QUAY + 32 + r() * (depth - 44);
        const p = pt(i, side * off);
        const foot = 15 + r() * 10;
        if (!free(p.x, p.z, foot / 2)) continue;
        tower(p.x, p.z, foot, 55 + r() * 120, Math.atan2(track.tx[i], track.tz[i]), r() < 0.22);
      }
    }
    // the city inland
    const south = pt(Math.round((c0 + c1) / 2), QUAY + STRIP.s).z;
    for (let tries = 0; tries < 900 && used.length < (quality === 'high' ? 110 : 70); tries++) {
      const x = (r() - 0.5) * 1000;
      const z = south - 12 - r() * 520;
      const foot = 16 + r() * 18;
      if (!free(x, z, foot / 2)) continue;
      const near = 1 - Math.min(1, (south - z) / 520);
      tower(x, z, foot, 40 + r() * 150 * (0.5 + near * 0.6), (r() - 0.5) * 0.4, r() < 0.18);
    }
    // a supertall landmark rising out of the middle of the city
    const lx = 140;
    const lz = south - 380;
    let y = GROUND_Y;
    const tiers = [
      [34, 150],
      [26, 110],
      [19, 90],
      [12, 70],
      [7, 50],
    ];
    for (const [w, h] of tiers) {
      geos.push(towerBox(w, h, w * 0.8, lx, y, lz, 0.35, new THREE.Color('#c3ccd6')));
      y += h;
    }
    const spire = new THREE.ConeGeometry(2.2, 90, 8);
    paint(spire, new THREE.Color('#d7dde4'));
    const su = spire.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < su.count; i++) su.setXY(i, ROOF_UV, ROOF_UV);
    spire.translate(lx, y + 45, lz);
    geos.push(spire);
    tops.push(new THREE.Vector3(lx, y + 90, lz));
  }
  // the far skyline, hazed by distance, in a wide arc behind the city and along the coast
  for (let k = 0; k < (quality === 'high' ? 70 : 40); k++) {
    const ang = Math.PI * (1.05 + r() * 0.9);
    const dist = 900 + r() * 350;
    const x = Math.cos(ang) * dist;
    const z = Math.sin(ang) * dist - 120;
    const foot = 25 + r() * 30;
    geos.push(towerBox(foot, 50 + r() * 170, foot * 0.8, x, 0, z, r(), tint()));
  }
  const towers = new THREE.Mesh(keep(mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)))!), glass);
  for (const g of geos) g.dispose();
  group.add(towers);
  // red aviation lights on the tallest roofs
  const tall = tops.filter((t) => t.y > 120);
  if (tall.length) {
    const red = new THREE.InstancedMesh(keep(new THREE.SphereGeometry(0.9, 8, 6)), redLight, tall.length);
    tall.forEach((t, i) => red.setMatrixAt(i, new THREE.Matrix4().makeTranslation(t.x, t.y + 1.2, t.z)));
    group.add(red);
  }

  /* cranes over the building sites */
  if (track.canal) {
    const south = pt(Math.round((c0 + c1) / 2), QUAY + STRIP.s).z;
    const craneMat = keep(new THREE.MeshStandardMaterial({ color: 0xe0a21a, roughness: 0.6 }));
    for (const [x, z, h, yaw] of [
      [-90, south - 60, 120, 0.6],
      [60, south - 140, 150, 2.2],
      [220, south - 40, 105, 4.0],
      [-240, south - 190, 135, 1.2],
    ] as Array<[number, number, number, number]>) {
      const c = crane(h, 60, craneMat, redLight);
      c.position.set(x, GROUND_Y, z);
      c.rotation.y = yaw;
      group.add(c);
    }
  }

  /* the road bridge over the canal */
  if (track.canal) {
    const i = Math.round(c0 + (c1 - c0) * 0.66);
    const yaw = Math.atan2(track.tx[i], track.tz[i]);
    const span = (QUAY + 40) * 2;
    const bridge = new THREE.Group();
    bridge.position.set(track.xs[i], 0, track.zs[i]);
    bridge.rotation.y = yaw;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 1.8, 15), concrete);
    deck.position.y = 9.4;
    const road = new THREE.Mesh(new THREE.BoxGeometry(span, 0.1, 12), keep(new THREE.MeshStandardMaterial({ color: 0x30333a, roughness: 0.9 })));
    road.position.y = 10.35;
    const parapets = [-1, 1].map((s) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(span, 1.1, 0.5), concrete);
      p.position.set(0, 10.9, s * 7.2);
      return p;
    });
    // a glowing strip under the deck, as on the bridges in the city at dusk
    const strip = new THREE.Mesh(new THREE.BoxGeometry(span, 0.15, 0.4), keep(new THREE.MeshBasicMaterial({ color: 0x9fe8ff })));
    strip.position.set(0, 8.45, 7.3);
    bridge.add(deck, road, ...parapets, strip);
    for (const s of [-1, 1])
      for (const z of [-4.5, 4.5]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.8, 12, 2.2), concrete);
        pier.position.set(s * (hw + 2.3), 3.4, z);
        bridge.add(pier);
      }
    // lamp posts on the bridge
    for (let k = -3; k <= 3; k++) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 5, 6), metal);
      pole.position.set(k * 15, 12.9, 7);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.6), lampGlow);
      head.position.set(k * 15, 15.4, 7);
      bridge.add(pole, head);
    }
    group.add(bridge);
  }

  /* moored yachts and boats in open water (well clear of the course and the land) */
  const clearOfCourse = (x: number, z: number, need: number) => {
    for (let i = 0; i < track.n; i += 2) if (Math.hypot(track.xs[i] - x, track.zs[i] - z) < hw + need) return false;
    return true;
  };
  const onLand = (x: number, z: number) => {
    if (!track.canal) return false;
    const north = pt(Math.round((c0 + c1) / 2), -(QUAY + STRIP.n)).z;
    const south = pt(Math.round((c0 + c1) / 2), QUAY + STRIP.s).z;
    const xa = track.xs[c0] - 6;
    const xb = track.xs[c1] + 6;
    return z < north + 2 && (z < south || (x > xa && x < xb));
  };
  let boats = 0;
  for (let tries = 0; tries < 400 && boats < 9; tries++) {
    const x = (r() - 0.5) * 640;
    const z = (r() - 0.5) * 420;
    if (!clearOfCourse(x, z, 18) || onLand(x, z)) continue;
    const y = yacht(16 + r() * 22, Math.floor(r() * 1e6));
    y.position.set(x, 0, z);
    y.rotation.y = r() * 6.3;
    group.add(y);
    floats.push(y);
    boats++;
  }
  // ships on the horizon
  for (let k = 0; k < 4; k++) {
    const y = yacht(80 + r() * 60, 77 + k);
    const ang = Math.PI * (0.2 + k * 0.17);
    y.position.set(Math.cos(ang) * 760, -0.5, Math.sin(ang) * 760);
    y.rotation.y = r() * 6.3;
    group.add(y);
  }

  /* tall orange spar buoys with flags on the outside of the sea bends */
  const sparMat = keep(new THREE.MeshStandardMaterial({ color: 0xff6a12, roughness: 0.5 }));
  const flagMat = keep(new THREE.MeshBasicMaterial({ color: 0xff3b2e, side: THREE.DoubleSide }));
  for (let k = 0; k < 10; k++) {
    const i = Math.round(((k + 0.5) / 10) * track.n);
    if (track.canal && i >= c0 - 6 && i <= c1 + 6) continue;
    // outside of the bend: the side the course curves away from
    const j = (i + 6) % track.n;
    const turn = track.tx[i] * track.tz[j] - track.tz[i] * track.tx[j];
    const side = turn > 0 ? 1 : -1;
    const p = pt(i, side * (hw + 6));
    const spar = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 7, 10), sparMat);
    pole.position.y = 3;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.8, 10), keep(new THREE.MeshStandardMaterial({ color: 0xf4f1ea })));
    band.position.y = 4.2;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1), flagMat);
    flag.position.set(0.8, 6.8, 0);
    spar.add(pole, band, flag);
    spar.position.copy(p);
    spar.userData.base = -0.4;
    group.add(spar);
    floats.push(spar);
  }

  addRamps(track, group, floats, keep, metal);

  return {
    group,
    floats,
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      for (const t of trash) t.dispose();
    },
  };
}

/** The course's jump ramps, each with a sign pontoon 30 m before it (shared by every themed course). */
export function addRamps(track: Track, group: THREE.Group, floats: THREE.Object3D[], keep: <T extends { dispose(): void }>(x: T) => T, metal: THREE.Material): void {
  const hw = track.halfWidth;
  const pt = (i: number, off: number) => new THREE.Vector3(track.xs[i] + track.tz[i] * off, 0, track.zs[i] - track.tx[i] * off);
  const trash = { push: (x: { dispose(): void }) => keep(x) };
  /* the jump ramps, each with a sign pontoon before it */
  const chev = keep(chevronTexture());
  const rampTop = keep(new THREE.MeshStandardMaterial({ map: chev, roughness: 0.6 }));
  const rampSide = keep(new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.7 }));
  const signTex = keep(signTexture(['JUMP', 'RAMP AHEAD · KEEP STRAIGHT']));
  const signMat = keep(new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }));
  for (const ramp of track.ramps) {
    const i = ramp.i;
    const L = 9;
    const W = RAMP_HALF * 2;
    const H = 1.9;
    // wedge: low lip at the near end, high lip at the far end (z forward)
    const shape = new THREE.Shape();
    shape.moveTo(-L / 2, 0);
    shape.lineTo(L / 2, 0);
    shape.lineTo(L / 2, H);
    shape.lineTo(-L / 2, 0.15);
    shape.closePath();
    const wedge = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: false });
    wedge.translate(0, 0, -W / 2);
    wedge.rotateY(-Math.PI / 2);
    // top-face texture: chevrons pointing up the ramp
    const uv = wedge.attributes.uv as THREE.BufferAttribute;
    const pos = wedge.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < uv.count; v++) uv.setXY(v, (pos.getX(v) + W / 2) / W, (pos.getZ(v) + L / 2) / (L / 2));
    const mesh = new THREE.Mesh(wedge, [rampSide, rampTop]);
    const p = pt(i, ramp.d);
    mesh.position.set(p.x, 0, p.z);
    mesh.rotation.y = Math.atan2(track.tx[i], track.tz[i]);
    mesh.userData.base = -0.25;
    group.add(mesh);
    floats.push(mesh);
    trash.push(wedge);
    // sign on a pontoon 30 m before the ramp, beside the course
    const si = (i - 8 + track.n) % track.n;
    const sp = pt(si, (ramp.d >= 0 ? -1 : 1) * (hw - 1.5));
    const sign = new THREE.Group();
    const pontoon = new THREE.Mesh(new THREE.BoxGeometry(5, 0.8, 3), rampSide);
    const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4, 6), metal);
    postL.position.set(-2, 2.2, 0);
    const postR = postL.clone();
    postR.position.x = 2;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), signMat);
    board.position.set(0, 4.6, 0);
    sign.add(pontoon, postL, postR, board);
    sign.position.copy(sp);
    // face the riders coming up the course
    sign.rotation.y = Math.atan2(-track.tx[si], -track.tz[si]);
    sign.userData.base = 0;
    group.add(sign);
    floats.push(sign);
  }

}
