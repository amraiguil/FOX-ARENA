import { assetUrl } from '../engine/asset-loader';
import { h } from '../ui/dom';
import { ROUNDS } from './match';
import { PHYS, speedOf, type Race } from './sim';
import type { Track } from './tracks';
import type { RacerLook } from './scene';

export function fmtTime(s: number): string {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(2)}`;
}

const NS = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>, ...kids: Node[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}

/** Top speed shown on the dial, in km/h. */
const DIAL_MAX = Math.ceil((PHYS.maxSpeed * PHYS.boostSpeed * 3.6) / 10) * 10;

/**
 * Racing HUD, laid out like the classic wave racers: lap and lap times top left, position top
 * right, a rainbow arc speedometer bottom right, the course map bottom left. Round, timer,
 * checkpoints and both racers' progress sit in a slim strip at the top centre.
 */
export class JetHud {
  readonly el: HTMLElement;
  private readonly lapNow = h('b.jh-lap-now', {}, '1');
  private readonly lapOf = h('span.jh-lap-of', {}, '/2');
  private readonly lapTimes = h('ol.jh-lap-times', { 'aria-label': 'Lap times' });
  private readonly pos = h('b.jh-pos-now', {}, '1');
  private readonly round = h('span.jh-round', {});
  private readonly cp = h('span.jh-cp', {});
  private readonly timer = h('b.jh-timer', {}, '0:00.00');
  private readonly speed = h('b.jh-speed', {}, '0');
  private readonly arc: SVGPathElement;
  private readonly boost = h('i', {});
  private readonly boostBox = h('div.jh-boost', {}, h('span.jh-boost-label', {}, 'Boost'), h('span.jh-boost-bar', {}, this.boost), h('kbd', {}, 'Space'));
  private readonly call = h('div.jh-call', { role: 'status', 'aria-live': 'assertive' });
  private readonly count = h('div.jh-count', { 'aria-live': 'assertive' });
  private readonly lines = h('div.jh-lines', { 'aria-hidden': 'true' });
  private readonly flash = h('div.jh-flash', { 'aria-hidden': 'true' });
  private readonly map = h('canvas.jh-map', { width: '220', height: '220', 'aria-label': 'Course map' }) as HTMLCanvasElement;
  private readonly marks: HTMLElement[] = [];
  private readonly net = h('div.jh-net', { role: 'status' });
  private callT = 0;
  private lapsShown = -1;
  private mapBox = { minX: 0, minZ: 0, s: 1, ox: 0, oz: 0 };
  private track: Track | null = null;

  constructor(private readonly looks: RacerLook[], private readonly localIdx: number) {
    // one shared progress line with a face marker per racer
    const marker = (l: RacerLook, i: number) => {
      const m = h(`span.jh-mark${i === localIdx ? '.me' : ''}`, { style: `--c:${l.color}`, title: l.name }, h('img', { src: assetUrl(`assets/ui/faces/${l.def.id}.webp`), alt: '' }));
      this.marks[i] = m;
      return m;
    };
    const name = (l: RacerLook, i: number) => h(`span.jh-name${i === localIdx ? '.me' : ''}`, { style: `--c:${l.color}` }, h('i', {}), h('b', {}, l.name), h('small', {}, i === localIdx ? 'You' : l.def.displayName));

    // speedometer: a 240° arc that fills green to red with speed
    const R = 80;
    const pt = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      return `${(100 + Math.cos(a) * R).toFixed(2)} ${(100 + Math.sin(a) * R).toFixed(2)}`;
    };
    const d = `M ${pt(150)} A ${R} ${R} 0 1 1 ${pt(30)}`;
    const stops: Array<[string, string]> = [
      ['0', '#2fe36b'],
      ['0.3', '#b8ff2e'],
      ['0.55', '#ffe21a'],
      ['0.78', '#ff8a1e'],
      ['1', '#ff2f4f'],
    ];
    const grad = svg('linearGradient', { id: 'jh-rainbow', x1: '0', y1: '0', x2: '1', y2: '0' }, ...stops.map(([o, c]) => svg('stop', { offset: o, 'stop-color': c })));
    this.arc = svg('path', { d, class: 'jh-arc-fill', pathLength: '100', stroke: 'url(#jh-rainbow)' });
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const a = ((150 + f * 240) * Math.PI) / 180;
      const t = svg('text', { x: (100 + Math.cos(a) * 56).toFixed(1), y: (104 + Math.sin(a) * 56).toFixed(1), class: 'jh-tick' });
      t.textContent = String(Math.round(DIAL_MAX * f));
      return t;
    });
    const dial = svg('svg', { viewBox: '0 0 200 170', class: 'jh-dial', 'aria-hidden': 'true' }, svg('defs', {}, grad), svg('path', { d, class: 'jh-arc-back', pathLength: '100' }), this.arc, ...ticks);

    this.el = h(
      'div.jet-hud',
      {},
      this.lines,
      this.flash,
      h('div.jh-lapbox', {}, h('span.jh-tag', {}, 'Lap'), h('span.jh-big', {}, this.lapNow, this.lapOf), this.lapTimes),
      h('div.jh-posbox', {}, h('span.jh-tag', {}, 'Position'), h('span.jh-big', {}, this.pos, h('span.jh-pos-of', {}, `/${looks.length}`))),
      h('div.jh-top', {}, this.round, this.timer, this.cp, h('div.jh-line', { role: 'img', 'aria-label': 'Race progress of both racers' }, ...looks.map(marker)), h('div.jh-names', {}, ...looks.map(name))),
      h('div.jh-map-wrap', {}, this.map),
      h('div.jh-dash', {}, h('div.jh-speedo', {}, dial, this.speed, h('small', {}, 'KPH')), this.boostBox),
      this.count,
      this.call,
      this.net,
    );
  }

  setTrack(track: Track, round: number): void {
    this.track = track;
    this.round.textContent = `Round ${round}/${ROUNDS} · ${track.name}`;
    this.lapOf.textContent = `/${track.laps}`;
    this.lapTimes.replaceChildren();
    this.lapsShown = -1;
    const minX = Math.min(...track.xs);
    const maxX = Math.max(...track.xs);
    const minZ = Math.min(...track.zs);
    const maxZ = Math.max(...track.zs);
    const s = 186 / Math.max(maxX - minX, maxZ - minZ);
    this.mapBox = { minX, minZ, s, ox: (220 - (maxX - minX) * s) / 2, oz: (220 - (maxZ - minZ) * s) / 2 };
  }

  /** Big centre text: "3", "2", "1", "GO!". */
  countdown(text: string): void {
    this.count.textContent = text;
    this.count.classList.remove('show');
    void this.count.offsetWidth;
    this.count.classList.add('show');
    this.count.dataset.go = text === 'GO!' ? '1' : '';
  }

  /** Callout under the timer: CHECKPOINT, FINAL LAP, FINISH... */
  callout(text: string, kind: 'good' | 'warn' | 'big' = 'good'): void {
    this.call.textContent = text;
    this.call.dataset.kind = kind;
    this.call.classList.remove('show');
    void this.call.offsetWidth;
    this.call.classList.add('show');
    this.callT = kind === 'big' ? 2.4 : 1.4;
  }

  bump(): void {
    this.flash.classList.remove('show');
    void this.flash.offsetWidth;
    this.flash.classList.add('show');
  }

  /** Connection notice (online): empty string hides it. */
  notice(text: string): void {
    if (this.net.textContent !== text) this.net.textContent = text;
    this.net.classList.toggle('show', !!text);
  }

  update(race: Race, dt: number): void {
    const me = race.jets[this.localIdx];
    const t = race.track;
    const place = String(race.place(this.localIdx));
    if (this.pos.textContent !== place) this.pos.textContent = place;
    this.pos.dataset.place = place;
    const lap = String(Math.min(t.laps, me.lap + 1));
    if (this.lapNow.textContent !== lap) this.lapNow.textContent = lap;
    // a line per completed lap
    if (me.lap !== this.lapsShown) {
      this.lapsShown = me.lap;
      const rows: HTMLElement[] = [];
      for (let k = 0; k < me.lap; k++) {
        const end = me.cpTimes[(k + 1) * t.gates - 1];
        const start = k === 0 ? 0 : me.cpTimes[k * t.gates - 1];
        if (end !== undefined) rows.push(h('li', {}, h('span', {}, `Lap ${k + 1}`), h('b', {}, fmtTime(end - (start ?? 0)))));
      }
      this.lapTimes.replaceChildren(...rows);
    }
    this.cp.textContent = `Checkpoint ${me.finished ? t.gates : me.cp % t.gates}/${t.gates}`;
    this.timer.textContent = fmtTime(me.finished ? me.finishTime : race.time);
    const kmh = speedOf(me) * 3.6;
    this.speed.textContent = String(Math.round(kmh));
    this.arc.style.strokeDashoffset = (100 - Math.min(1, kmh / DIAL_MAX) * 100).toFixed(1);
    this.boost.style.width = `${(me.boost * 100).toFixed(0)}%`;
    this.boostBox.classList.toggle('on', me.boosting);
    this.boostBox.classList.toggle('ready', me.boost >= 0.999 && !me.boosting);
    this.lines.classList.toggle('on', me.boosting);
    const total = t.n * t.laps;
    race.jets.forEach((j, i) => this.marks[i] && (this.marks[i].style.left = `${(Math.max(0, Math.min(1, j.finished ? 1 : j.prog / total)) * 100).toFixed(1)}%`));
    if (this.callT > 0 && (this.callT -= dt) <= 0) this.call.classList.remove('show');
    this.drawMap(race);
  }

  private drawMap(race: Race): void {
    const t = this.track;
    const g = this.map.getContext('2d');
    if (!t || !g) return;
    const { minX, minZ, s, ox, oz } = this.mapBox;
    // seen from above with +z up the screen, +x runs to the left
    const px = (x: number) => 220 - ox - (x - minX) * s;
    const pz = (z: number) => 220 - oz - (z - minZ) * s;
    g.clearRect(0, 0, 220, 220);
    g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i <= t.n; i += 2) g[i ? 'lineTo' : 'moveTo'](px(t.xs[i % t.n]), pz(t.zs[i % t.n]));
    g.closePath();
    g.strokeStyle = 'rgba(4,20,40,0.8)';
    g.lineWidth = 10;
    g.stroke();
    g.strokeStyle = '#f4fbff';
    g.lineWidth = 5;
    g.stroke();
    const me = race.jets[this.localIdx];
    const dot = (x: number, z: number, c: string, r: number) => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(px(x), pz(z), r, 0, Math.PI * 2);
      g.fill();
    };
    // start line, slalom buoys still ahead on this lap, and the next one ringed
    dot(t.xs[0], t.zs[0], '#04142a', 6);
    dot(t.xs[0], t.zs[0], '#ffffff', 3.5);
    const B = t.buoys.length;
    t.buoys.forEach((b, k) => {
      const x = t.xs[b.i] + t.tz[b.i] * b.d;
      const z = t.zs[b.i] - t.tx[b.i] * b.d;
      const next = !me.finished && k === me.nb % B;
      if (next) dot(x, z, '#04142a', 6.5);
      dot(x, z, b.kind === 'R' ? '#ff3b30' : '#ffe21a', next ? 4.5 : 2.4);
    });
    race.jets.forEach((j, i) => {
      dot(j.x, j.z, '#04142a', i === this.localIdx ? 8 : 6.5);
      dot(j.x, j.z, this.looks[i].color, i === this.localIdx ? 5.5 : 4.5);
    });
  }
}
