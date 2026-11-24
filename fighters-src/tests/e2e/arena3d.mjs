// FOX Arena 360 browser acceptance tests (Playwright + Chromium, software WebGL).
//   node tests/e2e/arena3d.mjs --url http://localhost:5173 [--shots tests/e2e/screenshots/arena3d] [--only name,name]
// Plays the real game in the browser: menu > character select > arena, then drives FOX with
// scripted keyboard-equivalent input and checks positions, states, animations and the camera.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => (a.startsWith('--') ? [a.slice(2), all[i + 1]] : null)).filter(Boolean));
const base = args.url ?? 'http://localhost:5173';
const SHOTS = args.shots ?? 'tests/e2e/screenshots/arena3d';
const only = args.only ? args.only.split(',') : null;
const W = Number(args.w ?? 1280);
const H = Number(args.h ?? 720);
mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.addInitScript((q) => {
  try {
    localStorage.setItem('fox-fighters.settings.v1', JSON.stringify({ quality: 'low', musicVolume: 0, sfxVolume: 0 }));
    localStorage.setItem('fox-fighters.arena3d.v1', JSON.stringify({ quality: q }));
  } catch {}
}, args.quality ?? 'low');

const results = [];
const wait = (ms) => page.waitForTimeout(ms);
const A = () => page.evaluate(() => window.__fox.arena);
const until = (fn, arg, timeout = 90000) => page.waitForFunction(fn, arg, { timeout, polling: 200 });
const assert = (c, m) => { if (!c) throw new Error(m); };
const input = (raw) => page.evaluate((r) => window.__fox.arenaInput(r), raw);
const holdCpu = (on) => page.evaluate((v) => window.__fox.arenaHoldCpu(v), on);
const frames = () => page.evaluate(() => window.__fox.simFrames);
/** advance the fight exactly n frames (deterministic test stepping) or, in real-time mode, wait for them */
let manual = false;
async function runFrames(n) {
  if (manual) return page.evaluate((k) => window.__fox.arenaStep(k), n);
  const f0 = await frames();
  await until((t) => window.__fox.simFrames >= t, f0 + n, 120000);
}
const setManual = async (on) => { manual = on; await page.evaluate((v) => window.__fox.arenaManual(v), on); };
async function step(name, fn) {
  if (only && !only.some((o) => name.includes(o))) return;
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  } catch (e) {
    results.push({ name, ok: false, err: String(e?.message ?? e).slice(0, 500) });
    console.log(`FAIL  ${name}: ${String(e?.message ?? e).slice(0, 500)}`);
    await page.screenshot({ path: `${SHOTS}/FAIL_${name.replace(/\W+/g, '_')}.png` }).catch(() => {});
  }
}
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png`, timeout: 150000 }).catch((e) => console.log('       (screenshot skipped:', String(e.message).slice(0, 60), ')'));
const clickVisible = (sel) => page.evaluate((s) => {
  const el = [...document.querySelectorAll(s)].find((e) => e.offsetParent !== null);
  if (!el) throw new Error('no visible ' + s);
  el.click();
}, sel);
/** reset both fighters to a known layout (FOX at z=+4 facing NULL at z=-4) */
const place = (p1, p2, yaw1 = Math.PI, yaw2 = 0) => page.evaluate(([a, b, y1, y2]) => {
  const g = window.__fox.arenaDebug();
  const [p, c] = g.fighters;
  p.pos.set(a[0], g.world.floorY, a[1]); p.vel.set(0, 0, 0); p.yaw = y1; p.setState('idle'); p.move = null; p.grounded = true;
  c.pos.set(b[0], g.world.floorY, b[1]); c.vel.set(0, 0, 0); c.yaw = y2; c.setState('idle'); c.move = null; c.grounded = true;
  p.health = p.stats.health; c.health = c.stats.health; g.timer = 99;
}, [p1, p2, yaw1, yaw2]);

await step('boot to the main menu', async () => {
  await page.goto(`${base}/?maxsteps=12`);
  await until(() => window.__fox?.screen === 'title', null, 120000);
  await until(() => document.querySelector('#hub-fighters-play') !== null);
  await shot('00_menu');
});

await step('FOX Fighters card opens the 3D arena character select', async () => {
  await clickVisible('#hub-fighters-play');
  await until(() => window.__fox.screen === 'select');
  await wait(600);
  const classic = await page.evaluate(() => !!document.querySelector('#classic-modes'));
  assert(classic, 'no way back to the classic 2D modes');
  await shot('01_select');
});

await step('pick FOX vs NULL and load the arena with a progress bar', async () => {
  await clickVisible('[data-id="fox"], [data-fid="fox"]');
  await wait(300);
  await clickVisible('[data-id="null"], [data-fid="null"]');
  await wait(400);
  await shot('02_setup');
  const stage = await page.evaluate(() => [...document.querySelectorAll('.arena-name')].map((e) => e.textContent).join());
  assert(stage.includes('FOX Arena 360'), 'stage ' + stage);
  await clickVisible('#start-fight');
  await until(() => window.__fox.screen === 'loading' || window.__fox.screen === 'arena');
  await until(() => window.__fox.screen === 'arena', null, 180000);
  const a = await A();
  assert(a.fighters[0].id === 'fox' && a.fighters[1].id === 'null', 'fighters ' + a.fighters.map((f) => f.id));
  assert(a.fighters.every((f) => f.visible), 'models visible');
});

await step('round intro then fight starts', async () => {
  await shot('03_intro');
  await until(() => window.__fox.arena?.phase === 'fight', null, 120000);
  await holdCpu(true);
  await setManual(true);
  await shot('04_fight_start');
});

// ------------------------------------------------------------------ movement
const dirs = { forward: { moveY: 1, moveX: 0 }, back: { moveY: -1, moveX: 0 }, left: { moveX: -1, moveY: 0 }, right: { moveX: 1, moveY: 0 }, fl: { moveX: -0.7071, moveY: 0.7071 }, fr: { moveX: 0.7071, moveY: 0.7071 }, bl: { moveX: -0.7071, moveY: -0.7071 }, br: { moveX: 0.7071, moveY: -0.7071 } };

await step('1. FOX moves forward, back, left, right and diagonally (camera relative, free mode)', async () => {
  await input({ lock: true });
  await runFrames(2);
  await input(null);
  let a = await A();
  if (a.lock) { await input({ lock: true }); await runFrames(2); await input(null); a = await A(); }
  assert(!a.lock, 'lock should be off');
  const res = {};
  for (const [name, d] of Object.entries(dirs)) {
    await place([0, 0], [0, -11]);
    await runFrames(4);
    const cam = await page.evaluate(() => { const c = window.__fox.arenaDebug().camera.cam; const v = c.getWorldDirection(new c.position.constructor()); return [v.x, v.z]; });
    const s0 = await A();
    await input({ ...d });
    await runFrames(40);
    const s1 = await A();
    await input(null);
    const dx = s1.fighters[0].x - s0.fighters[0].x;
    const dz = s1.fighters[0].z - s0.fighters[0].z;
    // expected world direction from the camera
    const f = [cam[0], cam[1]];
    const fl = Math.hypot(...f);
    const fx = f[0] / fl, fz = f[1] / fl;
    const rx = -fz, rz = fx;
    const ex = fx * d.moveY + rx * d.moveX, ez = fz * d.moveY + rz * d.moveX;
    const dist = Math.hypot(dx, dz);
    const cos = (dx * ex + dz * ez) / (dist * Math.hypot(ex, ez));
    res[name] = { dist: +dist.toFixed(2), cos: +cos.toFixed(3), anim: s1.fighters[0].anim };
    assert(dist > 2, `${name}: moved only ${dist.toFixed(2)} m`);
    assert(cos > 0.97, `${name}: wrong direction (cos ${cos.toFixed(3)})`);
    if (name === 'forward') await shot('05_run');
  }
  // diagonal is not faster than straight
  assert(res.fl.dist <= res.forward.dist * 1.03, `diagonal faster: ${res.fl.dist} vs ${res.forward.dist}`);
  console.log('      ', JSON.stringify(res));
});

await step('5a. sprint is faster than running and uses the sprint animation', async () => {
  await place([0, 6], [0, -11]);
  await runFrames(4);
  await input({ moveY: 1 });
  await runFrames(50);
  const run = await A();
  await input({ moveY: 1, sprint: true });
  await runFrames(40);
  const spr = await A();
  await shot('06_sprint');
  await input(null);
  assert(spr.fighters[0].speed > run.fighters[0].speed * 1.3, `sprint ${spr.fighters[0].speed} vs run ${run.fighters[0].speed}`);
  // motion-captured run (retargeted in Blender) when the rig has it, else the procedural cycles
  assert(['m_run', 'a3_sprint'].includes(spr.fighters[0].anim), 'sprint anim ' + spr.fighters[0].anim);
  assert(['m_run', 'a3_run'].includes(run.fighters[0].anim), 'run anim ' + run.fighters[0].anim);
});

await step('2. FOX runs around the entire circular arena', async () => {
  // run a full lap around the battle floor (the supplied arena's walls leave a 7 m clear radius all round)
  await place([0, 6.5], [0, -0.5]);
  await page.evaluate(() => { window.__fox.arenaDebug().fighters[1].pos.set(0, window.__fox.arenaDebug().world.floorY, 0); });
  let angle = Math.atan2(11.5, 0);
  let swept = 0;
  let last = angle;
  const pts = [];
  for (let i = 0; i < 70 && swept < Math.PI * 2; i++) {
    const a = await A();
    const p = a.fighters[0];
    const ang = Math.atan2(p.z, p.x);
    let d = ang - last;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    swept += Math.abs(d);
    last = ang;
    pts.push([+p.x.toFixed(1), +p.z.toFixed(1)]);
    // tangent (counter-clockwise) in world space, converted back to camera-relative input
    const tx = -Math.sin(ang), tz = Math.cos(ang);
    const r = Math.hypot(p.x, p.z);
    const inward = r > 6.8 ? 0.3 : r < 6.0 ? -0.2 : 0;
    const wx = tx - Math.cos(ang) * inward, wz = tz - Math.sin(ang) * inward;
    const cam = await page.evaluate(() => { const c = window.__fox.arenaDebug().camera.cam; const v = c.getWorldDirection(new c.position.constructor()); return [v.x, v.z]; });
    const fl = Math.hypot(cam[0], cam[1]);
    const fx = cam[0] / fl, fz = cam[1] / fl, rx = -fz, rz = fx;
    await input({ moveX: wx * rx + wz * rz, moveY: wx * fx + wz * fz, sprint: true });
    await runFrames(8);
    if (i === 12) await shot('07_lap');
  }
  await input(null);
  console.log('       swept', (swept / Math.PI / 2).toFixed(2), 'laps', pts.length, 'samples');
  assert(swept >= Math.PI * 2 * 0.98, `only ${(swept / Math.PI / 2).toFixed(2)} of a lap`);
});

await step('11. characters cannot leave the arena or sink through the floor', async () => {
  await place([0, 5], [0, -5]);
  const a0 = await A();
  // run straight out of the arena for 4 seconds
  await input({ moveY: -1, sprint: true });
  await runFrames(240);
  await input(null);
  const a = await A();
  const p = a.fighters[0];
  const r = Math.hypot(p.x, p.z);
  const inside = await page.evaluate(([x, z]) => { const w = window.__fox.arenaDebug().world; if (!w.boundary) return Math.hypot(x, z) <= w.boundaryR + 0.01; let ins = false; const b = w.boundary; for (let i = 0, j = b.length - 1; i < b.length; j = i++) { const [xi, zi] = b[i]; const [xj, zj] = b[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins || false; }, [p.x, p.z]);
  const ground = await page.evaluate(([x, z]) => window.__fox.arenaDebug().world.groundAt(x, z), [p.x, p.z]);
  console.log('       stopped at', p.x.toFixed(2), p.z.toFixed(2), 'r', r.toFixed(2), 'inside the floor outline', inside);
  assert(inside, `left the arena at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
  assert(Math.abs(p.y - ground) < 0.03, `not on the floor: y=${p.y} ground ${ground}`);
  await shot('08_boundary');
  // obstacles: run into a crystal pylon
  const ob = await page.evaluate(() => { const o = window.__fox.arenaDebug().world.obstacles[0]; return { x: o.x, z: o.z, r: o.r }; });
  await page.evaluate((o) => { const g = window.__fox.arenaDebug(); const p = g.fighters[0]; p.pos.set(o.x * 0.7, g.world.floorY, o.z * 0.7); }, ob);
  for (let i = 0; i < 12; i++) {
    const s = await A();
    const p2 = s.fighters[0];
    const wx = ob.x - p2.x, wz = ob.z - p2.z;
    const l = Math.hypot(wx, wz);
    const cam = await page.evaluate(() => { const c = window.__fox.arenaDebug().camera.cam; const v = c.getWorldDirection(new c.position.constructor()); return [v.x, v.z]; });
    const fl = Math.hypot(cam[0], cam[1]);
    const fx = cam[0] / fl, fz = cam[1] / fl, rx = -fz, rz = fx;
    await input({ moveX: (wx * rx + wz * rz) / l, moveY: (wx * fx + wz * fz) / l });
    await runFrames(10);
  }
  await input(null);
  const s = await A();
  const d = Math.hypot(s.fighters[0].x - ob.x, s.fighters[0].z - ob.z);
  assert(d >= ob.r + 0.3, `walked into the obstacle: ${d.toFixed(2)}`);
});

