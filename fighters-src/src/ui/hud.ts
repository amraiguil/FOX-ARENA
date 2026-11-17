import { keyLabel, type KeyMap } from '../engine/input';
import { CLIMAX_COST, MAX_MODE_FRAMES } from '../data/moves/universal';
import type { GameEvent } from '../combat/events';
import { METER_PER_LEVEL } from '../combat/meter-system';
import { assetUrl } from '../engine/asset-loader';
import type { MatchManager } from '../game-modes/match-manager';
import { h } from './dom';
import { buildCallout, calloutFx, CALLOUT_MS } from './move-callout';

interface Side {
  hp: HTMLElement;
  hpLag: HTMLElement;
  meter: HTMLElement;
  meterLvl: HTMLElement;
  pips: HTMLElement;
  combo: HTMLElement;
  comboHits: HTMLElement;
  comboDmg: HTMLElement;
  toast: HTMLElement;
  /** key prompt shown above the meter when a super / climax super is ready */
  prompt: HTMLElement | null;
  lag: number;
  comboTimer: number;
}

/** The fighter's painted face portrait (falls back to the small render portrait). */
function faceImg(id: string, portrait: string): HTMLElement {
  const img = h('img.hud-face-img', { src: assetUrl(`assets/ui/faces/${id}.webp`), alt: '' }) as HTMLImageElement;
  img.addEventListener('error', () => {
    img.src = assetUrl(portrait);
    img.classList.add('fallback');
  }, { once: true });
  return img;
}

/** In-match heads-up display. Reads the match state every render frame. */
export class Hud {
  readonly el: HTMLElement;
  private sides: [Side, Side];
  private timer: HTMLElement;
  private roundLbl: HTMLElement;
  private announce: HTMLElement;
  private announceTimer = 0;
  private training: HTMLElement;
  private dim: HTMLElement;
  private cutin: HTMLElement;
  private callout: HTMLElement;
  private calloutTimer = 0;
  private flash: HTMLElement;
  onAnnounce: (a: { text: string; kind: string }) => void = () => undefined;

  constructor(private readonly match: MatchManager, opts: { training: boolean; versus: boolean; touch: boolean; keys?: [KeyMap, KeyMap] }) {
    const mk = (i: 0 | 1): [HTMLElement, Side] => {
      const f = match.world.fighters[i];
      const hp = h('div.hp-fill', {});
      const hpLag = h('div.hp-lag', {});
      const meter = h('div.meter-fill', {});
      const meterLvl = h('span.meter-lvl', {}, '0');
      const pips = h('div.pips', { 'aria-label': 'Rounds won' });
      const comboHits = h('span.combo-hits', {});
      const comboDmg = h('span.combo-dmg', {});
      const combo = h('div.combo', {}, comboHits, comboDmg);
      const toast = h('div.toast', {});
      const label = i === 0 ? 'P1' : opts.versus ? 'P2' : opts.training ? 'DUMMY' : 'CPU';
      const side = h(
        `div.hud-side.side-${i}`,
        { style: `--c:${f.def.color}` },
        h('span.hud-face', {}, faceImg(f.def.id, f.def.portraitPath ?? '')),
        h('div.hud-bars', {}, h('div.hp', { role: 'meter', 'aria-label': `${f.def.displayName} health` }, hpLag, hp), h('div.hud-name', {}, h('span.player-tag', {}, label), f.def.displayName), pips),
        combo,
        toast,
      );
      const meterEl = h(`div.meter.meter-${i}`, { style: `--c:${f.def.color}` }, meterLvl, h('span.meter-tag', {}, 'MAX'), h('div.meter-track', {}, meter, h('b.mm'), h('i'), h('i')));
      side.dataset.meter = '';
      side.append(meterEl);
      // humans see which three keys fire the super (1 bar) and the climax super (2 bars)
      const human = i === 0 || opts.versus;
      let prompt: HTMLElement | null = null;
      if (human && opts.keys) {
        const k = opts.keys[i];
        const chips = (btns: Array<keyof KeyMap>, cls: string) => btns.map((b) => h(`kbd.${cls}`, {}, keyLabel(k[b][0] ?? String(b))));
        prompt = h(
          `div.super-prompt.super-prompt-${i}`,
          { 'aria-live': 'polite' },
          h('span.sp-row.sp-super', {}, ...chips(['LP', 'MP', 'HP'], 'kp'), h('b', {}, 'Super')),
          h('span.sp-row.sp-climax', {}, ...chips(['LK', 'MK', 'HK'], 'kk'), h('b', {}, 'Climax')),
        );
        meterEl.append(prompt);
      }
      return [side, { hp, hpLag, meter, meterLvl, pips, combo, comboHits, comboDmg, toast, prompt, lag: 1, comboTimer: 0 }];
    };
    const [s0, d0] = mk(0);
    const [s1, d1] = mk(1);
    this.sides = [d0, d1];
    this.timer = h('div.timer', { 'aria-label': 'Round timer' }, '99');
    this.roundLbl = h('div.round-lbl', {}, 'ROUND 1');
    this.announce = h('div.announce', { 'aria-live': 'polite' });
    this.training = h(
      'div.training-legend',
      { hidden: !opts.training },
      h('p', {}, 'Training: health refills, meter is unlimited.'),
      h('p', {}, opts.touch ? 'Tap pause for dummy options.' : 'Esc: pause and dummy options. R: reset positions. H: show hitboxes.'),
    );
    this.dim = h('div.super-dim', { 'aria-hidden': 'true' });
    this.cutin = h('div.cutin', { 'aria-hidden': 'true' });
    this.callout = h('div.move-callout', { 'aria-live': 'polite' });
    this.flash = h('div.ko-flash', { 'aria-hidden': 'true' });
    const crest = h('div.timer-crest', {}, this.timer, this.roundLbl);
    crest.insertAdjacentHTML(
      'afterbegin',
      '<svg class="crest-art" viewBox="0 0 240 170" aria-hidden="true"><path class="crest-wing" d="M6 4 L70 22 L58 34 Z M234 4 L170 22 L182 34 Z"/><path class="crest-body" d="M40 8 H200 L176 96 L120 160 L64 96 Z"/><path class="crest-line" d="M50 16 H190 L169 92 L120 148 L71 92 Z"/></svg>',
    );
    this.el = h('div.hud.fx-hud', {}, this.dim, this.cutin, this.callout, h('div.hud-top', {}, s0, crest, s1), this.announce, this.training, h('img.hud-logo', { src: assetUrl('assets/ui/fox-fighters-logo-v3.webp'), alt: '' }), this.flash);
    if (opts.training) this.timer.textContent = '∞';
  }

