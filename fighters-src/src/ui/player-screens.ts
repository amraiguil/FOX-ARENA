import { ROSTER } from '../characters/character-registry';
import { DAILY_COINS, DAILY_GEMS, xpForLevel, today, type Profile, type Profiles } from '../app/profile';
import { assetUrl } from '../engine/asset-loader';
import { h, type Screen } from './dom';

const faceUrl = (id: string) => assetUrl(`assets/ui/faces/${id}.webp`);
const fighterName = (id: string) => ROSTER.find((c) => c.id === id)?.displayName ?? id.toUpperCase();
const fmt = (n: number) => n.toLocaleString('en-US');

export function coinIcon(): HTMLElement {
  return h('span.pp-coin', { 'aria-hidden': 'true' }, '$');
}
export function gemIcon(): HTMLElement {
  return h('span.pp-gem', { 'aria-hidden': 'true' });
}

/** Level badge + XP progress bar. */
export function levelBar(p: Profile): HTMLElement {
  const need = xpForLevel(p.level);
  return h(
    'span.pp-level',
    {},
    h('b.pp-lv', {}, `Lv.${p.level}`),
    h('span.pp-xp', { role: 'progressbar', 'aria-label': `XP ${p.xp} of ${need}`, 'aria-valuenow': String(p.xp), 'aria-valuemax': String(need) }, h('i', { style: `width:${((p.xp / need) * 100).toFixed(1)}%` })),
  );
}

/**
 * Login: pick an existing player on this device, or type a new player name and choose a face.
 * Logging in with a name that already exists opens that player.
 */
