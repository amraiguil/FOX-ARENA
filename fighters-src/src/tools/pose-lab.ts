/**
 * Dev tool: renders one character in many poses side by side.
 *   /poselab.html?char=fox&anims=idle,lp,hk:0.5&mirror=0&yaw=60
 * "name" shows the strike frame of an attack-timed clip; "name:0.4" shows that fraction.
 * Sets window.__poseLabReady = true when rendered (used by screenshot scripts).
 */
import * as THREE from 'three';
import { AssetLoader } from '../engine/asset-loader';
import { AnimationController, RigInfo } from '../characters/animation-controller';
import { ANIMS } from '../characters/pose-library';

const qs = new URLSearchParams(location.search);
const charId = qs.get('char') ?? 'fox';
const items = (qs.get('anims') ?? 'idle,lp,mp,hp,lk,mk,hk,crouch').split(',');
const mirror = qs.get('mirror') === '1';
const yaw = Number(qs.get('yaw') ?? '60') * (mirror ? -1 : 1);
const cols = Number(qs.get('cols') ?? items.length);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x30323e);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.5);
sun.position.set(3, 6, 5);
scene.add(sun);
const grid = new THREE.GridHelper(60, 60, 0x666688, 0x444455);
scene.add(grid);

const loader = new AssetLoader();
const spacing = 1.5;
const rows = Math.ceil(items.length / cols);

async function main() {
  const labels = document.getElementById('labels')!;
  const placed: Array<{ pos: THREE.Vector3; text: string }> = [];
  for (let i = 0; i < items.length; i++) {
    const [name, fracStr] = items[i].split(':');
    const obj = await loader.instance(`${qs.get('dir') ?? 'assets/characters'}/${charId}/${charId}.glb`);
    const rig = new RigInfo(obj);
    const holder = new THREE.Group();
    const s = 1.8 / rig.height;
    obj.scale.setScalar(s);
    holder.add(obj);
    const c = i % cols;
    const r = Math.floor(i / cols);
    holder.position.set((c - (cols - 1) / 2) * spacing * 1.2, -r * 2.3, 0);
    holder.rotation.y = (yaw * Math.PI) / 180;
    scene.add(holder);
    const ctl = new AnimationController(obj, rig);
    const def = ANIMS[name];
    const timing = { startup: 8, active: 4, recovery: 16 };
    let frame = 9;
    if (fracStr !== undefined) frame = Number(fracStr) * 28;
    if (def?.loop) frame = Number(fracStr ?? 0) * 90;
    ctl.play(name, frame, def?.loop ? { startup: 0, active: 0, recovery: 90 } : timing, !!def?.loop, mirror, 0);
    ctl.update(0);
    const g = qs.get('grip');
    if (g !== null) ctl.setDigits(Number(g), Number(qs.get('toe') ?? '0'));
    // ground snap like the game does
    if (ctl.snap) {
      obj.updateMatrixWorld(true);
      const fl = new THREE.Vector3();
      const fr = new THREE.Vector3();
      rig.bones.get('Foot_L')?.getWorldPosition(fl);
      rig.bones.get('Foot_R')?.getWorldPosition(fr);
      const minY = Math.min(fl.y, fr.y) - holder.position.y;
      obj.position.y = rig.restAnkleY * s - minY;
    }
    placed.push({ pos: holder.position.clone().add(new THREE.Vector3(0, -0.15, 0)), text: items[i] + (ANIMS[name] ? '' : ' (missing)') });
  }
  const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 100);
  const w = cols * spacing * 1.2;
  const h = rows * 2.3;
  const dist = Math.max(w / (2 * Math.tan((15 * Math.PI) / 180) * camera.aspect), h / (2 * Math.tan((15 * Math.PI) / 180))) * 1.05;
  camera.position.set(0, 1.0 - (rows - 1) * 1.15, dist);
  camera.lookAt(0, 0.95 - (rows - 1) * 1.15, 0);
  renderer.render(scene, camera);
  for (const p of placed) {
    const v = p.pos.clone().project(camera);
    const d = document.createElement('div');
    d.textContent = p.text;
    d.style.left = `${((v.x + 1) / 2) * innerWidth}px`;
    d.style.top = `${((1 - v.y) / 2) * innerHeight}px`;
    labels.appendChild(d);
  }
  (window as unknown as { __poseLabReady: boolean }).__poseLabReady = true;
}
main().catch((e) => {
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f66">${String(e?.stack ?? e)}</pre>`);
  (window as unknown as { __poseLabReady: boolean }).__poseLabReady = true;
});
