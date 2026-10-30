import { assetUrl } from '../engine/asset-loader';
import { h, type MenuAction, type Screen } from './dom';

export interface MainMenuHandlers {
  cpu(): void;
  versus(): void;
  training(): void;
  moveLists(): void;
  settings(): void;
}

let attractShown = false;

export function keyHints(pairs: Array<[string[], string]>): HTMLElement {
  return h('ul.key-hints', {}, ...pairs.map(([keys, label]) => h('li', {}, ...keys.map((k) => h('kbd', {}, k)), h('span', {}, label))));
}

/**
 * Title screen. Attract stage: logo, the fighter line-up and "press any key".
 * Menu stage (shooter-lobby layout): logo and a stacked text menu on the left, FOX standing in the
 * middle of the scene, and a news column on the right.
 */
export function mainMenu(hd: MainMenuHandlers, opts: { gamepad: boolean }): Screen {
  const big = (id: string, label: string, hint: string, run: () => void) =>
    h('button.menu-item.lobby-item', { 'data-nav': true, id, onclick: run, title: hint }, h('span.menu-label', {}, label), h('span.menu-hint', {}, hint));
  const small = (id: string, label: string, run: () => void, cls = '') =>
    h(`button.lobby-sub${cls}`, { 'data-nav': true, id, onclick: run }, label);

  const menu = h(
    'nav.lobby-menu',
    { 'aria-label': 'Main menu' },
    big('menu-cpu', 'Fight the CPU', 'Best of three against the computer', hd.cpu),
    big('menu-versus', 'Versus', 'Two players, one keyboard or two pads', hd.versus),
    big('menu-training', 'Training', 'Practice combos on a dummy', hd.training),
    big('menu-moves', 'Move lists', 'Every special and super, with inputs', hd.moveLists),
    h('div.lobby-gap', { 'aria-hidden': 'true' }),
    big('menu-settings', 'Settings', 'Controls, sound, difficulty, graphics', hd.settings),
    small('menu-title', 'Title screen', () => backToAttract()),
  );

  // right column: what is new in the game (real changes in this build, no invented stats)
  const news = h(
    'aside.lobby-news',
    { 'aria-label': 'News' },
    h(
      'section.news-card',
      {},
      h('h2.news-head', {}, 'Welcome to FOX Fighters'),
      h('p.news-body', {}, 'Eight fighters from the FOX universe settle it at the Robinhood gate. Pick a mode on the left to start.'),
    ),
    h('button.news-band', { 'data-nav': true, onclick: hd.moveLists }, h('span', {}, 'Learn the moves'), h('span.news-arrow', { 'aria-hidden': 'true' }, '↗')),
    h(
      'section.news-card.news-update',
      {},
      h('h2.news-head', {}, 'New: KOF-style systems'),
      h('div.news-art', { style: `background-image:url('${assetUrl('assets/arenas/robinhood_castle/robinhood_castle_day.jpg')}')` }, h('span.news-stamp', {}, 'New')),
      h(
        'ul.news-list',
        {},
        h('li', {}, 'Rush combos, EX specials and MAX Mode'),
        h('li', {}, 'Shatter Strike, dodge rolls and guard cancels'),
        h('li', {}, '2-bar Climax supers for every fighter'),
        h('li', {}, 'Robinhood Castle in daylight'),
      ),
      h('button.news-cta', { 'data-nav': true, onclick: hd.training }, 'Try them in Training'),
    ),
  );

  const press = h('button.press-start', { 'data-nav': true, id: 'press-start' }, opts.gamepad ? 'Press any button' : 'Press any key');
  const el = h(
    'section.screen.title-screen',
    { 'data-stage': attractShown ? 'menu' : 'attract' },
    h(
      'div.title-brand',
      {},
      h('h1.logo', {}, h('img.logo-img', { src: assetUrl('assets/ui/fox-fighters-logo-v2.webp'), alt: 'FOX FIGHTERS', draggable: 'false' })),
      h('p.tagline', {}, 'Eight fighters. One castle gate.'),
    ),
    press,
    menu,
    news,
    h(
      'footer.title-foot',
      {},
      h('span.lobby-build', {}, 'FOX Fighters · browser build'),
      keyHints(
        opts.gamepad
          ? [
              [['D-pad'], 'Move'],
              [['A'], 'Select'],
              [['B'], 'Back'],
            ]
          : [
              [['Z', 'S'], 'Move'],
              [['Enter'], 'Select'],
              [['Esc'], 'Back'],
            ],
      ),
    ),
  );

  let startedAt = -1e9;
  const start = () => {
    if (el.dataset.stage === 'menu') return;
    startedAt = performance.now();
    attractShown = true;
    el.dataset.stage = 'menu';
    (el.querySelector('#menu-cpu') as HTMLElement).focus({ preventScroll: true });
  };
  const backToAttract = () => {
    el.dataset.stage = 'attract';
    attractShown = false;
    press.focus();
  };
  press.addEventListener('click', start);
  el.addEventListener('pointerdown', (e) => {
    if (el.dataset.stage === 'attract') {
      e.preventDefault();
      start();
    }
  });
  const onKey = (e: KeyboardEvent) => {
    if (el.dataset.stage === 'attract' && !e.repeat) start();
  };
  window.addEventListener('keydown', onKey, true);
  return {
    el,
    mounted() {
      if (el.dataset.stage === 'menu') (el.querySelector('#menu-cpu') as HTMLElement).focus({ preventScroll: true });
      else press.focus();
    },
    onAction(a: MenuAction) {
      // the key that dismissed the attract screen must not also activate a menu item
      if (performance.now() - startedAt < 300) return true;
      if (el.dataset.stage === 'attract') {
        start();
        return true;
      }
      if (a === 'back') {
        backToAttract();
        return true;
      }
      return false;
    },
    dispose() {
      window.removeEventListener('keydown', onKey, true);
    },
  };
}
