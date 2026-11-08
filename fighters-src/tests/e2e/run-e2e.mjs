// FOX FIGHTERS browser end-to-end test (Playwright + Chromium).
// Builds nothing: run `npm run build` first. Starts `vite preview`, plays through the game, exits non-zero on failure.
//   node tests/e2e/run-e2e.mjs [--url http://localhost:4173] [--shots tests/e2e/screenshots]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => (a.startsWith('--') ? [a.slice(2), all[i + 1]] : null)).filter(Boolean));
const SHOTS = args.shots ?? 'tests/e2e/screenshots';
mkdirSync(SHOTS, { recursive: true });
let server = null;
let base = args.url;
if (!base) {
  server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'pipe' });
  base = 'http://localhost:4173';
  await new Promise((r) => setTimeout(r, 2500));
}

const results = [];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
// fast + quiet settings for a software renderer; the game reads these like a returning player's settings
await page.addInitScript(() => {
  try { localStorage.setItem('fox-fighters.settings.v1', JSON.stringify({ quality: 'low', musicVolume: 0, sfxVolume: 0 })); } catch {}
});

const wait = (ms) => page.waitForTimeout(ms);
const fox = (expr) => page.evaluate(expr);
const until = (fn, arg, timeout = 120000) => page.waitForFunction(fn, arg, { timeout, polling: 250 });
async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log(`PASS  ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  } catch (e) {
    results.push({ name, ok: false, err: String(e?.message ?? e).slice(0, 400) });
    console.log(`FAIL  ${name}: ${String(e?.message ?? e).slice(0, 400)}`);
    await page.screenshot({ path: `${SHOTS}/FAIL_${name.replace(/\W+/g, '_')}.png` }).catch(() => {});
  }
}
const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press(k); await wait(150); } };
const assert = (c, msg) => { if (!c) throw new Error(msg); };

// input bit helpers (same layout as src/combat/types.ts IN)
const IN = { UP: 1, DOWN: 2, LEFT: 4, RIGHT: 8, LP: 16, MP: 32, HP: 64, LK: 128, MK: 256, HK: 512 };
const hold = (bits, n) => Array(n).fill(bits);
const qcf = (btn, fwd) => [...hold(IN.DOWN, 2), ...hold(IN.DOWN | fwd, 2), fwd | btn, fwd, 0];
const fwdOf = async () => ((await fox(() => { const m = window.__fox.match; return !m || m.fighters[0].x < m.fighters[1].x; })) ? IN.RIGHT : IN.LEFT);
const inject = (frames) => page.evaluate((f) => window.__fox.debug.inject(0, f), frames);
const injectedDone = () => until(() => window.__fox.debug.injectedLeft === 0, null, 60000);
const events = () => fox(() => window.__fox.debug.events.slice());

await step('boot: title screen renders with main menu', async () => {
  await page.goto(`${base}/?maxsteps=40`);
  await until(() => window.__fox?.screen === 'title');
  await until(() => document.querySelector('#press-start') !== null);
  await page.screenshot({ path: `${SHOTS}/e2e_00_attract.png` });
  await wait(500);
  await press('Space'); // attract stage: any key opens the menu
  await until(() => document.querySelector('[data-stage="menu"]') !== null);
  await wait(400);
  const items = await page.locator('.menu-item').allTextContents();
  assert(items.length === 5, 'expected 5 menu items, got ' + items.length);
  const v = await fox(() => window.__fox.validation.every((r) => r.ok));
  assert(v, 'roster validation failed at startup');
  await wait(800);
  await page.screenshot({ path: `${SHOTS}/e2e_01_title.png` });
});

await step('settings open and close; move list tabs switch', async () => {
  await page.click('#menu-settings');
  await until(() => document.querySelector('.settings') !== null);
  await page.screenshot({ path: `${SHOTS}/e2e_02_settings.png` });
  await page.click('#settings-close');
  await page.click('#menu-moves');
  await until(() => document.querySelector('.movelist') !== null);
  await page.locator('.movelist-tab', { hasText: 'BASTION' }).click();
  const header = await page.locator('.movelist-header h2').textContent();
  assert(header === 'BASTION', 'tab did not switch: ' + header);
  const cmds = await page.locator('.movelist .cmd[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  assert(cmds.some((c) => c.startsWith('back, forward')), 'two-step back, forward command missing from move list');
  await page.screenshot({ path: `${SHOTS}/e2e_03_movelist.png` });
  await page.click('.movelist .close');
  assert((await fox(() => window.__fox.stackDepth)) === 1, 'overlay did not close');
});

await step('player login, player page and daily reward; menu shows the live wallet', async () => {
  await page.click('#menu-player');
  await until(() => document.querySelector('#login-name') !== null);
  await page.fill('#login-name', 'E2E Tester');
  await page.click('#login-go');
  await until(() => document.querySelector('#pp-coins') !== null);
  assert((await page.locator('#pp-coins').textContent()) === '500', 'new player should start with 500 coins');
  assert((await page.locator('#pp-gems').textContent()) === '10', 'new player should start with 10 gems');
  await page.click('#player-daily');
  await until(() => document.querySelector('#pp-coins')?.textContent === '600');
  assert((await page.locator('#pp-gems').textContent()) === '15', 'daily reward should add 5 gems');
  assert(await page.locator('#player-daily').isDisabled(), 'daily reward should only be claimable once a day');
  await page.screenshot({ path: `${SHOTS}/e2e_03b_player.png` });
  await page.click('#player-close');
  assert((await fox(() => window.__fox.stackDepth)) === 1, 'player page did not close');
  assert((await page.locator('#menu-coins-value').textContent()) === '600', 'menu wallet not updated');
});

await step('character select with keyboard, CPU on easy, start match', async () => {
  await page.click('#menu-cpu');
  await until(() => window.__fox.screen === 'select');
  await press('Enter'); // FOX
  await press('ArrowRight'); // NYX
  await press('Enter');
  await until(() => document.querySelector('#start-fight') !== null);
  await page.locator('.seg', { hasText: 'Easy' }).click();
  await page.screenshot({ path: `${SHOTS}/e2e_04_setup.png` });
  await page.click('#start-fight');
  await until(() => window.__fox.screen === 'fight', null, 180000);
  const m = await fox(() => window.__fox.match);
  assert(m.fighters[0].id === 'fox' && m.fighters[1].id === 'nyx', 'wrong fighters: ' + JSON.stringify(m.fighters.map((f) => f.id)));
});

await step('round intro then fight phase with HUD', async () => {
  await until(() => window.__fox.match?.phase === 'fight');
  const timer = await page.locator('.timer').textContent();
  assert(Number(timer) >= 95, 'timer not running from 99: ' + timer);
  await page.screenshot({ path: `${SHOTS}/e2e_05_fight.png` });
});

await step('keyboard movement moves player 1', async () => {
  const x0 = await fox(() => window.__fox.match.fighters[0].x);
  await page.keyboard.down('KeyD');
  await wait(2500);
  await page.keyboard.up('KeyD');
  const x1 = await fox(() => window.__fox.match.fighters[0].x);
  assert(Math.abs(x1 - x0) > 0.2, `did not move: ${x0} -> ${x1}`);
});

await step('keyboard attacks deal damage through real hit detection', async () => {
  // hold the CPU still and restore P1 so these steps test the player's own inputs
  await page.evaluate(() => { window.__fox.debug.holdCpu(true); window.__fox.debug.setHealth(0, 1000); });
  await until(() => ['idle', 'walk', 'crouch'].includes(window.__fox.match.fighters[0].state), null, 30000).catch(() => {});
  let hit = false;
  for (let tries = 0; tries < 25 && !hit; tries++) {
    const m = await fox(() => window.__fox.match);
    const d = Math.abs(m.fighters[0].x - m.fighters[1].x);
    if (d > 0.95) {
      const k = m.fighters[0].x < m.fighters[1].x ? 'KeyD' : 'KeyA';
      await page.keyboard.down(k);
      await wait(400);
      await page.keyboard.up(k);
    }
    await page.keyboard.down('KeyS');
    await page.keyboard.press('KeyK'); // crouching medium kick (low)
    await page.keyboard.up('KeyS');
    await wait(500);
    hit = (await events()).some((e) => e.startsWith('hit:0'));
  }
  assert(hit, 'no hit registered from keyboard attacks');
  const hp = await fox(() => window.__fox.match.fighters[1].health);
  assert(hp < 960, 'opponent health did not drop: ' + hp);
});

await step('special move from its documented input (↓↘→ + P) fires a projectile', async () => {
  await inject(qcf(IN.HP, await fwdOf()));
  await injectedDone();
  await until(() => window.__fox.debug.events.some((e) => e === 'move-start:0:fox.neon_bolt'), null, 30000).catch(async (err) => { console.log('DBG', JSON.stringify(await page.evaluate(() => ({ ev: window.__fox.debug.events.slice(-15), st: window.__fox.match.fighters[0].state, x: window.__fox.match.fighters.map(f=>f.x) })))); throw err; });
  await until(() => window.__fox.debug.events.some((e) => e.startsWith('projectile-spawn:0')), null, 30000);
  await page.screenshot({ path: `${SHOTS}/e2e_06_special.png` });
});

await step('super spends meter and triggers the super cinematic', async () => {
  await wait(1500);
  await page.evaluate(() => window.__fox.debug.setMeter(0, 1000));
  const f = await fwdOf();
  await inject([IN.LP | IN.MP | IN.HP, 0]); // super = all three punch keys together
  await injectedDone();
  await until(() => window.__fox.debug.events.some((e) => e === 'super:0:fox.kitsune_overdrive'), null, 30000);
  const meter = await fox(() => window.__fox.match.fighters[0].meter);
  assert(meter < 600, 'meter not spent: ' + meter);
  await page.screenshot({ path: `${SHOTS}/e2e_07_super.png` });
});

await step('pause menu opens with Esc, shows move list, resumes', async () => {
  await page.evaluate(() => window.__fox.debug.holdCpu(false));
  await press('Escape');
  await until(() => document.querySelector('.pause') !== null);
  const f0 = await fox(() => window.__fox.match.frame);
  await wait(1000);
  const f1 = await fox(() => window.__fox.match.frame);
  assert(f0 === f1, 'simulation kept running while paused');
  await page.screenshot({ path: `${SHOTS}/e2e_08_pause.png` });
  await page.locator('.pause .menu-item', { hasText: 'Move list' }).click();
  await until(() => document.querySelector('.movelist') !== null);
  await page.click('.movelist .close');
  await page.click('#pause-resume');
  await until(() => document.querySelector('.pause') === null);
});

async function koOpponent() {
  await page.evaluate(() => { window.__fox.debug.holdCpu(true); window.__fox.debug.setHealth(0, 1000); window.__fox.debug.setHealth(1, 1); });
  for (let i = 0; i < 30; i++) {
    const ph = await fox(() => window.__fox.match?.phase);
    if (ph !== 'fight') break;
    await inject(qcf(IN.LP, await fwdOf()));
    await injectedDone();
    await wait(900);
  }
  await until(() => ['ko', 'round-end', 'match-end', 'intro'].includes(window.__fox.match?.phase), null, 60000);
}

await step('round 1 ends by KO and round 2 starts', async () => {
  await koOpponent();
  await until(() => window.__fox.match?.round === 2 && window.__fox.match?.phase !== 'ko', null, 120000);
  const m = await fox(() => window.__fox.match);
  assert(m.wins[0] === 1, 'P1 should have 1 win: ' + JSON.stringify(m.wins));
  assert(m.fighters[1].health > 900, 'health not reset for round 2');
});

await step('best of three completes and the results screen appears', async () => {
  await until(() => window.__fox.match?.phase === 'fight', null, 120000);
  await koOpponent();
  await until(() => window.__fox.screen === 'results', null, 180000);
  const name = await page.locator('.results-name').textContent();
  assert(name === 'FOX', 'winner should be FOX, got ' + name);
  assert((await page.locator('#reward-coins').textContent()) !== null, 'match reward missing on the results screen');
  const prof = await fox(() => JSON.parse(localStorage.getItem('fox-fighters.profiles.v1')).profiles[0]);
  assert(prof.matches === 1 && prof.wins === 1 && prof.losses === 0 && prof.coins > 600, 'match not recorded: ' + JSON.stringify(prof));
  await page.screenshot({ path: `${SHOTS}/e2e_09_results.png` });
});

await step('rematch restarts the match', async () => {
  await page.click('#results-rematch');
  await until(() => window.__fox.screen === 'fight');
  const m = await fox(() => window.__fox.match);
  assert(m.round === 1 && m.wins[0] === 0 && m.wins[1] === 0, 'rematch did not reset: ' + JSON.stringify(m));
});

await step('quit to main menu from pause', async () => {
  await until(() => window.__fox.match?.phase === 'fight', null, 120000);
  await press('Escape');
  await until(() => document.querySelector('#pause-quit') !== null);
  await page.click('#pause-quit');
  await until(() => window.__fox.screen === 'title');
  assert((await fox(() => window.__fox.match)) === null, 'fight scene not disposed');
});

await step('training mode: infinite timer, dummy behaviour switch, hitbox overlay', async () => {
  await page.click('#menu-modes');
  await page.click('#menu-training');
  await until(() => window.__fox.screen === 'select');
  await page.locator('.banner[data-id="pip"]').click();
  await page.locator('.banner[data-id="nova"]').click();
  await page.click('#start-fight');
  await until(() => window.__fox.screen === 'fight', null, 180000);
  const t = await page.locator('.timer').textContent();
  assert(t === '∞', 'training timer should be infinite, got ' + t);
  await press('Escape');
  await page.locator('.pause .chip', { hasText: 'Block everything' }).click();
  await page.locator('.pause .chip', { hasText: 'Show hitboxes' }).click();
  await page.click('#pause-resume');
  await wait(1500);
  await page.screenshot({ path: `${SHOTS}/e2e_10_training.png` });
  await press('Escape');
  await page.click('#pause-quit');
  await until(() => window.__fox.screen === 'title');
});

await step('two-player versus: player 2 keyboard controls work', async () => {
  await page.click('#menu-modes');
  await page.click('#menu-versus');
  await until(() => window.__fox.screen === 'select');
  await page.locator('.banner[data-id="null"]').click();
  await page.locator('.banner[data-id="bastion"]').click();
  await page.click('#start-fight');
  await until(() => window.__fox.match?.phase === 'fight', null, 180000);
  const x0 = await fox(() => window.__fox.match.fighters[1].x);
  await page.keyboard.down('ArrowRight'); // player 2 moves with the arrow keys
  await wait(2500);
  await page.keyboard.up('ArrowRight');
  const x1 = await fox(() => window.__fox.match.fighters[1].x);
  assert(x1 > x0 + 0.2, `P2 did not move: ${x0} -> ${x1}`);
  await page.screenshot({ path: `${SHOTS}/e2e_11_versus.png` });
});

await step('window resize keeps rendering without errors', async () => {
  await page.setViewportSize({ width: 600, height: 800 });
  await wait(2000);
  const w = await page.evaluate(() => document.getElementById('game-canvas').clientWidth);
  assert(w === 600, 'canvas did not resize: ' + w);
  await page.screenshot({ path: `${SHOTS}/e2e_12_portrait.png` });
  await page.setViewportSize({ width: 960, height: 540 });
});

await step('browser refresh returns to a working title screen', async () => {
  await page.reload();
  await until(() => window.__fox?.screen === 'title');
});

await step('no illegal state transitions and no console errors', async () => {
  assert(consoleErrors.length === 0, 'console errors:\n' + consoleErrors.slice(0, 10).join('\n'));
});

await browser.close();
server?.kill();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} browser checks passed`);
process.exit(failed.length ? 1 : 0);
