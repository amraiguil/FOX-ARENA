import type { Button, CharacterDef, Move } from '../types';
import { NEW_FIGHTERS } from './new-fighters';

// All frame data is in 60 Hz simulation ticks; movement values are metres/second.
const ATTACKS: Button[] = ['LP', 'MP', 'HP', 'LK', 'MK', 'HK'];
const BASE: Omit<Move, 'id' | 'name' | 'input' | 'button'> = {
  description: '', kind: 'normal', posture: 'stand', startup: 5, active: 3, recovery: 10,
  damage: 35, chip: 0, hitstun: 17, blockstun: 10, hitstop: 6, level: 'mid',
  hitbox: { x: .7, y: 1.5, w: 1, h: .6 }, pushback: .35, knockback: 1.5,
  meterGain: 6, meterCost: 0, cancelInto: [], animation: 'LP', juggleCost: 1,
};
function move(id: string, name: string, input: string, button: Button, data: Partial<Move>): Move {
  return { ...BASE, id, name, input, button, ...data };
}
function normals(heavy: boolean): Move[] {
  const powers = heavy ? [43, 70, 104, 38, 75, 116] : [32, 54, 82, 30, 57, 88];
  const starts = heavy ? [6, 9, 13, 6, 10, 15] : [4, 7, 10, 5, 8, 12];
  const names = heavy ? ['Stone Jab', 'Iron Hammer', 'Titan Fist', 'Low Boot', 'Piston Kick', 'Monument Breaker'] : ['Quick Fang', 'Neon Claw', 'Crescent Fang', 'Swift Paw', 'Lunar Heel', 'Tail Sweep'];
  const result: Move[] = [];
  for (const posture of ['stand', 'crouch', 'air'] as const) for (let i = 0; i < 6; i++) {
    const button = ATTACKS[i];
    const prefix = posture === 'stand' ? 's' : posture === 'crouch' ? 'c' : 'j';
    const tier = i % 3;
    const cancelTargets = heavy
      ? tier === 0 ? ['MP', 'MK', 'command', 'special', 'super'] : tier === 1 ? ['HP', 'HK', 'command', 'special', 'super'] : ['special', 'super']
      : tier === 0 ? ['LP', 'LK', 'MP', 'MK', 'command', 'special', 'super'] : tier === 1 ? ['HP', 'HK', 'command', 'special', 'super'] : ['command', 'special', 'super'];
    const air = posture === 'air';
    const low = posture === 'crouch' && i >= 3;
    result.push(move(`${prefix}${button}`, `${posture === 'crouch' ? 'Crouching ' : air ? 'Air ' : ''}${names[i]}`, `${posture === 'crouch' ? '2 + ' : air ? 'Air ' : ''}${button}`, button, {
      posture, startup: starts[i] + (air ? -1 : 0), active: tier === 2 ? 5 : 3,
      recovery: (heavy ? 12 : 9) + tier * 5, damage: powers[i] + (air ? 3 : 0),
      hitstun: 17 + tier * 4 + (heavy ? 3 : 0), blockstun: 10 + tier * 3, hitstop: 5 + tier * 3,
      level: air ? 'overhead' : low ? 'low' : 'mid',
      hitbox: { x: .65 + tier * .16 + (i >= 3 ? .15 : 0), y: air ? .75 : low ? .4 : posture === 'crouch' ? 1 : 1.55, w: .85 + tier * .2, h: air ? 1.2 : low ? .7 : .75 },
      knockback: 1.5 + tier * .55, pushback: .22 + tier * .11, meterGain: 5 + tier * 3,
      cancelInto: air ? (tier === 0 ? ['MP', 'MK', 'HP', 'HK'] : tier === 1 ? ['HP', 'HK'] : []) : cancelTargets,
      animation: `${prefix}${button}`, description: air ? 'Air-chain attack. Hits overhead against grounded defenders.' : low ? 'A low attack: guard while crouching.' : 'A grounded chain attack. Cancel on hit or block.',
      ...(posture === 'crouch' && button === 'HK' ? { knockdown: 'soft' as const, cancelInto: ['super'] } : {}),
      ...(posture === 'crouch' && button === 'HP' ? { launch: heavy ? 8.3 : 8, juggleStart: heavy ? 5 : 7, hitbox: { x: .6, y: 1.7, w: 1.15, h: 1.8 }, cancelInto: ['jump', 'special', 'super'], description: 'Launcher. Hold up after it connects to jump-cancel and pursue.' } : {}),
    }));
  }
  result.push(move('throw', heavy ? 'Obelisk Slam' : 'Foxfire Flip', 'LP + LK / THROW', 'THROW', {
    kind: 'throw', posture: 'stand', startup: 4, active: 2, recovery: 28,
    damage: heavy ? 155 : 125, hitstun: 25, hitstop: 10, level: 'throw',
    hitbox: { x: .65, y: 1.2, w: 1.2, h: 1.8 }, knockdown: 'hard', knockback: 5,
    meterGain: 14, animation: 'throw', description: 'Close-range unblockable throw. LP + LK or THROW within the tech window escapes a normal throw.', priority: 50,
  }));
  result.push(move('taunt', heavy ? 'Unshakeable' : 'Catch Me', 'TAUNT', 'TAUNT', {
    startup: 1, active: 0, recovery: 52, damage: 0, hitbox: { x: 0, y: 0, w: 0, h: 0 },
    animation: 'taunt', description: 'A little confidence. Leaves you vulnerable.',
  }));
  return result;
}

