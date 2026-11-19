import { today, xpForLevel, type Profiles } from '../app/profile';
import { assetUrl } from '../engine/asset-loader';
import { h, type MenuAction, type Screen } from './dom';

export interface MainMenuHandlers {
  cpu(): void;
  versus(): void;
  training(): void;
  /** FOX Jetski Racing lobby */
  jetski(): void;
  /** FOX Ultimate Challenge */
  challenge(): void;
  moveLists(id?: string): void;
  settings(): void;
  /** player page (or the login screen when nobody is logged in) */
  player(): void;
  login(): void;
}

let attractShown = false;

// the menu's key art doubles as the backdrop of the game's other screens (settings, move list, results...)
document.documentElement.style.setProperty('--menu-bg', `url('${new URL(assetUrl('assets/ui/menu-bg.webp'), document.baseURI).href}')`);

export function keyHints(pairs: Array<[string[], string]>): HTMLElement {
  return h('ul.key-hints', {}, ...pairs.map(([keys, label]) => h('li', {}, ...keys.map((k) => h('kbd', {}, k)), h('span', {}, label))));
}

/**
 * Title screen. Attract stage: logo, the fighter line-up and "press any key".
 * Menu stage (shooter-lobby layout): logo and a stacked text menu on the left, FOX standing in the
 * middle of the scene, and a news column on the right.
 */
export function mainMenu(hd: MainMenuHandlers, opts: { gamepad: boolean; profiles: Profiles }): Screen {
  const big = (id: string, label: string, hint: string, run: () => void) =>
    h('button.menu-item.lobby-item', { 'data-nav': true, id, onclick: run, title: hint }, h('span.menu-label', {}, label), h('span.menu-hint', {}, hint));
  const small = (id: string, label: string, run: () => void, cls = '') =>
    h(`button.lobby-sub${cls}`, { 'data-nav': true, id, onclick: run }, label);

  const menu = h(
    'nav.lobby-menu',
    { 'aria-label': 'Main menu' },
    big('old-cpu', 'Fight the CPU', 'Best of three against the computer', hd.cpu),
    big('old-versus', 'Versus', 'Two players, one keyboard or two pads', hd.versus),
    big('old-training', 'Training', 'Practice combos on a dummy', hd.training),
    big('old-moves', 'Move lists', 'Every special and super, with inputs', () => hd.moveLists()),
    h('div.lobby-gap', { 'aria-hidden': 'true' }),
    big('old-settings', 'Settings', 'Controls, sound, difficulty, graphics', hd.settings),
    small('old-title', 'Title screen', () => backToAttract()),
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
    h('button.news-band', { 'data-nav': true, onclick: () => hd.moveLists() }, h('span', {}, 'Learn the moves'), h('span.news-arrow', { 'aria-hidden': 'true' }, '↗')),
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

  const lobby = foxLobby(hd, opts.profiles, () => backToAttract());
  const art = foxArtMenu(hd, opts.profiles);
  const offProfiles = opts.profiles.onChange(() => {
    lobby.dispatchEvent(new Event('profile'));
    art.dispatchEvent(new Event('profile'));
  });

  const press = h('button.press-start', { 'data-nav': true, id: 'press-start' }, opts.gamepad ? 'Press any button' : 'Press any key');
  const el = h(
    'section.screen.title-screen',
    { 'data-stage': attractShown ? 'menu' : 'attract' },
    h(
      'div.title-brand',
      {},
      h('h1.logo', {}, h('img.logo-img', { src: assetUrl('assets/ui/fox-fighters-logo-v3.webp'), alt: 'FOX FIGHTERS', draggable: 'false' })),
      h('p.tagline', {}, 'Eight fighters. One castle gate.'),
    ),
    press,
    menu,
    news,
    lobby,
    art,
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
    focusFirst();
  };
  const focusFirst = () => {
    const wide = window.matchMedia('(min-aspect-ratio: 13/10)').matches;
    (el.querySelector(wide ? '#menu-cpu' : '#m-menu-cpu') as HTMLElement | null)?.focus({ preventScroll: true });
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
      if (el.dataset.stage === 'menu') focusFirst();
      else press.focus();
    },
    onAction(a: MenuAction) {
      // the key that dismissed the attract screen must not also activate a menu item
      if (performance.now() - startedAt < 300) return true;
      if (el.dataset.stage === 'attract') {
        start();
        return true;
      }
      if (a === 'back' && art.classList.contains('modes-open')) {
        art.classList.remove('modes-open');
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
      offProfiles();
    },
  };
}

/* ------------------------------------------------------------------ FOX lobby */

const ICON: Record<string, string> = {
  swords: 'M4 4l9 9M7 4H4v3M20 4l-9 9M17 4h3v3M6 14l4 4M5 19l3-3M18 14l-4 4M19 19l-3-3',
  versus: 'M8 8a3 3 0 1 0 0-.01M16 8a3 3 0 1 0 0-.01M3 20c0-3 2.5-5 5-5s5 2 5 5M11 20c0-3 2.5-5 5-5s5 2 5 5',
  target: 'M12 3a9 9 0 1 0 .01 0M12 7a5 5 0 1 0 .01 0M12 11a1 1 0 1 0 .01 0',
  fighters: 'M7 4l-4 3 2 4 2-1v10h10V10l2 1 2-4-4-3-2 2h-6z',
  gear: 'M12 9a3 3 0 1 0 .01 0M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  book: 'M4 5c3-1.5 5.5-1 8 1 2.5-2 5-2.5 8-1v14c-3-1.5-5.5-1-8 1-2.5-2-5-2.5-8-1zM12 6v14',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  home: 'M3 11l9-7 9 7M6 9v11h12V9',
  news: 'M3 10v4h3l7 4V6L6 10zM16 9c1.5 1 1.5 5 0 6M18.5 7c3 2 3 8 0 10',
  chevron: 'M9 5l7 7-7 7',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-4-6-4-6-1s6 1 6 1zM12 7c2-4 6-4 6-1s-6 1-6 1z',
  wave: 'M2 15c2.5-3 4.5-3 7 0s4.5 3 7 0 4-2.6 6-1M3 20c2-2 4-2 6 0s4 2 6 0 4-2 6 0M6 11l5-6 7 6z',
  crown: 'M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z',
};

function icon(name: string, cls = 'fx-ico'): SVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICON[name]);
  s.appendChild(p);
  return s;
}

