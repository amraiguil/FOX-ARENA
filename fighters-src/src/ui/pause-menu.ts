import type { DummyMode } from '../ai/cpu-controller';
import { h, type Screen } from './dom';

export interface PauseHandlers {
  resume(): void;
  moveList(): void;
  restart(): void;
  characterSelect(): void;
  mainMenu(): void;
  /** training only */
  dummy?(m: DummyMode): void;
  resetPositions?(): void;
  toggleHitboxes?(on: boolean): void;
}

const DUMMY_MODES: Array<[DummyMode, string]> = [
  ['stand', 'Stand still'],
  ['crouch', 'Crouch'],
  ['block', 'Block everything'],
  ['jump', 'Jump'],
  ['attack', 'Attack'],
  ['recover', 'Reversal on wake-up'],
  ['cpu', 'Fight back'],
];

/** Pause menu as a panel sliding in from the right; the frozen fight stays visible. */
export function pauseMenu(hd: PauseHandlers, opts: { training: boolean; dummyMode: DummyMode; hitboxes: boolean; matchInfo: string }): Screen {
  const btn = (label: string, fn: () => void, id?: string, danger = false) => h(`button.menu-item.compact${danger ? '.quiet' : ''}`, { 'data-nav': true, id, onclick: fn }, h('span.menu-label', {}, label));
  const training = opts.training
    ? h(
        'div.training-options',
        {},
        h('h3', {}, 'Dummy'),
        h(
          'div.chips',
          { role: 'group', 'aria-label': 'Dummy behaviour' },
          ...DUMMY_MODES.map(([m, label]) =>
            h(
              'button.chip',
              {
                'data-nav': true,
                'aria-pressed': String(m === opts.dummyMode),
                onclick: (e: Event) => {
                  hd.dummy?.(m);
                  (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', String(x === e.currentTarget)));
                },
              },
              label,
            ),
          ),
        ),
        h(
          'div.chips',
          {},
          h('button.chip', { 'data-nav': true, onclick: () => hd.resetPositions?.() }, 'Reset positions'),
          h(
            'button.chip',
            {
              'data-nav': true,
              'aria-pressed': String(opts.hitboxes),
              onclick: (e: Event) => {
                const el = e.currentTarget as HTMLElement;
                const on = el.getAttribute('aria-pressed') !== 'true';
                el.setAttribute('aria-pressed', String(on));
                hd.toggleHitboxes?.(on);
              },
            },
            'Show hitboxes',
          ),
        ),
      )
    : null;
  const el = h(
    'section.screen.overlay.pause',
    { role: 'dialog', 'aria-label': 'Paused' },
    h(
      'div.pause-panel',
      {},
      h('p.pause-info', {}, opts.matchInfo),
      h('h2', {}, 'Paused'),
      h(
        'nav.menu',
        {},
        btn('Resume', hd.resume, 'pause-resume'),
        btn('Move list', hd.moveList),
        btn(opts.training ? 'Restart training' : 'Restart match', hd.restart),
        btn('Change fighters', hd.characterSelect),
        btn('Quit to main menu', hd.mainMenu, 'pause-quit', true),
      ),
      training,
    ),
  );
  return {
    el,
    mounted() {
      (el.querySelector('#pause-resume') as HTMLElement).focus();
    },
    onBack: hd.resume,
  };
}