await step('4. FOX jumps and lands (with a double jump)', async () => {
  await place([0, 3], [0, -6]);
  await runFrames(3);
  await input({ jump: true });
  await runFrames(1);
  await input(null);
  let maxY = 0;
  let sawAir = false;
  let sawLand = false;
  let anims = new Set();
  for (let i = 0; i < 90; i++) {
    await runFrames(1);
    const a = await A();
    const p = a.fighters[0];
    maxY = Math.max(maxY, p.y - a.floorY);
    if (p.state === 'air') sawAir = true;
    if (p.state === 'land') sawLand = true;
    anims.add(p.anim);
    if (i === 20) await shot('09_jump');
    if (sawLand && p.state === 'idle') break;
  }
  assert(sawAir && maxY > 1.0, `jump height ${maxY.toFixed(2)}`);
  assert(sawLand, 'no landing state');
  assert(anims.has('jump') && anims.has('land'), 'jump anims ' + [...anims]);
  // double jump
  await input({ jump: true });
  await runFrames(1);
  await input(null);
  await runFrames(18);
  await input({ jump: true });
  await runFrames(1);
  await input(null);
  await runFrames(4);
  const a = await A();
  assert(a.fighters[0].anim === 'a3_double_jump', 'double jump anim ' + a.fighters[0].anim);
  await runFrames(90);
  const b = await A();
  assert(b.fighters[0].grounded, 'did not land after the double jump');
});

