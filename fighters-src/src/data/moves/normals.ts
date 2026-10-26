import type { Box, Button, MoveData, Numpad } from '../../combat/types';

/** How a character's normals chain together. */
export type ChainStyle = 'standard' | 'rushdown' | 'heavy' | 'zoner';

export interface NormalProfile {
  charId: string;
  /** fighter height in metres (hitboxes scale with it) */
  height: number;
  /** horizontal reach multiplier */
  reach: number;
  /** damage multiplier */
  power: number;
  /** frames added to startup (negative = faster) */
  speed: number;
  chain: ChainStyle;
  color: string;
  /** rename specific normals for flavour */
  names?: Partial<Record<string, string>>;
}

interface NormalTemplate {
  key: string;
  button: Button;
  stance: 'stand' | 'crouch' | 'air';
  dir?: Numpad;
  tier: 1 | 2 | 3;
  name: string;
  startup: number;
  active: number;
  recovery: number;
  damage: number;
  hitstun: number;
  blockstun: number;
  hitstop: number;
  /** box in units of height (y,h) and reach (x,w) */
  box: Box;
  guard: MoveData['guard'];
  knock: number;
  launch?: boolean;
  knockdown?: boolean;
  airUnblockable?: boolean;
  anim: string;
}

const T: NormalTemplate[] = [
  // standing
  { key: '5LP', button: 'LP', stance: 'stand', tier: 1, name: 'Jab', startup: 4, active: 2, recovery: 7, damage: 26, hitstun: 13, blockstun: 9, hitstop: 7, box: { x: 0.55, y: 0.74, w: 0.42, h: 0.18 }, guard: 'mid', knock: 0.035, anim: 'lp' },
  { key: '5MP', button: 'MP', stance: 'stand', tier: 2, name: 'Straight', startup: 7, active: 3, recovery: 12, damage: 46, hitstun: 17, blockstun: 13, hitstop: 9, box: { x: 0.64, y: 0.72, w: 0.52, h: 0.2 }, guard: 'mid', knock: 0.045, anim: 'mp' },
  { key: '5HP', button: 'HP', stance: 'stand', tier: 3, name: 'Power Cross', startup: 10, active: 4, recovery: 19, damage: 76, hitstun: 21, blockstun: 16, hitstop: 12, box: { x: 0.72, y: 0.7, w: 0.6, h: 0.26 }, guard: 'mid', knock: 0.06, anim: 'hp' },
  { key: '5LK', button: 'LK', stance: 'stand', tier: 1, name: 'Snap Kick', startup: 5, active: 2, recovery: 9, damage: 28, hitstun: 13, blockstun: 9, hitstop: 7, box: { x: 0.6, y: 0.42, w: 0.48, h: 0.2 }, guard: 'mid', knock: 0.035, anim: 'lk' },
  { key: '5MK', button: 'MK', stance: 'stand', tier: 2, name: 'Side Kick', startup: 8, active: 3, recovery: 14, damage: 48, hitstun: 17, blockstun: 13, hitstop: 9, box: { x: 0.75, y: 0.5, w: 0.6, h: 0.22 }, guard: 'mid', knock: 0.05, anim: 'mk' },
  { key: '5HK', button: 'HK', stance: 'stand', tier: 3, name: 'Roundhouse', startup: 12, active: 4, recovery: 22, damage: 82, hitstun: 22, blockstun: 17, hitstop: 12, box: { x: 0.8, y: 0.68, w: 0.7, h: 0.3 }, guard: 'mid', knock: 0.07, anim: 'hk' },
  // crouching
  { key: '2LP', button: 'LP', stance: 'crouch', tier: 1, name: 'Low Jab', startup: 4, active: 2, recovery: 7, damage: 22, hitstun: 12, blockstun: 8, hitstop: 6, box: { x: 0.55, y: 0.45, w: 0.42, h: 0.18 }, guard: 'mid', knock: 0.03, anim: 'cr_lp' },
  { key: '2MP', button: 'MP', stance: 'crouch', tier: 2, name: 'Low Hook', startup: 6, active: 3, recovery: 12, damage: 40, hitstun: 16, blockstun: 12, hitstop: 8, box: { x: 0.62, y: 0.48, w: 0.5, h: 0.22 }, guard: 'mid', knock: 0.04, anim: 'cr_mp' },
  { key: '2HP', button: 'HP', stance: 'crouch', tier: 3, name: 'Launcher', startup: 8, active: 4, recovery: 22, damage: 66, hitstun: 30, blockstun: 15, hitstop: 11, box: { x: 0.45, y: 0.95, w: 0.55, h: 0.75 }, guard: 'mid', knock: 0.02, launch: true, airUnblockable: true, anim: 'cr_hp' },
  { key: '2LK', button: 'LK', stance: 'crouch', tier: 1, name: 'Shin Kick', startup: 4, active: 2, recovery: 8, damage: 20, hitstun: 12, blockstun: 8, hitstop: 6, box: { x: 0.6, y: 0.1, w: 0.5, h: 0.18 }, guard: 'low', knock: 0.03, anim: 'cr_lk' },
  { key: '2MK', button: 'MK', stance: 'crouch', tier: 2, name: 'Low Poke', startup: 7, active: 3, recovery: 14, damage: 42, hitstun: 16, blockstun: 12, hitstop: 8, box: { x: 0.8, y: 0.1, w: 0.62, h: 0.18 }, guard: 'low', knock: 0.04, anim: 'cr_mk' },
  { key: '2HK', button: 'HK', stance: 'crouch', tier: 3, name: 'Sweep', startup: 10, active: 3, recovery: 26, damage: 70, hitstun: 24, blockstun: 14, hitstop: 10, box: { x: 0.85, y: 0.08, w: 0.75, h: 0.16 }, guard: 'low', knock: 0.06, knockdown: true, anim: 'cr_hk' },
  // air
  { key: 'j.LP', button: 'LP', stance: 'air', tier: 1, name: 'Air Jab', startup: 4, active: 6, recovery: 8, damage: 26, hitstun: 13, blockstun: 9, hitstop: 7, box: { x: 0.45, y: 0.5, w: 0.42, h: 0.3 }, guard: 'overhead', knock: 0.03, anim: 'j_lp' },
  { key: 'j.MP', button: 'MP', stance: 'air', tier: 2, name: 'Air Hammer', startup: 6, active: 5, recovery: 10, damage: 42, hitstun: 16, blockstun: 12, hitstop: 9, box: { x: 0.52, y: 0.45, w: 0.5, h: 0.34 }, guard: 'overhead', knock: 0.04, anim: 'j_mp' },
  { key: 'j.HP', button: 'HP', stance: 'air', tier: 3, name: 'Air Smash', startup: 8, active: 5, recovery: 12, damage: 66, hitstun: 19, blockstun: 15, hitstop: 11, box: { x: 0.5, y: 0.35, w: 0.6, h: 0.42 }, guard: 'overhead', knock: 0.05, anim: 'j_hp' },
  { key: 'j.LK', button: 'LK', stance: 'air', tier: 1, name: 'Air Knee', startup: 4, active: 8, recovery: 8, damage: 28, hitstun: 13, blockstun: 9, hitstop: 7, box: { x: 0.4, y: 0.3, w: 0.42, h: 0.3 }, guard: 'overhead', knock: 0.03, anim: 'j_lk' },
  { key: 'j.MK', button: 'MK', stance: 'air', tier: 2, name: 'Air Kick', startup: 6, active: 6, recovery: 10, damage: 45, hitstun: 16, blockstun: 12, hitstop: 9, box: { x: 0.55, y: 0.25, w: 0.55, h: 0.3 }, guard: 'overhead', knock: 0.04, anim: 'j_mk' },
  { key: 'j.HK', button: 'HK', stance: 'air', tier: 3, name: 'Drop Kick', startup: 9, active: 6, recovery: 12, damage: 70, hitstun: 19, blockstun: 15, hitstop: 11, box: { x: 0.58, y: 0.2, w: 0.65, h: 0.38 }, guard: 'overhead', knock: 0.06, knockdown: false, anim: 'j_hk' },
  // command normal (overhead)
  { key: '6MP', button: 'MP', stance: 'stand', dir: 6, tier: 2, name: 'Overhead Strike', startup: 18, active: 3, recovery: 14, damage: 50, hitstun: 18, blockstun: 11, hitstop: 10, box: { x: 0.6, y: 0.8, w: 0.55, h: 0.5 }, guard: 'overhead', knock: 0.04, anim: 'overhead' },
];

