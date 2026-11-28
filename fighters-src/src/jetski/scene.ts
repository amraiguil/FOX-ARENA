import * as THREE from 'three';
import { evaluatePose, RigInfo } from '../characters/animation-controller';
import type { Pose } from '../characters/pose-types';
import type { CharacterDef } from '../combat/types';
import type { AssetLoader } from '../engine/asset-loader';
import { PHYS, speedOf, type Jet, type Race } from './sim';
import { marinaBanner, type Marina } from './city';
import { buildGarden } from './garden';
import { RideMotes } from './ride-motes';
import { SprayPlume } from './spray-plume';
import { SpeedBlur } from './speed-blur';
import { buildIslands, LOOKS, NO_MIRROR, Ocean, Sky, swell, type Islands } from './environment';
import { RAMP_HALF, wrapDiff, type Track } from './tracks';

/**
 * FOX Jetski Racing, the 3D side: animated water, sky and sun, islands, the buoy-lined course with
 * its checkpoint gates, the supplied jetski model with a FOX character riding it, wakes, spray and
 * the chase camera. It only draws what the Race simulation says.
 */

/** jetski model: 0.979 units long in the file, bow toward +Z; 3.3 m long in the game */
const JET_SCALE = 3.35;
/** seat and handlebar positions on the scaled jetski (metres; z forward) */
const SEAT = new THREE.Vector3(0, 0.84, -0.15);
const RIDER_HEIGHT = 1.62;
/**
 * Handlebar grips on the scaled jetski (tilt space; the rider's left is +x). Measured on the model in
 * Blender (blender/scripts/measure_jetski.py): the bar is the widest part of the hull top, 0.07 units
 * ahead of the middle, 0.355 units up; scaled by JET_SCALE and lowered with the hull (-0.28).
 */
const GRIP_L = new THREE.Vector3(0.37, 0.91, 0.17);
const GRIP_R = new THREE.Vector3(-0.37, 0.91, 0.17);

const _v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _q = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
/** Turn `bone` (in world space) by the rotation that carries direction `from` onto `to`. */
function aimBone(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  const delta = _q[0].setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  const world = bone.getWorldQuaternion(_q[1]);
  const parent = bone.parent ? bone.parent.getWorldQuaternion(_q[2]) : _q[2].identity();
  bone.quaternion.copy(parent.invert().multiply(delta.multiply(world)));
  bone.updateMatrixWorld(true);
}
/**
 * Two-bone IK: put the wrist of upper -> lower -> hand on `target` (world), the elbow bending toward
 * `pole` (world direction). Keeps both bone lengths, so the arm never stretches.
 */