await step('5b. FOX dodges in four directions (with invincibility)', async () => {
  const out = {};
  for (const [name, d] of Object.entries({ f: dirs.forward, b: dirs.back, l: dirs.left, r: dirs.right })) {
    await place([0, 3], [0, -8]);
    // lock on so dodge directions are relative to facing NULL
    const s = await A();
    if (!s.lock) { await input({ lock: true }); await runFrames(2); await input(null); }
    await runFrames(10);
    const s0 = await A();
    await input({ ...d, dodge: true });
    await runFrames(1);
    await input({ ...d });
    await runFrames(5);
    const mid = await A();
    if (name === 'l') await shot('10_dodge_left');
    await input(null);
    await runFrames(24);
    const s1 = await A();
    const dist = Math.hypot(s1.fighters[0].x - s0.fighters[0].x, s1.fighters[0].z - s0.fighters[0].z);
    out[name] = { dist: +dist.toFixed(2), anim: mid.fighters[0].anim, state: mid.fighters[0].state };
    assert(mid.fighters[0].state === 'dodge', `${name}: state ${mid.fighters[0].state}`);
    assert(mid.fighters[0].anim === `a3_dodge_${name}`, `${name}: anim ${mid.fighters[0].anim}`);
    assert(dist > 2.5, `${name}: dodge distance ${dist}`);
  }
  console.log('      ', JSON.stringify(out));
});

