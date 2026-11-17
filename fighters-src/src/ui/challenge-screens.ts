import { Challenge, STAGES, STAGE_POINTS, type StageDef } from '../challenge/challenge';
import type { CharacterDef } from '../combat/types';
import { assetUrl } from '../engine/asset-loader';
import { h, type Screen } from './dom';

/** "You take" / "NYX takes": the verb agrees with the name. */
const says = (name: string, verb: string) => `${name} ${name === 'You' ? verb : `${verb}s`}`;

/** The stage ladder: done, next, later and "coming soon" stages in order. */
function ladder(ch: Challenge | null, names?: [string, string]): HTMLElement {
  const next = ch?.next() ?? (ch ? null : STAGES[0]);
  return h(
    'ol.uc-ladder',
    {},
    ...STAGES.map((s, i) => {
      const res = ch?.results.find((r) => r.stage === s.id);
      const state = !s.available ? 'soon' : res ? 'done' : next?.id === s.id ? 'next' : 'later';
      return h(
        'li.uc-stage',
        { 'data-state': state },
        h('span.uc-stage-n', {}, `Stage ${i + 1}`),
        h('b', {}, s.name),
        h('small', {}, res ? (res.winner === null ? `Drawn: ${res.detail}` : `${names?.[res.winner] ?? 'Winner'} won, ${res.detail}`) : s.blurb),
        !s.available ? h('span.uc-soon', {}, 'Coming soon') : null,
      );
    }),
  );
}

/** Before the challenge: what it is, the stages, and how it is scored. */
export function challengeIntro(hd: { start(): void; back(): void }): Screen {
  const el = h(
    'section.screen.overlay.uc-screen',
    { role: 'dialog', 'aria-label': 'FOX Ultimate Challenge' },
    h(
      'div.panel.uc-panel',
      {},
      h('h2', {}, 'FOX Ultimate Challenge'),
      h('p.uc-lead', {}, 'One rival, one game after another. Win the fight, then win on the water.'),
      ladder(null),
      h(
        'p.uc-rules',
        {},
        `Each stage scores ${STAGE_POINTS.win} for the winner and ${STAGE_POINTS.loss} for the loser (a drawn stage scores ${STAGE_POINTS.draw} each). You keep your fighter and face the same CPU rival in every stage. `,
        h('b', {}, 'Stage 3 is not built yet, so for now this is a two-stage preview: the result at the end is a preview standing, not a finished championship.'),
      ),
      h('div.uc-actions', {}, h('button.cta', { 'data-nav': true, id: 'uc-start', onclick: hd.start }, 'Choose your fighter'), h('button.menu-item.compact', { 'data-nav': true, id: 'uc-back', onclick: hd.back }, h('span.menu-label', {}, 'Back'))),
    ),
  );
  return {
    el,
    mounted() {
      (el.querySelector('#uc-start') as HTMLElement).focus();
    },
    onBack: hd.back,
  };
}

/**
 * Between stages: the result of the stage just played, then straight on to the next one.
 * Moves on by itself after a few seconds (the button skips the wait).
 */
export function challengeTransfer(ch: Challenge, names: [string, string], nextStage: StageDef, go: () => void, seconds = 6): Screen {
  let left = seconds;
  let timer = 0;
  let gone = false;
  const count = h('span', {}, String(left));
  const run = () => {
    if (gone) return;
    gone = true;
    clearInterval(timer);
    go();
  };
  const last = ch.results[ch.results.length - 1];
  const el = h(
    'section.screen.overlay.uc-screen',
    { role: 'dialog', 'aria-label': 'Next stage' },
    h(
      'div.panel.uc-panel',
      {},
      h('p.uc-kicker', {}, `Stage ${Challenge.number(last.stage)} complete`),
      h('h2', {}, last.winner === null ? 'Stage drawn' : `${says(names[last.winner], 'take')} the stage`),
      ladder(ch, names),
      h('p.uc-lead', {}, `Next: Stage ${Challenge.number(nextStage.id)}, ${nextStage.name}. `, 'Starting in ', count, ' s'),
      h('div.uc-actions', {}, h('button.cta', { 'data-nav': true, id: 'uc-continue', onclick: run }, 'Go now')),
    ),
  );
  return {
    el,
    mounted() {
      (el.querySelector('#uc-continue') as HTMLElement).focus();
      clearInterval(timer);
      timer = window.setInterval(() => {
        left--;
        count.textContent = String(Math.max(0, left));
        if (left <= 0) run();
      }, 1000);
    },
    dispose() {
      gone = true;
      clearInterval(timer);
    },
  };
}

/** The combined result of the stages that exist so far: clearly a preview while Stage 3 is missing. */
export function challengeResults(ch: Challenge, chars: [CharacterDef, CharacterDef], names: [string, string], hd: { again(): void; menu(): void }): Screen {
  const v = ch.verdict();
  const total = STAGES.length;
  const title = v.leader === null ? `Level after ${v.played} stages` : `${says(names[v.leader], 'lead')} the challenge`;
  const side = (i: 0 | 1) =>
    h(
      `div.uc-side${v.leader === i ? '.lead' : ''}`,
      { style: `--c:${chars[i].color}` },
      h('img', { src: assetUrl(`assets/ui/faces/${chars[i].id}.webp`), alt: '' }),
      h('b', {}, names[i]),
      h('small', {}, chars[i].displayName),
      h('span.uc-points', {}, String(v.points[i]), h('small', {}, ' pts')),
    );
  const el = h(
    'section.screen.overlay.uc-screen',
    { role: 'dialog', 'aria-label': 'FOX Ultimate Challenge result' },
    h(
      'div.panel.uc-panel.uc-final',
      {},
      v.preview ? h('p.uc-preview', { id: 'uc-preview' }, `Preview result · ${v.played} of ${total} stages`) : h('p.uc-kicker', {}, 'Final result'),
      h('h2', {}, title),
      h('div.uc-versus', {}, side(0), h('span.uc-dash', { 'aria-hidden': 'true' }, 'vs'), side(1)),
      ladder(ch, names),
      v.preview
        ? h(
            'p.uc-rules',
            {},
            v.leader === null ? 'One stage each. ' : '',
            `This is a preview standing from the ${v.played} stages available today. The championship is decided when Stage 3 arrives, so no champion is declared yet.`,
          )
        : null,
      h('div.uc-actions', {}, h('button.cta', { 'data-nav': true, id: 'uc-again', onclick: hd.again }, 'Play the challenge again'), h('button.menu-item.compact', { 'data-nav': true, id: 'uc-menu', onclick: hd.menu }, h('span.menu-label', {}, 'Main menu'))),
    ),
  );
  return {
    el,
    mounted() {
      (el.querySelector('#uc-again') as HTMLElement).focus();
    },
  };
}