const foxMoves: Move[] = [
  ...normals(false),
  move('crescent', 'Crescent Crush', '6 + MP', 'MP', { kind: 'command', command: '6', priority: 15, startup: 19, active: 4, recovery: 17, damage: 73, level: 'overhead', hitstun: 24, hitbox: { x: .9, y: 1.8, w: 1.15, h: 1.1 }, advance: 1.5, cancelInto: ['special', 'super'], animation: 'sMP', description: 'A forward-moving overhead. Opens crouching defenders.' }),
  move('slide', 'Slipstream', '3 + MK', 'MK', { kind: 'command', command: '3', priority: 15, startup: 10, active: 6, recovery: 21, damage: 66, level: 'low', posture: 'any', hitbox: { x: 1, y: .35, w: 1.5, h: .55 }, advance: 4, knockdown: 'soft', cancelInto: ['super'], animation: 'cMK', description: 'A fast sliding low with long reach.' }),
  ...(['LP', 'MP', 'HP'] as Button[]).map((button, i) => move(`ember${i}`, ['Foxfire', 'Foxfire Rush', 'Foxfire Blaze'][i], `236 + ${button}`, button, {
    kind: 'special', command: '236', priority: 40, shortcut: i === 0 ? 'neutral' : undefined,
    startup: 13 + i * 2, active: 1, recovery: 23 + i * 2, damage: 67 + i * 12, chip: 7 + i * 3, hitstun: 23 + i * 2, blockstun: 15, hitstop: 7,
    projectile: { speed: 7.5 + i * 2, life: 135, radius: .34 + i * .03, durability: 1 }, hitbox: { x: .85, y: 1.2, w: .6, h: .6 },
    cancelInto: ['super'], meterGain: 12, animation: 'fireball', description: 'A plasma projectile. Heavier punches increase speed and damage.',
  })),
  ...(['LP', 'MP', 'HP'] as Button[]).map((button, i) => move(`flare${i}`, ['Rising Flare', 'Rising Flare II', 'Rising Flare III'][i], `623 + ${button}`, button, {
    kind: 'special', command: '623', priority: 55, shortcut: i === 1 ? 'forward' : undefined,
    startup: 5 + i, active: 12, recovery: 30 + i * 2, damage: 90 + i * 16, chip: 10, hitstun: 30,
    hitbox: { x: .55, y: 1.75, w: 1.2, h: 2.4 }, launch: 8 + i, juggleStart: 5, knockdown: 'soft',
    advance: 1.5, invulnerable: 6 + i * 2, cancelInto: ['super'], meterGain: 14, animation: 'uppercut',
    description: 'An invulnerable anti-air uppercut. Very punishable if blocked.',
  })),
  ...(['LK', 'MK', 'HK'] as Button[]).map((button, i) => move(`rush${i}`, ['Phantom Rush', 'Phantom Rush II', 'Phantom Rush III'][i], `214 + ${button}`, button, {
    kind: 'special', command: '214', priority: 40, shortcut: i === 1 ? 'back' : undefined,
    startup: 11 + i * 2, active: 12, recovery: 18, damage: 76 + i * 12, chip: 8, hitstun: 25, hitbox: { x: .9, y: 1.3, w: 1.3, h: 1.3 },
    advance: 7 + i, knockback: 4, wallBounce: i === 2, knockdown: i === 2 ? 'soft' : undefined, cancelInto: ['super'], meterGain: 12, animation: 'rush', description: 'A rushing heel strike. Heavy version bounces opponents off the wall.',
  })),
  move('pulse', 'Nine-Tail Pulse', '22 + HP', 'HP', { kind: 'special', command: '22', priority: 45, shortcut: 'down', startup: 17, active: 5, recovery: 22, damage: 91, chip: 9, launch: 7, juggleStart: 7, hitbox: { x: .4, y: 1.2, w: 2.6, h: 2.4 }, cancelInto: ['super'], animation: 'pulse', description: 'A close energy burst that launches. Excellent after a confirmed heavy.' }),
  move('orbit', 'Orbit Fang', '41236 + HK', 'HK', { kind: 'special', command: '41236', priority: 65, startup: 20, active: 8, recovery: 23, damage: 116, chip: 12, hitstun: 30, level: 'overhead', advance: 4.8, groundBounce: true, launch: 5, juggleStart: 5, hitbox: { x: .9, y: 1.7, w: 1.7, h: 1.7 }, animation: 'rush', cancelInto: ['super'], description: 'A half-circle overhead with one ground bounce per combo.' }),
  move('nova', 'NEON NOVA', '236236 + HP / SUPER', 'HP', { kind: 'super', command: '236236', priority: 100, shortcut: 'neutral', startup: 8, active: 1, recovery: 36, damage: 43, chip: 5, hitstun: 24, blockstun: 18, hitstop: 5, meterCost: 100, meterGain: 0, minScaling: .4, projectile: { speed: 10, life: 120, radius: .72, durability: 5 }, hitbox: { x: 1.1, y: 1.2, w: 1.4, h: 1.4 }, invulnerable: 12, animation: 'super', description: 'Level 1 · A five-hit plasma wave. Costs one meter stock.' }),
  move('eclipse', 'ECLIPSE RUN', '214214 + HK / 4 + SUPER', 'HK', { kind: 'super', command: '214214', priority: 110, shortcut: 'back', startup: 8, active: 25, recovery: 30, damage: 67, chip: 7, hitstun: 29, hitstop: 5, meterCost: 200, minScaling: .45, multihit: [0, 6, 12, 18], hitbox: { x: .8, y: 1.4, w: 1.8, h: 2.2 }, advance: 7, invulnerable: 12, knockback: .2, pushback: .04, knockdown: 'hard', animation: 'super', description: 'Level 2 · Four advancing energy strikes. Costs two stocks.' }),
  move('singularity', 'TAIL OF SINGULARITY', '236236 + HK / 2 + SUPER', 'HK', { kind: 'super', command: '236236', priority: 120, shortcut: 'down', startup: 12, active: 36, recovery: 35, damage: 69, chip: 9, hitstun: 35, hitstop: 4, meterCost: 300, minScaling: .5, multihit: [0, 6, 12, 18, 24, 30], hitbox: { x: .8, y: 1.7, w: 3.4, h: 3.4 }, advance: 2, invulnerable: 18, knockback: .15, pushback: .02, knockdown: 'hard', animation: 'ultimate', description: 'Level 3 · Six orbiting strikes. Costs all three stocks.' }),
];

