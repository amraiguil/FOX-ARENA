import { PHYS } from './sim';
import type { Track } from './tracks';

/**
 * Online play for FOX Jetski Racing, over the page's live room (everyone who has the game open).
 *
 * Each player simulates only their own jetski and publishes its absolute state about 30 times a
 * second as room presence; the other side draws it with interpolation. Nothing here is trusted:
 * every checkpoint the opponent claims is checked by the local referee (order, position, and a
 * minimum possible time), and the final result is written to the shared database by BOTH players
 * and only counts as verified when the two records agree.
 */
export interface NetState {
  /** display name, character id, join time (the earlier joiner hosts) */
  n: string;
  c: string;
  j: number;
  /** lobby: ready to race */
  rd: boolean;
  /** where this player is: lobby, loading the race, racing (or lined up for round r), looking at round results, or finished */
  ph: 'lobby' | 'load' | 'race' | 'results' | 'final';
  /** round being raced (1-3) and, from the host, the start signal for it (changes once per start) */
  r: number;
  go: number;
  /** jetski state */
  x: number;
  z: number;
  h: number;
  vx: number;
  vz: number;
  ln: number;
  st: number;
  bo: boolean;
  dr: boolean;
  /** race clock, checkpoints passed, the time of each, finish time (-1 while racing) */
  t: number;
  cp: number;
  ct: number[];
  fn: number;
}

export interface NetLink {
  readonly code: string;
  role(): 'host' | 'guest' | 'spectator';
  /** the opponent's latest state, or null when nobody else is here */
  peer(): NetState | null;
  /** seconds since the opponent's state last changed (Infinity when absent) */
  peerAge(): number;
  set(patch: Partial<NetState>): void;
  connected(): boolean;
  onChange(fn: () => void): () => void;
  /** Record this player's view of the final result; resolves with whether the opponent's record agrees. */
  report(summary: MatchSummary): Promise<'verified' | 'mismatch' | 'unrecorded'>;
  leave(): void;
}

export interface MatchSummary {
  /** per round: [host time, guest time] in hundredths of a second, and who finished */
  rounds: Array<{ t: [number, number]; f: [boolean, boolean] }>;
  points: [number, number];
  winner: number | null;
  /** did this player's referee accept every claim the opponent made? */
  clean: boolean;
}

interface RoomPeer {
  peer: string;
  isMe: boolean;
  presence: Readonly<Record<string, unknown>>;
}
interface NamedRoom {
  presence(patch: Record<string, unknown>): Promise<void>;
  peers(): readonly RoomPeer[];
  onPeers(handler: (c: { peers: readonly RoomPeer[] }) => void, onError?: (e: { code: string }) => void): () => void;
  connected(): boolean;
  onConnection(handler: (c: boolean) => void): () => void;
  leave(): Promise<void>;
}
interface RoomApi {
  join(name: string): Promise<NamedRoom>;
}
interface DbApi {
  doc(path: string): { set(d: Record<string, unknown>): Promise<void>; get(): Promise<{ exists: boolean; data(): Record<string, unknown> | undefined }>; onSnapshot(next: (s: { exists: boolean; data(): Record<string, unknown> | undefined }) => void, err?: (e: unknown) => void): () => void };
}
type ClaudeHost = { use(name: string): Promise<unknown> };

/** Is live online play offered where this page is running? */
export async function onlineAvailable(): Promise<boolean> {
  const c = (globalThis as unknown as { claude?: ClaudeHost }).claude;
  if (!c?.use) return false;
  try {
    return !!(await c.use('room'));
  } catch {
    return false;
  }
}

/** Race codes: 4 letters, easy to read out. */
export function makeCode(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
}

export class JetRoom implements NetLink {
  private me: NetState;
  private other: NetState | null = null;
  private otherAt = -Infinity;
  private otherSig = '';
  private sendT = 0;
  private others = 0;
  private listeners = new Set<() => void>();
  private offs: Array<() => void> = [];

  private constructor(readonly code: string, private readonly room: NamedRoom, private readonly db: DbApi | null, me: Pick<NetState, 'n' | 'c'>) {
    this.me = { ...me, j: Date.now(), rd: false, ph: 'lobby', r: 1, go: 0, x: 0, z: 0, h: 0, vx: 0, vz: 0, ln: 0, st: 0, bo: false, dr: false, t: 0, cp: 0, ct: [], fn: -1 };
    this.offs.push(
      room.onPeers(({ peers }) => this.readPeers(peers)),
      room.onConnection((on) => {
        // after a dropped connection, say again where we are
        if (on) this.push();
        this.fire();
      }),
    );
    this.push();
    this.readPeers(room.peers());
  }

  /** Join (or open) the race with this code. Rejects with a short reason when the room cannot be reached. */
  static async open(code: string, me: Pick<NetState, 'n' | 'c'>): Promise<JetRoom> {
    const c = (globalThis as unknown as { claude?: ClaudeHost }).claude;
    const api = c?.use ? ((await c.use('room')) as RoomApi | null) : null;
    if (!api) throw new Error('Online play is not available here.');
    const room = await api.join(`jetski-${code.toLowerCase()}`);
    let db: DbApi | null = null;
    try {
      db = (await c!.use('db')) as DbApi | null;
    } catch {
      db = null;
    }
    return new JetRoom(code.toUpperCase(), room, db, me);
  }

