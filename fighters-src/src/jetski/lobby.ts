import type { Difficulty } from '../ai/cpu-controller';
import type { Profiles } from '../app/profile';
import { ROSTER, getCharacter } from '../characters/character-registry';
import type { CharacterDef } from '../combat/types';
import { assetUrl } from '../engine/asset-loader';
import { h, type Screen } from '../ui/dom';
import { JetRoom, makeCode, onlineAvailable, quickMatch } from './net';
import { TRACKS, type Track } from './tracks';

export interface JetLobbyHandlers {
  back(): void;
  /** race the computer */
  cpu(rider: CharacterDef, rival: CharacterDef, difficulty: Difficulty): void;
  /** both players are ready and the host has started: load the race (called on both devices) */
  online(link: JetRoom): void;
}

export interface JetLobbyOpts {
  profiles: Profiles;
  difficulty: Difficulty;
  /** the rider picked last time */
  rider?: string;
  /** coming back from an online match: the race room both players are still in */
  link?: JetRoom;
}

/** A course outline, drawn from above. */
function courseMap(t: Track): HTMLCanvasElement {
  const c = h('canvas.jl-course-map', { width: '120', height: '84', 'aria-hidden': 'true' }) as HTMLCanvasElement;
  const g = c.getContext('2d');
  if (!g) return c;
  const minX = Math.min(...t.xs);
  const maxX = Math.max(...t.xs);
  const minZ = Math.min(...t.zs);
  const maxZ = Math.max(...t.zs);
  const s = Math.min(104 / (maxX - minX), 68 / (maxZ - minZ));
  const ox = (120 - (maxX - minX) * s) / 2;
  const oz = (84 - (maxZ - minZ) * s) / 2;
  g.beginPath();
  for (let i = 0; i <= t.n; i += 2) g[i ? 'lineTo' : 'moveTo'](120 - ox - (t.xs[i % t.n] - minX) * s, 84 - oz - (t.zs[i % t.n] - minZ) * s);
  g.closePath();
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(2, 40, 60, 0.45)';
  g.lineWidth = 6;
  g.stroke();
  g.strokeStyle = '#e9fbff';
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = '#b8ff2e';
  g.beginPath();
  g.arc(120 - ox - (t.xs[0] - minX) * s, 84 - oz - (t.zs[0] - minZ) * s, 4, 0, Math.PI * 2);
  g.fill();
  return c;
}

/**
 * FOX Jetski Racing lobby: pick a rider, then race the CPU or a friend on another device
 * (create a race and share its code, join with a code, or take the next free opponent).
 */
