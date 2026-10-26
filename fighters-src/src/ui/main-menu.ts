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

export function mainMenu(hd: MainMenuHandlers, opts: { gamepad: boolean }): Screen {
  const item = (label: string, hint: string, fn: () => void, id: string) =>
    h('button.menu-item', { 'data-nav': true, id, onclick: fn }, h('span.menu-label', {}, label), h('span.menu-hint', {}, hint));
  const menu = h(
    'nav.menu',
    { 'aria-label': 'Main menu' },
    item('Fight the CPU', 'Best of three against the computer', hd.cpu, 'menu-cpu'),
    item('Versus', 'Two players, one keyboard or two pads', hd.versus, 'menu-versus'),
    item('Training', 'Practice combos on a dummy', hd.training, 'menu-training'),
    item('Move lists', 'Every special and super, with inputs', hd.moveLists, 'menu-moves'),
    item('Settings', 'Controls, sound, difficulty, graphics', hd.settings, 'menu-settings'),
  );
  const press = h('button.press-start', { 'data-nav': true, id: 'press-start' }, opts.gamepad ? 'Press any button' : 'Press any key');
  const el = h(
    'section.screen.title-screen',
    { 'data-stage': attractShown ? 'menu' : 'attract' },
    h(
      'div.title-brand',
      {},
      h('h1.logo', {}, h('img.logo-img', { src: assetUrl('assets/ui/fox-fighters-logo.webp'), alt: 'FOX FIGHTERS', draggable: 'false' })),
      h('p.tagline', {}, 'Eight fighters. One castle gate.'),
    ),
    press,
    menu,
    h(
      'footer.title-foot',
      {},
      keyHints(
        opts.gamepad
          ? [
              [['D-pad'], 'Move'],
              [['A'], 'Choose'],
              [['B'], 'Back'],
            ]
          : [
              [['W', 'A', 'S', 'D'], 'Move'],
              [['U', 'I', 'O'], 'Punches'],
              [['J', 'K', 'L'], 'Kicks'],
              [['Enter'], 'Choose'],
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
    (el.querySelector('#menu-cpu') as HTMLElement).focus();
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
      if (el.dataset.stage === 'menu') (el.querySelector('#menu-cpu') as HTMLElement).focus();
      else press.focus();
    },
    onAction(_a: MenuAction) {
      // the key that dismissed the attract screen must not also activate a menu item
      if (performance.now() - startedAt < 300) return true;
      if (el.dataset.stage === 'attract') {
        start();
        return true;
      }
      return false;
    },
    dispose() {
      window.removeEventListener('keydown', onKey, true);
    },
  };
}
