import type { Profiles } from '../app/profile';
import { assetUrl } from '../engine/asset-loader';
import { h, type Screen } from './dom';
import { claimDailyFrom } from './main-menu';

export interface HubHandlers {
  /** FOX Fighters: the fighting game's own menu */
  fighters(): void;
  /** FOX Jetski Racing lobby */
  jetski(): void;
  /** the 3 games challenge */
  challenge(): void;
  settings(): void;
  /** player page (or the login screen when nobody is logged in) */
  player(): void;
  login(): void;
}

/** The hub picture's own size: every hit area below is in its pixels. */
const PW = 1671;
const PH = 941;
const at = (x1: number, y1: number, x2: number, y2: number) =>
  `left:${((x1 / PW) * 100).toFixed(3)}%;top:${((y1 / PH) * 100).toFixed(3)}%;width:${(((x2 - x1) / PW) * 100).toFixed(3)}%;height:${(((y2 - y1) / PH) * 100).toFixed(3)}%`;

const fmtNum = (n: number) => n.toLocaleString('en-US');

/**
 * The game's main menu: the supplied picture, shown whole and unchanged, with a see-through button laid
 * exactly over each button painted in it. FOX FIGHTERS opens the fighting game's menu, JETSKI RACING the
 * racing lobby, 3 GAMES CHALLENGE starts the challenge. Parts the game does not have yet say so.
 * A logged-in player's name, level, face, coins and gems are written over the picture's guest values.
 */
export function hubMenu(hd: HubHandlers, opts: { profiles: Profiles }): Screen {
  const profiles = opts.profiles;
  const picture = new URL(assetUrl('assets/ui/hub-menu.webp'), document.baseURI).href;

  const toast = h('div.art-soon.hub-toast', { role: 'status', 'aria-live': 'polite' });
  let toastT = 0;
  const say = (msg: string, ms = 2000) => {
    toast.textContent = msg;
    toast.classList.remove('show');
    void toast.offsetWidth;
    toast.classList.add('show');
    clearTimeout(toastT);
    toastT = window.setTimeout(() => toast.classList.remove('show'), ms);
  };
  const soon = (what: string) => () => say(`${what}: coming soon`);
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  const hit = (id: string, label: string, box: string, run: () => void, cls = '') =>
    h(`button.hub-hit${cls}`, { 'data-nav': true, id, style: box, 'aria-label': label, title: label, onclick: run });

  // the logged-in player over the picture's "Guest / Log in / 0 / 0"
  const face = h('img', { alt: '', draggable: 'false' }) as HTMLImageElement;
  const name = h('b', {});
  const level = h('b', {});
  const coins = h('b', { id: 'hub-coins' });
  const gems = h('b', { id: 'hub-gems' });
  const live = h(
    'div.hub-live',
    { 'aria-hidden': 'true' },
    h('span.hub-face', { style: at(433, 15, 499, 83) }, face),
    h('span.hub-name', { style: at(512, 13, 738, 52) }, name),
    h('span.hub-level', { style: at(517, 57, 602, 88) }, level),
    h('span.hub-num', { style: at(908, 21, 1000, 56) }, coins),
    h('span.hub-num', { style: at(1128, 21, 1215, 56) }, gems),
  );
  const render = () => {
    const p = profiles.active;
    live.classList.toggle('on', !!p);
    if (!p) return;
    face.src = assetUrl(`assets/ui/faces/${p.avatar ?? 'fox'}.webp`);
    name.textContent = p.name;
    level.textContent = `Lv.${p.level}`;
    coins.textContent = fmtNum(p.coins);
    gems.textContent = fmtNum(p.gems);
  };
  render();
  const offProfiles = profiles.onChange(render);

  const stage = h(
    'div.hub-stage',
    {},
    h('img.hub-picture', { src: picture, alt: 'FOX Fighters: choose your game', draggable: 'false' }),
    live,
    // top bar
    hit('hub-player', 'Player profile', at(422, 8, 742, 92), hd.player),
    hit('hub-login', 'Log in', at(517, 57, 602, 88), () => (profiles.active ? hd.player() : hd.login()), '.hub-pill'),
    hit('hub-coins-btn', 'Coins', at(864, 17, 1050, 59), hd.player, '.hub-pill'),
    hit('hub-gems-btn', 'Gems', at(1087, 17, 1258, 59), hd.player, '.hub-pill'),
    hit('hub-trophies', 'Trophies', at(1360, 12, 1432, 68), soon('Trophies')),
    hit('hub-mail', 'Mail', at(1438, 12, 1510, 68), soon('Mail')),
    hit('hub-settings', 'Settings', at(1518, 12, 1592, 68), hd.settings),
    hit('hub-fullscreen', 'Fullscreen', at(1600, 12, 1668, 68), fullscreen),
    // the challenge banner: the whole banner and its START CHALLENGE button start the challenge
    hit('hub-challenge-banner', '3 Games Challenge', at(140, 186, 1372, 384), hd.challenge, '.hub-banner'),
    hit('hub-challenge', 'Start challenge', at(1380, 300, 1650, 375), hd.challenge, '.hub-slant'),
    // the game cards and their PLAY buttons
    hit('hub-fighters', 'FOX Fighters: Fighting Arena', at(10, 416, 652, 794), hd.fighters, '.hub-card'),
    hit('hub-fighters-play', 'Play FOX Fighters', at(435, 728, 625, 790), hd.fighters, '.hub-slant'),
    hit('hub-jetski', 'Jetski Racing', at(646, 416, 1148, 794), hd.jetski, '.hub-card'),
    hit('hub-jetski-play', 'Play Jetski Racing', at(940, 728, 1112, 788), hd.jetski, '.hub-slant'),
    hit('hub-soon', 'Third game: coming soon', at(1135, 410, 1655, 790), () => say('The third game is coming soon'), '.hub-card'),
    // bottom right
    hit('hub-daily', 'Daily rewards', at(1215, 825, 1322, 915), () => claimDailyFrom(profiles, hd, say)),
    hit('hub-missions', 'Missions', at(1328, 825, 1433, 915), soon('Missions')),
    hit('hub-friends', 'Friends', at(1437, 825, 1542, 915), soon('Friends')),
    hit('hub-backpack', 'Backpack', at(1547, 825, 1652, 915), soon('Backpack')),
    toast,
  );
  const el = h('section.screen.hub-menu', { style: `--pic:url('${picture}')` }, stage);

  return {
    el,
    mounted() {
      (el.querySelector('#hub-fighters-play') as HTMLElement | null)?.focus({ preventScroll: true });
    },
    dispose() {
      offProfiles();
      clearTimeout(toastT);
    },
  };
}