  /** Event-driven bits: combo counters, toasts. */
  onEvents(events: GameEvent[]): void {
    for (const e of events) {
      if (e.type === 'hit' && e.combo && e.combo >= 2) {
        const s = this.sides[e.by];
        s.comboHits.replaceChildren(h('b', {}, String(e.combo)), h('small', {}, h('span', {}, 'HIT'), h('span', {}, 'COMBO!')));
        const victim = this.match.world.fighters[1 - e.by];
        s.comboDmg.replaceChildren('DAMAGE ', h('b', {}, String(victim.comboDamage)));
        s.combo.classList.remove('pop');
        void s.combo.offsetWidth;
        s.combo.classList.add('pop', 'show');
        s.comboTimer = 90;
      }
      if (e.type === 'hit' && e.counterHit) this.toast(e.by, 'COUNTER', 'counter');
      if (e.type === 'hit' && e.punish) this.toast(e.by, 'PUNISH', 'punish');
      if (e.type === 'super') this.showCutin(e.by, e.moveId ?? '');
      if (e.type === 'ko') this.koFlash();
      if (e.type === 'counter') this.toast(e.by, 'Countered');
      if (e.type === 'tech') this.toast(e.by, 'Throw escape');
      if (e.type === 'armor') this.toast(e.target ?? e.by, 'Armor');
      if (e.type === 'clash') this.toast(e.by, 'Clash');
      if (e.type === 'move-start' && e.ex) this.toast(e.by, 'EX', 'ex');
      if (e.type === 'move-start' && e.moveId?.endsWith('.shatter')) this.toast(e.by, 'SHATTER STRIKE', 'shatter');
      if (e.type === 'max-mode') this.toast(e.by, 'MAX MODE', 'maxmode');
      if (e.type === 'guard-cancel') this.toast(e.by, 'GUARD CANCEL', 'gc');
    }
  }

