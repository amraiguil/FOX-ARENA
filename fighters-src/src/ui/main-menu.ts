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
/** carousel position, kept between visits to the title screen */
let activeIdx = 0;

/** line icons for the mode cards (24px viewBox, drawn with currentColor) */
const ICONS: Record<string, string> = {
  cpu: '<path d="M5 19L19 5M15 5h4v4M9 19H5v-4M19 19L5 5M9 5H5v4M15 19h4v-4"/>',
  versus: '<circle cx="7" cy="8" r="3"/><circle cx="17" cy="8" r="3"/><path d="M2 20c0-3 2.2-5 5-5s5 2 5 5M12 20c0-3 2.2-5 5-5s5 2 5 5"/>',
  training: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/>',
  moves: '<path d="M6 3h9l3 3v15H6z"/><path d="M9 9h6M9 13h6M9 17h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
};
function icon(name: string): HTMLElement {
  const span = h('span.mode-icon', { 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return span;
}

export function keyHints(pairs: Array<[string[], string]>): HTMLElement {
  return h('ul.key-hints', {}, ...pairs.map(([keys, label]) => h('li', {}, ...keys.map((k) => h('kbd', {}, k)), h('span', {}, label))));
}

interface Mode {
  id: string;
  icon: string;
  label: string;
  hint: string;
  run: () => void;
}

/**
 * Title screen. Attract stage: logo, the fighter line-up and "press any key".
 * Menu stage: a 3D carousel of game modes; the centred card is the one that opens,
 * neighbours recede and fade, and left/right (or a click, swipe or wheel) snaps the next one in.
 */
export function mainMenu(hd: MainMenuHandlers, opts: { gamepad: boolean }): Screen {
  const modes: Mode[] = [
    { id: 'menu-cpu', icon: 'cpu', label: 'Fight the CPU', hint: 'Best of three against the computer', run: hd.cpu },
    { id: 'menu-versus', icon: 'versus', label: 'Versus', hint: 'Two players, one keyboard or two pads', run: hd.versus },
    { id: 'menu-training', icon: 'training', label: 'Training', hint: 'Practice combos on a dummy', run: hd.training },
    { id: 'menu-moves', icon: 'moves', label: 'Move lists', hint: 'Every special and super, with inputs', run: hd.moveLists },
    { id: 'menu-settings', icon: 'settings', label: 'Settings', hint: 'Controls, sound, difficulty, graphics', run: hd.settings },
  ];
  const n = modes.length;
  let opening = 0;

  const cards = modes.map((m, i) =>
    h(
      'button.menu-item.mode-card',
      {
        id: m.id,
        'aria-label': `${m.label}: ${m.hint}`,
        onclick: () => pick(i),
      },
      icon(m.icon),
      h('span.menu-label', {}, m.label),
      h('span.menu-hint', {}, m.hint),
    ),
  );
  const prev = h('button.carousel-arrow.prev', { 'aria-label': 'Previous mode', tabindex: '-1', onclick: () => go(-1) });
  const next = h('button.carousel-arrow.next', { 'aria-label': 'Next mode', tabindex: '-1', onclick: () => go(1) });
  const track = h('div.carousel-track', {}, ...cards);
  const live = h('p.visually-hidden', { 'aria-live': 'polite' });
  const prompt = h(
    'p.carousel-prompt',
    {},
    'Press ',
    h('kbd', {}, opts.gamepad ? 'A' : 'Enter'),
    ' to start',
  );
  const stageEl = h('div.carousel-stage', {}, track, prev, next);
  const carousel = h('nav.carousel', { 'aria-label': 'Game modes' }, prompt, stageEl, live);

  /** signed distance of card i from the centre, wrapped so the ring has no end */
  const offset = (i: number) => {
    let o = (i - activeIdx) % n;
    if (o > n / 2) o -= n;
    if (o < -n / 2) o += n;
    return o;
  };
  const layout = () => {
    cards.forEach((c, i) => {
      const o = offset(i);
      const a = Math.abs(o);
      // a card wrapping round the back of the ring jumps there instead of sweeping across the front
      const prevO = Number(c.style.getPropertyValue('--o') || o);
      const wrap = Math.abs(prevO - o) > 1;
      if (wrap) c.style.transition = 'none';
      c.style.setProperty('--o', String(o));
      c.style.setProperty('--a', String(a));
      c.dataset.pos = o === 0 ? 'center' : a === 1 ? 'near' : 'far';
      c.style.zIndex = String(10 - a);
      c.tabIndex = o === 0 ? 0 : -1;
      c.setAttribute('aria-current', String(o === 0));
      if (o === 0) c.setAttribute('data-nav', '');
      else c.removeAttribute('data-nav');
      if (wrap) {
        void c.offsetWidth;
        c.style.transition = '';
      }
    });
    live.textContent = modes[activeIdx].label;
  };
  const go = (d: number) => {
    activeIdx = (activeIdx + d + n) % n;
    layout();
    if (el.dataset.stage === 'menu') cards[activeIdx].focus({ preventScroll: true });
  };
  /** click or confirm: a side card snaps to the centre first, then opens */
  const pick = (i: number) => {
    if (el.dataset.stage !== 'menu') return;
    window.clearTimeout(opening);
    if (i === activeIdx) {
      modes[i].run();
      return;
    }
    activeIdx = i;
    layout();
    cards[i].focus({ preventScroll: true });
    opening = window.setTimeout(() => modes[i].run(), 320);
  };

  // swipe and wheel
  let downX: number | null = null;
  stageEl.addEventListener('pointerdown', (e) => (downX = e.clientX));
  stageEl.addEventListener('pointerup', (e) => {
    if (downX !== null && Math.abs(e.clientX - downX) > 40) {
      e.preventDefault();
      swiped = performance.now();
      go(e.clientX < downX ? 1 : -1);
    }
    downX = null;
  });
  let swiped = -1e9;
  stageEl.addEventListener('click', (e) => {
    if (performance.now() - swiped < 250) e.stopPropagation();
  }, true);
  let wheelAt = 0;
  carousel.addEventListener('wheel', (e) => {
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(d) < 8 || performance.now() - wheelAt < 280) return;
    wheelAt = performance.now();
    e.preventDefault();
    go(d > 0 ? 1 : -1);
  }, { passive: false });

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
    carousel,
    h(
      'footer.title-foot',
      {},
      keyHints(
        opts.gamepad
          ? [
              [['◀', '▶'], 'Mode'],
              [['A'], 'Start'],
              [['B'], 'Back'],
            ]
          : [
              [['←', '→'], 'Mode'],
              [['Enter'], 'Start'],
              [['Esc'], 'Back'],
            ],
      ),
    ),
  );
  layout();

  let startedAt = -1e9;
  const start = () => {
    if (el.dataset.stage === 'menu') return;
    startedAt = performance.now();
    attractShown = true;
    el.dataset.stage = 'menu';
    cards[activeIdx].focus({ preventScroll: true });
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
      if (el.dataset.stage === 'menu') cards[activeIdx].focus({ preventScroll: true });
      else press.focus();
    },
    onAction(a: MenuAction) {
      // the key that dismissed the attract screen must not also activate a menu item
      if (performance.now() - startedAt < 300) return true;
      if (el.dataset.stage === 'attract') {
        start();
        return true;
      }
      if (a === 'left' || a === 'up') {
        go(-1);
        return true;
      }
      if (a === 'right' || a === 'down') {
        go(1);
        return true;
      }
      if (a === 'confirm') {
        pick(activeIdx);
        return true;
      }
      if (a === 'back') {
        // back from the carousel returns to the attract screen
        el.dataset.stage = 'attract';
        attractShown = false;
        press.focus();
        return true;
      }
      return false;
    },
    dispose() {
      window.clearTimeout(opening);
      window.removeEventListener('keydown', onKey, true);
    },
  };
}
