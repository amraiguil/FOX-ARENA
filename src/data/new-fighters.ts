import type {Button,CharacterDef,Move} from '../types';
import {ROSTER} from './roster';

const buttons:Button[]=['LP','MP','HP','LK','MK','HK'];
const base:Omit<Move,'id'|'name'|'input'|'button'>={
 description:'',kind:'normal',posture:'stand',startup:5,active:3,recovery:12,damage:35,chip:0,
 hitstun:18,blockstun:11,hitstop:6,level:'mid',hitbox:{x:.7,y:1.5,w:1,h:.7},pushback:.3,
 knockback:1.6,meterGain:6,meterCost:0,cancelInto:[],animation:'sLP',juggleCost:1,
};
const move=(id:string,name:string,input:string,button:Button,data:Partial<Move>):Move=>({...base,id,name,input,button,...data});
type Profile={id:string;color:string;health:number;speed:number;dash:number;jump:number;weight:number;heavy:boolean;reach:number;names:string[];throwName:string;taunt:string;specials:Move[]};

/** Every new fighter has independent normals, frame data and signature specials. */
function normals(profile:Profile):Move[]{
 const output:Move[]=[];
 const powers=profile.heavy?[44,73,108,39,78,113]:[30,51,79,29,54,84];
 const startup=profile.heavy?[6,10,14,7,11,15]:[4,7,10,5,8,12];
 for(const posture of ['stand','crouch','air'] as const)for(let i=0;i<6;i++){
  const tier=i%3,air=posture==='air',low=posture==='crouch'&&i>=3,button=buttons[i];
  const prefix=air?'j':posture==='crouch'?'c':'s';
  const cancelInto=air?(tier===0?['MP','MK','HP','HK']:tier===1?['HP','HK']:[]):tier===0?['MP','MK','command','special','super']:tier===1?['HP','HK','command','special','super']:['special','super'];
  output.push(move(`${prefix}${button}`,`${air?'Air ':posture==='crouch'?'Crouching ':''}${profile.names[i]}`,`${air?'Air ':posture==='crouch'?'2 + ':''}${button}`,button,{
   posture,startup:startup[i]-(air?1:0),active:tier===2?5:3,recovery:(profile.heavy?13:10)+tier*5,
   damage:powers[i]+(air?3:0),hitstun:18+tier*4,blockstun:11+tier*3,hitstop:5+tier*3,
   level:air?'overhead':low?'low':'mid',hitbox:{x:.62+tier*.16+(i>=3?.12:0),y:air?.8:low?.35:posture==='crouch'?1:1.5,w:(.86+tier*.2)*profile.reach,h:air?1.2:low?.7:.8},
   knockback:1.5+tier*.45,pushback:.22+tier*.1,meterGain:5+tier*3,cancelInto,animation:`${prefix}${button}`,
   description:air?'An overhead air-chain attack.':low?'Low attack. Crouch to block.':'Grounded chain attack. Cancel after a confirmed hit or block.',
   ...(posture==='crouch'&&button==='HK'?{knockdown:'soft' as const,cancelInto:['super']}:{}),
   ...(posture==='crouch'&&button==='HP'?{launch:8,juggleStart:6,hitbox:{x:.6,y:1.65,w:1.15*profile.reach,h:1.8},cancelInto:['jump','special','super'],description:'Launcher. Jump-cancel on hit for an air chain.'}:{}),
  }));
 }
 output.push(move('throw',profile.throwName,'LP + LK / THROW','THROW',{kind:'throw',startup:4,active:2,recovery:28,damage:profile.heavy?150:120,level:'throw',hitbox:{x:.65,y:1.2,w:1.2,h:1.8},knockdown:'hard',knockback:5,animation:'throw',priority:50,description:'Close-range normal throw. A timely LP + LK or THROW can tech it.'}));
 output.push(move('taunt',profile.taunt,'TAUNT','TAUNT',{startup:1,active:0,recovery:50,damage:0,hitbox:{x:0,y:0,w:0,h:0},animation:'taunt',description:'A signature taunt. Leaves you open to an attack.'}));
 return output;
}
function superMove(id:string,name:string,level:1|2|3,data:Partial<Move>):Move{
 const stock=level*100,command=level===2?'214214':'236236',button:Button=level===1?'HP':'HK';
 return move(id,name,`${command} + ${button} / ${level===2?'4 + ':level===3?'2 + ':''}SUPER`,button,{
  kind:'super',command,priority:90+level*10,shortcut:level===1?'neutral':level===2?'back':'down',
  startup:9+level,active:25,recovery:32,damage:level===1?62:level===2?66:72,chip:6,hitstun:32,blockstun:19,hitstop:5,
  meterCost:stock,meterGain:0,minScaling:.35+level*.05,multihit:[0,7,14],hitbox:{x:.8,y:1.4,w:2,h:2.6},
  invulnerable:8+level*3,knockback:.15,pushback:.03,knockdown:'hard',animation:level===3?'ultimate':'super',
  description:`Level ${level} super. Costs ${level} meter stock${level>1?'s':''}.`,...data,
 });
}
const profiles:Profile[]=[
 {id:'mira',color:'#79e5d5',health:975,speed:4.15,dash:10.3,jump:9.4,weight:.93,heavy:false,reach:1.04,
  names:['Vital Tap','Clinical Palm','Reflex Check','Rabbit Heel','Triage Kick','Sterile Sweep'],throwName:'Patient Transfer',taunt:'Vitals Normal',specials:[
   move('mira-pressure','Pressure Point','6 + MP','MP',{kind:'command',command:'6',priority:15,startup:18,active:4,recovery:17,damage:68,level:'overhead',hitbox:{x:.85,y:1.7,w:1.2,h:1.2},advance:1.1,cancelInto:['special','super'],animation:'sMP',description:'A measured overhead palm that opens crouching guard.'}),
   move('mira-injection','Pulse Injection','236 + LP','LP',{kind:'special',command:'236',priority:40,shortcut:'neutral',startup:14,active:1,recovery:24,damage:68,chip:7,hitstun:25,projectile:{speed:7,life:150,radius:.26,durability:2},hitbox:{x:.85,y:1.1,w:.5,h:.5},cancelInto:['super'],animation:'fireball',description:'A precise two-durability pulse. Controls midrange and can outlast a basic projectile.'}),
   move('mira-lift','Emergency Lift','623 + MP','MP',{kind:'special',command:'623',priority:55,shortcut:'forward',startup:6,active:11,recovery:31,damage:96,chip:9,launch:8.6,juggleStart:6,invulnerable:7,hitbox:{x:.5,y:1.7,w:1.15,h:2.5},cancelInto:['super'],animation:'uppercut',description:'Invulnerable anti-air with a high launch. Unsafe on block.'}),
   move('mira-triage','Triage Step','214 + MK','MK',{kind:'special',command:'214',priority:40,shortcut:'back',startup:10,active:9,recovery:18,damage:72,chip:5,advance:-3.2,hitbox:{x:1,y:1.15,w:2.4,h:1.1},knockback:5.5,cancelInto:['super'],animation:'rush',description:'A retreating palm with extended reach and strong pushback. Creates space.'}),
   move('mira-shock','Defibrillator','22 + HP','HP',{kind:'special',command:'22',priority:45,shortcut:'down',startup:19,active:5,recovery:25,damage:100,chip:10,launch:6.8,juggleStart:6,hitbox:{x:.35,y:1.2,w:2.3,h:2.3},cancelInto:['super'],animation:'pulse',description:'A close-range burst that launches into a follow-up.'}),
   superMove('mira-resuscitate','RESUSCITATE',1,{active:22,multihit:[0,7,14],damage:60,hitbox:{x:.8,y:1.3,w:2.4,h:2.4}}),
   superMove('mira-response','RAPID RESPONSE',2,{active:30,multihit:[0,6,12,18,24],damage:54,advance:4.5,hitbox:{x:.7,y:1.4,w:2,h:2.5}}),
   superMove('mira-code','CODE EMERALD',3,{active:36,multihit:[0,6,12,18,24,30],damage:68,hitbox:{x:.5,y:1.5,w:3.6,h:3},description:'Level 3 · Six precision energy pulses. Costs all three stocks.'}),
  ]},
 {id:'nyx',color:'#bba3f3',health:940,speed:4.5,dash:11.8,jump:10.2,weight:.88,heavy:false,reach:.96,
  names:['Raven Peck','Feather Cut','Obsidian Claw','Talon Tap','Wing Heel','Night Sweep'],throwName:'Raven Snare',taunt:'Silent Watch',specials:[
   move('nyx-wing','Nightfall Wing','6 + HP','HP',{kind:'command',command:'6',priority:15,startup:20,active:5,recovery:19,damage:83,level:'overhead',advance:2.4,hitbox:{x:.9,y:1.7,w:1.4,h:1.4},cancelInto:['special','super'],animation:'sHP',description:'An advancing overhead wing strike. Mix it with Talon Sweep.'}),
   move('nyx-feather','Black Feather','236 + LP','LP',{kind:'special',command:'236',priority:40,shortcut:'neutral',startup:12,active:1,recovery:22,damage:57,chip:6,projectile:{speed:9.7,life:100,radius:.22,durability:1},hitbox:{x:.8,y:1.35,w:.4,h:.4},cancelInto:['super'],animation:'fireball',description:'A fast feather projectile with modest damage and short recovery.'}),
   move('nyx-ascent','Midnight Ascent','623 + MP','MP',{kind:'special',command:'623',priority:55,shortcut:'forward',startup:5,active:10,recovery:33,damage:89,chip:8,launch:9.4,juggleStart:7,invulnerable:7,hitbox:{x:.5,y:1.8,w:1.1,h:2.5},cancelInto:['super'],animation:'uppercut',description:'A quick anti-air claw. Long recovery makes whiffs costly.'}),
   move('nyx-dive','Raven Dive','214 + MK','MK',{kind:'special',command:'214',priority:40,shortcut:'back',startup:9,active:10,recovery:22,damage:77,chip:7,advance:9.2,hitbox:{x:.9,y:1.3,w:1.3,h:1.5},cancelInto:['super'],animation:'rush',description:'A very fast advancing claw strike. Closes distance but is punishable.'}),
   move('nyx-sweep','Talon Sweep','22 + HK','HK',{kind:'special',command:'22',priority:45,shortcut:'down',startup:15,active:6,recovery:22,damage:76,chip:7,level:'low',knockdown:'soft',advance:2,hitbox:{x:1,y:.3,w:2.2,h:.6},cancelInto:['super'],animation:'cHK',description:'An extended low sweep. Mix it with the overhead Nightfall Wing.'}),
   superMove('nyx-murder','MURDER OF CROWS',1,{startup:7,active:24,multihit:[0,5,10,15],damage:48,advance:4.5,hitbox:{x:.8,y:1.4,w:1.8,h:2.5}}),
   superMove('nyx-eclipse','BLACK WING ECLIPSE',2,{active:32,multihit:[0,5,10,15,20,25],damage:49,advance:6.5,hitbox:{x:.8,y:1.4,w:2.2,h:2.8}}),
   superMove('nyx-night','ETERNAL NIGHT',3,{active:38,multihit:[0,5,10,15,20,25,30],damage:60,hitbox:{x:.6,y:1.5,w:3.2,h:3.2}}),
  ]},
 {id:'orin',color:'#edb269',health:1125,speed:3.4,dash:8.4,jump:8.5,weight:1.12,heavy:true,reach:1.22,
  names:['Workshop Tap','Smith Hammer','Forge Breaker','Steel Toe','Bellows Knee','Anvil Heel'],throwName:'Workshop Toss',taunt:'Measure Twice',specials:[
   move('orin-anvil','Anvil Crash','6 + HP','HP',{kind:'command',command:'6',priority:15,startup:23,active:5,recovery:24,damage:119,level:'overhead',groundBounce:true,launch:4.8,juggleStart:5,hitbox:{x:1,y:1.7,w:1.9,h:1.5},cancelInto:['special','super'],animation:'sHP',description:'A long hammer overhead. Ground-bounces once per combo.'}),
   move('orin-spark','Forge Spark','236 + LP','LP',{kind:'special',command:'236',priority:40,shortcut:'neutral',startup:20,active:1,recovery:28,damage:91,chip:10,level:'low',projectile:{speed:5.8,life:180,radius:.33,durability:2},hitbox:{x:1,y:.38,w:.6,h:.6},cancelInto:['super'],animation:'fireball',description:'A slow durable ground spark. Crouch to block it.'}),
   move('orin-rise','Hammer Rise','623 + HP','HP',{kind:'special',command:'623',priority:55,shortcut:'forward',startup:10,active:13,recovery:32,damage:125,chip:11,launch:9.2,juggleStart:5,armor:1,hitbox:{x:.6,y:1.7,w:1.6,h:2.8},cancelInto:['super'],animation:'uppercut',description:'An armored anti-air hammer. Trades startup speed for reach and power.'}),
   move('orin-drive','Foundry Drive','214 + HK','HK',{kind:'special',command:'214',priority:40,shortcut:'back',startup:18,active:13,recovery:24,damage:114,chip:10,advance:5.6,armor:1,wallBounce:true,launch:3.5,juggleStart:5,hitbox:{x:1,y:1.3,w:1.9,h:2},cancelInto:['super'],animation:'rush',description:'An armored hammer charge with a wall bounce.'}),
   move('orin-ring','Anvil Ring','22 + HP','HP',{kind:'special',command:'22',priority:45,shortcut:'down',startup:25,active:6,recovery:27,damage:109,chip:11,level:'low',knockdown:'hard',hitbox:{x:.7,y:.28,w:3.8,h:.56},cancelInto:['super'],animation:'pulse',description:'A broad ground shockwave. Slow enough to jump on reaction.'}),
   superMove('orin-master','MASTERWORK',1,{startup:13,active:27,multihit:[0,9,18],damage:77,advance:2.8,armor:1,hitbox:{x:1,y:1.4,w:2.6,h:2.7}}),
   superMove('orin-furnace','OPEN THE FURNACE',2,{active:34,multihit:[0,8,16,24],damage:80,advance:3.5,armor:2,hitbox:{x:.8,y:1.3,w:3,h:2.6}}),
   superMove('orin-world','WORLDFORGE',3,{startup:16,active:40,multihit:[0,8,16,24,32],damage:90,armor:2,hitbox:{x:1,y:1.5,w:4.2,h:3.1}}),
  ]},
 {id:'bastion',color:'#99c088',health:1250,speed:2.8,dash:7.3,jump:7.8,weight:1.28,heavy:true,reach:1.02,
  names:['Shell Jab','Rampart Fist','Bulwark Hammer','Stone Step','Tower Knee','Iron Heel'],throwName:'Citadel Slam',taunt:'Hold the Line',specials:[
   move('bastion-break','Shield Break','6 + MP','MP',{kind:'command',command:'6',priority:15,startup:21,active:5,recovery:21,damage:98,level:'overhead',armor:1,advance:1.5,hitbox:{x:.9,y:1.7,w:1.4,h:1.3},cancelInto:['special','super'],animation:'sMP',description:'An armored overhead with deliberate startup.'}),
   move('bastion-shard','Rampart Shard','236 + LP','LP',{kind:'special',command:'236',priority:40,shortcut:'neutral',startup:24,active:1,recovery:32,damage:96,chip:11,projectile:{speed:5.2,life:175,radius:.4,durability:3},hitbox:{x:.9,y:1,w:.8,h:.8},cancelInto:['super'],animation:'fireball',description:'A slow, highly durable shard. Long startup prevents careless zoning.'}),
   move('bastion-rise','Rampart Rise','623 + HP','HP',{kind:'special',command:'623',priority:55,shortcut:'forward',startup:11,active:14,recovery:36,damage:133,chip:13,armor:2,launch:9,juggleStart:5,hitbox:{x:.5,y:1.7,w:1.6,h:2.9},cancelInto:['super'],animation:'uppercut',description:'Two hits of armor protect this slow anti-air. Throws still beat armor.'}),
   move('bastion-shell','Shell Charge','214 + HK','HK',{kind:'special',command:'214',priority:40,shortcut:'back',startup:19,active:16,recovery:27,damage:130,chip:13,advance:5.3,armor:2,wallBounce:true,launch:3.7,juggleStart:4,hitbox:{x:.7,y:1.3,w:1.8,h:2.2},cancelInto:['super'],animation:'rush',description:'An armored shell rush. Absorbs two strikes and wall-bounces on hit.'}),
   move('bastion-stomp','Tectonic Stomp','22 + HK','HK',{kind:'special',command:'22',priority:45,shortcut:'down',startup:28,active:7,recovery:30,damage:126,chip:12,level:'low',armor:1,knockdown:'hard',hitbox:{x:.6,y:.3,w:4.3,h:.6},cancelInto:['super'],animation:'pulse',description:'A wide armored low. Jump over its slow startup.'}),
   move('bastion-siege','Siege Engine','[4]6 + MP','MP',{kind:'special',command:'[4]6',priority:60,startup:10,active:17,recovery:28,damage:149,chip:15,advance:7.5,armor:3,wallBounce:true,launch:4,juggleStart:5,hitbox:{x:.8,y:1.3,w:1.8,h:2.2},cancelInto:['super'],animation:'rush',description:'Hold back for 40 frames, then forward + MP. A three-armor charge.'}),
   superMove('bastion-citadel','CITADEL CRUSH',1,{startup:13,active:28,multihit:[0,9,18],damage:84,advance:2.2,armor:3,hitbox:{x:.8,y:1.4,w:2.4,h:2.7}}),
   superMove('bastion-wall','UNBROKEN WALL',2,{startup:14,active:33,multihit:[0,8,16,24],damage:85,advance:2.8,armor:3,hitbox:{x:.6,y:1.4,w:2.8,h:2.8}}),
   superMove('bastion-earth','EARTHEN FORTRESS',3,{startup:18,active:39,multihit:[0,9,18,27],damage:112,armor:4,hitbox:{x:.7,y:1.5,w:4.4,h:3.2}}),
  ]},
 {id:'null',color:'#a9bdd9',health:1040,speed:3.95,dash:10.1,jump:9.1,weight:1.02,heavy:false,reach:1.13,
  names:['Void Jab','Rift Claw','Wolf Rend','Ghost Heel','Rift Knee','Hollow Sweep'],throwName:'Wolf Takedown',taunt:'No Signal',specials:[
   move('null-rend','Hollow Rend','6 + HP','HP',{kind:'command',command:'6',priority:15,startup:19,active:4,recovery:20,damage:93,level:'overhead',advance:1.7,hitbox:{x:1,y:1.7,w:1.6,h:1.3},cancelInto:['special','super'],animation:'sHP',description:'A reaching overhead claw to punish crouching guard.'}),
   move('null-rift','Rift Fang','236 + LP','LP',{kind:'special',command:'236',priority:40,shortcut:'neutral',startup:15,active:1,recovery:25,damage:76,chip:8,projectile:{speed:8.5,life:140,radius:.31,durability:1},hitbox:{x:.9,y:1.2,w:.6,h:.6},cancelInto:['super'],animation:'fireball',description:'A fast, balanced projectile for checking an approach.'}),
   move('null-rise','Wolf Ascension','623 + MP','MP',{kind:'special',command:'623',priority:55,shortcut:'forward',startup:7,active:12,recovery:32,damage:108,chip:10,launch:8.8,juggleStart:6,invulnerable:8,hitbox:{x:.6,y:1.7,w:1.35,h:2.6},cancelInto:['super'],animation:'uppercut',description:'Invulnerable rising claws. Good for punishing a reckless jump.'}),
   move('null-lunge','Void Lunge','214 + MK','MK',{kind:'special',command:'214',priority:40,shortcut:'back',startup:13,active:13,recovery:23,damage:98,chip:9,advance:7.3,wallBounce:true,launch:3.2,juggleStart:5,hitbox:{x:.9,y:1.3,w:1.55,h:1.8},cancelInto:['super'],animation:'rush',description:'An advancing claw with a wall bounce. Confirm it into a super.'}),
   move('null-break','Rift Break','22 + HP','HP',{kind:'special',command:'22',priority:45,shortcut:'down',startup:21,active:5,recovery:24,damage:102,chip:10,launch:6.4,juggleStart:6,hitbox:{x:.5,y:1.2,w:2.7,h:2.4},cancelInto:['super'],animation:'pulse',description:'A broad close-range burst that starts a juggle.'}),
   superMove('null-erasure','ERASURE',1,{startup:9,active:23,multihit:[0,7,14],damage:74,advance:3.5,hitbox:{x:.8,y:1.3,w:2.3,h:2.6}}),
   superMove('null-howling','HOWLING RIFT',2,{active:30,multihit:[0,6,12,18,24],damage:61,advance:5.2,hitbox:{x:.8,y:1.4,w:2.4,h:2.8}}),
   superMove('null-zero','ABSOLUTE ZERO',3,{active:37,multihit:[0,7,14,21,28],damage:85,hitbox:{x:.7,y:1.5,w:3.8,h:3.2}}),
  ]},
 {id:'pip',color:'#c6e477',health:925,speed:4.65,dash:12.1,jump:10.4,weight:.86,heavy:false,reach:1.08,
  names:['Scout Tap','Ranger Palm','Briar Strike','Quick Toe','Vine Heel','Trail Sweep'],throwName:'Trail Toss',taunt:'Trail Clear',specials:[
   move('pip-branch','Branch Kick','6 + MK','MK',{kind:'command',command:'6',priority:15,startup:18,active:5,recovery:18,damage:68,level:'overhead',advance:2,hitbox:{x:1,y:1.6,w:1.3,h:1.3},cancelInto:['special','super'],animation:'sMK',description:'An advancing overhead kick for opening defensive opponents.'}),
   move('pip-bolt','Ranger Bolt','236 + LP','LP',{kind:'special',command:'236',priority:40,shortcut:'neutral',startup:11,active:1,recovery:20,damage:52,chip:5,hitstun:21,projectile:{speed:10.8,life:95,radius:.2,durability:1},hitbox:{x:.9,y:1.15,w:.4,h:.4},cancelInto:['super'],animation:'fireball',description:'The fastest basic projectile in the new roster. Small size and low damage balance its speed.'}),
   move('pip-vault','Vine Vault','623 + MP','MP',{kind:'special',command:'623',priority:55,shortcut:'forward',startup:6,active:10,recovery:29,damage:85,chip:8,launch:10,juggleStart:7,invulnerable:6,hitbox:{x:.5,y:1.8,w:1.15,h:2.7},cancelInto:['super'],animation:'uppercut',description:'A quick anti-air kick with a high launch.'}),
   move('pip-sprint','Briar Sprint','214 + MK','MK',{kind:'special',command:'214',priority:40,shortcut:'back',startup:9,active:9,recovery:21,damage:65,chip:5,advance:8.8,hitbox:{x:1,y:1,w:1.3,h:1.4},cancelInto:['super'],animation:'rush',description:'A fast advancing kick. Useful for closing distance after a bolt.'}),
   move('pip-seed','Seed Shot','22 + HP','HP',{kind:'special',command:'22',priority:45,shortcut:'down',startup:18,active:1,recovery:26,damage:72,chip:7,level:'low',projectile:{speed:4.5,life:165,radius:.28,durability:2,gravity:5},hitbox:{x:.9,y:1.25,w:.5,h:.5},cancelInto:['super'],animation:'fireball',description:'A slow seed projectile that curves downward under gravity. Crouch-block or jump it.'}),
   superMove('pip-volley','RANGER VOLLEY',1,{startup:7,active:23,multihit:[0,6,12,18],damage:48,hitbox:{x:1,y:1.3,w:3,h:2.4}}),
   superMove('pip-canopy','CANOPY CHASE',2,{active:30,multihit:[0,5,10,15,20,25],damage:46,advance:7.2,hitbox:{x:.8,y:1.4,w:2,h:2.6}}),
   superMove('pip-wild','WILD HORIZON',3,{active:37,multihit:[0,6,12,18,24,30],damage:63,hitbox:{x:.8,y:1.5,w:4,h:3}}),
  ]},
];

export const NEW_FIGHTERS:CharacterDef[]=profiles.map(profile=>{
 const identity=ROSTER.find(character=>character.id===profile.id)!;
 return {
  id:identity.id,name:identity.name,title:identity.title,description:identity.description,archetype:identity.archetype,
  color:profile.color,accent:profile.color,health:profile.health,walkSpeed:profile.speed,dashSpeed:profile.dash,
  jumpVelocity:profile.jump,gravity:profile.heavy?24.5:23.5,weight:profile.weight,scale:1,meterMax:300,
  model:`/characters/${profile.id}/model.glb`,texture:`/characters/${profile.id}/basecolor.jpg`,modelForward:0,
  animations:{idle:'idle',walk:'walk',crouch:'crouch',jump:'jump'},moves:[...normals(profile),...profile.specials],
  hurtbox:{x:0,y:1.3,w:profile.heavy?1.02:.86,h:2.6},stats:{power:profile.heavy?5:profile.id==='null'?4:3,speed:profile.speed>4.3?5:profile.speed>3.8?4:2,range:profile.id==='pip'||profile.id==='orin'?5:4},
 };
});