function reachArm(upper: THREE.Bone, lower: THREE.Bone, hand: THREE.Bone, target: THREE.Vector3, pole: THREE.Vector3): void {
  const S = upper.getWorldPosition(_v[0]).clone();
  const E = lower.getWorldPosition(_v[1]).clone();
  const W = hand.getWorldPosition(_v[2]).clone();
  const a = S.distanceTo(E);
  const b = E.distanceTo(W);
  const toT = target.clone().sub(S);
  const d = Math.min(Math.max(toT.length(), Math.abs(a - b) + 1e-3), a + b - 1e-3);
  const dir = toT.normalize();
  // elbow: along the shoulder-target line, pushed off it toward the pole
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const side = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  const E2 = S.clone().addScaledVector(dir, x).addScaledVector(side, h);
  aimBone(upper, E.clone().sub(S), E2.clone().sub(S));
  const E3 = lower.getWorldPosition(_v[3]).clone();
  const W3 = hand.getWorldPosition(_v[4]).clone();
  aimBone(lower, W3.sub(E3), S.clone().addScaledVector(dir, d).sub(E3));
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The seated riding pose: knees gripping the hull, hands on the bars, leaning into the turn. */
function ridePose(lean: number, steer: number, crouch: number): Pose {
  const l = lean * 16;
  const reach = 0.86 - crouch * 0.05;
  return {
    hips: { rot: [8 + crouch * 10, steer * 6, -l * 0.6] },
    // leaning forward over the bars, so the hands reach the grips with the elbows bent
    spine: [34 + crouch * 6, steer * 5, -l * 0.3],
    chest: [20 + crouch * 5, steer * 6, -l * 0.25],
    neck: [-24 - crouch * 6, steer * 10, l * 0.3],
    head: [-20 - crouch * 5, steer * 14, l * 0.35],
    // arms out to the handlebars; steering pushes one hand forward and pulls the other back
    armL: { upper: [0.3, -0.42, reach + steer * 0.1], lower: [-0.1, -0.12, 0.98 + steer * 0.12] },
    armR: { upper: [-0.3, -0.42, reach - steer * 0.1], lower: [0.1, -0.12, 0.98 - steer * 0.12] },
    // straddling the seat: thighs forward and out, shins down and back to the footwells
    legL: { upper: [0.5, -0.3, 0.8], lower: [0.12, -0.93, -0.32] },
    legR: { upper: [-0.5, -0.3, 0.8], lower: [-0.12, -0.93, -0.32] },
    tail: [-25, 0, 0],
    free: true,
  };
}

interface Rider {
  model: THREE.Object3D;
  rig: RigInfo;
  scale: number;
}

interface JetView {
  root: THREE.Group; // position + heading
  tilt: THREE.Group; // roll, pitch, bob
  rider: Rider | null;
  wake: THREE.Mesh;
  wakePts: Array<{ x: number; z: number; w: number }>;
  flame: THREE.Mesh;
  tag: THREE.Sprite | null;
  pitch: number;
  roll: number;
  lastSpeed: number;
  /** height of the hull (it can leave the water briefly), its vertical speed, and time in the air */
  y: number;
  vy: number;
  air: number;
  seeded: boolean;
  /** course sample last frame, to see a jump ramp go under the hull */
  lastIdx: number;
}

interface Drop {
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  max: number;
  size: number;
}

export interface RacerLook {
  def: CharacterDef;
  name: string;
  color: string;
}

export class JetskiScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 2400);
  readonly ocean: Ocean;
  readonly sky: Sky;
  /** windborne motes the racer rides through (see ride-motes.ts) */
  readonly motes: RideMotes;
  /** big white spray and foam sheets behind every jetski (the marina look) */
  readonly plume: SprayPlume;
  private plumeOn = false;
  /** max anisotropic filtering of this GPU (set on the first render) */
  maxAniso = 8;
  /** a soft key light that follows the camera onto the racers */
  private readonly keyLight = new THREE.DirectionalLight(0xfff0e6, 0);
  /** wake strength, shared by every wake (softer over the clear marina water) */
  private readonly wakeAmt = { value: 1 };
  /** speed blur and vignette over the chase camera (high quality, marina) */
  private readonly blur: SpeedBlur | null;
  isles: Islands | null = null;
  private course = new THREE.Group();
  private jets: JetView[] = [];
  private gates: Array<{ banner: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial }> = [];
  private drops: Drop[] = [];
  /** things that bob on the swell: the line buoys (instanced) and the big gate buoys with their arrows */
  private buoys: THREE.InstancedMesh | null = null;
  private buoyBase: THREE.Vector3[] = [];
  /** marina: the edge markers are striped tubes lying along the course (orientation and length per tube) */
  private buoyQuat: THREE.Quaternion[] | null = null;
  private buoyScale: THREE.Vector3[] | null = null;
  private marina: (Marina & { update?(time: number): void }) | null = null;
  private sunLight!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private track: Track | null = null;
  /** called when a jetski lands back on the water after being airborne (index, 0..1 how big a drop) */
  onLand: ((i: number, power: number) => void) | null = null;
  private floats: THREE.Object3D[] = [];
  private slalom: THREE.Group[] = [];
  private arrow: THREE.Sprite | null = null;
  private arrowMats: THREE.SpriteMaterial[] = [];
  private dropGeo = new THREE.BufferGeometry();
  private dropPts: THREE.Points;
  private time = 0;
  private camYaw = 0;
  private camPos = new THREE.Vector3();
  private camShake = 0;
  private fov = 62;
  private blurAmt = 0;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private jetProto: THREE.Object3D | null = null;
  /** testing aid: when set, places the camera after the chase camera (review shots of sky and motes) */
  debugCam: ((camera: THREE.PerspectiveCamera, time: number) => void) | null = null;

  constructor(private readonly loader: AssetLoader, private readonly quality: 'low' | 'high') {
    const sky = new THREE.Color('#1f7fe6');
    const horizon = new THREE.Color('#bfe6ff');
    this.scene.background = horizon;
    this.scene.fog = new THREE.Fog(horizon, 320, 1100);
    // sun and sky light
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.6);
    this.hemi = new THREE.HemisphereLight(0xbfe3ff, 0x1d5a66, 1.25);
    this.scene.add(this.sunLight, this.hemi, this.keyLight, this.keyLight.target);
    // the sea and the sky (see environment.ts); markers and spray are kept out of the water's mirror image
    this.camera.layers.enable(NO_MIRROR);
    this.ocean = new Ocean(quality, sky, horizon);
    this.sky = new Sky(sky, horizon, quality);
    this.scene.add(this.ocean.mesh, this.sky.mesh);
    this.motes = new RideMotes(quality);
    this.scene.add(this.motes.mesh);
    this.plume = new SprayPlume(quality);
    this.blur = quality === 'high' ? new SpeedBlur() : null;
    this.scene.add(this.plume.mesh);
    // spray
    const N = quality === 'high' ? 700 : 350;
    for (let i = 0; i < N; i++) this.drops.push({ alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, max: 1, size: 1 });
    this.dropGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.dropGeo.setAttribute('size', new THREE.BufferAttribute(new Float32Array(N), 1));
    this.dropPts = new THREE.Points(
      this.dropGeo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {},
        vertexShader: 'attribute float size; varying float vS; void main(){ vS = size; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * 260.0 / -mv.z; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'varying float vS; void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5 || vS <= 0.0) discard; gl_FragColor = vec4(0.94, 0.99, 1.0, (1.0 - d * 2.0) * 0.75); }',
      }),
    );
    this.dropPts.frustumCulled = false;
    this.dropPts.layers.set(NO_MIRROR);
    this.scene.add(this.dropPts);
    this.scene.add(this.course);
  }

  /* ----------------------------------------------------------------- course */

  /** Build the course for a round: buoy lines, barriers, gates, start line and the islands around it. */
  setTrack(track: Track): void {
    this.course.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) m.geometry.dispose();
    });
    this.course.clear();
    if (this.isles) {
      this.scene.remove(this.isles.group);
      this.isles.dispose();
      this.isles = null;
    }
    if (this.marina) {
      this.scene.remove(this.marina.group);
      this.marina.dispose();
      this.marina = null;
    }
    this.track = track;
    // light, sky and water for this course
    const look = { ...LOOKS[track.theme === 'marina' ? 'sunset' : 'tropical'] };
    if (track.theme === 'marina') {
      // the sun sits on the horizon straight down the start of the course (the reference shot)
      // the sun high over the start straight, a little to the side (the morning in the photos)
      look.sun = new THREE.Vector3(track.tx[0] + track.tz[0] * 0.6, 0, track.tz[0] - track.tx[0] * 0.6).normalize().setY(1.0).normalize();
    }
    this.sunLight.color.set(look.sunColor);
    this.sunLight.intensity = look.sunIntensity;
    this.sunLight.position.copy(look.sun).multiplyScalar(100);
    this.hemi.color.set(look.hemiSky);
    this.hemi.groundColor.set(look.hemiGround);
    this.hemi.intensity = look.hemiIntensity;
    (this.scene.background as THREE.Color).set(look.horizon);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(look.horizon);
    fog.near = look.fogNear;
    fog.far = look.fogFar;
    this.ocean.setLook(look);
    this.sky.setLook(look);
    this.motes.setLook(look, track.theme === 'marina' ? 'sunset' : 'tropical');
    this.motes.resetHistory();
    this.plumeOn = track.theme === 'marina';
    this.wakeAmt.value = this.plumeOn ? 0.45 : 1;
    this.keyLight.intensity = this.plumeOn ? 0.9 : 0.6;
    this.plume.clear();
    this.plume.setLight(look.sun, look.sunColor, track.theme === 'marina' ? '#7d8fb4' : '#8fa4b8');
    this.envDirty = true;
    this.gates = [];
    this.floats = [];
    const g = this.course;
    const hw = track.halfWidth;
    const edge = (i: number, side: number, out = 0) => new THREE.Vector3(track.xs[i] + track.tz[i] * side * (hw + out), 0, track.zs[i] - track.tx[i] * side * (hw + out));
    // course markers: a buoy every 12 m down both sides, joined by a floating rope line
    const every = 3;
    const count = Math.floor(track.n / every) * 2;
    const tubes = track.theme === 'marina';
    let buoyGeo: THREE.BufferGeometry = new THREE.SphereGeometry(0.7, 12, 8);
    buoyGeo.scale(1, 1.3, 1);
    let buoyMat: THREE.Material = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.05 });
    if (tubes) {
      // orange-and-white striped floating barrier tubes, one per 12 m of edge
      buoyGeo = new THREE.CylinderGeometry(0.62, 0.62, 1, 14, 1);
      const stripes = canvasTex(16, 128, (c) => {
        for (let k = 0; k < 4; k++) {
          c.fillStyle = k % 2 ? '#f4f1ea' : '#ff6512';
          c.fillRect(0, k * 32, 16, 32);
        }
      });
      stripes.wrapT = THREE.RepeatWrapping;
      buoyMat = new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.45 });
      this.buoyQuat = [];
      this.buoyScale = [];
    } else {
      this.buoyQuat = null;
      this.buoyScale = null;
    }
    const buoys = new THREE.InstancedMesh(buoyGeo, buoyMat, count);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    let k = 0;
    this.buoyBase = [];
    for (let i = 0; i < Math.floor(track.n / every); i++) {
      for (const side of [-1, 1]) {
        let a = edge(i * every, side);
        if (tubes) {
          const b = edge(((i + 1) * every) % track.n, side);
          const dir = b.clone().sub(a);
          const len = dir.length();
          this.buoyQuat!.push(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
          this.buoyScale!.push(new THREE.Vector3(1, len + 0.4, 1));
          a = a.clone().add(b).multiplyScalar(0.5);
        }
        this.buoyBase.push(a);
        m4.compose(a.clone().setY(0.3), tubes ? this.buoyQuat![this.buoyQuat!.length - 1] : q.identity(), tubes ? this.buoyScale![this.buoyScale!.length - 1] : new THREE.Vector3(1, 1, 1));
        buoys.setMatrixAt(k, m4);
        // red and white down the outside, FOX lime and white down the inside
        // white and blue: red and yellow are kept for the slalom buoys
        if (!tubes) buoys.setColorAt(k, col.set(i % 2 ? '#ffffff' : '#1b6dff'));
        k++;
      }
    }
    buoys.instanceMatrix.needsUpdate = true;
    buoys.frustumCulled = false;
    this.buoys = buoys;
    g.add(buoys);
    for (const side of tubes ? [] : [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= track.n; i++) pts.push(edge(i % track.n, side).setY(0.16));
      const rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: side < 0 ? 0xffd8d2 : 0xe8ffc2, transparent: true, opacity: 0.6 }));
      rope.frustumCulled = false;
      g.add(rope);
    }

    // checkpoints: a glowing line across the water (lit when it is the next one), between two lime
    // marker floats; the start / finish line also gets a chequered gantry
    const checker = canvasTex(256, 32, (c) => {
      for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
        c.fillStyle = (x + y) % 2 ? '#111' : '#fff';
        c.fillRect(x * 16, y * 16, 16, 16);
      }
    });
    checker.wrapS = THREE.RepeatWrapping;
    checker.repeat.x = 2;
    const floatGeo = new THREE.CylinderGeometry(0.9, 1.1, 1.6, 12);
    // the next checkpoint shows as a low curtain of light that fades out upward
    const beamTex = canvasTex(8, 64, (c) => {
      const gr = c.createLinearGradient(0, 0, 0, 64);
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(1, 'rgba(255,255,255,1)');
      c.fillStyle = gr;
      c.fillRect(0, 0, 8, 64);
    });
    for (let gi = 1; gi <= track.gates; gi++) {
      const i = Math.round((gi * track.n) / track.gates) % track.n;
      const finish = gi === track.gates;
      const L = edge(i, -1, 0.4);
      const R = edge(i, 1, 0.4);
      const yaw = Math.atan2(track.tx[i], track.tz[i]);
      const h = finish && tubes ? 12 : 9;
      const banner = new THREE.MeshBasicMaterial({ color: 0xffffff, map: finish && tubes ? marinaBanner('FOX JETSKI', `${track.name.toUpperCase()} · SUNSET CIRCUIT`) : checker, side: THREE.DoubleSide, fog: true });
      const glow = new THREE.MeshBasicMaterial({ color: 0xb8ff2e, map: beamTex, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      [L, R].forEach((p) => {
        const fl = new THREE.Mesh(floatGeo, new THREE.MeshStandardMaterial({ color: finish ? 0x111111 : 0xb8ff2e, roughness: 0.4 }));
        fl.position.set(p.x, 0.4, p.z);
        g.add(fl);
        this.floats.push(fl);
        if (finish) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, h, 10), new THREE.MeshStandardMaterial({ color: 0x1a1f14, roughness: 0.5, metalness: 0.3 }));
          post.position.set(p.x, h / 2 - 0.6, p.z);
          g.add(post);
        }
      });
      const span = L.distanceTo(R);
      if (finish) {
        const bh = tubes ? span * 0.19 : 2.6;
        const bar = new THREE.Mesh(new THREE.PlaneGeometry(span, bh), banner);
        bar.position.set((L.x + R.x) / 2, h - bh / 2 - 0.4, (L.z + R.z) / 2);
        // the title faces the riders as they come up to the line
        bar.rotation.y = yaw + Math.PI;
        g.add(bar);
        if (tubes) {
          // a chequered strip under the title marks the line itself
          const line = new THREE.Mesh(new THREE.PlaneGeometry(span, 0.9), new THREE.MeshBasicMaterial({ map: checker, side: THREE.DoubleSide }));
          line.position.set(bar.position.x, h - bh - 0.9, bar.position.z);
          line.rotation.y = yaw + Math.PI;
          g.add(line);
        }
      }
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(span, 2.6), glow);
      beam.position.set((L.x + R.x) / 2, 1.3, (L.z + R.z) / 2);
      beam.rotation.y = yaw;
      beam.layers.set(NO_MIRROR);
      g.add(beam);
      this.gates.push({ banner, glow });
    }

    // slalom buoys, as in the classic wave racers: red R = pass on its right, yellow L = pass on its left
    const letter = (ch: string) =>
      canvasTex(128, 128, (c) => {
        c.font = '900 108px sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = '#140a00';
        c.fillText(ch, 64, 70);
      });
    const texR = letter('R');
    const texL = letter('L');
    const ballGeo = new THREE.SphereGeometry(1.5, 20, 14);
    this.slalom = track.buoys.map((b) => {
      const grp = new THREE.Group();
      const red = b.kind === 'R';
      const ball = new THREE.Mesh(ballGeo, new THREE.MeshStandardMaterial({ color: red ? 0xf01818 : 0xffe21a, roughness: 0.32, emissive: red ? 0x3a0000 : 0x3a3000 }));
      ball.position.y = 0.7;
      grp.add(ball);
      // the letter faces riders coming up the course (and those looking back)
      for (const s2 of [1, -1]) {
        const face = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), new THREE.MeshBasicMaterial({ map: red ? texR : texL, transparent: true, depthWrite: false }));
        face.position.set(-track.tx[b.i] * 1.52 * s2, 0.95, -track.tz[b.i] * 1.52 * s2);
        face.rotation.y = Math.atan2(-track.tx[b.i] * s2, -track.tz[b.i] * s2);
        grp.add(face);
      }
      grp.position.set(track.xs[b.i] + track.tz[b.i] * b.d, 0, track.zs[b.i] - track.tx[b.i] * b.d);
      grp.userData.base = -0.2;
      g.add(grp);
      this.floats.push(grp);
      return grp;
    });
    // one big arrow floats over the next buoy and points to the side to pass on
    const arrowTex = (fill: string) =>
      canvasTex(128, 128, (c) => {
        c.translate(64, 64);
        c.rotate(-Math.PI / 4);
        c.lineJoin = 'round';
        c.beginPath();
        c.moveTo(-16, -52);
        c.lineTo(16, -52);
        c.lineTo(16, 8);
        c.lineTo(40, 8);
        c.lineTo(0, 54);
        c.lineTo(-40, 8);
        c.lineTo(-16, 8);
        c.closePath();
        c.lineWidth = 9;
        c.strokeStyle = '#000';
        c.stroke();
        c.fillStyle = fill;
        c.fill();
      });
    this.arrowMats = [new THREE.SpriteMaterial({ map: arrowTex('#ff2a20'), depthTest: false, transparent: true }), new THREE.SpriteMaterial({ map: arrowTex('#ffe21a'), depthTest: false, transparent: true })];
    this.arrow = new THREE.Sprite(this.arrowMats[0]);
    this.arrow.renderOrder = 19;
    this.arrow.layers.set(NO_MIRROR);
    g.add(this.arrow);

    // islands, palms, jungle and sea rocks around the course, and the shallows and surf along their coasts
    if (track.theme === 'marina') {
      this.marina = buildGarden(track, this.quality, this.loader);
      this.scene.add(this.marina.group);
      this.floats.push(...this.marina.floats);
      this.ocean.setShore(null);
    } else {
      this.isles = buildIslands(track, this.quality);
      this.scene.add(this.isles.group);
      this.ocean.setShore(this.isles.shore, this.isles.minX, this.isles.minZ, this.isles.size);
    }
  }

  /* ------------------------------------------------------------------ racers */

  private async rider(def: CharacterDef): Promise<Rider | null> {
    try {
      const model = await this.loader.instance(def.modelPath);
      const rig = new RigInfo(model);
      if (rig.missingBones.length) return null;
      const scale = RIDER_HEIGHT / rig.height;
      model.scale.setScalar(scale);
      return { model, rig, scale };
    } catch (e) {
      console.warn('[jetski] rider model failed', def.id, e);
      return null;
    }
  }

  /** Load the jetski and a rider for each racer. Call after setTrack. */
  async setRacers(looks: RacerLook[], localIdx: number): Promise<void> {
    for (const j of this.jets) this.scene.remove(j.root, j.wake);
    this.jets = [];
    if (!this.jetProto) {
      const gltf = await this.loader.loadGLTF('assets/characters/jetski/jetski.glb');
      this.jetProto = gltf.scene;
    }
    const riders = await Promise.all(looks.map((l) => this.rider(l.def)));
    looks.forEach((look, i) => {
      const root = new THREE.Group();
      const tilt = new THREE.Group();
      root.add(tilt);
      const ski = this.jetProto!.clone(true);
      // full anisotropic filtering: decals and seat stitching stay crisp at grazing angles
      const aniso = this.maxAniso;
      const sharpen = (o: THREE.Object3D) =>
        o.traverse((m) => {
          const mat = (m as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (!mat) return;
          for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.emissiveMap]) if (t && t.anisotropy !== aniso) {
            t.anisotropy = aniso;
            t.needsUpdate = true;
          }
        });
      sharpen(ski);
      if (riders[i]) sharpen(riders[i]!.model);
      ski.scale.setScalar(JET_SCALE);
      // sit the hull a little into the water
      ski.position.y = -0.28;
      tilt.add(ski);
      // a whip flag at the stern in the racer's colour, so the two jetskis are easy to tell apart
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 1.9, 6), new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.5 }));
      pole.position.set(0.42, 1.45, -1.25);
      pole.rotation.x = -0.14;
      const flagGeo = new THREE.BufferGeometry();
      flagGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0.28, 0, 0, -0.28, 0, 0, 0, -0.78]), 3));
      flagGeo.computeVertexNormals();
      const flag = new THREE.Mesh(flagGeo, new THREE.MeshBasicMaterial({ color: look.color, side: THREE.DoubleSide }));
      flag.position.set(0.42, 2.1, -1.36);
      tilt.add(pole, flag);
      const rider = riders[i];
      if (rider) tilt.add(rider.model);
      // boost flame at the stern
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.6, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0x9dff3a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      flame.rotation.x = -Math.PI / 2;
      flame.position.set(0, 0.45, -2.6);
      flame.visible = false;
      tilt.add(flame);
      // the red tail light on the back of the seat (as on the reference jetski), with a soft glow
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.03), new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false }));
      tail.position.set(0, 0.78, -1.36);
      tail.rotation.x = -0.35;
      const glowTex = canvasTex(64, 64, (c) => {
        const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, 'rgba(255,80,60,1)');
        g.addColorStop(0.35, 'rgba(255,40,30,0.45)');
        g.addColorStop(1, 'rgba(255,0,0,0)');
        c.fillStyle = g;
        c.fillRect(0, 0, 64, 64);
      });
      const tailGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff3a2a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      tailGlow.scale.set(0.9, 0.45, 1);
      tailGlow.position.set(0, 0.79, -1.39);
      tilt.add(tail, tailGlow);
      // wake ribbon on the water behind the jetski
      const WN = 40;
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(WN * 2 * 3), 3));
      wg.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(WN * 2), 1));
      // across the ribbon (-1 left edge .. 1 right edge) and along it (0 at the stern .. 1 at the tail)
      const side = new Float32Array(WN * 2 * 2);
      for (let s = 0; s < WN; s++) side.set([-1, s / (WN - 1), 1, s / (WN - 1)], s * 4);
      wg.setAttribute('side', new THREE.BufferAttribute(side, 2));
      const idx: number[] = [];
      for (let s = 0; s < WN - 1; s++) idx.push(s * 2, s * 2 + 1, s * 2 + 2, s * 2 + 1, s * 2 + 3, s * 2 + 2);
      wg.setIndex(idx);
      const wake = new THREE.Mesh(
        wg,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          vertexShader: 'attribute float alpha; attribute vec2 side; varying float vA; varying vec2 vS; varying vec2 vW; void main(){ vA = alpha; vS = side; vW = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          // a V of foam: two bright ragged lines along the edges, and churned white water close behind the stern
          uniforms: { uWakeAmt: this.wakeAmt },
          fragmentShader: `uniform float uWakeAmt; varying float vA; varying vec2 vS; varying vec2 vW;
            float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
              return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
            void main(){
              float u = abs(vS.x);
              // streaks running along the wake, churning as they spread out behind the hull
              vec2 q = vec2(vS.x * 3.0, vS.y * 9.0) + vW * 0.35;
              float n = noise(q * 2.2) * 0.55 + noise(vW * 2.6) * 0.45;
              float streak = smoothstep(0.42, 0.78, noise(vec2(vS.x * 7.0, vW.x * 0.6 + vW.y * 0.6)));
              float edge = smoothstep(0.55, 0.85, u) * (1.0 - smoothstep(0.9, 1.0, u));
              float core = (1.0 - smoothstep(0.0, 0.6, u)) * max(0.0, 1.0 - vS.y * 4.0);
              float a = edge * smoothstep(0.35, 0.7, n) * 0.95 + core * (0.25 + streak * 0.55) * smoothstep(0.3, 0.6, n) + streak * 0.18 * (1.0 - u);
              gl_FragColor = vec4(0.95, 1.0, 1.0, clamp(a * vA * uWakeAmt, 0.0, 0.85));
            }`,
        }),
      );
      wake.frustumCulled = false;
      wake.layers.set(NO_MIRROR);
      // name tag over the other racers
      let tag: THREE.Sprite | null = null;
      if (i !== localIdx) {
        const tex = canvasTex(256, 64, (c) => {
          c.font = 'italic 900 34px sans-serif';
          c.textAlign = 'center';
          c.lineWidth = 7;
          c.strokeStyle = '#000';
          c.strokeText(look.name.slice(0, 14), 128, 44);
          c.fillStyle = look.color;
          c.fillText(look.name.slice(0, 14), 128, 44);
        });
        tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
        tag.scale.set(3.8, 0.95, 1);
        tag.position.y = 3.7;
        tag.renderOrder = 20;
        tag.layers.set(NO_MIRROR);
        root.add(tag);
      }
      this.scene.add(root, wake);
      this.jets.push({ root, tilt, rider, wake, wakePts: [], flame, tag, pitch: 0, roll: 0, lastSpeed: 0, y: 0, vy: 0, air: 0, seeded: false, lastIdx: -1 });
    });
  }

  /* ------------------------------------------------------------------- frame */

  private drop(pos: THREE.Vector3, vel: THREE.Vector3, life: number, size: number): void {
    const d = this.drops.find((x) => !x.alive);
    if (!d) return;
    d.alive = true;
    d.pos.copy(pos);
    d.vel.copy(vel);
    d.life = d.max = life;
    d.size = size;
  }

  /** A burst of spray (wall or jetski bump, crossing the line). */
  splash(x: number, z: number, power = 1, shake = true): void {
    for (let i = 0; i < 26 * power; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 2 + Math.random() * 7 * power;
      this.drop(new THREE.Vector3(x, 0.3, z), new THREE.Vector3(Math.cos(a) * s, 3 + Math.random() * 7 * power, Math.sin(a) * s), 0.7 + Math.random() * 0.5, 0.5 + Math.random() * 0.6);
    }
    if (shake) this.camShake = Math.max(this.camShake, 0.25 * power);
  }

  private placeJet(v: JetView, j: Jet, dt: number): void {
    const sp = speedOf(j);
    const k = Math.min(1, sp / PHYS.maxSpeed);
    const fx0 = Math.sin(j.h);
    const fz0 = Math.cos(j.h);
    const surf = swell(j.x, j.z, this.time);
    // ride the swell: follow the surface going up, and leave it for a short hop when it drops away
    // faster than gravity can pull the hull down (at speed, over a crest)
    if (!v.seeded) {
      v.y = surf;
      v.seeded = true;
    }
    // jump ramps: crossing one at speed throws the jetski up off its lip (every racer, local or not)
    const t = this.track;
    if (t && t.ramps.length && v.lastIdx >= 0 && v.air === 0) {
      for (const r of t.ramps) {
        const before = wrapDiff(t, v.lastIdx, r.i);
        const after = wrapDiff(t, r.i, j.idx);
        if (before > 0 && after >= 0 && after < 6) {
          const off = (j.x - t.xs[r.i]) * t.tz[r.i] - (j.z - t.zs[r.i]) * t.tx[r.i];
          if (Math.abs(off - r.d) <= RAMP_HALF && sp > 10) {
            v.y = surf + 1.9;
            v.vy = 4 + sp * 0.2;
            v.air = 0.001;
            this.splash(j.x, j.z, 0.6, false);
          }
        }
      }
    }
    v.lastIdx = j.idx;
    const wasAir = v.air;
    if (v.y <= surf + 0.02) {
      v.vy = Math.min(7, (surf - v.y) / Math.max(dt, 1e-3));
      v.y = surf;
      if (wasAir > 0.22) {
        this.splash(j.x, j.z, Math.min(1.2, 0.4 + wasAir * 1.4), false);
        this.onLand?.(this.jets.indexOf(v), Math.min(1, wasAir));
      }
      v.air = 0;
    } else {
      v.vy -= 24 * dt;
      v.y = Math.max(surf, Math.min(surf + 7, v.y + v.vy * dt));
      v.air += dt;
    }
    const y = v.y;
    v.root.position.set(j.x, y, j.z);
    v.root.rotation.y = j.h;
    // the hull lies along the wave face (nose up climbing a swell), lifts under power, dips on braking
    const slopeF = (swell(j.x + fx0 * 1.6, j.z + fz0 * 1.6, this.time) - swell(j.x - fx0 * 1.6, j.z - fz0 * 1.6, this.time)) / 3.2;
    const slopeR = (swell(j.x + fz0 * 0.8, j.z - fx0 * 0.8, this.time) - swell(j.x - fz0 * 0.8, j.z + fx0 * 0.8, this.time)) / 1.6;
    const acc = (sp - v.lastSpeed) / Math.max(dt, 1e-3);
    v.lastSpeed = sp;
    const want = -Math.atan(slopeF) * (v.air > 0 ? 0.3 : 1) - 0.03 - k * 0.06 - (j.boosting ? 0.06 : 0) - Math.max(-0.08, Math.min(0.08, acc * 0.004)) + (v.air > 0 ? 0.1 : 0);
    v.pitch += (want - v.pitch) * Math.min(1, dt * 7);
    v.roll += (Math.atan(slopeR) * (v.air > 0 ? 0.2 : 0.8) - v.roll) * Math.min(1, dt * 6);
    v.tilt.rotation.set(v.pitch, 0, -j.lean * 0.5 - v.roll);
    v.flame.visible = j.boosting;
    if (j.boosting) v.flame.scale.set(1 + Math.random() * 0.25, 0.8 + Math.random() * 0.6, 1 + Math.random() * 0.25);
    // rider
    if (v.rider) {
      const { quats, hipsPos } = evaluatePose(v.rider.rig, ridePose(j.lean, j.steer, j.boosting ? 1 : k * 0.35), false);
      for (const [name, q] of quats) v.rider.rig.bones.get(name)?.quaternion.copy(q);
      const hips = v.rider.rig.bones.get('Hips');
      if (hips) {
        hips.position.copy(hipsPos);
        // slide the whole model so the hips rest on the seat
        v.rider.model.position.set(0, 0, 0);
        v.rider.model.updateMatrixWorld(true);
        const hw = hips.getWorldPosition(new THREE.Vector3());
        v.tilt.worldToLocal(hw);
        v.rider.model.position.set(SEAT.x - hw.x, SEAT.y - hw.y + 0.08, SEAT.z - hw.z);
      }
      // hands on the grips: two-bone IK onto the handlebar, elbows bent out and down
      const rig = v.rider.rig.bones;
      v.rider.model.updateMatrixWorld(true);
      const down = new THREE.Vector3(0, -1, 0).transformDirection(v.tilt.matrixWorld);
      for (const [side, grip] of [['L', GRIP_L], ['R', GRIP_R]] as const) {
        const up = rig.get(`UpperArm_${side}`);
        const lo = rig.get(`LowerArm_${side}`);
        const hand = rig.get(`Hand_${side}`);
        if (!up || !lo || !hand) continue;
        const target = v.tilt.localToWorld(grip.clone().add(new THREE.Vector3(0, 0, side === 'L' ? j.steer * 0.04 : -j.steer * 0.04)));
        const out = new THREE.Vector3(side === 'L' ? 1 : -1, 0, 0).transformDirection(v.tilt.matrixWorld);
        reachArm(up, lo, hand, target, out.multiplyScalar(0.8).add(down.clone().multiplyScalar(0.6)));
      }
    }
    // spray from the stern, more of it when turning hard or boosting
    const fx = Math.sin(j.h);
    const fz = Math.cos(j.h);
    const n = v.air > 0.05 ? 0 : Math.floor(k * (j.boosting ? 4 : 2) + Math.abs(j.lean) * 2 + Math.random());
    for (let i = 0; i < n; i++) {
      const side = Math.abs(j.lean) > 0.25 ? Math.sign(j.lean) : Math.random() < 0.5 ? -1 : 1;
      const back = 1.5 + Math.random() * 0.4;
      const p = new THREE.Vector3(j.x - fx * back + fz * side * 0.5, y + 0.2, j.z - fz * back - fx * side * 0.5);
      const out = 1.5 + Math.random() * 3 + Math.abs(j.lean) * 5;
      this.drop(p, new THREE.Vector3(-fx * sp * 0.25 + fz * side * out, 1.5 + Math.random() * 3.5 * (0.5 + k), -fz * sp * 0.25 - fx * side * out), 0.45 + Math.random() * 0.4, 0.35 + Math.random() * 0.45);
    }
    if (this.plumeOn && v.air <= 0.05) {
      const stern = new THREE.Vector3(j.x - fx * 1.55, y, j.z - fz * 1.55);
      this.plume.emit(stern, new THREE.Vector3(fx, 0, fz), new THREE.Vector3(fz, 0, -fx), new THREE.Vector3(j.vx, 0, j.vz), k, j.lean, j.boosting, dt);
    }
    // wake ribbon
    const last = v.wakePts[0];
    if (!last || Math.hypot(last.x - j.x, last.z - j.z) > 1.1) {
      v.wakePts.unshift({ x: j.x - fx * 1.4, z: j.z - fz * 1.4, w: 0.55 + k * 0.5 });
      if (v.wakePts.length > 40) v.wakePts.pop();
    }
    const pos = v.wake.geometry.attributes.position as THREE.BufferAttribute;
    const al = v.wake.geometry.attributes.alpha as THREE.BufferAttribute;
    for (let s = 0; s < 40; s++) {
      const a = v.wakePts[Math.min(s, v.wakePts.length - 1)] ?? { x: j.x, z: j.z, w: 0 };
      const b = v.wakePts[Math.min(s + 1, v.wakePts.length - 1)] ?? a;
      let dx = a.x - b.x;
      let dz = a.z - b.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const w = a.w * (1 + s * 0.1);
      const wy = swell(a.x, a.z, this.time) + 0.06;
      pos.setXYZ(s * 2, a.x + dz * w, wy, a.z - dx * w);
      pos.setXYZ(s * 2 + 1, a.x - dz * w, wy, a.z + dx * w);
      const fade = s < v.wakePts.length ? Math.pow(1 - s / 40, 1.7) * Math.min(1, k * 2.5) : 0;
      al.setX(s * 2, fade);
      al.setX(s * 2 + 1, fade);
    }
    pos.needsUpdate = al.needsUpdate = true;
  }

  /**
   * Draw one frame of a race from the local racer's seat.
   * @param mode intro = sweeping shot during the countdown; finish = slow orbit once the racer is home
   */
  update(race: Race, localIdx: number, dt: number, mode: 'intro' | 'race' | 'finish'): void {
    this.time += dt;
    race.jets.forEach((j, i) => this.jets[i] && this.placeJet(this.jets[i], j, dt));
    // everything afloat bobs on the swell
    if (this.buoys) {
      const m4 = new THREE.Matrix4();
      const bq = this.buoyQuat;
      const bs = this.buoyScale;
      const at = new THREE.Vector3();
      this.buoyBase.forEach((b, i) => {
        if (bq && bs) m4.compose(at.set(b.x, swell(b.x, b.z, this.time) + 0.22, b.z), bq[i], bs[i]);
        else m4.makeTranslation(b.x, swell(b.x, b.z, this.time) + 0.3, b.z);
        this.buoys!.setMatrixAt(i, m4);
      });
      this.buoys.instanceMatrix.needsUpdate = true;
    }
    for (const o of this.floats) {
      if (o.userData.base === undefined) o.userData.base = o.position.y;
      o.position.y = (o.userData.base as number) + swell(o.position.x, o.position.z, this.time);
    }
    // gates: the next one glows, passed ones go quiet
    const me = race.jets[localIdx];
    const next = me.cp % race.track.gates;
    this.gates.forEach((g, i) => {
      const on = i === next && !me.finished;
      g.glow.opacity = on ? (this.track?.theme === 'marina' ? 0.2 : 0.42) + Math.sin(this.time * 6) * 0.1 : 0;
    });
    // the arrow marks the local racer's next slalom buoy
    if (this.arrow && this.slalom.length) {
      const B = race.track.buoys.length;
      const nb = race.track.buoys[me.nb % B];
      const at = this.slalom[me.nb % B].position;
      this.arrow.visible = !me.finished;
      this.arrow.material = this.arrowMats[nb.kind === 'R' ? 0 : 1];
      // the texture points down and to the right (the rider's right, seen from behind): mirror it for L
      this.arrow.scale.set(nb.kind === 'R' ? 4.6 : -4.6, 4.6, 1);
      this.arrow.position.set(at.x, at.y + 5.4 + Math.sin(this.time * 5) * 0.35, at.z);
    }
    // spray
    const pos = this.dropGeo.attributes.position as THREE.BufferAttribute;
    const size = this.dropGeo.attributes.size as THREE.BufferAttribute;
    this.drops.forEach((d, i) => {
      if (d.alive) {
        d.life -= dt;
        d.vel.y -= 16 * dt;
        d.pos.addScaledVector(d.vel, dt);
        if (d.life <= 0 || d.pos.y < -0.3) d.alive = false;
      }
      pos.setXYZ(i, d.pos.x, d.pos.y, d.pos.z);
      size.setX(i, d.alive ? d.size * (d.life / d.max) : 0);
    });
    pos.needsUpdate = size.needsUpdate = true;

    // camera
    const sp = speedOf(me);
    const k = Math.min(1.3, sp / PHYS.maxSpeed);
    const y0 = this.jets[localIdx]?.y ?? swell(me.x, me.z, this.time);
    if (mode === 'race') {
      // chase: the camera's heading lags the jetski's, so it swings wide through turns
      let d = me.h - this.camYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.camYaw += d * Math.min(1, dt * (3.2 + k * 2));
      // (a little closer than before: the jetski and rider fill more of the screen)
      const dist = 6.3 - k * 0.6 + (me.boosting ? 1.2 : 0);
      const cx = me.x - Math.sin(this.camYaw) * dist + Math.cos(this.camYaw) * me.lean * 1.3;
      const cz = me.z - Math.cos(this.camYaw) * dist - Math.sin(this.camYaw) * me.lean * 1.3;
      // low behind the rider, but never under the wave the camera itself is over
      const want = new THREE.Vector3(cx, Math.max(y0 + 2.45 + k * 0.35, swell(cx, cz, this.time) + 1.5), cz);
      this.camPos.lerp(want, Math.min(1, dt * 9));
      this.fov += (62 + k * 9 + (me.boosting ? 14 : 0) - this.fov) * Math.min(1, dt * 4);
      this.blurAmt += ((this.plumeOn ? Math.max(0, k - 0.25) * 1.1 + (me.boosting ? 0.5 : 0) : 0) - this.blurAmt) * Math.min(1, dt * 5);
      this.camera.position.copy(this.camPos);
      if (this.camShake > 0) {
        this.camera.position.x += (Math.random() - 0.5) * this.camShake;
        this.camera.position.y += (Math.random() - 0.5) * this.camShake;
        this.camShake = Math.max(0, this.camShake - dt * 1.2);
      }
      this.camera.up.set(Math.cos(this.camYaw) * -me.lean * 0.1, 1, Math.sin(this.camYaw) * me.lean * 0.1);
      this.camera.lookAt(me.x + Math.sin(me.h) * 7, y0 + 1.5, me.z + Math.cos(me.h) * 7);
    } else {
      // intro: sweep from the front round to the chase position; finish: slow orbit
      const t = mode === 'intro' ? Math.min(1, race.frame / 170) : 0;
      const e = t * t * (3 - 2 * t);
      const ang = mode === 'intro' ? me.h + Math.PI * (1 - e) : me.h + Math.PI * 0.75 + this.time * 0.35;
      const dist = mode === 'intro' ? 15 - e * 6.4 : 9.5;
      const ht = mode === 'intro' ? 7 - e * 3.2 : 3.2;
      this.camPos.set(me.x - Math.sin(ang) * dist, y0 + ht, me.z - Math.cos(ang) * dist);
      this.camYaw = me.h;
      this.fov += ((mode === 'intro' ? 58 : 50) - this.fov) * Math.min(1, dt * 3);
      this.camera.position.copy(this.camPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(me.x + Math.sin(me.h) * 2 * e, y0 + 1.4, me.z + Math.cos(me.h) * 2 * e);
    }
    this.camera.fov = this.fov;
    if (this.debugCam) this.debugCam(this.camera, this.time);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.ocean.update(this.time, this.camera);
    this.sky.update(this.time, this.camera.position);
    this.motes.update(this.time, this.camera);
    this.marina?.update?.(this.time);
    this.plume.update(dt, (x, z) => swell(x, z, this.time));
    // the player's jetski: keep it clear of spray and sharp under the speed blur, and give it a
    // key light from the camera side (with the sun low ahead, it would be lit only from behind)
    const meAt = new THREE.Vector3(me.x, y0 + 1.0, me.z);
    this.plume.setFocus(this.camera, meAt);
    const sc = meAt.clone().project(this.camera);
    this.blur?.setCenter(sc.x * 0.5 + 0.5, sc.y * 0.5 + 0.5);
    this.keyLight.position.copy(this.camera.position).add(new THREE.Vector3(0, 3, 0));
    this.keyLight.target.position.copy(meAt);
  }

  /** Draw the frame: straight to the screen, or through the speed blur on the marina. */
  render(renderer: THREE.WebGLRenderer): void {
    if (this.blur && this.plumeOn) {
      this.blur.amount = Math.min(1, this.blurAmt);
      this.blur.render(renderer, this.scene, this.camera);
    } else renderer.render(this.scene, this.camera);
  }

  /** Draw the water's mirror image for this frame (call just before rendering the scene). */
  prerender(renderer: THREE.WebGLRenderer): void {
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    if (this.envDirty) this.bakeEnvironment(renderer);
    this.ocean.renderReflection(renderer, this.scene, this.camera);
  }

  /** Glass, paint and chrome reflect this course's own sky: bake it into an environment map once per course. */
  private envDirty = true;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private bakeEnvironment(renderer: THREE.WebGLRenderer): void {
    this.envDirty = false;
    const pm = new THREE.PMREMGenerator(renderer);
    const skyOnly = new THREE.Scene();
    const dome = new THREE.Mesh(this.sky.mesh.geometry, this.sky.mesh.material);
    skyOnly.add(dome);
    // a dark sea under the horizon, so nothing reflects sky from below
    const sea = new THREE.Mesh(new THREE.CircleGeometry(1700, 32), new THREE.MeshBasicMaterial({ color: this.track?.theme === 'marina' ? 0x10282a : 0x0c3f55 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -2;
    skyOnly.add(sea);
    const target = pm.fromScene(skyOnly, 0, 1, 3000);
    sea.geometry.dispose();
    (sea.material as THREE.Material).dispose();
    pm.dispose();
    this.envTarget?.dispose();
    this.envTarget = target;
    this.scene.environment = target.texture;
    this.scene.environmentIntensity = this.track?.theme === 'marina' ? 0.85 : 0.6;
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const d of this.disposables) d.dispose();
    this.isles?.dispose();
    this.marina?.dispose();
    this.envTarget?.dispose();
    this.ocean.dispose();
    this.sky.dispose();
    this.motes.dispose();
    this.plume.dispose();
    this.blur?.dispose();
    this.scene.clear();
  }
}