/**
 * The main menu after "press any key": FOX in front of the castle (the user's key art), a slanted
 * menu column on the left, news cards on the right, quick buttons bottom right and a news ticker.
 * Every button opens a real part of the game.
 */
const fmtNum = (n: number) => n.toLocaleString('en-US');

/** Daily reward from a menu button: claims it, or explains why it cannot. */
function claimDailyFrom(profiles: Profiles, hd: MainMenuHandlers, say: (msg: string) => void): void {
  if (!profiles.active) {
    hd.login();
    return;
  }
  const got = profiles.claimDaily();
  say(got ? `Daily reward: +${got.coins} coins, +${got.gems} gems` : 'Daily reward already claimed. Come back tomorrow');
}

function foxLobby(hd: MainMenuHandlers, profiles: Profiles, toTitle: () => void): HTMLElement {
  const row = (id: string, ico: string, label: string, sub: string, run: () => void, extra = '') =>
    h(`button.fx-row${extra}`, { 'data-nav': true, id, onclick: run }, icon(ico), h('span.fx-row-text', {}, h('b', {}, label), h('small', {}, sub)), extra ? icon('chevron', 'fx-ico fx-chev') : null);
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  const quick = (id: string, ico: string, label: string, run: () => void) => h('button.fx-quick', { 'data-nav': true, id, onclick: run, 'aria-label': label }, icon(ico), h('span', {}, label));
  const show = (id: string) => h('img', { src: assetUrl(`assets/ui/showcase/${id}.webp`), alt: '', draggable: 'false' });
  const avatar = h('img.fx-avatar', { src: assetUrl('assets/ui/faces/fox.webp'), alt: '' }) as HTMLImageElement;
  const pname = h('b', {}, 'Guest');
  const psub = h('small', {}, 'Tap to log in');
  const player = h('button.fx-player', { 'data-nav': true, id: 'm-menu-player', onclick: hd.player, 'aria-label': 'Player profile' }, h('span.fx-avatar-wrap', {}, avatar), h('span.fx-player-text', {}, pname, psub));
  const coins = h('b', { id: 'm-menu-coins' }, '0');
  const gems = h('b', { id: 'm-menu-gems' }, '0');
  const wallet = h('button.fx-wallet', { 'data-nav': true, onclick: hd.player, 'aria-label': 'Coins and gems' }, h('span.pp-coin', { 'aria-hidden': 'true' }, '$'), coins, h('span.pp-gem', { 'aria-hidden': 'true' }), gems);
  const toast = h('div.art-soon', { role: 'status', 'aria-live': 'polite' });
  let toastT = 0;
  const say = (msg: string) => {
    toast.textContent = msg;
    toast.classList.remove('show');
    void toast.offsetWidth;
    toast.classList.add('show');
    clearTimeout(toastT);
    toastT = window.setTimeout(() => toast.classList.remove('show'), 2200);
  };
  const render = () => {
    const p = profiles.active;
    avatar.src = assetUrl(`assets/ui/faces/${p?.avatar ?? 'fox'}.webp`);
    pname.textContent = p ? p.name : 'Guest';
    psub.textContent = p ? `Lv.${p.level} · ${p.wins} W / ${p.losses} L` : 'Tap to log in';
    coins.textContent = fmtNum(p?.coins ?? 0);
    gems.textContent = fmtNum(p?.gems ?? 0);
  };
  render();
  const root = h(
    'div.fx-lobby',
    { style: `--bg:url('${new URL(assetUrl('assets/ui/menu-bg.webp'), document.baseURI).href}')` },
    h('img.fx-logo', { src: assetUrl('assets/ui/fox-fighters-logo-v3.webp'), alt: 'FOX FIGHTERS', draggable: 'false' }),
    player,
    wallet,
    h('div.fx-top', {}, quick('menu-top-moves', 'book', 'Moves', () => hd.moveLists()), quick('menu-top-settings', 'gear', 'Settings', hd.settings), quick('menu-top-full', 'full', 'Fullscreen', fullscreen)),
    h(
      'nav.fx-menu',
      { 'aria-label': 'Main menu' },
      row('m-menu-cpu', 'swords', 'Play', 'Jump into the battle!', hd.cpu, '.fx-play'),
      row('m-menu-versus', 'versus', 'Versus', 'Two players, one keyboard', hd.versus),
      row('m-menu-training', 'target', 'Training', 'Practice your combos', hd.training),
      row('m-menu-jetski', 'wave', 'Jetski Racing', '3D racing, solo or online', hd.jetski),
      row('m-menu-challenge', 'crown', 'Ultimate Challenge', 'Fight, then race', hd.challenge),
      row('m-menu-moves', 'fighters', 'Characters', 'Fighters and their moves', () => hd.moveLists()),
      row('m-menu-settings', 'gear', 'Settings', 'Controls, sound, graphics', hd.settings),
    ),
    h(
      'aside.fx-cards',
      { 'aria-label': 'News' },
      h(
        'section.fx-card.fx-card-a',
        {},
        h('div.fx-card-art', { 'aria-hidden': 'true' }, show('nyx'), show('nova'), show('fox')),
        h('p.fx-card-title', {}, h('span', {}, 'New fighter'), h('b', {}, 'NOVA')),
        h('button.fx-cta', { 'data-nav': true, id: 'menu-nova', onclick: () => hd.moveLists('nova') }, 'See her moves', icon('chevron', 'fx-ico fx-cta-chev')),
      ),
      h(
        'section.fx-card.fx-card-b',
        {},
        h('span.fx-chip', {}, 'Update'),
        h('div.fx-card-art', { 'aria-hidden': 'true' }, show('orin')),
        h('p.fx-card-title', {}, h('b', {}, 'Climax supers'), h('span', {}, 'now at 2 bars')),
        h('button.fx-cta', { 'data-nav': true, id: 'menu-try', onclick: hd.training }, 'Try in training', icon('chevron', 'fx-ico fx-cta-chev')),
      ),
    ),
    h('div.fx-quickbar', {}, quick('menu-q-moves', 'book', 'Moves', () => hd.moveLists()), quick('menu-q-settings', 'gear', 'Settings', hd.settings), quick('menu-q-full', 'full', 'Fullscreen', fullscreen), quick('menu-title', 'home', 'Title', toTitle)),
    h('div.fx-news', {}, icon('news', 'fx-ico fx-news-ico'), h('b', {}, 'News'), h('span', {}, 'NOVA has joined the roster, and Climax supers now cost 2 bars. Let\'s battle!')),
    toast,
  );
  root.addEventListener('profile', render);
  // the quickbar gets a daily-reward button next to the others
  root.querySelector('.fx-quickbar')?.prepend(quick('m-menu-daily', 'gift', 'Daily', () => claimDailyFrom(profiles, hd, say)));
  return root;
}