export function jetLobby(opts: JetLobbyOpts, hd: JetLobbyHandlers): Screen {
  let rider = getCharacter(opts.link?.local.c ?? opts.rider ?? opts.profiles.active?.avatar ?? 'fox');
  let rival: CharacterDef | null = null;
  let difficulty: Difficulty = opts.difficulty;
  let tab: 'cpu' | 'online' = opts.link ? 'online' : 'cpu';
  let link: JetRoom | null = opts.link ?? null;
  let online: boolean | null = null;
  let searching: (() => void) | null = null;
  let busy = '';
  let error = '';
  let handed = false;
  let offLink: (() => void) | null = null;
  let disposed = false;

  const art = h('img.jl-art', { alt: '', draggable: 'false' }) as HTMLImageElement;
  const riderName = h('b.jl-rider-name', {});
  const riderTag = h('span.jl-rider-tag', {});
  const grid = h('div.jl-grid', { role: 'radiogroup', 'aria-label': 'Choose your rider' });
  const side = h('div.jl-side', {});
  const nameInput = h('input.jl-input', { id: 'jet-name', type: 'text', maxlength: '14', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your name in the race', value: opts.link?.local.n ?? opts.profiles.active?.name ?? `Racer${Math.floor(10 + Math.random() * 90)}` }) as HTMLInputElement;
  const codeInput = h('input.jl-input.jl-code-input', { id: 'jet-code', type: 'text', maxlength: '4', autocomplete: 'off', spellcheck: 'false', placeholder: 'CODE', 'aria-label': 'Race code' }) as HTMLInputElement;
  for (const el of [nameInput, codeInput]) el.addEventListener('keydown', (e) => e.stopPropagation());
  codeInput.addEventListener('input', () => {
    codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z]/g, '');
  });
  codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') join(codeInput.value);
  });

  const face = (id: string) => assetUrl(`assets/ui/faces/${id}.webp`);
  const myName = () => nameInput.value.trim().slice(0, 14) || 'Racer';

  const pickRider = (c: CharacterDef) => {
    rider = c;
    link?.set({ c: c.id });
    renderRider();
  };
  const renderRider = () => {
    art.src = assetUrl(`assets/ui/showcase/${rider.id}.webp`);
    riderName.textContent = rider.displayName;
    riderTag.textContent = rider.title ?? '';
    grid.replaceChildren(
      ...ROSTER.map((c) =>
        h(
          'button.jl-face',
          { 'data-nav': true, role: 'radio', 'aria-checked': String(c.id === rider.id), 'aria-label': c.displayName, id: `jet-rider-${c.id}`, onclick: () => pickRider(c) },
          h('img', { src: face(c.id), alt: '', draggable: 'false' }),
          h('span', {}, c.displayName),
        ),
      ),
    );
  };

  /* ------------------------------------------------------------ online */

  const watch = (l: JetRoom) => {
    link = l;
    error = '';
    busy = '';
    offLink?.();
    offLink = l.onChange(() => {
      if (disposed || handed) return;
      const p = l.peer();
      // the host has started: follow them into the race
      if (l.role() === 'guest' && p && (p.ph === 'load' || p.ph === 'race') && l.local.ph === 'lobby' && l.local.rd) {
        start(l);
        return;
      }
      renderSide();
    });
    renderSide();
  };
  const start = (l: JetRoom) => {
    if (handed) return;
    handed = true;
    l.set({ ph: 'load', n: myName(), c: rider.id });
    hd.online(l);
  };
  const join = (code: string) => {
    if (busy) return;
    if (!/^[A-Z]{4}$/.test(code)) {
      error = 'A race code is four letters, like FOXY.';
      renderSide();
      return;
    }
    busy = `Joining race ${code}…`;
    error = '';
    renderSide();
    JetRoom.open(code, { n: myName(), c: rider.id }).then(
      (l) => {
        if (disposed) l.leave();
        else watch(l);
      },
      (e: unknown) => {
        busy = '';
        error = e instanceof Error ? e.message : 'Could not reach that race.';
        renderSide();
      },
    );
  };
  const leaveRoom = () => {
    offLink?.();
    offLink = null;
    link?.leave();
    link = null;
    renderSide();
  };
  const quick = () => {
    if (busy || searching) return;
    error = '';
    searching = quickMatch(
      (code) => {
        searching = null;
        join(code);
      },
      (why) => {
        searching = null;
        error = why;
        renderSide();
      },
    );
    renderSide();
  };

  const seat = (who: { n: string; c: string; rd: boolean } | null, label: string, me: boolean) =>
    who
      ? h(
          `div.jl-seat${me ? '.me' : ''}${who.rd ? '.ready' : ''}`,
          {},
          h('img', { src: face(ROSTER.some((c) => c.id === who.c) ? who.c : 'fox'), alt: '' }),
          h('span.jl-seat-text', {}, h('b', {}, who.n), h('small', {}, `${label} · ${ROSTER.find((c) => c.id === who.c)?.displayName ?? '?'}`)),
          h('span.jl-seat-state', {}, who.rd ? 'Ready' : 'Not ready'),
        )
      : h('div.jl-seat.empty', {}, h('span.jl-seat-text', {}, h('b', {}, 'Waiting for a racer'), h('small', {}, 'Share the code with a friend')), h('span.jl-seat-state', {}, '…'));

  const onlinePanel = (): HTMLElement => {
    if (online === null) return h('p.jl-note', {}, 'Checking the connection…');
    if (!online)
      return h(
        'div.jl-online',
        {},
        h('p.jl-note', { id: 'jet-offline' }, 'Online racing needs the live room that comes with the shared game page, and it is not available where the game is open right now. You can still race the CPU.'),
      );
    if (link) {
      const l = link;
      const p = l.peer();
      const role = l.role();
      if (role === 'spectator')
        return h('div.jl-online', {}, h('p.jl-note', {}, `Race ${l.code} already has two racers.`), h('button.jl-btn', { 'data-nav': true, onclick: leaveRoom }, 'Leave'));
      const me = l.local;
      const both = !!p && me.rd && p.rd && p.ph === 'lobby';
      const peerBusy = !!p && p.ph !== 'lobby';
      const ready = h('button.jl-btn.jl-ready', { 'data-nav': true, id: 'jet-ready', 'aria-pressed': String(me.rd), onclick: () => l.set({ rd: !me.rd, n: myName(), c: rider.id }) }, me.rd ? 'Ready ✓' : 'I am ready');
      const go =
        role === 'host'
          ? (h('button.cta', { 'data-nav': true, id: 'jet-start-online', onclick: () => start(l) }, 'Start the race') as HTMLButtonElement)
          : h('p.jl-wait', {}, me.rd ? 'Waiting for the host to start…' : 'Press ready when you are set.');
      if (go instanceof HTMLButtonElement) go.disabled = !both;
      return h(
        'div.jl-online.in-room',
        {},
        h('div.jl-codebox', {}, h('span', {}, 'Race code'), h('b', { id: 'jet-room-code' }, l.code), h('small', {}, 'The other player opens Jetski Racing, picks Online and joins with this code.')),
        h('div.jl-seats', {}, seat(role === 'host' ? me : p, 'Host', role === 'host'), seat(role === 'host' ? p : me, 'Guest', role === 'guest')),
        peerBusy ? h('p.jl-wait', {}, `${p!.n} is still on the results screen.`) : null,
        !l.connected() ? h('p.jl-error', {}, 'Connection lost. Reconnecting…') : null,
        h('div.jl-row', {}, ready, go),
        role === 'host' && !both ? h('p.jl-wait', {}, p ? 'Both racers must be ready before you can start.' : 'You can start once a second racer has joined and both are ready.') : null,
        h('button.jl-link', { 'data-nav': true, id: 'jet-leave-room', onclick: leaveRoom }, 'Leave this race'),
      );
    }
    if (searching)
      return h(
        'div.jl-online',
        {},
        h('p.jl-wait.big', { id: 'jet-searching' }, 'Looking for another racer…'),
        h('p.jl-note', {}, 'Quick match pairs you with the next player who presses it. Keep this page open.'),
        h(
          'button.jl-btn',
          {
            'data-nav': true,
            onclick: () => {
              searching?.();
              searching = null;
              renderSide();
            },
          },
          'Stop looking',
        ),
      );
    return h(
      'div.jl-online',
      {},
      h('label.jl-field', {}, h('span', {}, 'Your name'), nameInput),
      h('button.cta', { 'data-nav': true, id: 'jet-create', onclick: () => join(makeCode()) }, 'Create a race'),
      h('div.jl-row.jl-join', {}, codeInput, h('button.jl-btn', { 'data-nav': true, id: 'jet-join', onclick: () => join(codeInput.value) }, 'Join with a code')),
      h('button.jl-btn', { 'data-nav': true, id: 'jet-quick', onclick: quick }, 'Quick match'),
      busy ? h('p.jl-wait', {}, busy) : null,
      error ? h('p.jl-error', { role: 'alert' }, error) : null,
      h('p.jl-note', {}, 'Two players, two devices. Each player needs this game page open.'),
    );
  };

  const cpuPanel = (): HTMLElement =>
    h(
      'div.jl-cpu',
      {},
      h('p.jl-label', {}, 'Difficulty'),
      h(
        'div.segmented',
        {},
        ...(['easy', 'normal', 'hard'] as Difficulty[]).map((d) =>
          h(
            'button.seg',
            {
              'data-nav': true,
              'aria-pressed': String(d === difficulty),
              onclick: () => {
                difficulty = d;
                renderSide();
              },
            },
            d[0].toUpperCase() + d.slice(1),
          ),
        ),
      ),
      h('p.jl-label', {}, 'Rival'),
      h(
        'div.jl-rivals',
        {},
        h(
          'button.jl-rival.any',
          {
            'data-nav': true,
            'aria-pressed': String(rival === null),
            onclick: () => {
              rival = null;
              renderSide();
            },
          },
          'Random',
        ),
        ...ROSTER.map((c) =>
          h(
            'button.jl-rival',
            {
              'data-nav': true,
              'aria-pressed': String(rival?.id === c.id),
              'aria-label': c.displayName,
              title: c.displayName,
              onclick: () => {
                rival = c;
                renderSide();
              },
            },
            h('img', { src: face(c.id), alt: '' }),
          ),
        ),
      ),
      h(
        'button.cta',
        {
          'data-nav': true,
          id: 'jet-start-cpu',
          onclick: () => {
            const pool = ROSTER.filter((c) => c.id !== rider.id);
            hd.cpu(rider, rival ?? pool[Math.floor(Math.random() * pool.length)], difficulty);
          },
        },
        'Start the race',
      ),
    );

  const renderSide = () => {
    const keep = document.activeElement?.id;
    side.replaceChildren(
      h(
        'div.jl-tabs',
        { role: 'tablist' },
        ...(
          [
            ['cpu', 'Race the CPU'],
            ['online', 'Race online'],
          ] as const
        ).map(([id, label]) =>
          h(
            'button.jl-tab',
            {
              'data-nav': true,
              role: 'tab',
              id: `jet-tab-${id}`,
              'aria-selected': String(tab === id),
              onclick: () => {
                tab = id;
                renderSide();
              },
            },
            label,
          ),
        ),
      ),
      tab === 'cpu' ? cpuPanel() : onlinePanel(),
    );
    if (keep) (side.querySelector(`#${CSS.escape(keep)}`) as HTMLElement | null)?.focus({ preventScroll: true });
  };

  const el = h(
    'section.screen.jet-lobby',
    { style: `--bg:url('${new URL(assetUrl('assets/ui/jetski-marina.webp'), document.baseURI).href}')` },
    h(
      'header.jl-head',
      {},
      h('button.jl-back', { 'data-nav': true, id: 'jet-back', onclick: () => hd.back() }, '‹ Games'),
      h('div', {}, h('h1', {}, 'FOX Jetski Racing'), h('p', {}, 'Three rounds on three courses. First place scores 3, second scores 1.')),
    ),
    h('div.jl-rider', {}, h('div.jl-art-wrap', {}, art), h('div.jl-rider-plate', {}, riderName, riderTag), grid),
    side,
    h(
      'footer.jl-courses',
      { 'aria-label': 'The three courses' },
      ...TRACKS.map((t, i) => h('div.jl-course', {}, courseMap(t), h('span', {}, h('small', {}, `Round ${i + 1}`), h('b', {}, t.name), h('small', {}, `${t.laps} laps · ${Math.round(t.length)} m`)))),
      h('p.jl-keys', {}, h('kbd', {}, 'W'), h('kbd', {}, 'A'), h('kbd', {}, 'S'), h('kbd', {}, 'D'), ' or arrows to ride · ', h('kbd', {}, 'Space'), ' boost · ', h('kbd', {}, 'Shift'), ' drift · red R buoys on your right, yellow L on your left'),
    ),
  );

  renderRider();
  renderSide();
  void onlineAvailable().then((ok) => {
    online = ok;
    if (!disposed) renderSide();
  });
  if (link) {
    link.toLobby();
    watch(link);
  }

  return {
    el,
    mounted() {
      (el.querySelector(tab === 'cpu' ? '#jet-start-cpu' : '#jet-ready, #jet-create') as HTMLElement | null)?.focus({ preventScroll: true });
    },
    onBack: () => hd.back(),
    dispose() {
      disposed = true;
      searching?.();
      offLink?.();
      if (!handed) link?.leave();
    },
  };
}
