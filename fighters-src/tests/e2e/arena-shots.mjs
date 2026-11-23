// Screenshots of the 3D arena from several angles (visual review).
//   node tests/e2e/arena-shots.mjs --url http://localhost:5173 [--quality high] [--out dir]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => (a.startsWith('--') ? [a.slice(2), all[i + 1]] : null)).filter(Boolean));
const base = args.url ?? 'http://localhost:5173';
const OUT = args.out ?? 'tests/e2e/screenshots/arena-look';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: Number(args.w ?? 1280), height: Number(args.h ?? 720) } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.addInitScript((q) => { localStorage.setItem('fox-fighters.settings.v1', JSON.stringify({ quality: 'low', musicVolume: 0, sfxVolume: 0 })); localStorage.setItem('fox-fighters.arena3d.v1', JSON.stringify({ quality: q })); }, args.quality ?? 'high');
await page.goto(`${base}/?maxsteps=4`);
await page.waitForFunction(() => window.__fox?.screen === 'title', null, { timeout: 120000 });
const click = (s) => page.evaluate((sel) => [...document.querySelectorAll(sel)].find((e) => e.offsetParent !== null).click(), s);
await click('#hub-fighters-play');
await page.waitForFunction(() => window.__fox.screen === 'select');
await page.waitForTimeout(500);
await click(`[data-id="${args.p1 ?? 'fox'}"], [data-fid="${args.p1 ?? 'fox'}"]`);
await page.waitForTimeout(300);
await click(`[data-id="${args.p2 ?? 'null'}"], [data-fid="${args.p2 ?? 'null'}"]`);
await page.waitForTimeout(300);
await click('#start-fight');
await page.waitForFunction(() => window.__fox.screen === 'arena', null, { timeout: 240000 });
await page.waitForFunction(() => window.__fox.arena?.phase === 'fight', null, { timeout: 240000 });
await page.evaluate(() => { window.__fox.arenaHoldCpu(true); window.__fox.arenaManual(true); document.querySelector('.a3-hint')?.remove(); });
if (args.nohud) await page.evaluate(() => { const e = document.querySelector('.a3-hud'); if (e) e.style.display = 'none'; });
const views = JSON.parse(args.views ?? '[["castle",0,0.3,7],["side",1.6,0.25,7],["back",3.14,0.3,7],["high",0.7,0.85,12],["close",0.4,0.12,3.6]]');
for (const [name, yawOff, pitch, dist] of views) {
  await page.evaluate(([y, p, d]) => {
    const g = window.__fox.arenaDebug();
    const [a, b] = g.fighters;
    a.pos.set(0, g.world.floorY, 3.2); a.yaw = Math.PI; a.setState('idle');
    b.pos.set(0, g.world.floorY, -0.8); b.yaw = 0; b.setState('idle');
    a.lockTarget = null;
    g.camera.yaw = y; g.camera.pitch = p; g.camera.dist = d; g.camera.snap();
    window.__fox.arenaStep(30);
  }, [yawOff, pitch, dist]);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 180000 });
  console.log('shot', name);
}
if (args.anim) {
  // FOX running, NULL hit
  await page.evaluate(() => { window.__fox.arenaInput({ moveY: 1 }); window.__fox.arenaStep(40); });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/run.png`, timeout: 180000 });
}
console.log('errors', errs.slice(0, 5));
await browser.close();
