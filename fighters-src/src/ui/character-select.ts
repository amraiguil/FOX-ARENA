import type { Difficulty } from '../ai/cpu-controller';
import type { FightMode } from '../app/fight-scene';
import { ROSTER } from '../characters/character-registry';
import type { CharacterDef } from '../combat/types';
import { ARENAS, type ArenaDef } from '../data/arenas/arenas';
import { assetUrl } from '../engine/asset-loader';
import { h, type MenuAction, type Screen } from './dom';
import { keyHints } from './main-menu';

export interface SelectResult {
  p1: CharacterDef;
  p2: CharacterDef;
  arena: ArenaDef;
  difficulty: Difficulty;
}

export interface SelectHandlers {
  hover(def: CharacterDef | null, slot: 0 | 1): void;
  start(r: SelectResult): void;
  back(): void;
  moveList(id: string): void;
}

const MODE_LABEL: Record<FightMode, string> = { cpu: 'Fight the CPU', versus: 'Versus', training: 'Training' };

/** Five-cell segmented meter (0..1) */
function cells(v: number): HTMLElement {
  const n = Math.max(1, Math.min(5, Math.round(v * 5)));
  return h('span.cells', { 'aria-label': `${n} of 5` }, ...Array.from({ length: 5 }, (_, i) => h(i < n ? 'i.on' : 'i')));
}

function stats(c: CharacterDef): HTMLElement {
  const s = c.stats;
  const norm = (v: number, lo: number, hi: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  const rows: Array<[string, number]> = [
    ['Health', norm(s.health, 860, 1160)],
    ['Speed', norm(s.walkSpeed, 0.03, 0.057)],
    ['Power', norm(s.attack * (c.normals[2].damage / 76), 0.86, 1.2)],
    ['Reach', norm(c.normals[4].hitboxes[0].box.x + c.normals[4].hitboxes[0].box.w / 2, 0.9, 1.3)],
  ];
  return h('dl.stats', {}, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, cells(0.15 + v * 0.85))]));
}

