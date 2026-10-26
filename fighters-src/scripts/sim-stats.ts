// Headless CPU-vs-CPU statistics: npx vite-node scripts/sim-stats.ts [difficulty]
import { CpuController, type Difficulty } from '../src/ai/cpu-controller';
import { ROSTER } from '../src/characters/character-registry';
import { MatchManager } from '../src/game-modes/match-manager';

const diff = (process.argv[2] ?? 'hard') as Difficulty;
for (let i = 0; i < ROSTER.length; i++) {
  const j = (i + 1) % ROSTER.length;
  const m = new MatchManager(ROSTER[i], ROSTER[j]);
  const c0 = new CpuController(m.world, 0, diff, 7 + i);
  const c1 = new CpuController(m.world, 1, diff, 99 + i);
  const counts: Record<string, number> = {};
  let frames = 0;
  let maxCombo = 0;
  while (m.phase !== 'match-end' && frames < 60 * 60 * 10) {
    for (const e of m.step([c0.next(), c1.next()])) {
      counts[e.type] = (counts[e.type] ?? 0) + 1;
      if (e.type === 'move-start' && e.moveId && !e.moveId.includes('.5') && !e.moveId.includes('.2') && !e.moveId.includes('.j') && !e.moveId.includes('.6')) counts['sp:' + e.moveId] = (counts['sp:' + e.moveId] ?? 0) + 1;
      if (e.type === 'hit' && (e.combo ?? 0) > maxCombo) maxCombo = e.combo!;
    }
    frames++;
  }
  console.log(`${ROSTER[i].id} vs ${ROSTER[j].id}: winner=${m.matchWinner} rounds=${m.results.map((r) => `${r.winner}:${r.reason}`).join(',')} secs=${(frames / 60).toFixed(0)} hits=${counts.hit} blocks=${counts.block} supers=${counts.super ?? 0} throws=${counts.throw ?? 0} maxCombo=${maxCombo}`);
  console.log('   ', Object.entries(counts).filter(([k]) => k.startsWith('sp:')).map(([k, v]) => `${k.slice(3)}=${v}`).join(' '));
}