  private readPeers(peers: readonly RoomPeer[]): void {
    // the opponent is the other racer who joined earliest; anyone after the first two only watches
    const racers = peers.filter((p) => typeof p.presence.j === 'number' && typeof p.presence.n === 'string').sort((a, b) => (a.presence.j as number) - (b.presence.j as number) || (a.peer < b.peer ? -1 : 1));
    const mine = racers.findIndex((p) => p.isMe);
    this.others = racers.length - (mine >= 0 ? 1 : 0);
    const opp = racers.find((p, i) => !p.isMe && i < 2) ?? null;
    this.spectating = mine >= 2;
    const next = opp ? (opp.presence as unknown as NetState) : null;
    // presence comes back as a fresh object on every change in the room (our own included): only a
    // real change in the opponent's state counts as news from them
    const sig = next ? JSON.stringify(next) : '';
    if (sig !== this.otherSig) {
      this.otherSig = sig;
      this.otherAt = performance.now();
    }
    this.other = next;
    this.fire();
  }

  private spectating = false;
  private fire(): void {
    for (const l of this.listeners) l();
  }

  role(): 'host' | 'guest' | 'spectator' {
    if (this.spectating) return 'spectator';
    return !this.other || this.me.j < this.other.j || (this.me.j === this.other.j && this.me.n < this.other.n) ? 'host' : 'guest';
  }
  peer(): NetState | null {
    return this.other;
  }
  peerAge(): number {
    return this.other ? (performance.now() - this.otherAt) / 1000 : Infinity;
  }
  get local(): NetState {
    return this.me;
  }
  get watchers(): number {
    return Math.max(0, this.others - 1);
  }
  /** Take the lobby seat again after a match (the join order, and so who hosts, is kept). */
  toLobby(): void {
    this.set({ ph: 'lobby', rd: false, r: 1, cp: 0, ct: [], fn: -1, t: 0 });
  }
  set(patch: Partial<NetState>): void {
    Object.assign(this.me, patch);
    this.push();
  }
  /** Position updates during a race: sent at most 30 times a second. */
  setMotion(patch: Partial<NetState>): void {
    Object.assign(this.me, patch);
    const now = performance.now();
    if (now - this.sendT < 30) return;
    this.push();
  }
  private push(): void {
    this.sendT = performance.now();
    // always the whole state, so it reads the same whether the room merges or replaces
    void this.room.presence({ ...this.me }).catch(() => undefined);
  }
  connected(): boolean {
    return this.room.connected();
  }
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async report(summary: MatchSummary): Promise<'verified' | 'mismatch' | 'unrecorded'> {
    if (!this.db || this.role() === 'spectator') return 'unrecorded';
    const hostJoin = this.role() === 'host' ? this.me.j : (this.other?.j ?? 0);
    const id = `${this.code}-${hostJoin}`;
    const side = this.role() === 'host' ? 0 : 1;
    const key = JSON.stringify([summary.rounds, summary.points, summary.winner]);
    // the two records agree when points, winner and finishers match exactly and every time is within
    // a hundredth of a second (each side rounds the other's clock once on the way over)
    const agrees = (k: unknown): boolean => {
      try {
        const [r2, p2, w2] = JSON.parse(String(k)) as [MatchSummary['rounds'], number[], number | null];
        if (JSON.stringify(p2) !== JSON.stringify(summary.points) || w2 !== summary.winner || r2.length !== summary.rounds.length) return false;
        return r2.every((r, i) => r.f[0] === summary.rounds[i].f[0] && r.f[1] === summary.rounds[i].f[1] && Math.abs(r.t[0] - summary.rounds[i].t[0]) <= 1 && Math.abs(r.t[1] - summary.rounds[i].t[1]) <= 1);
      } catch {
        return false;
      }
    };
    try {
      await this.db.doc(`jetski_results/${id}-${side}`).set({ match: id, side, key, clean: summary.clean, names: side === 0 ? [this.me.n, this.other?.n ?? ''] : [this.other?.n ?? '', this.me.n], points: summary.points, winner: summary.winner, at: new Date().toISOString() });
    } catch {
      return 'unrecorded';
    }
    // wait (up to 30 s) for the opponent's own record of the same match
    const ref = this.db.doc(`jetski_results/${id}-${1 - side}`);
    return new Promise((resolve) => {
      let done = false;
      const finish = (v: 'verified' | 'mismatch' | 'unrecorded') => {
        if (done) return;
        done = true;
        off();
        clearTimeout(timer);
        resolve(v);
      };
      const timer = setTimeout(() => finish('unrecorded'), 30000); // the other player may finish their last race a little later
      const off = ref.onSnapshot(
        (s) => {
          const d = s.exists ? s.data() : undefined;
          if (d) finish(agrees(d.key) && d.clean === true && summary.clean ? 'verified' : 'mismatch');
        },
        () => finish('unrecorded'),
      );
    });
  }

