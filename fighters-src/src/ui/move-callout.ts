import { h } from './dom';

/**
 * The move-name callout shown when a super or climax super fires: the name in the combo counter's
 * lettering (gold-to-orange fill, heavy black outline, hard shadow, red slash behind), one span per
 * letter, with an entrance animation chosen per move (CSS: `.move-callout[data-fx=...]`).
 */
export const CALLOUT_FX: Record<string, string> = {
  'bastion.abyssal_geyser': 'quake',
  'bastion.leviathan_maelstrom_climax': 'tide',
  'pip.prism_piercer': 'volley',
  'pip.prism_bloom_climax': 'bloom',
  'nyx.raven_requiem': 'shadow',
  'nyx.night_without_dawn_climax': 'ink',
  'mira.adrenaline_rush': 'pulse',
  'mira.code_blue_climax': 'flatline',
  'nova.gale_crescent': 'gale',
  'nova.supernova_talon_climax': 'ascent',
  'fox.kitsune_overdrive': 'gale',
  'fox.nine_tail_eclipse_climax': 'comet',
};

/** How long each callout stays up (ms); the CSS animations fit inside it. */
export const CALLOUT_MS = 2100;

export function calloutFx(moveId: string): string {
  return CALLOUT_FX[moveId] ?? 'slash';
}

/** Build the callout's content: a small label and the move name split into letters. */
export function buildCallout(name: string, label: string): HTMLElement[] {
  const letters = [...name.toUpperCase()].map((ch, i) =>
    ch === ' '
      ? h('span.mc-sp', { 'aria-hidden': 'true' }, ' ')
      : h('span.mc-ch', { style: `--i:${i};--r:${((i * 37) % 11) / 10}`, 'aria-hidden': 'true' }, ch),
  );
  return [h('p.mc-label', {}, label), h('p.mc-word', { 'aria-label': name }, ...letters)];
}