const voxelMoves: Move[] = [
  ...normals(true),
  move('maul', 'Hammerfall', '6 + HP', 'HP', { kind: 'command', command: '6', priority: 15, startup: 22, active: 5, recovery: 23, damage: 125, level: 'overhead', hitstun: 28, hitbox: { x: 1, y: 1.7, w: 1.3, h: 1.4 }, advance: 1.6, armor: 1, groundBounce: true, launch: 4.5, juggleStart: 5, animation: 'sHP', cancelInto: ['special', 'super'], description: 'An armored overhead hammer. Causes a ground bounce.' }),
  move('knee', 'Pillar Knee', '6 + MK', 'MK', { kind: 'command', command: '6', priority: 15, startup: 12, active: 5, recovery: 17, damage: 81, hitstun: 27, advance: 2.8, hitbox: { x: .9, y: 1.2, w: 1.1, h: 1.6 }, cancelInto: ['HP', 'special', 'super'], animation: 'sMK', description: 'A forward knee that can chain into a heavy punch.' }),
  ...(['LP', 'MP', 'HP'] as Button[]).map((button, i) => move(`shard${i}`, ['Fault Line', 'Fault Line II', 'Fault Line III'][i], `236 + ${button}`, button, { kind: 'special', command: '236', priority: 40, shortcut: i === 0 ? 'neutral' : undefined, startup: 18 + i * 2, active: 1, recovery: 28, damage: 83 + i * 13, chip: 9, hitstun: 28, level: 'low', projectile: { speed: 6 + i * 1.5, life: 170, radius: .38, durability: 1 }, hitbox: { x: 1, y: .4, w: .7, h: .7 }, animation: 'fireball', cancelInto: ['super'], description: 'A ground-hugging shard. Must be blocked low.' })),
  move('pillar', 'Seismic Pillar', '623 + HP', 'HP', { kind: 'special', command: '623', priority: 55, shortcut: 'forward', startup: 8, active: 13, recovery: 33, damage: 132, chip: 13, hitstun: 32, launch: 9.3, juggleStart: 5, knockdown: 'soft', invulnerable: 8, hitbox: { x: .55, y: 1.6, w: 1.4, h: 2.9 }, animation: 'uppercut', cancelInto: ['super'], description: 'An invulnerable anti-air strike. Launches high but carries heavy recovery.' }),
  move('shoulder', 'Avalanche Drive', '214 + HK', 'HK', { kind: 'special', command: '214', priority: 40, shortcut: 'back', startup: 16, active: 15, recovery: 22, damage: 127, chip: 13, hitstun: 31, advance: 6.7, armor: 1, wallBounce: true, launch: 3, juggleStart: 4, hitbox: { x: .7, y: 1.4, w: 1.6, h: 2.2 }, animation: 'rush', cancelInto: ['super'], description: 'An armored shoulder charge. Bounces airborne opponents off the wall.' }),
  move('quake', 'Core Quake', '22 + HK', 'HK', { kind: 'special', command: '22', priority: 45, shortcut: 'down', startup: 24, active: 6, recovery: 27, damage: 115, chip: 12, level: 'low', knockdown: 'hard', hitbox: { x: .75, y: .25, w: 4, h: .5 }, animation: 'pulse', armor: 1, cancelInto: ['super'], description: 'A wide ground shockwave. Jump it or crouch-block.' }),
  move('charge', 'Bastion Breaker', '[4]6 + MP', 'MP', { kind: 'special', command: '[4]6', priority: 60, startup: 9, active: 17, recovery: 19, damage: 141, chip: 14, hitstun: 32, advance: 8, armor: 2, wallBounce: true, launch: 4, juggleStart: 5, hitbox: { x: .8, y: 1.3, w: 1.6, h: 2 }, animation: 'rush', cancelInto: ['super'], description: 'Hold back for 40 frames, then forward + MP. Two hits of armor.' }),
  move('vault', 'Sky Monument', '[2]8 + HK', 'HK', { kind: 'special', command: '[2]8', priority: 65, posture: 'any', startup: 7, active: 14, recovery: 32, damage: 146, chip: 14, launch: 10, juggleStart: 5, invulnerable: 10, hitbox: { x: .55, y: 1.8, w: 1.5, h: 3 }, animation: 'uppercut', cancelInto: ['super'], description: 'Hold down for 40 frames, then up + HK. A powerful anti-air.' }),
  move('crusher', 'Gravity Crusher', '63214 + HP', 'HP', { kind: 'throw', command: '63214', priority: 70, startup: 6, active: 3, recovery: 35, damage: 204, level: 'throw', knockdown: 'hard', hitbox: { x: .6, y: 1.1, w: 1.4, h: 1.9 }, knockback: 5.5, animation: 'throw', description: 'A half-circle command grab. Cannot be teched; misses airborne or stunned opponents.' }),
  move('extinction', 'EXTINCTION ENGINE', '236236 + HP / SUPER', 'HP', { kind: 'super', command: '236236', priority: 100, shortcut: 'neutral', startup: 9, active: 24, recovery: 35, damage: 90, chip: 8, hitstun: 32, hitstop: 7, meterCost: 100, minScaling: .4, multihit: [0, 9, 18], hitbox: { x: .9, y: 1.4, w: 2.2, h: 2.5 }, advance: 3, armor: 2, invulnerable: 12, knockback: .2, pushback: .03, knockdown: 'hard', animation: 'super', description: 'Level 1 · Three devastating armored strikes. Costs one stock.' }),
  move('collapse', 'ORBITAL COLLAPSE', '214214 + HK / 4 + SUPER', 'HK', { kind: 'super', command: '214214', priority: 110, shortcut: 'back', startup: 13, active: 1, recovery: 40, damage: 59, chip: 6, hitstun: 26, hitstop: 5, meterCost: 200, minScaling: .45, projectile: { speed: 8.5, life: 180, radius: 1, durability: 6 }, hitbox: { x: 1.2, y: 1.2, w: 2, h: 2 }, invulnerable: 18, animation: 'super', description: 'Level 2 · A six-hit graviton sphere. Costs two stocks.' }),
  move('worldend', 'WORLD//END', '236236 + HK / 2 + SUPER', 'HK', { kind: 'super', command: '236236', priority: 120, shortcut: 'down', startup: 18, active: 31, recovery: 42, damage: 132, chip: 15, hitstun: 42, hitstop: 9, meterCost: 300, minScaling: .5, multihit: [0, 10, 20, 30], hitbox: { x: 1.25, y: 1.8, w: 4.5, h: 3.6 }, advance: 2, invulnerable: 20, armor: 3, knockback: .1, pushback: .02, knockdown: 'hard', animation: 'ultimate', description: 'Level 3 · Four seismic detonations. Costs all three stocks.' }),
];