export function loginScreen(profiles: Profiles, done: () => void, cancel: () => void): Screen {
  let avatar = 'fox';
  const input = h('input.login-input', { id: 'login-name', type: 'text', maxlength: '16', placeholder: 'Player name', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Player name' }) as HTMLInputElement;
  const err = h('p.login-err', { role: 'alert' });
  const faces = h(
    'div.login-faces',
    { role: 'radiogroup', 'aria-label': 'Avatar' },
    ...ROSTER.map((c) =>
      h(
        'button.login-face',
        {
          'data-nav': true,
          role: 'radio',
          'aria-checked': c.id === avatar ? 'true' : 'false',
          'aria-label': c.displayName,
          onclick: (e: Event) => {
            avatar = c.id;
            faces.querySelectorAll('.login-face').forEach((b) => b.setAttribute('aria-checked', b === e.currentTarget ? 'true' : 'false'));
          },
        },
        h('img', { src: faceUrl(c.id), alt: '' }),
      ),
    ),
  );
  const submit = () => {
    const name = input.value.trim();
    if (!name) {
      err.textContent = 'Type a player name first.';
      input.focus();
      return;
    }
    profiles.login(name, avatar);
    done();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') submit();
    if (e.key === 'Escape') cancel();
  });
  const existing = profiles.all.length
    ? h(
        'section.login-existing',
        {},
        h('h3', {}, 'Players on this device'),
        h(
          'div.login-list',
          {},
          ...profiles.all.map((p) =>
            h(
              'button.login-player',
              { 'data-nav': true, onclick: () => (profiles.login(p.id), done()) },
              h('img', { src: faceUrl(p.avatar), alt: '' }),
              h('span', {}, h('b', {}, p.name), h('small', {}, `Lv.${p.level} · ${p.wins} wins`)),
            ),
          ),
        ),
      )
    : null;
  const el = h(
    'section.screen.player-screen.login-screen',
    {},
    h(
      'div.panel.login-panel',
      {},
      h('div.panel-top', {}, h('h2', {}, 'Player login'), h('button.close', { 'data-nav': true, id: 'login-close', onclick: cancel }, 'Back')),
      existing,
      h('h3', {}, existing ? 'New player' : 'Create your player'),
      h('div.login-row', {}, input, h('button.cta', { 'data-nav': true, id: 'login-go', onclick: submit }, 'Log in')),
      err,
      h('p.login-label', {}, 'Choose your face'),
      faces,
      h('p.login-note', {}, `New players start with 500 coins and 10 gems. Your progress is saved in this browser.`),
    ),
  );
  return {
    el,
    mounted() {
      input.focus();
    },
    onBack: cancel,
  };
}

/** Player page: level, coins, gems, match record, favourite fighters and recent matches. */
export function playerPage(profiles: Profiles, hd: { close(): void; login(): void }): Screen {
  const el = h('section.screen.player-screen.player-page', {});
  const render = () => {
    const p = profiles.active;
    if (!p) {
      el.replaceChildren(h('div.panel', {}, h('h2', {}, 'No player logged in'), h('button.cta', { 'data-nav': true, onclick: hd.login }, 'Log in')));
      return;
    }
    const rate = p.matches ? Math.round((p.wins / p.matches) * 100) : 0;
    const favs = Object.entries(p.fighters).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const claimed = p.dailyClaimed === today();
    const stat = (label: string, value: string, cls = '') => h(`div.pp-stat${cls}`, {}, h('b', {}, value), h('small', {}, label));
    el.replaceChildren(
      h(
        'div.panel.pp-panel',
        {},
        h('div.panel-top', {}, h('h2', {}, 'Player'), h('button.close', { 'data-nav': true, id: 'player-close', onclick: hd.close }, 'Back')),
        h(
          'div.pp-head',
          {},
          h('img.pp-face', { src: faceUrl(p.avatar), alt: '' }),
          h('div.pp-who', {}, h('p.pp-name', {}, p.name), levelBar(p), h('small.pp-xptext', {}, `${fmt(p.xp)} / ${fmt(xpForLevel(p.level))} XP to level ${p.level + 1}`)),
          h('div.pp-wallet', {}, h('span.pp-money', {}, coinIcon(), h('b', { id: 'pp-coins' }, fmt(p.coins)), h('small', {}, 'Coins')), h('span.pp-money', {}, gemIcon(), h('b', { id: 'pp-gems' }, fmt(p.gems)), h('small', {}, 'Gems'))),
        ),
        h('div.pp-stats', {}, stat('Matches played', fmt(p.matches)), stat('Wins', fmt(p.wins), '.win'), stat('Losses', fmt(p.losses), '.loss'), stat('Win rate', `${rate}%`)),
        h(
          'div.pp-cols',
          {},
          h(
            'section',
            {},
            h('h3', {}, 'Favourite fighters'),
            favs.length
              ? h('ul.pp-favs', {}, ...favs.map(([id, n]) => h('li', {}, h('img', { src: faceUrl(id), alt: '' }), h('b', {}, fighterName(id)), h('small', {}, `${n} ${n === 1 ? 'match' : 'matches'}`))))
              : h('p.pp-empty', {}, 'Play a match to see your favourites here.'),
            h('h3', {}, 'Daily reward'),
            h(
              'button.cta.pp-daily',
              {
                'data-nav': true,
                id: 'player-daily',
                disabled: claimed,
                onclick: () => {
                  profiles.claimDaily();
                  render();
                },
              },
              claimed ? 'Claimed today' : `Claim ${DAILY_COINS} coins + ${DAILY_GEMS} gems`,
            ),
          ),
          h(
            'section',
            {},
            h('h3', {}, 'Recent matches'),
            p.history.length
              ? h(
                  'ul.pp-history',
                  {},
                  ...p.history.slice(0, 8).map((m) =>
                    h(
                      `li.pp-${m.result}`,
                      {},
                      h('b', {}, m.result === 'win' ? 'Win' : m.result === 'loss' ? 'Loss' : 'Draw'),
                      h('span', {}, `${fighterName(m.fighter)} vs ${fighterName(m.opponent)}`),
                      h('small', {}, `+${m.coins} coins · +${m.xp} XP`),
                    ),
                  ),
                )
              : h('p.pp-empty', {}, 'No matches yet. Fight the CPU or a friend to start your record.'),
          ),
        ),
        h(
          'div.pp-actions',
          {},
          h('button.menu-item.compact', { 'data-nav': true, id: 'player-switch', onclick: hd.login }, h('span.menu-label', {}, 'Switch player')),
          h(
            'button.menu-item.compact',
            {
              'data-nav': true,
              id: 'player-logout',
              onclick: () => {
                profiles.logout();
                hd.close();
              },
            },
            h('span.menu-label', {}, 'Log out'),
          ),
        ),
      ),
    );
  };
  render();
  const off = profiles.onChange(render);
  return {
    el,
    mounted() {
      (el.querySelector('#player-close') as HTMLElement | null)?.focus();
    },
    onBack: hd.close,
    dispose: off,
  };
}
