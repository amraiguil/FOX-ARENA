import * as THREE from 'three';
import { assetUrl } from '../engine/asset-loader';
import { h } from '../ui/dom';
import type { Fighter3D } from './fighter3d';
import { ACTION_LABEL, DEFAULT_ARENA_KEYS, keyLabel, type ArenaAction, type ArenaPrefs } from './input3d';

export interface PauseHandlers {
  resume(): void;
  restart(): void;
  select(): void;
  menu(): void;
  prefs(p: ArenaPrefs): void;
}

export interface ResultsData {
  winner: Fighter3D;
  loser: Fighter3D;
  playerWon: boolean;
  rounds: [number, number];
  stats: { hits: [number, number]; maxCombo: [number, number]; damage: [number, number] };
  time: number;
}

function bar(cls: string): { el: HTMLElement; fill: HTMLElement; trail?: HTMLElement } {
  const fill = h('i.fill', {});
  const trail = h('i.trail', {});
  const el = h(`div.${cls}`, {}, trail, fill);
  return { el, fill, trail };
}

/**
 * Combat HUD for the 3D arena (DOM over the canvas): portraits and names, health with a damage
 * trail, energy and ultimate meters, timer and rounds, combo counter, lock-on marker, an arrow
 * toward an off-screen opponent, call-outs, the pause menu (with remappable controls, camera and
 * quality settings) and the results screen.
 */
export class ArenaHud {
  readonly el: HTMLElement;
  private readonly hp: Array<ReturnType<typeof bar>> = [];
  private readonly en: Array<ReturnType<typeof bar>> = [];
  private readonly ult: Array<ReturnType<typeof bar>> = [];
  private readonly pips: HTMLElement[] = [];
  private readonly timer: HTMLElement;
  private readonly round: HTMLElement;
  private readonly combo: HTMLElement[] = [];
  private readonly lock: HTMLElement;
  private readonly arrow: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly callouts: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly flashEl: HTMLElement;
  private readonly speedEl: HTMLElement;
  private overlay: HTMLElement | null = null;
  private trailHp = [1, 1];
  private comboShown = [0, 0];
  private comboTimer = [0, 0];
  private bannerT = 0;

  constructor(
    private readonly fighters: [Fighter3D, Fighter3D],
    private prefs: ArenaPrefs,
  ) {
    const side = (i: 0 | 1) => {
      const f = fighters[i];
      const hp = bar('a3-hp');
      const en = bar('a3-en');
      const ul = bar('a3-ult');
      this.hp.push(hp);
      this.en.push(en);
      this.ult.push(ul);
      const pips = h('div.a3-pips', {}, h('i', {}), h('i', {}));
      this.pips.push(pips);
      const portrait = h('img.a3-portrait', { src: assetUrl(`assets/ui/faces/${f.def.id}.webp`), alt: '', draggable: false });
      portrait.addEventListener('error', () => ((portrait as HTMLImageElement).src = assetUrl(`assets/ui/portraits/${f.def.id}.png`)), { once: true });
      const tag = h('div.a3-tag', {}, h('b', {}, f.def.displayName), h('span', {}, i === 0 ? 'You' : 'CPU'));
      return h(`div.a3-side.p${i + 1}`, { style: `--c:${f.def.color}` }, portrait, h('div.a3-bars', {}, tag, hp.el, h('div.a3-meters', {}, en.el, ul.el), pips));
    };
    this.timer = h('b', {}, '99');
    this.round = h('small', {}, 'Round 1');
    this.combo = [h('div.a3-combo.p1', {}), h('div.a3-combo.p2', {})];
    this.lock = h('div.a3-lock', { hidden: true }, h('i', {}), h('i', {}), h('i', {}), h('i', {}));
    this.arrow = h('div.a3-arrow', { hidden: true }, '▲');
    this.banner = h('div.a3-banner', { hidden: true });
    this.callouts = h('div.a3-callouts', {});
    this.hint = h('div.a3-hint', {});
    this.flashEl = h('div.a3-flash', {});
    this.speedEl = h('div.a3-speed', {});
    this.el = h('div.a3-hud', {}, this.speedEl, this.flashEl, h('div.a3-top', {}, side(0), h('div.a3-timer', {}, this.timer, this.round), side(1)), ...this.combo, this.lock, this.arrow, this.banner, this.callouts, this.hint);
    this.renderHint();
  }