const animations: Record<string, string> = {
  idle: 'idle', walk: 'walk', walkForward: 'walk', walkBackward: 'walk', crouch: 'crouch', jump: 'jump',
  forwardJump: 'jump', backwardJump: 'jump', superJump: 'jump', dash: 'dash', backdash: 'dash',
  block: 'block', blockstun: 'block', hitstun: 'hit', air_hitstun: 'hit', knockdown: 'knockdown',
  wakeup: 'wakeup', thrown: 'thrown', throw: 'throw', ko: 'ko', victory: 'victory', intro: 'intro', taunt: 'taunt',
};

export const CHARACTERS: CharacterDef[] = [
  {
    id: 'fox', name: 'FOX', title: 'THE NEON PHANTOM', archetype: 'RUSH / TECHNICAL',
    description: 'Speed, flowing chains and plasma pressure. A nimble fighter who turns one opening into an aerial pursuit.',
    color: '#63f5ff', accent: '#bba3ff', health: 1000, walkSpeed: 4.1, dashSpeed: 10.8,
    jumpVelocity: 9.2, gravity: 23.5, weight: .95, scale: 1, meterMax: 300,
    model: '/characters/fox/model.glb', texture: '/characters/fox/basecolor.jpg', modelForward: 0,
    animations, moves: foxMoves, hurtbox: { x: 0, y: 1.3, w: .86, h: 2.6 }, stats: { power: 3, speed: 5, range: 4 },
  },
  {
    id: 'voxel', name: 'MONOLITH', title: 'THE LAST SENTINEL', archetype: 'POWER / ARMOR',
    description: 'Heavy pressure, armored approaches and seismic control. Slower movement trades mobility for crushing impact.',
    color: '#ff824c', accent: '#ffcf83', health: 1150, walkSpeed: 3.2, dashSpeed: 8.5,
    jumpVelocity: 8.6, gravity: 24.5, weight: 1.15, scale: 1, meterMax: 300,
    model: '/characters/voxel/model.glb', texture: '/characters/voxel/basecolor.jpg', modelForward: 0,
    animations, moves: voxelMoves, hurtbox: { x: 0, y: 1.35, w: 1.05, h: 2.7 }, stats: { power: 5, speed: 2, range: 4 },
  },
];