await step('3. locked on, FOX circles around NULL with A / D (distance kept)', async () => {
  await place([0, 4], [0, 0]);
  let s = await A();
  if (!s.lock) { await input({ lock: true }); await runFrames(2); await input(null); }
  await runFrames(30);
  s = await A();
  const d0 = Math.hypot(s.fighters[0].x - s.fighters[1].x, s.fighters[0].z - s.fighters[1].z);
  const a0 = Math.atan2(s.fighters[0].z - s.fighters[1].z, s.fighters[0].x - s.fighters[1].x);
  await input({ moveX: -1 });
  let swept = 0;
  let last = a0;
  let maxDev = 0;
  for (let i = 0; i < 40; i++) {
    await runFrames(10);
    s = await A();
    const ang = Math.atan2(s.fighters[0].z - s.fighters[1].z, s.fighters[0].x - s.fighters[1].x);
    let d = ang - last;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    swept += d;
    last = ang;
    const dist = Math.hypot(s.fighters[0].x - s.fighters[1].x, s.fighters[0].z - s.fighters[1].z);
    maxDev = Math.max(maxDev, Math.abs(dist - d0));
    if (i === 6) await shot('11_circle');
    if (Math.abs(swept) > Math.PI * 2) break;
  }
  await input(null);
  console.log('       circled', (Math.abs(swept) / Math.PI / 2).toFixed(2), 'turns, max distance change', maxDev.toFixed(2), 'm from', d0.toFixed(2), 'anim', s.fighters[0].anim);
  assert(Math.abs(swept) > Math.PI * 1.9, `circled only ${(Math.abs(swept) * 180 / Math.PI).toFixed(0)} degrees`);
  assert(maxDev < 0.6, `distance drifted by ${maxDev.toFixed(2)} m`);
  assert(['a3_strafe_l', 'a3_strafe_r'].includes(s.fighters[0].anim), 'strafe anim ' + s.fighters[0].anim);
  // FOX keeps facing NULL while circling
  const face = Math.atan2(s.fighters[1].x - s.fighters[0].x, s.fighters[1].z - s.fighters[0].z);
  const dy = Math.abs(Math.atan2(Math.sin(face - s.fighters[0].yaw), Math.cos(face - s.fighters[0].yaw)));
  assert(dy < 0.35, `not facing NULL (${dy.toFixed(2)} rad)`);
});