  private renderHint(): void {
    const k = (a: ArenaAction) => keyLabel(this.prefs.keys[a][0] ?? DEFAULT_ARENA_KEYS[a][0]);
    const mv = `${k('forward')}${k('left')}${k('back')}${k('right')}`;
    this.hint.replaceChildren(
      ...[
        [mv, 'move'],
        [k('sprint'), 'sprint'],
        [k('jump'), 'jump'],
        [k('lock'), 'lock on'],
        [k('dodge'), 'dodge'],
        [k('light'), 'light'],
        [k('heavy'), 'heavy'],
        [k('special'), 'special'],
        [k('ultimate'), 'ultimate'],
        [k('guard'), 'guard'],
        ['Drag', 'camera'],
        [k('pause'), 'pause'],
      ].map(([key, what]) => h('span', {}, h('kbd', {}, key), what)),
    );
  }

  showBanner(text: string, sub = '', secs = 1.4, kind = ''): void {
    this.banner.hidden = false;
    this.banner.className = `a3-banner ${kind}`;
    this.banner.replaceChildren(h('b', {}, text), ...(sub ? [h('small', {}, sub)] : []));
    this.bannerT = secs;
  }

  /** impact frame: a one-frame colour flash over the screen */
  flash(color: string, strength = 0.5): void {
    this.flashEl.style.setProperty('--fc', color);
    this.flashEl.style.setProperty('--fo', String(strength));
    this.flashEl.classList.remove('on');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('on');
  }

  /** anime speed lines at the screen edges while sprinting (0..1) */
  speed(k: number): void {
    this.speedEl.style.opacity = String(k);
  }

  callout(text: string, color: string, side: 0 | 1 | null = null): void {
    const c = h(`div.a3-call${side === null ? '' : `.s${side}`}`, { style: `--c:${color}` }, text);
    this.callouts.append(c);
    window.setTimeout(() => c.remove(), 1300);
  }