// Each variant owns its move data so training and future balance edits stay isolated.
function variant(id:string,name:string,title:string,base:number,color:string,health:number,speed:number,power:number):CharacterDef {
  const source=CHARACTERS[base];
  const moves=structuredClone(source.moves);
  for(const move of moves){
    if(move.damage)move.damage=Math.round(move.damage*power);
    if(move.kind==='special'||move.kind==='super')move.name=`${name} - ${move.name}`;
  }
  return {...source,id,name,title,color,accent:color,health,walkSpeed:speed,dashSpeed:speed*2.65,
    description:base===0?'Fast pursuit, aerial chains and energy pressure. Use mobility to create an opening.':'A sturdy close-range fighter with armored charges, command grabs and punishing ground control.',
    model:`/characters/${id}/model.glb`,texture:`/characters/${id}/basecolor.jpg`,moves,
    animations:{...source.animations},hurtbox:{...source.hurtbox},stats:{power:power>1?5:3,speed:speed>4?5:3,range:4}};
}
CHARACTERS.push(
  variant('zombie','ZOMBIE','THE NIGHT WALKER',1,'#50e6c5',1100,3.5,.95),
  variant('cow','BULLWARK','THE VOXEL COW',1,'#c29cff',1200,3.0,1.04),
  variant('owl','STRIX','THE WINGED OWL',0,'#d9f58a',950,4.3,.96),
  variant('red','REDLINE','THE CRIMSON SPARK',0,'#ff624b',1025,3.9,1.02),
  ...NEW_FIGHTERS,
);