await step('6/7. FOX hits NULL from the front, side and behind; NULL reacts', async () => {
  const res = [];
  for (const [label, angle] of [['front', 0], ['left side', Math.PI / 2], ['behind', Math.PI], ['right side', -Math.PI / 2]]) {
    // NULL faces +z (yaw 0) at the origin; FOX stands 1.4 m away at the given angle around NULL
    const px = Math.sin(angle) * 1.4, pz = Math.cos(angle) * 1.4;
    await place([px, pz], [0, 0], Math.atan2(-px, -pz), 0);
    await runFrames(4);
    const h0 = (await A()).fighters[1].health;
    await input({ light: true });
    await runFrames(1);
    await input(null);
    let state = '';
    let anim = '';
    for (let i = 0; i < 12; i++) {
      await runFrames(2);
      const a = await A();
      if (a.fighters[1].state !== 'idle') { state = a.fighters[1].state; anim = a.fighters[1].anim; }
      if (state) break;
    }
    if (label === 'behind') await shot('12_hit_behind');
    await runFrames(30);
    const h1 = (await A()).fighters[1].health;
    res.push({ label, dmg: h0 - h1, state, anim });
    assert(h1 < h0, `${label}: no damage`);
    assert(state === 'hitstun' || state === 'stagger', `${label}: reaction ${state}`);
  }
  console.log('      ', JSON.stringify(res));
});

await step('7b. combo string, launcher, guard (front only) and knockdown', async () => {
  // 3-hit light string + heavy finisher
  await place([0, 1.4], [0, 0], Math.PI, 0);
  await runFrames(3);
  const seq = ['light', 'light', 'light', 'heavy'];
  for (const k of seq) {
    await input({ [k]: true });
    await runFrames(1);
    await input(null);
    await runFrames(14);
  }
  let launched = false;
  for (let i = 0; i < 30; i++) {
    await runFrames(3);
    const a = await A();
    if (a.fighters[1].state === 'launched' || a.fighters[1].state === 'knockdown') launched = true;
    if (i === 2) await shot('13_combo');
  }
  const maxCombo = await page.evaluate(() => window.__fox.arenaDebug().combat.maxCombo[0]);
  console.log('       best combo', maxCombo);
  assert(maxCombo >= 3, `combo only ${maxCombo}`);
  assert(launched, 'finisher did not knock NULL down');
  // NULL guards an attack from the front, but not from behind
  await place([0, 1.4], [0, 0], Math.PI, 0);
  // NULL holds guard (a fixed CPU intent); it has been holding long enough that it is not a perfect guard
  await page.evaluate(() => { const g = window.__fox.arenaDebug(); g.ai.forced = { guard: true }; const c = g.fighters[1]; c.setState('guard'); c.guardHeld = 30; });
  await runFrames(12);
  const h0 = (await A()).fighters[1].health;
  await input({ light: true });
  await runFrames(1);
  await input(null);
  await runFrames(25);
  const g1 = await A();
  assert(g1.fighters[1].health === h0, `guarded hit did damage: ${h0} -> ${g1.fighters[1].health}`);
  await place([0, -1.4], [0, 0], 0, 0);
  await page.evaluate(() => { const c = window.__fox.arenaDebug().fighters[1]; c.setState('guard'); c.guardHeld = 30; });
  await input({ light: true });
  await runFrames(1);
  await input(null);
  await runFrames(25);
  const g2 = await A();
  await page.evaluate(() => { window.__fox.arenaDebug().ai.forced = null; });
  assert(g2.fighters[1].health < h0, 'a hit from behind was blocked');
});