  update(dt: number, timer: number, roundNo: number, wins: [number, number], cam: THREE.Camera, playerIdx: 0 | 1, locked: boolean): void {
    const fs = this.fighters;
    for (let i = 0; i < 2; i++) {
      const f = fs[i];
      const frac = Math.max(0, f.health / f.stats.health);
      this.hp[i].fill.style.transform = `scaleX(${frac})`;
      // the damage trail drains after a short delay
      if (this.trailHp[i] > frac) this.trailHp[i] = Math.max(frac, this.trailHp[i] - dt * 0.35);
      else this.trailHp[i] = frac;
      this.hp[i].trail!.style.transform = `scaleX(${this.trailHp[i]})`;
      this.hp[i].el.classList.toggle('low', frac < 0.25);
      this.en[i].fill.style.transform = `scaleX(${f.energy / 100})`;
      this.ult[i].fill.style.transform = `scaleX(${f.ult / 100})`;
      this.ult[i].el.classList.toggle('full', f.ult >= 100);
      this.pips[i].children[0].classList.toggle('on', wins[i] >= 1);
      this.pips[i].children[1].classList.toggle('on', wins[i] >= 2);
      // combo counter for the attacker (hits taken by the other fighter)
      const victim = fs[1 - i];
      const n = victim.comboHits;
      if (n >= 2 && n !== this.comboShown[i]) {
        this.combo[i].replaceChildren(h('b', {}, String(n)), h('span', {}, 'hits'), h('small', {}, `${Math.round(victim.comboDamage)} damage`));
        this.combo[i].classList.remove('pop');
        void this.combo[i].offsetWidth;
        this.combo[i].classList.add('pop', 'show');
        this.comboTimer[i] = 1.4;
      }
      this.comboShown[i] = n;
      if (this.comboTimer[i] > 0) {
        this.comboTimer[i] -= dt;
        if (this.comboTimer[i] <= 0) this.combo[i].classList.remove('show');
      }
    }
    this.timer.textContent = String(Math.max(0, Math.ceil(timer)));
    this.timer.classList.toggle('low', timer < 10);
    this.round.textContent = `Round ${roundNo}`;
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.banner.hidden = true;
    }
    // lock-on marker on the target, or an arrow toward an off-screen opponent
    const foe = fs[1 - playerIdx];
    const p = foe.chest().project(cam);
    const onScreen = p.z < 1 && Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.92;
    const W = this.el.clientWidth || window.innerWidth;
    const H = this.el.clientHeight || window.innerHeight;
    this.lock.hidden = !(locked && onScreen && foe.alive);
    if (!this.lock.hidden) {
      this.lock.style.transform = `translate(${((p.x + 1) / 2) * W}px, ${((1 - p.y) / 2) * H}px)`;
    }
    this.arrow.hidden = onScreen || !foe.alive;
    if (!this.arrow.hidden) {
      let x = p.x;
      let y = p.y;
      if (p.z > 1) {
        x = -x;
        y = -y;
      }
      const a = Math.atan2(x, y);
      const r = 0.82;
      const k = Math.max(Math.abs(x), Math.abs(y)) || 1;
      const sx = Math.max(-r, Math.min(r, x / k));
      const sy = Math.max(-r, Math.min(r, y / k));
      this.arrow.style.transform = `translate(${((sx + 1) / 2) * W}px, ${((1 - sy) / 2) * H}px) rotate(${a}rad)`;
      this.arrow.style.color = foe.def.color;
    }
  }

  /* ----------------------------------------------------------------- pause menu */

  get paused(): boolean {
    return !!this.overlay;
  }

  showPause(hd: PauseHandlers, note = ''): void {
    this.closeOverlay();
    const main = h(
      'div.a3-panel',
      { role: 'dialog', 'aria-label': 'Paused' },
      h('h2', {}, 'Paused'),
      ...(note ? [h('p.a3-note', {}, note)] : []),
      h('button.a3-btn.primary', { onclick: () => hd.resume() }, 'Resume'),
      h('button.a3-btn', { onclick: () => hd.restart() }, 'Restart match'),
      h('button.a3-btn', { onclick: () => hd.select() }, 'Character select'),
      h('button.a3-btn', { onclick: () => this.showOptions(hd) }, 'Controls, camera and quality'),
      h('button.a3-btn', { onclick: () => hd.menu() }, 'Main menu'),
    );
    this.overlay = h('div.a3-overlay', {}, main);
    this.el.append(this.overlay);
    (main.querySelector('button') as HTMLButtonElement)?.focus();
  }

  private showOptions(hd: PauseHandlers): void {
    const p = this.prefs;
    const rows: HTMLElement[] = [];
    let waiting: { action: ArenaAction; btn: HTMLButtonElement } | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (!waiting) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        // a key does one thing: remove it from any other action
        for (const a of Object.keys(p.keys) as ArenaAction[]) p.keys[a] = p.keys[a].filter((c) => c !== e.code);
        p.keys[waiting.action] = [e.code];
        hd.prefs(p);
      }
      waiting = null;
      redraw();
    };
    window.addEventListener('keydown', onKey, true);
    const actions = Object.keys(ACTION_LABEL) as ArenaAction[];
    const list = h('div.a3-keys', {});
    const redraw = () => {
      list.replaceChildren(
        ...actions.map((a) => {
          const btn = h('button.a3-key', {}, waiting?.action === a ? 'Press a key…' : p.keys[a].map(keyLabel).join(' / ') || '—') as HTMLButtonElement;
          btn.onclick = () => {
            waiting = { action: a, btn };
            redraw();
          };
          return h('div.a3-keyrow', {}, h('span', {}, ACTION_LABEL[a]), btn);
        }),
      );
      this.renderHint();
    };
    redraw();
    const sens = h('input', { type: 'range', min: '0.3', max: '2.5', step: '0.1', value: String(p.sensitivity), 'aria-label': 'Camera sensitivity' }) as HTMLInputElement;
    sens.oninput = () => {
      p.sensitivity = Number(sens.value);
      hd.prefs(p);
    };
    const inv = h('input', { type: 'checkbox', checked: p.invertY }) as HTMLInputElement;
    inv.onchange = () => {
      p.invertY = inv.checked;
      hd.prefs(p);
    };
    const qual = h('div.a3-seg', {}, ...(['low', 'medium', 'high'] as const).map((q) => {
      const b = h('button', { 'aria-pressed': String(p.quality === q) }, q[0].toUpperCase() + q.slice(1)) as HTMLButtonElement;
      b.onclick = () => {
        p.quality = q;
        hd.prefs(p);
        qual.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      };
      return b;
    }));
    rows.push(
      h('h2', {}, 'Controls, camera and quality'),
      h('div.a3-optrow', {}, h('span', {}, 'Graphics quality'), qual),
      h('div.a3-optrow', {}, h('span', {}, 'Camera sensitivity'), sens),
      h('label.a3-optrow', {}, h('span', {}, 'Invert camera up/down'), inv),
      h('p.a3-note', {}, 'Click a key to change it. Gamepad: left stick move, right stick camera, A jump, B dodge, X light, Y heavy, RB special, RT ultimate, LB guard, LT sprint, R3 lock on.'),
      list,
      h('button.a3-btn', {
        onclick: () => {
          p.keys = structuredClone(DEFAULT_ARENA_KEYS);
          hd.prefs(p);
          redraw();
        },
      }, 'Reset controls'),
      h('button.a3-btn.primary', {
        onclick: () => {
          window.removeEventListener('keydown', onKey, true);
          this.showPause(hd);
        },
      }, 'Back'),
    );
    this.closeOverlay();
    this.overlay = h('div.a3-overlay', {}, h('div.a3-panel.wide', { role: 'dialog' }, ...rows));
    this.el.append(this.overlay);
  }

  showResults(r: ResultsData, hd: { rematch(): void; select(): void; menu(): void }): void {
    this.closeOverlay();
    const w = r.winner;
    const i = w.index;
    const stat = (label: string, a: string | number, b: string | number) => h('div.a3-stat', {}, h('b', {}, String(a)), h('span', {}, label), h('b', {}, String(b)));
    const panel = h(
      'div.a3-panel.results',
      { role: 'dialog', style: `--c:${w.def.color}` },
      h('img.a3-winner', { src: assetUrl(`assets/ui/portraits/${w.def.id}.png`), alt: w.def.displayName }),
      h('h2', {}, r.playerWon ? 'You win' : `${w.def.displayName} wins`),
      h('p.a3-note', {}, `${w.def.displayName} defeats ${r.loser.def.displayName}, ${r.rounds[i]} rounds to ${r.rounds[1 - i]}.`),
      h('div.a3-stats', {}, h('div.a3-stat.head', {}, h('b', {}, 'You'), h('span', {}, ''), h('b', {}, 'CPU')),
        stat('Hits landed', r.stats.hits[0], r.stats.hits[1]),
        stat('Best combo', r.stats.maxCombo[0], r.stats.maxCombo[1]),
        stat('Damage dealt', Math.round(r.stats.damage[0]), Math.round(r.stats.damage[1]))),
      h('button.a3-btn.primary', { onclick: () => hd.rematch() }, 'Rematch'),
      h('button.a3-btn', { onclick: () => hd.select() }, 'Character select'),
      h('button.a3-btn', { onclick: () => hd.menu() }, 'Main menu'),
    );
    this.overlay = h('div.a3-overlay.results', {}, panel);
    this.el.append(this.overlay);
    (panel.querySelector('button') as HTMLButtonElement)?.focus();
  }

  closeOverlay(): void {
    this.overlay?.remove();
    this.overlay = null;
  }

  setPrefs(p: ArenaPrefs): void {
    this.prefs = p;
    this.renderHint();
  }

  dispose(): void {
    this.el.remove();
  }
}