  leave(): void {
    for (const o of this.offs) o();
    this.offs = [];
    this.listeners.clear();
    void this.room.leave().catch(() => undefined);
  }
}

/**
 * The local referee for an opponent's claims. Checkpoints must come one at a time, near the gate
 * they claim, and no sooner after the previous one than a jetski at full boost could cover the water
 * between them. Returns the reason for the first claim it rejects, or null while everything is fair.
 */
export class Referee {
  private seen = 0;
  problem: string | null = null;
  constructor(private readonly track: Track) {}

  check(s: Pick<NetState, 'cp' | 'ct' | 'x' | 'z' | 'fn'>): string | null {
    if (this.problem) return this.problem;
    const t = this.track;
    const per = t.n / t.gates;
    const fastest = (per * t.step) / (PHYS.maxSpeed * PHYS.boostSpeed * 1.08);
    if (s.cp < this.seen) return (this.problem = 'checkpoint count went backwards');
    if (s.cp > t.gates * t.laps) return (this.problem = 'more checkpoints than the race has');
    if (s.ct.length < s.cp) return (this.problem = 'checkpoint without a time');
    for (let k = this.seen; k < s.cp; k++) {
      const prev = k === 0 ? 0 : s.ct[k - 1];
      // the first gate is reached from a standing start just behind the line
      if (s.ct[k] - prev < fastest * (k === 0 ? 0.9 : 1)) return (this.problem = `checkpoint ${k + 1} reached impossibly fast`);
    }
    if (s.cp > this.seen) {
      // the jetski must be near the newest gate it claims (it keeps moving between updates)
      const gate = Math.round((s.cp * t.n) / t.gates) % t.n;
      const d = Math.hypot(s.x - t.xs[gate], s.z - t.zs[gate]);
      if (d > t.halfWidth + PHYS.maxSpeed * PHYS.boostSpeed * 1.2) return (this.problem = `not at checkpoint ${s.cp}`);
    }
    if (s.fn >= 0 && (s.cp !== t.gates * t.laps || Math.abs(s.fn - s.ct[s.cp - 1]) > 0.05)) return (this.problem = 'finish time does not match the last checkpoint');
    this.seen = s.cp;
    return null;
  }
}

/**
 * Quick match: everyone looking for a race waits in one shared room. Seekers are paired in the order
 * they arrived; the earlier of each pair picks a fresh race code and names its partner, and both then
 * move to that race's own room. Calls `found` with the code. Returns a function that stops looking.
 */
export function quickMatch(found: (code: string) => void, failed: (why: string) => void): () => void {
  let stopped = false;
  let room: NamedRoom | null = null;
  let off: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let invited = '';
  let code = '';
  const stop = () => {
    stopped = true;
    off?.();
    clearTimeout(timer);
    void room?.leave().catch(() => undefined);
  };
  const go = (c: string) => {
    if (stopped) return;
    stop();
    found(c);
  };
  void (async () => {
    try {
      const c = (globalThis as unknown as { claude?: ClaudeHost }).claude;
      const api = c?.use ? ((await c.use('room')) as RoomApi | null) : null;
      if (!api) throw new Error('Online play is not available here.');
      room = await api.join('jetski-quick');
      if (stopped) {
        void room.leave().catch(() => undefined);
        return;
      }
      const j = Date.now();
      await room.presence({ q: 1, j });
      const read = (peers: readonly RoomPeer[]) => {
        if (stopped) return;
        const seekers = peers.filter((p) => p.presence.q === 1 && typeof p.presence.j === 'number').sort((a, b) => (a.presence.j as number) - (b.presence.j as number) || (a.peer < b.peer ? -1 : 1));
        const mine = seekers.findIndex((p) => p.isMe);
        if (mine < 0) return;
        const meId = seekers[mine].peer;
        // somebody ahead of us picked us
        for (const p of seekers) {
          const inv = p.presence.inv as { to?: string; code?: string } | undefined;
          if (!p.isMe && inv?.to === meId && typeof inv.code === 'string' && /^[A-Z]{4}$/.test(inv.code)) return go(inv.code);
        }
        if (invited) {
          // our partner has gone to the race room (or gave up): follow
          if (!seekers.some((p) => p.peer === invited)) go(code);
          return;
        }
        if (mine % 2 === 0 && seekers[mine + 1]) {
          invited = seekers[mine + 1].peer;
          code = makeCode();
          void room!.presence({ q: 1, j, inv: { to: invited, code } }).catch(() => undefined);
          timer = setTimeout(() => go(code), 4000);
        }
      };
      off = room.onPeers(({ peers }) => read(peers));
      read(room.peers());
    } catch (e) {
      if (!stopped) failed(e instanceof Error ? e.message : 'Could not reach the quick match room.');
    }
  })();
  return stop;
}