export function characterSelect(mode: FightMode, defaults: { difficulty: Difficulty; arena: string; focus?: string }, hd: SelectHandlers): Screen {
  let phase: 'p1' | 'p2' | 'setup' = 'p1';
  let p1: CharacterDef | null = null;
  let p2: CharacterDef | null = null;
  let difficulty = defaults.difficulty;
  let arena = ARENAS.find((a) => a.id === defaults.arena) ?? ARENAS[0];
  const p2Label = mode === 'versus' ? 'Player 2' : mode === 'training' ? 'Training dummy' : 'CPU';

  const prompt = h('h2.select-prompt', { 'aria-live': 'polite' });
  const sides = [0, 1].map((i) => h(`aside.pick.pick-${i}`, {})) as [HTMLElement, HTMLElement];
  const roster = h('div.roster', { role: 'listbox', 'aria-label': 'Fighters' });
  const setupPanel = h('div.setup-panel', { hidden: true });

  const tile = (c: CharacterDef) =>
    h(
      'button.banner',
      {
        'data-nav': true,
        'data-id': c.id,
        role: 'option',
        'aria-label': c.displayName,
        style: `--c:${c.color}`,
        onclick: () => pick(c),
        onfocus: () => hover(c),
        onmouseenter: () => hover(c),
      },
      h('img', { src: assetUrl(c.portraitPath ?? ''), alt: '' }),
      h('span.banner-name', {}, c.displayName),
    );
  for (const c of ROSTER) roster.append(tile(c));
  roster.append(
    h(
      'button.banner.banner-random',
      { 'data-nav': true, 'aria-label': 'Random fighter', onclick: () => pick(ROSTER[Math.floor(Math.random() * ROSTER.length)]) },
      h('span.banner-q', { 'aria-hidden': 'true' }, '?'),
      h('span.banner-name', {}, 'Random'),
    ),
  );

  function renderSide(slot: 0 | 1, c: CharacterDef | null, locked: boolean) {
    const side = sides[slot];
    const who = slot === 0 ? 'Player 1' : p2Label;
    if (!c) {
      side.style.removeProperty('--c');
      side.replaceChildren(h('p.side-player', {}, who), h('p.side-wait', {}, slot === 1 && phase === 'p1' ? 'Waiting for player 1' : 'Choose a fighter'));
      side.dataset.state = 'empty';
      return;
    }
    side.style.setProperty('--c', c.color);
    side.dataset.state = locked ? 'locked' : 'browsing';
    side.replaceChildren(
      h('div.side-word', { 'aria-hidden': 'true' }, c.displayName),
      h(
        'div.side-card',
        {},
        h('p.side-player', {}, who, locked ? h('span.ready-tag', {}, 'Ready') : ''),
        h('h3.side-name', {}, c.displayName),
        h('p.side-title', {}, c.title),
        h('p.side-style', {}, c.style),
        stats(c),
        h('button.text-btn', { 'data-nav': true, onclick: () => hd.moveList(c.id) }, `${c.displayName} move list`),
      ),
    );
  }

  function hover(c: CharacterDef) {
    if (phase === 'setup') return;
    const slot = phase === 'p1' ? 0 : 1;
    hd.hover(c, slot);
    renderSide(slot, c, false);
  }

  function update() {
    prompt.textContent = phase === 'p1' ? 'Player 1, choose your fighter' : phase === 'p2' ? `${p2Label}: choose a fighter` : 'Choose the stage';
    roster.querySelectorAll<HTMLElement>('.banner').forEach((b) => {
      b.classList.toggle('picked-p1', !!p1 && b.dataset.id === p1.id);
      b.classList.toggle('picked-p2', !!p2 && phase === 'setup' && b.dataset.id === p2.id);
    });
    el.dataset.phase = phase;
  }

  function pick(c: CharacterDef) {
    if (phase === 'p1') {
      p1 = c;
      hd.hover(c, 0);
      renderSide(0, c, true);
      phase = 'p2';
      renderSide(1, null, false);
      update();
      return;
    }
    if (phase === 'p2') {
      p2 = c;
      hd.hover(c, 1);
      renderSide(1, c, true);
      phase = 'setup';
      showSetup();
      update();
    }
  }

  function segmented<T extends string>(label: string, values: Array<[T, string]>, get: () => T, set: (v: T) => void) {
    return h(
      'div.setup-row',
      { role: 'group', 'aria-label': label },
      h('span.setup-label', {}, label),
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
                (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('.seg').forEach((x) => x.setAttribute('aria-pressed', String(x === e.currentTarget)));
              },
            },
            text,
          ),
        ),
      ),
    );
  }

  function showSetup() {
    const stageRow = h(
      'div.setup-row.stages',
      { role: 'group', 'aria-label': 'Stage' },
      h('span.setup-label', {}, 'Stage'),
      h(
        'div.stage-cards',
        {},
        ...ARENAS.map((a) =>
          h(
            'button.arena-card',
            {
              'data-nav': true,
              'aria-pressed': String(a.id === arena.id),
              style: `--swatch:${a.swatch.replace(/url\('([^']+)'\)/, (_m: string, u: string) => `url('${new URL(assetUrl(u), document.baseURI).href}')`)}`,
              onclick: (e: Event) => {
                arena = a;
                (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('.arena-card').forEach((x) => x.setAttribute('aria-pressed', String(x === e.currentTarget)));
              },
            },
            h('span.arena-name', {}, a.name),
            h('span.arena-desc', {}, a.description),
          ),
        ),
      ),
    );
    const go = h('button.cta', { 'data-nav': true, id: 'start-fight', onclick: () => hd.start({ p1: p1!, p2: p2!, arena, difficulty }) }, mode === 'training' ? 'Start training' : 'Start fight');
    setupPanel.replaceChildren(
      stageRow,
      h(
        'div.setup-bottom',
        {},
        mode === 'cpu'
          ? segmented<Difficulty>('CPU difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], () => difficulty, (v) => (difficulty = v))
          : h('span', {}),
        go,
      ),
    );
    setupPanel.hidden = false;
    roster.hidden = true;
    go.focus();
  }

  function back() {
    if (phase === 'setup') {
      phase = 'p2';
      p2 = null;
      setupPanel.hidden = true;
      roster.hidden = false;
      renderSide(1, null, false);
      update();
      (roster.querySelector('.banner') as HTMLElement | null)?.focus();
      return;
    }
    if (phase === 'p2') {
      phase = 'p1';
      p1 = null;
      hd.hover(null, 1);
      renderSide(1, null, false);
      update();
      (roster.querySelector('.banner') as HTMLElement | null)?.focus();
      return;
    }
    hd.back();
  }

  const el = h(
    'section.screen.select-screen',
    {},
    h('header.select-top', {}, h('button.back-btn', { 'data-nav': true, onclick: back }, 'Back'), prompt, h('span.mode-tag', {}, MODE_LABEL[mode])),
    sides[0],
    sides[1],
    h('div.select-bottom', {}, roster, setupPanel),
    h(
      'footer.select-foot',
      {},
      keyHints([
        [['←', '→'], 'Browse'],
        [['Enter'], 'Choose'],
        [['Esc'], 'Back'],
      ]),
    ),
  );
  renderSide(0, null, false);
  renderSide(1, null, false);
  update();
  let lastFocus: HTMLElement | null = null;
  el.addEventListener('focusin', (e) => (lastFocus = e.target as HTMLElement));
  return {
    el,
    mounted() {
      // returning from the move list: restore focus instead of resetting the screen
      if (lastFocus && el.contains(lastFocus)) {
        lastFocus.focus();
        return;
      }
      const start = ROSTER.find((c) => c.id === defaults.focus) ?? ROSTER[0];
      const first = (roster.querySelector(`.banner[data-id="${start.id}"]`) ?? roster.querySelector('.banner')) as HTMLElement;
      first.focus();
      hover(start);
    },
    onAction(_a: MenuAction) {
      return false;
    },
    onBack: back,
  };
}
