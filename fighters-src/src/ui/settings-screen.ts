import type { Difficulty } from '../ai/cpu-controller';
import { defaultSettings, JET_ACTIONS, type Settings } from '../app/settings';
import { ACTIONS, ACTION_LABEL, keyLabel, type InputManager } from '../engine/input';
import { h, type MenuAction, type Screen } from './dom';

type Tab = 'gameplay' | 'audio' | 'video' | 'controls' | 'jetski';
const TABS: Array<[Tab, string]> = [
  ['gameplay', 'Gameplay'],
  ['audio', 'Audio'],
  ['video', 'Video'],
  ['controls', 'Fight keys'],
  ['jetski', 'Jetski keys'],
];

export function settingsScreen(s: Settings, input: InputManager, onChange: (s: Settings) => void, onClose: () => void): Screen {
  let tab: Tab = 'gameplay';
  const segmented = <T extends string | number>(label: string, values: Array<[T, string]>, get: () => T, set: (v: T) => void) =>
    h(
      'div.setting',
      { role: 'group', 'aria-label': label },
      h('span.setting-label', {}, label),
      h(
        'div.segmented',
        {},
        ...values.map(([v, text]) =>
          h(
            'button.seg',
            {
              'data-nav': true,
              'aria-pressed': String(get() === v),
              onclick: (e: Event) => {
                set(v);
                onChange(s);
                (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('.seg').forEach((x) => x.setAttribute('aria-pressed', String(x === e.currentTarget)));
              },
            },
            text,
          ),
        ),
      ),
    );
  const slider = (id: string, label: string, get: () => number, set: (v: number) => void) => {
    const out = h('output', { for: id }, `${Math.round(get() * 100)}%`);
    return h(
      'label.setting.slider',
      { for: id },
      h('span.setting-label', {}, label),
      h('input', {
        id,
        type: 'range',
        min: 0,
        max: 100,
        step: 5,
        value: Math.round(get() * 100),
        'data-nav': true,
        oninput: (e: Event) => {
          const v = Number((e.target as HTMLInputElement).value) / 100;
          set(v);
          out.textContent = `${Math.round(v * 100)}%`;
          onChange(s);
        },
      }),
      out,
    );
  };

  const keysTable = h('div.keys');
  const renderKeys = () => {
    keysTable.replaceChildren(
      h('div.keys-head', {}, h('span', {}, 'Action'), h('span', {}, 'Player 1'), h('span', {}, 'Player 2')),
      ...ACTIONS.map((a) =>
        h(
          'div.keys-row',
          {},
          h('span', {}, ACTION_LABEL[a]),
          ...([0, 1] as const).map((p) =>
            h(
              'button.key-btn',
              {
                'data-nav': true,
                'aria-label': `${ACTION_LABEL[a]}, player ${p + 1}: ${s.keys[p][a].map(keyLabel).join(' or ') || 'unbound'}`,
                onclick: async (e: Event) => {
                  const b = e.currentTarget as HTMLButtonElement;
                  b.textContent = 'Press a key';
                  b.classList.add('listening');
                  const code = await input.captureNextKey();
                  if (code !== 'Escape' || a === 'start') {
                    for (const other of ACTIONS) s.keys[p][other] = s.keys[p][other].filter((c) => c !== code);
                    s.keys[p][a] = [code];
                    onChange(s);
                  }
                  input.clearMenuQueue();
                  renderKeys();
                  (keysTable.querySelectorAll('.keys-row')[ACTIONS.indexOf(a)].children[1 + p] as HTMLElement).focus();
                },
              },
              ...(s.keys[p][a].length ? s.keys[p][a].map((k) => h('kbd', {}, keyLabel(k))) : [h('span', {}, 'Unbound')]),
            ),
          ),
        ),
      ),
    );
  };

  // FOX Jetski Racing: two keys per action (a main key and an alternative)
  const jetTable = h('div.keys.jet-keys');
  const renderJetKeys = () => {
    jetTable.replaceChildren(
      h('div.keys-head', {}, h('span', {}, 'Action'), h('span', {}, 'Key'), h('span', {}, 'Alternative')),
      ...JET_ACTIONS.map(([a, label], row) =>
        h(
          'div.keys-row',
          {},
          h('span', {}, label),
          ...([0, 1] as const).map((slot) =>
            h(
              'button.key-btn',
              {
                'data-nav': true,
                id: `jetkey-${a}-${slot}`,
                'aria-label': `${label}, ${slot ? 'alternative key' : 'key'}: ${s.jetKeys[a][slot] ? keyLabel(s.jetKeys[a][slot]) : 'unbound'}`,
                onclick: async (e: Event) => {
                  const b = e.currentTarget as HTMLButtonElement;
                  b.textContent = 'Press a key';
                  b.classList.add('listening');
                  const code = await input.captureNextKey();
                  if (code !== 'Escape') {
                    // a key drives one action only
                    for (const [other] of JET_ACTIONS) s.jetKeys[other] = s.jetKeys[other].map((c) => (c === code ? '' : c));
                    const next = [s.jetKeys[a][0] ?? '', s.jetKeys[a][1] ?? ''];
                    next[slot] = code;
                    s.jetKeys[a] = next;
                    onChange(s);
                  }
                  input.clearMenuQueue();
                  renderJetKeys();
                  (jetTable.querySelectorAll('.keys-row')[row].children[1 + slot] as HTMLElement).focus();
                },
              },
              s.jetKeys[a][slot] ? h('kbd', {}, keyLabel(s.jetKeys[a][slot])) : h('span', {}, 'Unbound'),
            ),
          ),
        ),
      ),
    );
  };

  const body = h('div.settings-body', { role: 'tabpanel' });
  const tabsEl = h('div.settings-tabs', { role: 'tablist' });
  const render = () => {
    tabsEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    if (tab === 'gameplay')
      body.replaceChildren(
        segmented<Difficulty>('Default CPU difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], () => s.difficulty, (v) => (s.difficulty = v)),
        segmented<60 | 99>('Round timer', [[60, '60 seconds'], [99, '99 seconds']], () => s.roundSeconds, (v) => (s.roundSeconds = v)),
        segmented<'on' | 'off'>('Show hitboxes', [['off', 'Off'], ['on', 'On']], () => (s.showHitboxes ? 'on' : 'off'), (v) => (s.showHitboxes = v === 'on')),
      );
    else if (tab === 'audio')
      body.replaceChildren(slider('set-sfx', 'Sound effects', () => s.sfxVolume, (v) => (s.sfxVolume = v)));
    else if (tab === 'video')
      body.replaceChildren(
        segmented<'high' | 'low'>('Graphics', [['high', 'High, with shadows'], ['low', 'Fast']], () => s.quality, (v) => (s.quality = v)),
        segmented<'auto' | 'on' | 'off'>('Touch controls', [['auto', 'Automatic'], ['on', 'Always'], ['off', 'Off']], () => s.touchControls, (v) => (s.touchControls = v)),
        h(
          'div.setting',
          {},
          h('span.setting-label', {}, 'Display'),
          h('button.seg', { 'data-nav': true, onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => undefined) }, 'Toggle fullscreen'),
        ),
      );
    else if (tab === 'jetski') {
      renderJetKeys();
      body.replaceChildren(
        h('p.small', {}, 'Controls for FOX Jetski Racing. Select a key, then press the new one. Escape cancels.'),
        jetTable,
        h(
          'button.seg',
          {
            'data-nav': true,
            id: 'jetkeys-reset',
            onclick: () => {
              s.jetKeys = defaultSettings().jetKeys;
              onChange(s);
              renderJetKeys();
            },
          },
          'Restore default jetski keys',
        ),
      );
    } else {
      renderKeys();
      body.replaceChildren(
        h('p.small', {}, 'Select a key, then press the new one. Gamepads use X, Y and RB for punches, A, B and RT for kicks.'),
        keysTable,
        h(
          'button.seg',
          {
            'data-nav': true,
            onclick: () => {
              s.keys = defaultSettings().keys;
              onChange(s);
              renderKeys();
            },
          },
          'Restore default keys',
        ),
      );
    }
  };
  for (const [id, label] of TABS)
    tabsEl.append(
      h(
        'button.settings-tab',
        {
          'data-nav': true,
          'data-tab': id,
          role: 'tab',
          onclick: () => {
            tab = id;
            render();
          },
        },
        label,
      ),
    );
  render();

  const el = h(
    'section.screen.overlay.settings',
    { role: 'dialog', 'aria-label': 'Settings' },
    h('div.settings-panel', {}, h('div.panel-top', {}, h('h2', {}, 'Settings'), h('button.close', { 'data-nav': true, id: 'settings-close', onclick: onClose }, 'Done')), tabsEl, body),
  );
  return {
    el,
    mounted() {
      (tabsEl.querySelector('[aria-selected="true"]') as HTMLElement).focus();
    },
    onAction(a: MenuAction) {
      const active = document.activeElement as HTMLElement | null;
      if ((a === 'left' || a === 'right') && active?.classList.contains('settings-tab')) {
        const i = TABS.findIndex(([t]) => t === tab);
        tab = TABS[(i + (a === 'right' ? 1 : TABS.length - 1)) % TABS.length][0];
        render();
        (tabsEl.querySelector(`[data-tab="${tab}"]`) as HTMLElement).focus();
        return true;
      }
      return false;
    },
    onBack: onClose,
  };
}
