import { ROSTER } from '../characters/character-registry';
import type { CharacterDef, MoveData } from '../combat/types';
import { assetUrl } from '../engine/asset-loader';
import { h, type MenuAction, type Screen } from './dom';
import { commandGlyphs, glyphStrip } from './glyphs';

const CATEGORY_LABEL: Record<string, string> = {
  projectile: 'Projectile',
  advancing: 'Advancing',
  antiair: 'Anti-air',
  defensive: 'Defensive',
  utility: 'Utility',
  super: 'Super',
  throw: 'Throw',
};

function moveRow(m: MoveData, def: CharacterDef): HTMLElement {
  const follow = def.specials.find((x) => x.hidden && x.parent === m.id);
  return h(
    'li.move-row',
    { 'data-category': m.category },
    h(
      'div.move-head',
      {},
      h('span.move-name', {}, m.name),
      h('span.move-cat', {}, CATEGORY_LABEL[m.category] ?? m.category),
      m.meterCost > 0 ? h('span.move-cost', {}, m.meterCost >= 1000 ? `${m.meterCost / 1000} meter bar` : 'Half a meter bar') : null,
    ),
    commandGlyphs(m),
    h('p.move-desc', {}, m.description + (follow ? ` Follow-up: ${follow.name}, ${follow.damage} damage.` : '')),
  );
}

function universalRow(name: string, cmd: HTMLElement, desc: string): HTMLElement {
  return h('li.move-row', {}, h('div.move-head', {}, h('span.move-name', {}, name)), cmd, h('p.move-desc', {}, desc));
}

/** Full-screen move list with a portrait rail for every fighter. */
export function moveList(startId: string, onClose: () => void): Screen {
  let idx = Math.max(0, ROSTER.findIndex((c) => c.id === startId));
  const body = h('div.movelist-body', { tabindex: '-1' });
  const rail = h('nav.movelist-rail', { role: 'tablist', 'aria-label': 'Fighters' });
  ROSTER.forEach((c, i) => {
    rail.append(
      h(
        'button.movelist-tab',
        { 'data-nav': true, role: 'tab', style: `--c:${c.color}`, onclick: () => show(i) },
        h('img', { src: assetUrl(c.portraitPath ?? ''), alt: '' }),
        h('span', {}, c.displayName),
      ),
    );
  });
  const render = () => {
    const c = ROSTER[idx];
    rail.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-selected', String(i === idx)));
    body.style.setProperty('--c', c.color);
    body.replaceChildren(
      h('header.movelist-header', {}, h('h2', {}, c.displayName), h('p.movelist-title', {}, c.title), h('p.movelist-style', {}, c.style)),
      h(
        'div.movelist-cols',
        {},
        h(
          'section',
          {},
          h('h3', {}, 'Special moves'),
          h('ul.move-rows', {}, ...c.specials.filter((m) => !m.hidden).map((m) => moveRow(m, c))),
          h('h3', {}, 'Super'),
          h('ul.move-rows', {}, ...c.supers.map((m) => moveRow(m, c))),
        ),
        h(
          'section',
          {},
          h('h3', {}, 'Every fighter'),
          h(
            'ul.move-rows.universal',
            {},
            moveRow(c.throwMove, c),
            universalRow(c.normals.find((n) => n.dir === 6)!.name, glyphStrip([6], 'MP'), 'Overhead: must be blocked standing.'),
            universalRow(c.normals.find((n) => n.id.endsWith('2HP'))!.name, glyphStrip([2], 'HP'), 'Launcher. On hit, hold up to super-jump and keep the combo going in the air.'),
            universalRow('Dash and backdash', h('span.cmd-pair', {}, glyphStrip([6, 6]), glyphStrip([4, 4])), 'The backdash is briefly invincible.'),
            universalRow('Super jump', glyphStrip([2, 8]), 'Higher and further than a normal jump.'),
            universalRow('Block', h('span.cmd-pair', {}, glyphStrip([4]), glyphStrip([1])), 'Hold back to block high and mid attacks, down-back for lows.'),
          ),
          h('p.movelist-note', {}, 'Light attacks chain into medium, medium into heavy; routes differ per fighter. Normals cancel into specials, and mediums and heavies cancel into the super.'),
        ),
      ),
    );
  };
  const show = (i: number) => {
    idx = (i + ROSTER.length) % ROSTER.length;
    render();
    body.scrollTop = 0;
  };
  render();
  const el = h(
    'section.screen.overlay.movelist',
    { role: 'dialog', 'aria-label': 'Move list' },
    rail,
    body,
    h('button.close', { 'data-nav': true, onclick: onClose }, 'Close'),
  );
  return {
    el,
    mounted() {
      (rail.children[idx] as HTMLElement).focus();
    },
    onAction(a: MenuAction) {
      const active = document.activeElement as HTMLElement | null;
      if ((a === 'up' || a === 'down') && active?.classList.contains('movelist-tab')) {
        show(idx + (a === 'down' ? 1 : -1));
        (rail.children[idx] as HTMLElement).focus();
        return true;
      }
      if (a === 'left' || a === 'right') {
        body.scrollBy({ top: a === 'right' ? 200 : -200, behavior: 'smooth' });
        return true;
      }
      return false;
    },
    onBack: onClose,
  };
}