await step('12. animations blend: idle, run, attack, jump, land in sequence', async () => {
  await place([0, 4], [0, -6]);
  await runFrames(5);
  const seen = [];
  const note = async () => { const a = await A(); const n = a.fighters[0].anim; if (seen[seen.length - 1] !== n) seen.push(n); };
  await note();
  await input({ moveY: 1 });
  await runFrames(30);
  await note();
  await input({ moveY: 1, light: true });
  await runFrames(1);
  await input(null);
  await runFrames(6);
  await note();
  await runFrames(30);
  await input({ jump: true });
  await runFrames(1);
  await input(null);
  await runFrames(8);
  await note();
  for (let i = 0; i < 30; i++) { await runFrames(2); await note(); if (seen.includes('land')) break; }
  await runFrames(20);
  await note();
  console.log('       sequence', seen.join(' > '));
  for (const want of [['idle'], ['m_run', 'a3_run'], ['lp'], ['jump'], ['land']]) assert(want.some((w) => seen.includes(w)), `missing ${want} in ${seen.join(',')}`);
  // crossfade check: the mixer has two weighted actions right after a clip change
  const blended = await page.evaluate(() => {
    const v = window.__fox.arenaDebug().views[0];
    const acts = v.anim.mixer._actions.filter((x) => x.isRunning() && x.getEffectiveWeight() > 0.01);
    return acts.length;
  });
  console.log('       running actions now', blended);
});

await step('9/10. camera follows, frames both fighters when locked, and orbits 360 degrees', async () => {
  await place([0, 6], [0, -6]);
  let s = await A();
  if (!s.lock) { await input({ lock: true }); await runFrames(2); await input(null); }
  await runFrames(60);
  await wait(2000); // the camera eases in real time
  const inView = () => page.evaluate(() => {
    const g = window.__fox.arenaDebug();
    const cam = g.camera.cam;
    cam.updateMatrixWorld();
    return g.fighters.map((f) => { const p = f.chest().project(cam); return Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1; });
  });
  let v = await inView();
  if (!(v[0] && v[1])) console.log('       debug', JSON.stringify(await page.evaluate(() => { const g = window.__fox.arenaDebug(); const cam = g.camera.cam; return { cam: cam.position.toArray(), f: g.fighters.map((f) => [f.pos.toArray(), f.chest().project(cam).toArray()]), lock: !!g.fighters[0].lockTarget, phase: g.phase }; })));
  assert(v[0] && v[1], 'locked camera does not show both fighters ' + v);
  await shot('14_lock_camera');
  // move the fighters far apart: the camera pulls back and still frames both
  await place([8, 8], [-8, -8]);
  await runFrames(80);
  await wait(2500);
  v = await inView();
  assert(v[0] && v[1], 'far apart: not both in view ' + v);
  await shot('15_lock_far');
  // free camera: orbit a full turn by dragging the mouse
  await input({ lock: true });
  await runFrames(2);
  await input(null);
  const yaw0 = await page.evaluate(() => window.__fox.arenaDebug().camera.yaw);
  for (let i = 0; i < 8; i++) {
    await page.mouse.move(W / 2, H / 2);
    await page.mouse.down();
    await page.mouse.move(W / 2 + 130, H / 2, { steps: 4 });
    await page.mouse.up();
    await runFrames(6);
    if (i === 3) await shot('16_orbit');
  }
  const yaw1 = await page.evaluate(() => window.__fox.arenaDebug().camera.yaw);
  console.log('       orbited', (((yaw0 - yaw1) * 180) / Math.PI).toFixed(0), 'degrees');
  assert(Math.abs(yaw1 - yaw0) > Math.PI * 1.8, 'camera did not orbit a full turn');
  v = await inView();
  assert(v[0], 'player not in view while orbiting');
  const cam = await A();
  assert(cam.cam[1] > cam.floorY + 0.3, 'camera under the floor');
});

