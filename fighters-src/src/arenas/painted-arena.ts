import * as THREE from 'three';
import type { BuiltArena } from './castle-arena';

/**
 * Arena built from a single painted 2D illustration (e.g. the official Robinhood castle art).
 * The painting is used honestly as a backdrop, not faked as a 3D model:
 *  - the castle (everything above the painted floor line) becomes a deep backdrop plane,
 *    extended sideways with mirrored edges so camera pans never reveal a border
 *  - a real 3D stone floor (shadows, wet reflection of the backdrop) replaces the painted floor
 *  - details cropped from the painting (floor emblem, front trim band) are reused as decals
 */
export interface PaintingSpec {
  /** pixel row where the painted floor meets the castle (balustrade base) */
  horizonPx: number;
  /** emblem region on the painted floor [x, y, w, h] in pixels (drawn as a glowing floor decal) */
  emblem?: [number, number, number, number];
  /** decorative band [x, y, w, h] in pixels used as the front edge of the stage */
  trim?: [number, number, number, number];
  /** main neon accent and warm lantern colours for the 3D lighting */
  accent: string;
  warm: string;
  /** world height of the backdrop plane (metres) and its distance behind the fighters */
  backdropHeight: number;
  backdropDistance: number;
  /** daylight painting: sun instead of moonlight, brighter sky and reflections */
  day?: boolean;
}

/** average colour of the painting's top rows, used for the sky behind the backdrop */
function topColour(img: CanvasImageSource & { width: number; height: number }): THREE.Color {
  const c = crop(img, 0, 0, img.width, 6, 64, 2);
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
  }
  const n = d.length / 4;
  return new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
}

function crop(img: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number, outW = w, outH = h): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(outW));
  c.height = Math.max(1, Math.round(outH));
  c.getContext('2d')!.drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
  return c;
}

/** Keep only the bright neon strokes of a crop (everything else becomes black for additive blending). */
function keyGlow(c: HTMLCanvasElement): void {
  const g = c.getContext('2d')!;
  const d = g.getImageData(0, 0, c.width, c.height);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i];
    const gr = p[i + 1];
    const b = p[i + 2];
    const glow = gr > 110 && gr > r * 1.05 && gr > b * 1.6;
    const k = glow ? Math.min(1, (gr - 110) / 90) : 0;
    p[i] = r * k;
    p[i + 1] = gr * k;
    p[i + 2] = b * k;
  }
  // soft edge falloff so the decal never shows a rectangle
  g.putImageData(d, 0, 0);
  g.globalCompositeOperation = 'destination-in';
  const grd = g.createRadialGradient(c.width / 2, c.height / 2, Math.min(c.width, c.height) * 0.3, c.width / 2, c.height / 2, Math.max(c.width, c.height) * 0.55);
  grd.addColorStop(0, 'rgba(0,0,0,1)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-over';
}

function floorCanvas(day = false): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  let s = 99;
  const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  g.fillStyle = day ? '#3b372f' : '#10151c';
  g.fillRect(0, 0, 1024, 1024);
  const n = 4;
  const t = 1024 / n;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      // polished stone: dark blue-grey at night, warm sunlit grey in the day
      const v = day ? 112 + r() * 30 : 34 + r() * 16;
      g.fillStyle = day ? `rgb(${v * 1.04},${v},${v * 0.9})` : `rgb(${v * 0.85},${v * 0.92},${v * 1.08})`;
      g.fillRect(x * t + 3, y * t + 3, t - 6, t - 6);
      for (let k = 0; k < 60; k++) {
        g.fillStyle = `rgba(${r() > 0.5 ? '180,200,230' : '0,0,0'},${r() * 0.05})`;
        g.beginPath();
        g.arc(x * t + r() * t, y * t + r() * t, 3 + r() * 22, 0, Math.PI * 2);
        g.fill();
      }
      // hairline cracks
      g.strokeStyle = 'rgba(0,0,0,0.35)';
      g.lineWidth = 1.5;
      g.beginPath();
      let px = x * t + r() * t;
      let py = y * t + r() * t;
      g.moveTo(px, py);
      for (let k = 0; k < 4; k++) {
        px += (r() - 0.5) * 60;
        py += (r() - 0.5) * 60;
        g.lineTo(px, py);
      }
      g.stroke();
    }
  return c;
}