/* ------------------------------------------------------------------ menu art (wide screens) */

/** Hotspots on the menu artwork, in its own pixels (1672 x 941). */
const ART_W = 1672;
const ART_H = 941;

/**
 * The main menu exactly as designed: the supplied artwork fills the screen and every painted button
 * on it is a real button. Parts of the design the game does not have yet say "Coming soon".
 */
function foxArtMenu(hd: MainMenuHandlers, profiles: Profiles): HTMLElement {
  const soon = h('div.art-soon', { role: 'status', 'aria-live': 'polite' });
  let soonT = 0;
  const say = (msg: string, ms = 1800) => {
    soon.textContent = msg;
    soon.classList.remove('show');
    void soon.offsetWidth;
    soon.classList.add('show');
    clearTimeout(soonT);
    soonT = window.setTimeout(() => soon.classList.remove('show'), ms);
  };
  const comingSoon = (what: string) => () => say(`${what}: coming soon`);
  const live = artLive(profiles);
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  const hot = (id: string, label: string, box: [number, number, number, number], run: () => void, shape = '') =>
    h(`button.art-hot${shape}`, {
      'data-nav': true,
      id,
      'aria-label': label,
      title: label,
      onclick: run,
      style: `left:${((box[0] / ART_W) * 100).toFixed(3)}%;top:${((box[1] / ART_H) * 100).toFixed(3)}%;width:${(((box[2] - box[0]) / ART_W) * 100).toFixed(3)}%;height:${(((box[3] - box[1]) / ART_H) * 100).toFixed(3)}%`,
    });
  const modes = h(
    'div.art-modes',
    { role: 'dialog', 'aria-label': 'Game modes' },
    h(
      'section.art-modes-col',
      { 'aria-labelledby': 'modes-separate' },
      h('p.art-modes-title', { id: 'modes-separate' }, 'Play games separately'),
      h('p.art-modes-game', {}, 'FOX Fighting Arena'),
      h('button.art-mode', { 'data-nav': true, id: 'menu-cpu2', onclick: hd.cpu }, h('b', {}, 'Solo'), h('small', {}, 'Best of three against the CPU')),
      h('button.art-mode', { 'data-nav': true, id: 'menu-versus', onclick: hd.versus }, h('b', {}, 'Versus'), h('small', {}, 'Two players, one keyboard or two pads')),
      h('button.art-mode', { 'data-nav': true, id: 'menu-training', onclick: hd.training }, h('b', {}, 'Training'), h('small', {}, 'Practice combos on a dummy')),
      h('p.art-modes-game', {}, 'FOX Jetski Racing ', h('span.art-new', {}, 'New')),
      h('button.art-mode.jet', { 'data-nav': true, id: 'menu-jetski', onclick: hd.jetski }, h('b', {}, 'Jetski Racing'), h('small', {}, 'Three races in 3D: against the CPU, or a friend online')),
    ),
    h(
      'section.art-modes-col',
      { 'aria-labelledby': 'modes-challenge' },
      h('p.art-modes-title', { id: 'modes-challenge' }, 'FOX Ultimate Challenge'),
      h(
        'button.art-mode.challenge',
        { 'data-nav': true, id: 'menu-challenge', onclick: hd.challenge },
        h('b', {}, 'Start the challenge'),
        h('small', {}, 'One rival through every game. The stage results add up.'),
        h(
          'span.art-stages',
          {},
          h('span', {}, h('i', {}, '1'), 'Fighting Arena'),
          h('span', {}, h('i', {}, '2'), 'Jetski Racing'),
          h('span.soon', {}, h('i', {}, '3'), 'Coming soon'),
        ),
      ),
    ),
  );
  const stage = h(
    'div.art-stage',
    {},
    h('img.art-img', { src: assetUrl('assets/ui/menu-art.webp'), alt: '', draggable: 'false' }),
    hot('menu-cpu', 'Play', [22, 228, 525, 348], hd.cpu, '.art-slant'),
    hot('menu-modes', 'Game modes', [25, 368, 447, 445], () => {
      art.classList.add('modes-open');
      (modes.querySelector('button') as HTMLElement).focus();
    }, '.art-slant'),
    hot('menu-moves', 'Characters', [25, 460, 428, 540], () => hd.moveLists(), '.art-slant'),
    hot('menu-shop', 'Shop', [25, 552, 422, 628], comingSoon('Shop'), '.art-slant'),
    hot('menu-leaderboard', 'Leaderboard', [25, 640, 418, 715], comingSoon('Leaderboard'), '.art-slant'),
    hot('menu-events', 'Events', [25, 725, 410, 800], comingSoon('Events'), '.art-slant'),
    live.el,
    hot('menu-player', 'Player profile', [425, 15, 730, 92], hd.player),
    hot('menu-coins', 'Coins', [862, 18, 1052, 62], hd.player),
    hot('menu-gems', 'Gems', [1085, 18, 1257, 62], hd.player),
    hot('menu-trophy', 'Trophies', [1358, 14, 1428, 70], comingSoon('Trophies')),
    hot('menu-mail', 'Mail', [1438, 14, 1510, 70], comingSoon('Mail')),
    hot('menu-settings', 'Settings', [1518, 14, 1590, 70], hd.settings),
    hot('menu-full', 'Fullscreen', [1594, 14, 1664, 70], fullscreen),
    hot('menu-pass', 'Season 1 battle pass', [1258, 120, 1650, 450], comingSoon('Battle pass')),
    hot('menu-event', 'Vibe Vibers event', [1290, 478, 1650, 708], comingSoon('Vibe Vibers event')),
    hot('menu-daily', 'Daily rewards', [1208, 815, 1328, 912], () => claimDailyFrom(profiles, hd, say)),
    hot('menu-missions', 'Missions', [1335, 815, 1432, 912], comingSoon('Missions')),
    hot('menu-friends', 'Friends', [1440, 815, 1538, 912], comingSoon('Friends')),
    hot('menu-backpack', 'Backpack', [1545, 815, 1645, 912], comingSoon('Backpack')),
    soon,
  );
  const art = h('div.art-menu', {}, stage, h('div.art-modes-back', { onclick: () => art.classList.remove('modes-open') }), modes);
  art.addEventListener('profile', live.render);
  return art;
}