function chainsFor(style: ChainStyle, key: string, pre: string): string[] {
  const id = (k: string) => `${pre}.${k}`;
  const lights = ['5LP', '5LK', '2LP', '2LK'];
  const meds = ['5MP', '5MK', '2MP', '2MK'];
  const heavies = ['5HP', '5HK', '2HP', '2HK'];
  const tier = T.find((t) => t.key === key)!.tier;
  const air = key.startsWith('j.');
  if (air) {
    if (style === 'heavy') return [];
    if (tier === 1) return ['j.MP', 'j.MK', ...(style === 'rushdown' ? ['j.LP', 'j.LK'] : [])].map(id);
    if (tier === 2) return ['j.HP', 'j.HK'].map(id);
    return [];
  }
  switch (style) {
    case 'standard':
      if (tier === 1) return [...lights, ...meds].map(id);
      if (tier === 2) return heavies.map(id);
      return key === '5HP' ? [id('2HP')] : [];
    case 'rushdown':
      if (tier === 1) return [...lights, ...meds, ...heavies].map(id);
      if (tier === 2) return [...meds.filter((m) => m !== key), ...heavies].map(id);
      return key === '5HP' || key === '5HK' ? [id('2HP'), id('2HK')] : [];
    case 'heavy':
      if (tier === 1) return lights.concat(['5MP', '2MK']).map(id);
      if (tier === 2) return key === '5MP' ? [id('5HP'), id('2HP')] : [];
      return [];
    case 'zoner':
      if (tier === 1) return [...lights, '2MK', '5MK'].map(id);
      if (tier === 2) return [id('2HP')];
      return [];
  }
}