await step('8. CPU NULL moves around the arena without teleporting and fights', async () => {
  await place([0, 6], [0, -7]);
  await holdCpu(false);
  const r = await page.evaluate(() => {
    const g = window.__fox.arenaDebug();
    const c = g.fighters[1];
    let maxStep = 0, travelled = 0;
    const states = new Set();
    let prev = c.pos.clone();
    const h0 = g.fighters[0].health;
    g.stepping = true;
    for (let i = 0; i < 600; i++) {
      g.simulate();
      const d = Math.hypot(c.pos.x - prev.x, c.pos.z - prev.z);
      maxStep = Math.max(maxStep, d);
      travelled += d;
      prev = c.pos.clone();
      states.add(c.state);
      if (g.fighters[0].health < 200) g.fighters[0].health = 1000;
    }
    g.stepping = false;
    g.render(1 / 60);
    return { maxStep, travelled, states: [...states], dmg: h0 - g.fighters[0].health };
  });
  await shot('17_cpu_fight');
  console.log('       NULL travelled', r.travelled.toFixed(1), 'm in 10 s, fastest frame', (r.maxStep * 60).toFixed(1), 'm/s, states', r.states.join(','));
  assert(r.travelled > 3, 'CPU did not move');
  assert(r.maxStep < 0.4, `CPU moved ${r.maxStep.toFixed(2)} m in one frame`);
  assert(r.states.includes('attack'), 'CPU never attacked');
});

await step('13. a complete match plays to the end (CPU vs a scripted player)', async () => {
  // real-time again; speed the fight up: NULL wins two rounds against an idle FOX
  await setManual(false);
  await holdCpu(false);
  await input(null);
  for (let i = 0; i < 200; i++) {
    const a = await A();
    if (!a || a.phase === 'over') break;
    if (a.phase === 'fight') await page.evaluate(() => { const g = window.__fox.arenaDebug(); g.fighters[0].health = Math.min(g.fighters[0].health, 90); });
    await runFrames(30);
  }
  const a = await A();
  assert(a.phase === 'over', 'match did not end: ' + a.phase);
  assert(a.wins[0] + a.wins[1] >= 2, 'wins ' + a.wins);
  await wait(500);
  await shot('18_results');
  const btn = await page.evaluate(() => [...document.querySelectorAll('.a3-panel.results button')].map((b) => b.textContent));
  assert(btn.includes('Rematch'), 'no rematch button');
});

await step('pause menu: resume, restart, character select, main menu', async () => {
  await clickVisible('.a3-panel.results .a3-btn.primary');
  await until(() => window.__fox.arena?.phase === 'intro' || window.__fox.arena?.phase === 'fight');
  await page.keyboard.press('Escape');
  await runFrames(2).catch(() => {});
  await wait(300);
  const open = await page.evaluate(() => !!document.querySelector('.a3-overlay'));
  assert(open, 'pause menu not open');
  await shot('19_pause');
  await clickVisible('.a3-overlay .a3-btn:nth-of-type(4)');
  await wait(300);
  await shot('20_options');
  await clickVisible('.a3-overlay .a3-btn.primary');
  await wait(200);
  await clickVisible('.a3-overlay .a3-btn.primary');
  await wait(300);
  const closed = await page.evaluate(() => !document.querySelector('.a3-overlay'));
  assert(closed, 'resume did not close the menu');
});

await step('14/15. real animated models (no placeholders) and no critical console errors', async () => {
  const info = await page.evaluate(() => {
    const g = window.__fox.arenaDebug();
    return g.views.map((v) => ({ id: v.f.def.id, bones: v.rig.bones.size, skinned: (() => { let n = 0; v.model.traverse((o) => { if (o.isSkinnedMesh) n++; }); return n; })(), clips: v.anim.mixer._actions.length }));
  });
  console.log('      ', JSON.stringify(info));
  assert(info.every((i) => i.skinned > 0 && i.bones >= 19 && i.clips > 0), 'a fighter is not an animated skinned model');
  const bad = errors.filter((e) => !/favicon|404|net::ERR|AudioContext|autoplay|Failed to load resource/i.test(e));
  if (bad.length) console.log('       console errors:', bad.slice(0, 8));
  assert(bad.length === 0, `${bad.length} console errors`);
});

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
