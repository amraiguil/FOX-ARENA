// Visual walkthrough: node tests/e2e/shots.mjs <baseUrl> <outDir>
import { chromium } from 'playwright';

const [base = 'http://localhost:5173', out = 'tests/e2e/screenshots'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const wait = (ms) => page.waitForTimeout(ms);
const key = async (k, n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press(k); await wait(120); } };

await page.goto(base + '/?maxsteps=30');
await page.waitForFunction(() => window.__fox?.screen === 'title', null, { timeout: 60000 });
await wait(1500);
await page.screenshot({ path: `${out}/01_title.png` });
await key('Enter'); // fight the CPU
await page.waitForFunction(() => window.__fox.screen === 'select');
await wait(4000);
await page.screenshot({ path: `${out}/02_select.png` });
await key('Enter'); // p1 = fox
await key('ArrowRight', 2);
await wait(3000);
await page.screenshot({ path: `${out}/03_select_p2.png` });
await key('Enter'); // p2 = orin
await wait(500);
await page.screenshot({ path: `${out}/04_setup.png` });
await key('Enter'); // fight
await page.waitForFunction(() => window.__fox.screen === 'fight', null, { timeout: 120000 });
await wait(1500);
await page.screenshot({ path: `${out}/05_intro.png` });
await page.waitForFunction(() => window.__fox.match?.phase === 'fight', null, { timeout: 60000 });
await page.keyboard.down('KeyD');
await wait(900);
await page.keyboard.up('KeyD');
for (const k of ['KeyU', 'KeyI', 'KeyO', 'KeyJ', 'KeyK', 'KeyL']) { await key(k); await wait(250); }
await page.screenshot({ path: `${out}/06_fight.png` });
// fireball: down, down-forward, forward + punch
await page.keyboard.down('KeyS'); await wait(40); await page.keyboard.down('KeyD'); await wait(40); await page.keyboard.up('KeyS'); await wait(40);
await page.keyboard.press('KeyO'); await page.keyboard.up('KeyD');
await wait(400);
await page.screenshot({ path: `${out}/07_special.png` });
console.log(JSON.stringify(await page.evaluate(() => window.__fox.match), null, 0));
console.log('simFrames', await page.evaluate(() => window.__fox.simFrames));
console.log(errors.slice(0, 20).join('\n'));
await browser.close();