/** Build the 19 normal moves for a character from the shared template + their profile. */
export function buildNormals(p: NormalProfile): MoveData[] {
  const pre = p.charId;
  return T.map((t) => {
    const H = p.height;
    const R = p.reach * (H / 1.8);
    const box: Box = { x: t.box.x * R, y: t.box.y * H, w: t.box.w * R, h: t.box.h * H };
    const startup = Math.max(3, t.startup + (t.tier === 1 ? Math.min(0, p.speed) : p.speed));
    const m: MoveData = {
      id: `${pre}.${t.key}`,
      name: p.names?.[t.key] ?? t.name,
      description: `${t.stance === 'air' ? 'Jumping' : t.stance === 'crouch' ? 'Crouching' : 'Standing'} ${t.button} (${t.guard}).`,
      category: 'normal',
      motion: 'none',
      button: t.button,
      stance: t.stance,
      dir: t.dir,
      tier: t.tier,
      startup,
      active: t.active,
      recovery: t.recovery,
      damage: Math.round(t.damage * p.power),
      chip: 0,
      hitstun: t.hitstun,
      blockstun: t.blockstun,
      hitstop: t.hitstop,
      knockback: { x: t.knock, y: t.launch ? 0.215 : 0.1 },
      pushback: t.knock * 1.1,
      guard: t.guard,
      hitboxes: [{ from: startup + 1, to: startup + t.active, box }],
      launch: t.launch,
      knockdown: t.knockdown,
      airUnblockable: t.airUnblockable,
      juggle: t.launch ? 1 : t.stance === 'air' ? 1 : 2,
      meterGain: 20 + t.tier * 15,
      meterCost: 0,
      cancels: {
        chain: chainsFor(p.chain, t.key, pre),
        special: t.key !== '6MP' && (t.stance !== 'air' || p.chain !== 'heavy'),
        super: t.tier >= 2 && t.stance !== 'air',
        jump: !!t.launch,
        window: [startup + 1, startup + t.active + (t.tier === 1 ? 8 : 10)],
      },
      anim: t.anim,
      sfx: t.tier === 3 ? 'heavy' : t.tier === 2 ? 'medium' : 'light',
      color: p.color,
      ai: {
        role: t.launch ? 'antiair' : t.guard === 'low' ? 'poke' : t.stance === 'air' ? 'approach' : t.tier === 3 ? 'punish' : 'poke',
        minRange: 0,
        maxRange: box.x + box.w / 2 + 0.25,
        weight: t.tier === 1 ? 3 : t.tier === 2 ? 2 : 1,
      },
    };
    return m;
  });
}

/** Standard throw (LP+LK near the opponent; hold back to throw behind). */
export function buildThrow(charId: string, name: string, damage: number, color: string): MoveData {
  return {
    id: `${charId}.throw`,
    name,
    description: 'Grab a nearby grounded opponent. Hold back to throw them behind you. Escapable with LP+LK.',
    category: 'throw',
    motion: 'none',
    button: 'THROW',
    startup: 3,
    active: 2,
    recovery: 22,
    damage: 0,
    chip: 0,
    hitstun: 0,
    blockstun: 0,
    hitstop: 0,
    knockback: { x: 0, y: 0 },
    pushback: 0,
    guard: 'throw',
    hitboxes: [],
    grab: { range: 0.35, damage, throwVx: 0.09 },
    juggle: 0,
    meterGain: 0,
    meterCost: 0,
    cancels: {},
    anim: 'throw_whiff',
    sfx: 'grab',
    color,
    ai: { role: 'punish', minRange: 0, maxRange: 1.1, weight: 1 },
  };
}