/** Place an element over the artwork by a box in artwork pixels. */
function artBox(box: [number, number, number, number]): string {
  return `left:${((box[0] / ART_W) * 100).toFixed(3)}%;top:${((box[1] / ART_H) * 100).toFixed(3)}%;width:${(((box[2] - box[0]) / ART_W) * 100).toFixed(3)}%;height:${(((box[3] - box[1]) / ART_H) * 100).toFixed(3)}%`;
}

/**
 * The live player panel and wallet painted over the artwork's placeholder ones ("Player001", "Lv.25",
 * 125,750 coins, 2,580 gems), so the menu shows the logged-in player's real name, face, level, XP,
 * coins and gems.
 */
function artLive(profiles: Profiles): { el: HTMLElement; render: () => void } {
  const face = h('img', { src: assetUrl('assets/ui/faces/fox.webp'), alt: '', draggable: 'false' }) as HTMLImageElement;
  const name = h('b.art-pl-name', {});
  const lv = h('b.art-pl-lv', {});
  const fill = h('i', {});
  const bar = h('span.art-pl-bar', {}, fill);
  const coins = h('b.art-num', { id: 'menu-coins-value' });
  const gems = h('b.art-num', { id: 'menu-gems-value' });
  const el = h(
    'div.art-live',
    { 'aria-hidden': 'true' },
    h('span.art-pl-face', { style: artBox([432, 18, 499, 85]) }, face),
    h('span.art-pl-plate', { style: artBox([516, 20, 740, 88]) }, name, h('span.art-pl-row', {}, lv, bar)),
    h('span.art-num-plate', { style: artBox([912, 23, 1012, 56]) }, coins),
    h('span.art-num-plate', { style: artBox([1132, 23, 1214, 56]) }, gems),
  );
  const render = () => {
    const p = profiles.active;
    face.src = assetUrl(`assets/ui/faces/${p?.avatar ?? 'fox'}.webp`);
    name.textContent = p ? p.name : 'Guest';
    lv.textContent = p ? `Lv.${p.level}` : 'Log in';
    el.classList.toggle('guest', !p);
    fill.style.width = p ? `${((p.xp / xpForLevel(p.level)) * 100).toFixed(1)}%` : '0%';
    coins.textContent = fmtNum(p?.coins ?? 0);
    gems.textContent = fmtNum(p?.gems ?? 0);
    el.dataset.daily = p && p.dailyClaimed !== today() ? 'ready' : '';
  };
  render();
  return { el, render };
}
