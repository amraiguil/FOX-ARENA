// Regenerate src/audio/sfx-manifest.ts from the files in public/assets/audio/sfx (only listed files are fetched).
import { readdirSync, writeFileSync, existsSync } from 'node:fs';
const dir = new URL('../public/assets/audio/sfx/', import.meta.url);
const names = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)).sort() : [];
// load order: combat first, then voices and specials, ambience last
const rank = (n) => (n.startsWith('sp_') ? 2 : n.startsWith('vo_') ? 1 : n.startsWith('ambience') ? 3 : 0);
names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
writeFileSync(new URL('../src/audio/sfx-manifest.ts', import.meta.url), `/** Recorded sound effects present in public/assets/audio/sfx (written by scripts/sfx-manifest.mjs). */\nexport const SFX_FILES: string[] = ${JSON.stringify(names, null, 2)};\n`);
console.log(`${names.length} sound files listed`);
