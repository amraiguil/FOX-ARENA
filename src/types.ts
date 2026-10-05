export type Button = 'LP'|'MP'|'HP'|'LK'|'MK'|'HK'|'THROW'|'SPECIAL'|'SUPER'|'TAUNT';
export type Mode = 'versus'|'cpu'|'training'|'arcade';
export type Difficulty = 'easy'|'normal'|'hard'|'expert';
export type FighterState = 'idle'|'walk'|'crouch'|'jump'|'dash'|'attack'|'special'|'super'|'block'|'hitstun'|'blockstun'|'air_hitstun'|'knockdown'|'wakeup'|'throw'|'thrown'|'ko'|'victory';
export interface InputFrame { x:number; y:number; pressed:Button[]; held:Button[]; }
export interface Box { x:number; y:number; w:number; h:number; }
export interface Move {
 id:string; name:string; input:string; description:string; button:Button; command?:string; priority?:number; shortcut?:'neutral'|'forward'|'back'|'down'|'up';
 kind:'normal'|'command'|'special'|'super'|'throw'; posture?:'stand'|'crouch'|'air'|'any';
 startup:number; active:number; recovery:number; damage:number; chip:number; hitstun:number; blockstun:number; hitstop:number;
 level:'high'|'mid'|'low'|'overhead'|'throw'|'unblockable'; hitbox:Box;
 pushback:number; knockback:number; launch?:number; gravityScale?:number; meterGain:number; meterCost:number;
 cancelInto:string[]; animation:string; knockdown?:'soft'|'hard'; juggleCost?:number; juggleStart?:number; minScaling?:number;
 counterBonus?:number; invulnerable?:number; armor?:number; advance?:number; wallBounce?:boolean; groundBounce?:boolean;
 projectile?:{speed:number; life:number; radius:number; durability:number; gravity?:number}; multihit?:number[];
}
export interface CharacterDef {
 id:string; name:string; title:string; description:string; color:string; accent:string; archetype:string; health:number;
 walkSpeed:number; dashSpeed:number; jumpVelocity:number; gravity:number; weight:number; scale:number; meterMax:number;
 model:string; texture?:string; modelForward?:number; animations:Record<string,string>; moves:Move[]; hurtbox:Box;
 stats:{power:number;speed:number;range:number};
}
export interface Fighter {
 id:number; character:CharacterDef; x:number; y:number; vx:number; vy:number; facing:1|-1; state:FighterState;
 stateFrame:number; health:number; redHealth:number; meter:number; wins:number; move:Move|null; moveFrame:number;
 stun:number; combo:number; comboDamage:number; juggle:number; hitConfirmed:boolean; invulnerable:number;
 inputHistory:string[]; currentInput:InputFrame; aiState:string; lastDamage:number; counter:boolean;
}
export interface Projectile { active:boolean; owner:number; x:number; y:number; vx:number; vy:number; life:number; radius:number; durability:number; move:Move|null; }
export interface CombatEvent { type:'hit'|'block'|'whiff'|'projectile'|'super'|'throw'|'ko'|'round'|'jump'|'dash'|'land'|'counter'; x:number; y:number; player:number; strength:number; text?:string; }
export interface TrainingOptions { guard:'none'|'stand'|'crouch'|'all'|'after'; infiniteHealth:boolean; infiniteMeter:boolean; counter:boolean; dummy:'idle'|'cpu'|'jump'; }
export interface BattleOptions { mode:Mode; difficulty:Difficulty; timer:number; roundsToWin:number; stage:string; inputBuffer:number; motionLeniency:number; negativeEdge:boolean; training:TrainingOptions; }
export interface BattleView { fighters:[Fighter,Fighter]; projectiles:Projectile[]; frame:number; timer:number; round:number; phase:'intro'|'fight'|'roundEnd'|'matchEnd'; phaseFrame:number; announcement:string; winner:number|null; options:BattleOptions; hitstop:number; }
export interface GraphicsOptions { scale:number; shadows:boolean; effects:'low'|'high'; bloom:boolean; motion:boolean; shake:number; antialias:boolean; }
export interface AudioOptions { master:number; music:number; effects:number; voice:number; }
export const neutralInput=():InputFrame=>({x:0,y:0,pressed:[],held:[]});