export function buildPaintedArena(image: HTMLImageElement | ImageBitmap, spec: PaintingSpec, stageHalfWidth: number, quality: 'low' | 'high'): BuiltArena {
  const group = new THREE.Group();
  group.name = 'painted-arena';
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const iw = image.width;
  const accent = new THREE.Color(spec.accent);
  const warm = new THREE.Color(spec.warm);

  /* ---------------- backdrop: the castle above the painted floor line */
  const castle = crop(image, 0, 0, iw, spec.horizonPx);
  const backTex = track(new THREE.CanvasTexture(castle));
  backTex.colorSpace = THREE.SRGBColorSpace;
  backTex.wrapS = THREE.MirroredRepeatWrapping;
  backTex.anisotropy = 4;
  const extend = 2.2; // total width multiplier (centre original + mirrored sides)
  backTex.repeat.set(extend, 1);
  backTex.offset.set(-(extend - 1) / 2, 0);
  const H = spec.backdropHeight;
  const W = (H * iw) / spec.horizonPx;
  const Z = -spec.backdropDistance;
  const backGeo = track(new THREE.PlaneGeometry(W * extend, H));
  const backMat = track(new THREE.MeshBasicMaterial({ map: backTex, fog: false, toneMapped: false }));
  const back = new THREE.Mesh(backGeo, backMat);
  back.position.set(0, H / 2 - 0.02, Z);
  group.add(back);
  // wet-floor reflection: the backdrop mirrored below the floor, seen through the glossy floor
  const day = !!spec.day;
  const reflMat = track(new THREE.MeshBasicMaterial({ map: backTex, color: day ? 0xb4ada0 : 0x6f7c90, fog: false, toneMapped: false }));
  const refl = new THREE.Mesh(backGeo, reflMat);
  refl.scale.y = -1;
  refl.position.set(0, -H / 2 + 0.02, Z);
  group.add(refl);
  // sky colour behind everything (the painting's top edge colour)
  const skyMat = track(new THREE.MeshBasicMaterial({ color: day ? topColour(image) : new THREE.Color(0x0b1530), fog: false, toneMapped: false }));
  const sky = new THREE.Mesh(track(new THREE.PlaneGeometry(W * extend * 1.5, H * 2)), skyMat);
  sky.position.set(0, H * 1.4, Z - 0.5);
  group.add(sky);

  /* ---------------- floor: real geometry with shadows */
  const floorTex = track(new THREE.CanvasTexture(floorCanvas(day)));
  floorTex.colorSpace = THREE.SRGBColorSpace;
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  const depth = spec.backdropDistance + 8;
  const fw = W * extend;
  floorTex.repeat.set(fw / 6.4, depth / 6.4);
  floorTex.anisotropy = 8;
  const floorMat = track(
    new THREE.MeshStandardMaterial({ map: floorTex, color: day ? 0xffffff : 0xbfc8d8, roughness: 0.32, metalness: 0.25, transparent: true, opacity: day ? 0.8 : 0.84, depthWrite: true }),
  );
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(fw, depth)), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, Z + depth / 2);
  floor.receiveShadow = true;
  group.add(floor);

  /* ---------------- decals cropped from the painting */
  if (spec.emblem) {
    const [x, y, w, h] = spec.emblem;
    const emCanvas = crop(image, x, y, w, h, w, h * 2.2);
    keyGlow(emCanvas);
    const emTex = track(new THREE.CanvasTexture(emCanvas));
    emTex.colorSpace = THREE.SRGBColorSpace;
    const em = new THREE.Mesh(
      track(new THREE.PlaneGeometry(3.6, 3.6 * ((h * 2.2) / w))),
      track(new THREE.MeshBasicMaterial({ map: emTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })),
    );
    em.rotation.x = -Math.PI / 2;
    em.position.set(0, 0.006, -1.4);
    group.add(em);
  }
  if (spec.trim) {
    const [x, y, w, h] = spec.trim;
    const trimCanvas = crop(image, x, y, w, h);
    const trimTex = track(new THREE.CanvasTexture(trimCanvas));
    trimTex.colorSpace = THREE.SRGBColorSpace;
    trimTex.wrapS = THREE.MirroredRepeatWrapping;
    const bandW = fw;
    const bandD = 0.55;
    const tileW = (bandD * w) / h;
    trimTex.repeat.set(bandW / tileW, 1);
    const band = new THREE.Mesh(track(new THREE.PlaneGeometry(bandW, bandD)), track(new THREE.MeshStandardMaterial({ map: trimTex, roughness: 0.4, metalness: 0.4, emissive: 0xffffff, emissiveMap: trimTex, emissiveIntensity: 0.35 })));
    band.rotation.x = -Math.PI / 2;
    band.position.set(0, 0.008, 2.4);
    band.receiveShadow = true;
    group.add(band);
    // stage lip (vertical face) below the band
    const lip = new THREE.Mesh(track(new THREE.PlaneGeometry(bandW, 0.45)), track(new THREE.MeshStandardMaterial({ map: trimTex, roughness: 0.5, emissive: 0xffffff, emissiveMap: trimTex, emissiveIntensity: 0.25 })));
    lip.position.set(0, -0.22, 2.68);
    group.add(lip);
    const under = new THREE.Mesh(track(new THREE.PlaneGeometry(bandW, 8)), track(new THREE.MeshBasicMaterial({ color: 0x05080d })));
    under.rotation.x = -Math.PI / 2;
    under.position.set(0, -0.45, 6.6);
    group.add(under);
  }

  /* ---------------- lighting matched to the painting */
  const hemi = day ? new THREE.HemisphereLight(0xdcecff, 0x4a4434, 1.6) : new THREE.HemisphereLight(0x8fb0e8, 0x0c1218, 1.05);
  group.add(hemi);
  // moonlight at night, warm sun from the upper left in the daytime painting
  const moon = day ? new THREE.DirectionalLight(0xfff0d2, 2.6) : new THREE.DirectionalLight(0xc9dcff, 1.9);
  moon.position.set(day ? -6 : -4, day ? 14 : 11, day ? 4 : -6);
  moon.castShadow = quality === 'high';
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -stageHalfWidth - 2, right: stageHalfWidth + 2, top: 6, bottom: -4, near: 1, far: 40 });
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.03;
  group.add(moon, moon.target);
  // front key so faces read clearly
  const key = new THREE.DirectionalLight(0xffe2b8, 1.1);
  key.position.set(2, 4, 9);
  group.add(key);
  // warm lantern rims from both sides, lime glow from the floor emblem
  const lights: THREE.PointLight[] = [];
  for (const sx of [-1, 1]) {
    const l = new THREE.PointLight(warm, (quality === 'high' ? 10 : 7) * (day ? 0.4 : 1), 12, 1.6);
    l.position.set(sx * 5.5, 2.6, -2.5);
    group.add(l);
    lights.push(l);
  }
  const glow = new THREE.PointLight(accent, 5, 6, 1.5);
  glow.position.set(0, 0.4, -1.2);
  group.add(glow);

  /* ---------------- fireflies / embers in the accent colour */
  const count = quality === 'high' ? 160 : 70;
  const pGeo = track(new THREE.BufferGeometry());
  const pos = new Float32Array(count * 3);
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (r() - 0.5) * (stageHalfWidth * 2 + 10);
    pos[i * 3 + 1] = r() * 6;
    pos[i * 3 + 2] = -8 + r() * 9;
  }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const motes = new THREE.Points(pGeo, track(new THREE.PointsMaterial({ color: accent, size: 0.07, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })));
  group.add(motes);

  return {
    group,
    sunLight: moon,
    update(time: number) {
      lights.forEach((l, i) => (l.intensity = (quality === 'high' ? 10 : 7) * (0.85 + 0.15 * Math.sin(time * 9 + i * 2.4) * Math.sin(time * 5.1 + i))));
      glow.intensity = 4 + Math.sin(time * 1.6) * 1.2;
      const p = pGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        let y = p.getY(i) + 0.003 + 0.002 * Math.sin(time * 2 + i);
        if (y > 6.5) y = 0.2;
        p.setY(i, y);
        p.setX(i, p.getX(i) + Math.sin(time * 0.7 + i * 1.3) * 0.003);
      }
      p.needsUpdate = true;
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
