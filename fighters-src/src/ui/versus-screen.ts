import type { CharacterDef } from '../combat/types';
import { assetUrl } from '../engine/asset-loader';
import { h } from './dom';

const SVG = 'http://www.w3.org/2000/svg';

function svg(tag: string, attrs: Record<string, string>, ...kids: Element[]): SVGElement {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of kids) el.appendChild(c);
  return el;
}

/** Small deterministic random generator, so each banner has the same ragged brush shape every time. */
function rng(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 10000) / 10000;
  };
}

/** A dry-brush paint stroke: a ragged band with a tapered, splintered tail and a few loose bristle streaks. */
function brushStroke(seed: number, color: string, flip: boolean): SVGElement {
  const r = rng(seed);
  const W = 1000;
  const top: string[] = [];
  const bot: string[] = [];
  for (let x = 0; x <= W; x += 20) {
    const t = x / W;
    // the band thins out toward the tail end
    const half = 54 * (t < 0.08 ? 0.55 + t * 5.6 : t > 0.78 ? Math.max(0.12, 1 - (t - 0.78) * 3.9) : 1);
    top.push(`${x},${(60 - half + (r() - 0.5) * 18).toFixed(1)}`);
    bot.push(`${x},${(60 + half + (r() - 0.5) * 18).toFixed(1)}`);
  }
  const g = svg('g', flip ? { transform: `translate(${W} 0) scale(-1 1)` } : {});
  g.appendChild(svg('polygon', { points: [...top, ...bot.reverse()].join(' '), fill: color }));
  for (let i = 0; i < 9; i++) {
    const y = 18 + r() * 84;
    const x0 = 520 + r() * 260;
    g.appendChild(svg('rect', { x: x0.toFixed(0), y: y.toFixed(0), width: (120 + r() * 360).toFixed(0), height: (2 + r() * 5).toFixed(1), fill: color, opacity: (0.45 + r() * 0.5).toFixed(2) }));
  }
  for (let i = 0; i < 14; i++) {
    g.appendChild(svg('circle', { cx: (r() * W).toFixed(0), cy: (r() < 0.5 ? 2 + r() * 10 : 108 + r() * 10).toFixed(0), r: (1 + r() * 4).toFixed(1), fill: color }));
  }
  return svg('svg', { class: 'vs2-brush', viewBox: '0 0 1000 120', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, g);
}

/** Ornamental horned crest at the top centre of the screen. */
function crest(): SVGElement {
  const horn = 'M500 150 C470 110 420 96 360 104 C300 112 250 92 214 40 C262 70 318 76 368 64 C420 52 470 70 500 118 Z';
  const blade = 'M500 168 C486 140 452 132 420 140 C440 118 476 118 500 138 Z';
  const g = svg('g', {});
  for (const flip of [false, true]) {
    const t = flip ? 'translate(1000 0) scale(-1 1)' : '';
    g.appendChild(svg('path', { d: horn, transform: t }));
    g.appendChild(svg('path', { d: blade, transform: t }));
  }
  g.appendChild(svg('path', { d: 'M500 96 L522 150 L500 214 L478 150 Z' }));
  return svg('svg', { class: 'vs2-crest', viewBox: '0 0 1000 220', 'aria-hidden': 'true' }, g);
}

/** Full-body showcase render of a fighter (falls back to the small portrait if it is missing). */
function fighterArt(c: CharacterDef, side: 0 | 1): HTMLElement {
  const img = h('img', { src: assetUrl(`assets/ui/showcase/${c.id}.webp`), alt: '', decoding: 'async' }) as HTMLImageElement;
  img.addEventListener('error', () => {
    if (c.portraitPath && !img.src.endsWith(c.portraitPath)) img.src = assetUrl(c.portraitPath);
  }, { once: true });
  return h(`div.vs2-fighter.vs2-f${side}`, { style: `--c:${c.color}` }, h('div.vs2-aura', { 'aria-hidden': 'true' }), img);
}

function banner(c: CharacterDef, side: 0 | 1, who: string): HTMLElement {
  const b = h(`div.vs2-banner.vs2-b${side}`, {}, h('span.vs2-name', {}, c.displayName), h('p.vs2-sub', {}, h('b', {}, who), ` · ${c.title}`));
  b.prepend(brushStroke(side ? 7177 : 3301, side ? '#1f8bff' : '#e8141c', side === 1));
  return b;
}

/**
 * The "versus" splash between character select and the fight: both fighters full size, brush-stroke
 * name banners (red P1, blue P2), a burning VS that slams in, rising embers. The loading bar sits at
 * the bottom while the fight scene loads behind it.
 */
export function versusScreen(p1: CharacterDef, p2: CharacterDef, p2who: string, stage: string, bar: HTMLElement, label: HTMLElement): HTMLElement {
  const embers = h('div.vs2-embers', { 'aria-hidden': 'true' });
  const r = rng(911);
  for (let i = 0; i < 26; i++) {
    embers.appendChild(h('i', { style: `--x:${(r() * 100).toFixed(1)}%;--d:${(2.6 + r() * 3.4).toFixed(2)}s;--t:${(-r() * 6).toFixed(2)}s;--s:${(2 + r() * 4).toFixed(1)}px;--w:${((r() - 0.5) * 80).toFixed(0)}px` }));
  }
  return h(
    'section.screen.versus-loading.vs2',
    { 'aria-label': `${p1.displayName} versus ${p2.displayName}` },
    h('div.vs2-bg', { 'aria-hidden': 'true' }, h('div.vs2-beam.vs2-beam-a'), h('div.vs2-beam.vs2-beam-b'), h('div.vs2-plate')),
    crest(),
    fighterArt(p1, 0),
    fighterArt(p2, 1),
    embers,
    banner(p1, 0, 'Player 1'),
    banner(p2, 1, p2who),
    h('div.vs2-vs', { 'aria-hidden': 'true' }, h('span.vs2-v', {}, 'V'), h('span.vs2-s', {}, 'S')),
    h('div.vs-foot.vs2-foot', {}, h('p.vs-stage', {}, stage), h('div.load-bar', { role: 'progressbar', 'aria-label': 'Loading' }, bar), label),
  );
}
