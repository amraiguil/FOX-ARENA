/**
 * Player profiles: login by player name, level / XP, coins, gems and match record.
 * Stored in this browser (localStorage); several players can share one device.
 * In-game currency only: coins and gems are earned by playing and are never bought or sold.
 */

export interface MatchRecord {
  /** ISO date */
  at: string;
  fighter: string;
  opponent: string;
  mode: 'cpu' | 'versus';
  result: 'win' | 'loss' | 'draw';
  coins: number;
  xp: number;
}

export interface Profile {
  id: string;
  name: string;
  /** fighter id whose face is the avatar */
  avatar: string;
  level: number;
  /** XP into the current level */
  xp: number;
  coins: number;
  gems: number;
  matches: number;
  wins: number;
  losses: number;
  draws: number;
  /** fighter id -> matches played with it */
  fighters: Record<string, number>;
  history: MatchRecord[];
  createdAt: string;
  /** last day (YYYY-MM-DD) the daily reward was claimed */
  dailyClaimed: string;
}

export interface Reward {
  xp: number;
  coins: number;
  gems: number;
  levelsGained: number;
  newLevel: number;
}

const KEY = 'fox-fighters.profiles.v1';
export const START_COINS = 500;
export const START_GEMS = 10;
export const DAILY_COINS = 100;
export const DAILY_GEMS = 5;
/** gems awarded for each level gained */
export const GEMS_PER_LEVEL = 10;
const HISTORY_MAX = 20;

/** XP needed to go from `level` to `level + 1`. */
export function xpForLevel(level: number): number {
  return 100 + 50 * (level - 1);
}

/** Rewards for one finished match (pure: no storage). */
export function matchReward(result: 'win' | 'loss' | 'draw', mode: 'cpu' | 'versus', difficulty: string, perfectRounds: number): { xp: number; coins: number } {
  const diff = difficulty === 'hard' ? 1.5 : difficulty === 'easy' ? 0.75 : 1;
  const m = mode === 'cpu' ? diff : 1;
  const base = result === 'win' ? { xp: 100, coins: 150 } : result === 'draw' ? { xp: 60, coins: 80 } : { xp: 40, coins: 50 };
  return { xp: Math.round(base.xp * m) + perfectRounds * 25, coins: Math.round(base.coins * m) + perfectRounds * 50 };
}

/** Adds XP, levelling up as many times as needed. Each level gained gives gems. Mutates the profile. */
export function addXp(p: Profile, xp: number): { levelsGained: number; gems: number } {
  p.xp += xp;
  let levels = 0;
  while (p.xp >= xpForLevel(p.level)) {
    p.xp -= xpForLevel(p.level);
    p.level++;
    levels++;
  }
  const gems = levels * GEMS_PER_LEVEL;
  p.gems += gems;
  return { levelsGained: levels, gems };
}

export function newProfile(name: string, avatar: string): Profile {
  return {
    id: `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: cleanName(name),
    avatar,
    level: 1,
    xp: 0,
    coins: START_COINS,
    gems: START_GEMS,
    matches: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    fighters: {},
    history: [],
    createdAt: new Date().toISOString(),
    dailyClaimed: '',
  };
}

export function cleanName(name: string): string {
  return name.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16) || 'Player';
}

export function today(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface Store {
  active: string | null;
  profiles: Profile[];
}

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Store;
      if (Array.isArray(s.profiles)) return s;
    }
  } catch {
    /* storage unavailable: start empty */
  }
  return { active: null, profiles: [] };
}

/** The profile store plus change notifications (the menu and HUD bits redraw on change). */
export class Profiles {
  private s: Store = load();
  private listeners = new Set<() => void>();

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.s));
    } catch {
      /* storage full or blocked: keep playing with the in-memory copy */
    }
    for (const l of this.listeners) l();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get all(): readonly Profile[] {
    return this.s.profiles;
  }

  get active(): Profile | null {
    return this.s.profiles.find((p) => p.id === this.s.active) ?? null;
  }

  /** Log in as an existing player (by id) or create one with this name. Names are unique (case-insensitive). */
  login(nameOrId: string, avatar = 'fox'): Profile {
    let p = this.s.profiles.find((x) => x.id === nameOrId) ?? this.s.profiles.find((x) => x.name.toLowerCase() === cleanName(nameOrId).toLowerCase());
    if (!p) {
      p = newProfile(nameOrId, avatar);
      this.s.profiles.push(p);
    }
    this.s.active = p.id;
    this.save();
    return p;
  }

  logout(): void {
    this.s.active = null;
    this.save();
  }

  remove(id: string): void {
    this.s.profiles = this.s.profiles.filter((p) => p.id !== id);
    if (this.s.active === id) this.s.active = null;
    this.save();
  }

  update(fn: (p: Profile) => void): void {
    const p = this.active;
    if (!p) return;
    fn(p);
    this.save();
  }

  /** Once per calendar day: coins and gems. Returns null if already claimed today or nobody is logged in. */
  claimDaily(): { coins: number; gems: number } | null {
    const p = this.active;
    if (!p || p.dailyClaimed === today()) return null;
    p.dailyClaimed = today();
    p.coins += DAILY_COINS;
    p.gems += DAILY_GEMS;
    this.save();
    return { coins: DAILY_COINS, gems: DAILY_GEMS };
  }

  /** Record a finished match for the logged-in player and pay out its rewards. */
  recordMatch(r: { fighter: string; opponent: string; mode: 'cpu' | 'versus'; result: 'win' | 'loss' | 'draw'; difficulty: string; perfectRounds: number }): Reward | null {
    const p = this.active;
    if (!p) return null;
    const pay = matchReward(r.result, r.mode, r.difficulty, r.perfectRounds);
    p.matches++;
    if (r.result === 'win') p.wins++;
    else if (r.result === 'loss') p.losses++;
    else p.draws++;
    p.fighters[r.fighter] = (p.fighters[r.fighter] ?? 0) + 1;
    p.coins += pay.coins;
    const lv = addXp(p, pay.xp);
    p.history.unshift({ at: new Date().toISOString(), fighter: r.fighter, opponent: r.opponent, mode: r.mode, result: r.result, coins: pay.coins, xp: pay.xp });
    p.history = p.history.slice(0, HISTORY_MAX);
    this.save();
    return { xp: pay.xp, coins: pay.coins, gems: lv.gems, levelsGained: lv.levelsGained, newLevel: p.level };
  }
}
