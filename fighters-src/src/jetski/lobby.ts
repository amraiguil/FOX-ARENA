import type { Difficulty } from '../ai/cpu-controller';
import type { Profiles } from '../app/profile';
import { ROSTER, getCharacter } from '../characters/character-registry';
import type { CharacterDef } from '../combat/types';
import { assetUrl } from '../engine/asset-loader';
import { h, type Screen } from '../ui/dom';
import { JetRoom, makeCode, onlineAvailable, quickMatch } from './net';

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

/**
 * FOX Jetski Racing lobby: pick a rider, then race the CPU or a friend on another device
 * (create a race and share its code, join with a code, or take the next free opponent).
 */
export function jetLobby(opts: JetLobbyOpts, hd: JetLobbyHandlers): Screen {
  // opens as the picture shows it: FOX, easy, a random rival (an online race keeps its rider)
  let rider = getCharacter(opts.link?.local.c ?? 'fox');
  let rival: CharacterDef | null = null;
  let difficulty: Difficulty = 'easy';
  let tab: 'cpu' | 'online' = opts.link ? 'online' : 'cpu';
  let link: JetRoom | null = opts.link ?? null;
  let online: boolean | null = null;
  let searching: (() => void) | null = null;
  let busy = '';
  let error = '';
  let handed = false;
  let offLink: (() => void) | null = null;
  let disposed = false;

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


  /* ------------------------------------------------------------ the picture */
  // The menu is the supplied picture, shown whole and unchanged. Each button in it gets a
  // see-through hit area laid exactly over it (coordinates in the picture's own pixels).
  const PW = 1679;
  const PH = 937;
  const at = (x1: number, y1: number, x2: number, y2: number) =>
    `left:${((x1 / PW) * 100).toFixed(3)}%;top:${((y1 / PH) * 100).toFixed(3)}%;width:${(((x2 - x1) / PW) * 100).toFixed(3)}%;height:${(((y2 - y1) / PH) * 100).toFixed(3)}%`;
  const TILE_X: Array<[number, number]> = [[31, 129], [135, 230], [237, 332], [341, 436], [443, 538], [546, 641], [648, 743], [751, 846]];
  const RIVAL_X: Array<[number, number]> = [[1038, 1101], [1107, 1170], [1177, 1240], [1246, 1309], [1316, 1379], [1386, 1450], [1456, 1519], [1526, 1589]];
  const DIFF_X: Record<Difficulty, [number, number]> = { easy: [924, 1022], normal: [1024, 1138], hard: [1140, 1234] };
  /** what the picture itself shows as chosen */
  const PIC = { rider: 'fox', difficulty: 'easy' as Difficulty };

  const pictureUrl = new URL(assetUrl('assets/ui/jetski-menu.webp'), document.baseURI).href;
  const stage = h('div.jl-stage', {});
  const marks = h('div.jl-marks', { 'aria-hidden': 'true' });
  // another rider than the one painted in the picture: the same picture with FOX taken out of
  // his card (that area only) goes over it, and the chosen rider stands in the empty card
  const cleanUrl = new URL(assetUrl('assets/ui/jetski-menu-card.webp'), document.baseURI).href;
  const altArt = h('img.jl-alt-art', { alt: '', draggable: 'false' }) as HTMLImageElement;
  const altName = h('b', {});
  const altTag = h('span', {});
  const alt = h(
    'div.jl-alt',
    { 'aria-hidden': 'true' },
    h('img.jl-alt-clean', { src: cleanUrl, alt: '', draggable: 'false' }),
    h('div.jl-alt-stand', { style: at(160, 214, 726, 620) }, h('div.jl-alt-frame', {}, altArt)),
    h('div.jl-alt-plate', { style: at(160, 628, 726, 670) }, h('i', {}), altName, altTag),
  );
  const pane = h('div.jl-pane', { style: at(892, 178, 1652, 528) });
  const live = h('p.jl-live', { 'aria-live': 'polite' });

  const hit = (cls: string, box: string, label: string, onclick: () => void, extra: Record<string, string | boolean> = {}) =>
    h(`button.jl-hit${cls}`, { 'data-nav': true, style: box, 'aria-label': label, title: label, onclick, ...extra });

  const pickRider = (c: CharacterDef) => {
    rider = c;
    link?.set({ c: c.id });
    render();
  };
  const goCpu = () => {
    const pool = ROSTER.filter((c) => c.id !== rider.id);
    hd.cpu(rider, rival ?? pool[Math.floor(Math.random() * pool.length)], difficulty);
  };

  const hits = [
    hit('.jp-back', at(22, 32, 152, 88), 'Back to games', () => hd.back(), { id: 'jet-back' }),
    ...ROSTER.map((c, i) => hit('.jp-tile', at(TILE_X[i][0], 684, TILE_X[i][1], 780), `Ride as ${c.displayName}`, () => pickRider(c), { id: `jet-rider-${c.id}`, role: 'radio' })),
    hit('.jp-tab', at(890, 115, 1272, 176), 'Race the CPU', () => setTab('cpu'), { id: 'jet-tab-cpu', role: 'tab' }),
    hit('.jp-tab', at(1280, 115, 1652, 176), 'Race online', () => setTab('online'), { id: 'jet-tab-online', role: 'tab' }),
    ...(['easy', 'normal', 'hard'] as Difficulty[]).map((d) =>
      hit('.jp-seg', at(DIFF_X[d][0], 240, DIFF_X[d][1], 290), `Difficulty: ${d}`, () => {
        difficulty = d;
        render();
      }, { id: `jet-diff-${d}` }),
    ),
    hit('.jp-rival', at(924, 345, 1031, 407), 'Random rival', () => {
      rival = null;
      render();
    }, { id: 'jet-rival-any' }),
    ...ROSTER.map((c, i) =>
      hit('.jp-rival', at(RIVAL_X[i][0], 346, RIVAL_X[i][1], 407), `Race against ${c.displayName}`, () => {
        rival = c;
        render();
      }, { id: `jet-rival-${c.id}` }),
    ),
    hit('.jp-start', at(927, 431, 1270, 500), 'Start the race', goCpu, { id: 'jet-start-cpu' }),
  ];
  const cpuHits = hits.filter((b) => /^jet-(diff|rival|start)/.test(b.id));

  /** marks drawn on the picture only where the choice differs from what it shows */
  const mark = (cls: string, box: string, text?: string) => h(`div.jl-mark${cls}`, { style: box }, text ?? null);
  const render = () => {
    const out: HTMLElement[] = [];
    if (rider.id !== PIC.rider) {
      out.push(mark('.tile-off', at(TILE_X[0][0], 684, TILE_X[0][1], 780)));
      const i = ROSTER.findIndex((c) => c.id === rider.id);
      out.push(mark('.tile-on', at(TILE_X[i][0], 684, TILE_X[i][1], 780)));
      altArt.src = assetUrl(`assets/ui/busts/${rider.id}.webp`);
      altName.textContent = rider.displayName;
      altTag.textContent = rider.title ?? '';
    }
    alt.classList.toggle('on', rider.id !== PIC.rider);
    if (tab === 'cpu') {
      if (difficulty !== PIC.difficulty) {
        out.push(mark('.seg-off', at(DIFF_X.easy[0], 240, DIFF_X.easy[1], 290), 'Easy'));
        out.push(mark('.seg-on', at(DIFF_X[difficulty][0], 240, DIFF_X[difficulty][1], 290), difficulty[0].toUpperCase() + difficulty.slice(1)));
      }
      if (rival) {
        out.push(mark('.rival-off', at(924, 345, 1031, 407), 'Random'));
        const i = ROSTER.findIndex((c) => c.id === rival!.id);
        out.push(mark('.rival-on', at(RIVAL_X[i][0], 346, RIVAL_X[i][1], 407)));
      }
    } else {
      out.push(mark('.tab-dim', at(890, 115, 1272, 176)));
      out.push(mark('.tab-lit', at(1280, 115, 1652, 176)));
    }
    marks.replaceChildren(...out);
    for (const b of hits) {
      if (b.id.startsWith('jet-rider-')) b.setAttribute('aria-checked', String(b.id === `jet-rider-${rider.id}`));
      if (b.id.startsWith('jet-diff-')) b.setAttribute('aria-pressed', String(b.id === `jet-diff-${difficulty}`));
      if (b.id.startsWith('jet-rival-')) b.setAttribute('aria-pressed', String(b.id === `jet-rival-${rival?.id ?? 'any'}`));
      if (b.id.startsWith('jet-tab-')) b.setAttribute('aria-selected', String(b.id === `jet-tab-${tab}`));
    }
    for (const b of cpuHits) b.hidden = tab !== 'cpu';
    pane.hidden = tab !== 'online';
    live.textContent = `${rider.displayName}${tab === 'cpu' ? `, ${difficulty}, rival ${rival?.displayName ?? 'random'}` : ', racing online'}`;
  };
  const renderSide = () => {
    const keep = document.activeElement?.id;
    if (tab === 'online') pane.replaceChildren(onlinePanel());
    render();
    if (keep) (el.querySelector(`#${CSS.escape(keep)}`) as HTMLElement | null)?.focus({ preventScroll: true });
  };
  const setTab = (t: 'cpu' | 'online') => {
    tab = t;
    renderSide();
  };

  stage.append(h('img.jl-picture', { src: pictureUrl, alt: 'FOX Jetski Racing', draggable: 'false' }), alt, marks, pane, ...hits);
  const el = h('section.screen.jet-lobby.jl-pic', { style: `--pic:url('${pictureUrl}')` }, stage, live);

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
