import type { CharacterDef } from '../combat/types';
import { assetUrl } from '../engine/asset-loader';
import type { RoundResult } from '../game-modes/match-manager';
import { h, type Screen } from './dom';

export interface ResultsData {
  winner: 0 | 1 | 'draw' | null;
  chars: [CharacterDef, CharacterDef];
  labels: [string, string];
  rounds: RoundResult[];
  stats: { maxCombo: [number, number]; damage: [number, number]; supers: [number, number]; specials: [number, number] };
  humanWon: boolean | null;
}

export function resultsScreen(d: ResultsData, hd: { rematch(): void; select(): void; menu(): void }): Screen {
  const w = d.winner === 0 || d.winner === 1 ? d.chars[d.winner] : null;
  const verdict = w ? (d.humanWon === false ? 'Defeat' : d.humanWon === true ? 'Victory' : `${d.labels[d.winner as number]} wins`) : 'Draw game';
  const roundsWon = (i: 0 | 1) => d.rounds.filter((r) => r.winner === i).length;
  // head-to-head comparison bars
  const row = (label: string, a: number, b: number) => {
    const t = Math.max(1, a + b);
    return h(
      'div.cmp-row',
      {},
      h('span.cmp-val', {}, String(a)),
      h('span.cmp-bar', { style: `--a:${(a / t).toFixed(3)};--ca:${d.chars[0].color};--cb:${d.chars[1].color}` }, h('i.cmp-a'), h('i.cmp-b')),
      h('span.cmp-val', {}, String(b)),
      h('span.cmp-label', {}, label),
    );
  };
  const el = h(
    'section.screen.results',
    { style: w ? `--c:${w.color}` : '', 'data-verdict': d.humanWon === false ? 'defeat' : 'win' },
    h(
      'div.results-hero',
      {},
      h('p.results-verdict', {}, verdict),
      h('h2.results-name', {}, w ? w.displayName : 'Nobody'),
      w ? h('p.results-title', {}, w.title) : null,
      w ? h('img.results-portrait', { src: assetUrl(w.portraitPath ?? ''), alt: '' }) : null,
    ),
    h(
      'div.results-stats',
      {},
      h(
        'div.cmp-head',
        {},
        h('span', { style: `color:${d.chars[0].color}` }, `${d.labels[0]} ${d.chars[0].displayName}`),
        h('span.cmp-score', {}, `${roundsWon(0)} – ${roundsWon(1)}`),
        h('span', { style: `color:${d.chars[1].color}` }, `${d.labels[1]} ${d.chars[1].displayName}`),
      ),
      row('Damage dealt', d.stats.damage[0], d.stats.damage[1]),
      row('Longest combo', d.stats.maxCombo[0], d.stats.maxCombo[1]),
      row('Specials used', d.stats.specials[0], d.stats.specials[1]),
      row('Supers used', d.stats.supers[0], d.stats.supers[1]),
    ),
    h(
      'nav.results-menu',
      {},
      h('button.cta', { 'data-nav': true, id: 'results-rematch', onclick: hd.rematch }, 'Rematch'),
      h('button.menu-item.compact', { 'data-nav': true, id: 'results-select', onclick: hd.select }, h('span.menu-label', {}, 'Change fighters')),
      h('button.menu-item.compact', { 'data-nav': true, id: 'results-menu', onclick: hd.menu }, h('span.menu-label', {}, 'Main menu')),
    ),
  );
  return {
    el,
    mounted() {
      (el.querySelector('#results-rematch') as HTMLElement).focus();
    },
    onBack: hd.menu,
  };
}