  /** KOF-style super cut-in: the screen darkens and the fighter's portrait slashes across with the move name. */
  private showCutin(i: number, moveId: string): void {
    const f = this.match.world.fighters[i];
    const mv = [...f.def.specials, ...f.def.supers, ...f.climaxMoves].find((m) => m.id === moveId);
    const climax = moveId.endsWith('_climax');
    this.cutin.style.setProperty('--c', mv?.color ?? f.def.color);
    this.cutin.dataset.side = String(i);
    this.cutin.classList.toggle('climax', climax);
    this.cutin.replaceChildren(
      h('div.cutin-band', {}),
      h('img.cutin-face', { src: assetUrl(f.def.portraitPath ?? ''), alt: '' }),
      h('div.cutin-text', {}, h('p.cutin-name', {}, f.def.displayName), h('p.cutin-move', {}, climax ? 'CLIMAX' : 'SUPER')),
    );
    this.cutin.classList.remove('show');
    void this.cutin.offsetWidth;
    this.cutin.classList.add('show');
    // the move name, in the combo counter's lettering, with this move's own entrance
    const c = this.callout;
    c.style.setProperty('--c', mv?.color ?? f.def.color);
    c.dataset.side = String(i);
    c.dataset.fx = calloutFx(moveId);
    c.classList.toggle('climax', climax);
    c.replaceChildren(...buildCallout(mv?.name ?? 'Super', climax ? `${f.def.displayName} · CLIMAX` : `${f.def.displayName} · SUPER`));
    c.classList.remove('show');
    void c.offsetWidth;
    c.classList.add('show');
    window.clearTimeout(this.calloutTimer);
    this.calloutTimer = window.setTimeout(() => c.classList.remove('show'), CALLOUT_MS);
  }

  private koFlash(): void {
    this.flash.classList.remove('show');
    void this.flash.offsetWidth;
    this.flash.classList.add('show');
  }

  private toast(i: number, text: string, kind = ''): void {
    const t = this.sides[i].toast;
    t.textContent = text;
    t.dataset.kind = kind;
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
  }

  update(dt: number): void {
    const m = this.match;
    m.world.fighters.forEach((f, i) => {
      const s = this.sides[i];
      const r = Math.max(0, f.health / f.maxHealth);
      s.hp.style.transform = `scaleX(${r})`;
      s.hp.classList.toggle('low', r < 0.25);
      if (s.lag > r) s.lag = Math.max(r, s.lag - dt * (f.comboHits > 0 ? 0.05 : 0.6));
      else s.lag = r;
      s.hpLag.style.transform = `scaleX(${s.lag})`;
      const lvl = Math.floor(f.meter.value / METER_PER_LEVEL);
      const frac = (f.meter.value % METER_PER_LEVEL) / METER_PER_LEVEL;
      s.meter.style.setProperty('--fill', lvl >= 3 ? '1' : frac.toFixed(3));
      s.meter.parentElement!.parentElement!.dataset.level = String(lvl);
      s.meterLvl.textContent = String(lvl);
      const meterBox = s.meter.parentElement!.parentElement!;
      meterBox.classList.toggle('max', lvl >= 3);
      meterBox.classList.toggle('lvl-on', lvl >= 1);
      if (s.prompt) {
        const inf = m.world.infiniteMeter;
        s.prompt.classList.toggle('super-ready', inf || lvl >= 1);
        s.prompt.classList.toggle('climax-ready', inf || f.meter.value >= CLIMAX_COST);
      }
      meterBox.classList.toggle('maxmode', f.maxMode > 0);
      if (f.maxMode > 0) meterBox.style.setProperty('--mm', (f.maxMode / MAX_MODE_FRAMES).toFixed(3));
      const need = m.cfg.roundsToWin;
      if (s.pips.childElementCount !== need) s.pips.replaceChildren(...Array.from({ length: need }, () => h('i')));
      Array.from(s.pips.children).forEach((p, k) => p.classList.toggle('won', k < m.wins[i]));
      if (s.comboTimer > 0) {
        s.comboTimer -= dt * 60;
        if (s.comboTimer <= 0) s.combo.classList.remove('show');
      }
    });
    this.dim.classList.toggle('on', m.world.freeze > 0);
    const rl = m.cfg.training ? 'TRAINING' : `ROUND ${m.round}`;
    if (this.roundLbl.textContent !== rl) this.roundLbl.textContent = rl;
    if (!m.cfg.training) {
      const t = String(m.timerSeconds).padStart(2, '0');
      if (this.timer.textContent !== t) this.timer.textContent = t;
      this.timer.classList.toggle('urgent', m.timerSeconds <= 10 && m.phase === 'fight');
    }
    // announcements
    if (this.announceTimer > 0) {
      this.announceTimer -= dt * 60;
      if (this.announceTimer <= 0) this.announce.classList.remove('show');
    }
    if (m.announcements.length && this.announceTimer <= 0) {
      const a = m.announcements.shift()!;
      if (a.silent) {
        this.announceTimer = a.frames;
        return;
      }
      this.announce.replaceChildren(h('span.announce-text', {}, a.text));
      this.announce.dataset.kind = a.kind;
      this.announce.classList.remove('show');
      void this.announce.offsetWidth;
      this.announce.classList.add('show');
      this.announceTimer = a.frames;
      this.onAnnounce(a);
    }
  }
}
