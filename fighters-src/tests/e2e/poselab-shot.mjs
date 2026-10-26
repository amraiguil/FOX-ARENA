// Screenshot the pose lab: node tests/e2e/poselab-shot.mjs <baseUrl> <out.png> <query>
import { chromium } from 'playwright';

const [base, out, query] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 700 } });
page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto(`${base}/poselab.html?${query}`);
await page.waitForFunction(() => window.__poseLabReady === true, null, { timeout: 120000 });
await page.screenshot({ path: out });
await browser.close();
