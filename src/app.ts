import { Battle } from './engine/battle';
import { CHARACTERS } from './data/characters';
import { Renderer } from './render/renderer';
import { InputManager, type PlayerIndex } from './platform/InputManager';
import { AudioManager } from './platform/AudioManager';
import { GameStateManager, type Screen } from './ui/state';
import { HUD } from './ui/hud';
import * as screens from './ui/screens';
import { defaults,loadSettings,saveSettings,type Settings } from './settings';
import { neutralInput,type Mode,type InputFrame,type Button,type Move,type BattleOptions,type Difficulty } from './types';

/** Orchestrates browser services. The Battle module never reads wall-clock time or the DOM. */
export class GameApp {
 readonly state=new GameStateManager(); readonly input=new InputManager();readonly audio=new AudioManager();
 readonly root=document.querySelector<HTMLElement>('#app')!;
 renderer!:Renderer;settings:Settings=loadSettings();battle:Battle|null=null;hud:HUD|null=null;
 mode:Mode='cpu';picks:[number,number]=[0,1];selectionSlot=0;stage='robinhood';arcadeIndex=0;private arcadeRoster:number[]=[];debug=false;
 private moveCharacter=0;private backStack:Screen[]=[];private portraits:Record<string,string>={};
 private binding:{player:PlayerIndex;action:string}|null=null;private queuedInputs:InputFrame[]=[];
 private lastTime=0;private accumulator=0;private lastHUD=0;private fps=60;private toastTimer=0;
 async start(){
  this.root.innerHTML=screens.loading();this.audio.setVolumes(this.settings.audio);
  this.root.addEventListener('click',this.onClick);this.root.addEventListener('change',this.onChange);this.root.addEventListener('input',this.onSlider);
  window.addEventListener('keydown',this.onKey,true);window.addEventListener('resize',()=>this.renderer?.resize());
  document.addEventListener('visibilitychange',()=>{this.accumulator=0;this.lastTime=0;if(document.hidden&&this.state.current==='fighting')this.pause();});
  try{
   this.renderer=new Renderer(document.querySelector<HTMLCanvasElement>('#arena')!);
   await this.renderer.load(CHARACTERS,(fraction,label)=>{const pct=fraction<=1?fraction*100:fraction;const fill=document.querySelector<HTMLElement>('#load-fill');if(fill)fill.style.width=`${pct}%`;const text=document.querySelector('#load-label');if(text)text.textContent=label;const percent=document.querySelector('#load-percent');if(percent)percent.textContent=`${Math.min(100,Math.round(pct))}%`;});
   const port=this.renderer as Renderer&{portrait?:(id:string)=>string|null};
   for(const c of CHARACTERS){const src=port.portrait?.(c.id);if(src)this.portraits[c.id]=src;}
   this.renderer.setStage(this.stage);this.show('menu');requestAnimationFrame(this.loop);
   if(new URLSearchParams(location.search).has('debug'))Object.defineProperty(window,'__NEON_RIVALS__',{value:this,configurable:true});
  }catch(error){console.error('THE FOX ARENA boot failed',error);this.state.change('error');this.root.innerHTML=screens.errorScreen(error instanceof Error?error.message:String(error));}
 }
 private show(next:Screen){
  this.state.change(next);this.root.dataset.screen=next;this.root.className=next==='fighting'?'match':(['menu','select','stage','loading'].includes(next)?'':'overlay');
  this.root.scrollTop=0;this.hud=null;this.input.setEnabled(next==='fighting'||next==='paused');this.input.flush();
  this.audio.setScene(['fighting','paused','results'].includes(next)?'fight':'menu');this.audio.setPaused(next!=='menu'&&next!=='select'&&next!=='stage'&&next!=='fighting');
  this.accumulator=0;
  switch(next){
   case'menu':this.root.innerHTML=screens.mainMenu();break;
   case'select':this.root.innerHTML=screens.fighterSelect(CHARACTERS,this.picks,this.selectionSlot,this.mode,this.portraits);this.root.querySelector('.fighter-card.selected')?.scrollIntoView({block:'nearest',behavior:'instant'});break;
   case'stage':this.root.innerHTML=screens.stageSelect(this.stage,this.mode,this.settings);break;
   case'fighting':if(this.battle){this.hud=new HUD(this.root,this.battle);this.hud.update(this.battle,this.settings,this.fps,this.debug);}break;
   case'paused':if(this.battle)this.root.innerHTML=screens.pauseMenu(this.battle);break;
   case'settings':this.root.innerHTML=screens.settingsPanel(this.settings);break;
   case'controls':this.root.innerHTML=screens.controlsPanel([this.input.getBindings(0),this.input.getBindings(1)],[this.input.getGamepadBindings(0),this.input.getGamepadBindings(1)],this.input.gamepadAssignments);break;
   case'moves':this.root.innerHTML=screens.moveList(CHARACTERS,this.moveCharacter,this.mode==='training'&&!!this.battle);break;
   case'credits':this.root.innerHTML=screens.credits();break;
   case'results':if(this.battle)this.root.innerHTML=screens.results(this.battle,this.arcadeIndex,this.arcadeRoster.length||CHARACTERS.length-1);break;
  }
 }
 private overlay(screen:Screen){this.backStack.push(this.state.current);this.show(screen);}
 private back(){this.binding=null;if(this.backStack.length){this.show(this.backStack.pop()!);return;}if(this.state.current==='stage')this.show('select');else if(this.state.current==='select')this.menu();else if(this.battle)this.show('paused');else this.menu();}
 private menu(){this.battle=null;this.backStack=[];this.queuedInputs=[];this.stage='robinhood';this.renderer.setStage(this.stage);this.show('menu');}
 private chooseMode(mode:Mode){this.mode=mode;this.arcadeIndex=0;this.arcadeRoster=[];this.selectionSlot=0;this.battle=null;this.backStack=[];this.show('select');}
 private options():BattleOptions {let difficulty=this.settings.difficulty;if(this.mode==='arcade'){const list:Difficulty[]=['easy','normal','hard','expert'];difficulty=list[Math.min(3,list.indexOf(difficulty)+this.arcadeIndex)];}return {mode:this.mode,difficulty,timer:this.settings.timer,roundsToWin:this.settings.roundsToWin,stage:this.stage,inputBuffer:this.settings.inputBuffer,motionLeniency:this.settings.motionLeniency,negativeEdge:this.settings.negativeEdge,training:{...this.settings.training}};}
 startMatch(){if(this.mode==='arcade'&&!this.arcadeRoster.length){this.arcadeRoster=CHARACTERS.map((_,i)=>i).filter(i=>i!==this.picks[0]);const chosen=this.picks[1];this.arcadeRoster.sort((a,b)=>Number(b===chosen)-Number(a===chosen));this.picks[1]=this.arcadeRoster[0];}this.battle=new Battle([CHARACTERS[this.picks[0]],CHARACTERS[this.picks[1]]],this.options());this.renderer.setStage(this.stage);this.queuedInputs=[];this.backStack=[];this.show('fighting');this.audio.ui('confirm');}
 private pause(){if(this.state.current==='fighting'){this.input.consumePause();this.show('paused');this.audio.ui('back');}}
 private applySettings(){saveSettings(this.settings);this.audio.setVolumes(this.settings.audio);if(this.battle){this.battle.options.inputBuffer=this.settings.inputBuffer;this.battle.options.motionLeniency=this.settings.motionLeniency;this.battle.options.negativeEdge=this.settings.negativeEdge;this.battle.options.difficulty=this.settings.difficulty;} }
 private onClick=(event:MouseEvent)=>{
  const target=(event.target as HTMLElement).closest<HTMLElement>('[data-action],[data-bind]');if(!target)return;
  void this.audio.unlock();
  if(target.dataset.bind){this.binding={player:Number(target.dataset.player) as PlayerIndex,action:target.dataset.bind};target.textContent='PRESS KEY';target.classList.add('listening');return;}
  const action=target.dataset.action;this.audio.ui(action==='back'?'back':'confirm');
  switch(action){
   case'play':this.chooseMode('cpu');break;case'training':this.chooseMode('training');break;case'versus':this.chooseMode('versus');break;case'arcade':this.chooseMode('arcade');break;
   case'menu':this.menu();break;case'back':this.back();break;case'pick':this.picks[this.selectionSlot]=Number(target.dataset.index);this.show('select');break;
   case'slot':this.selectionSlot=Number(target.dataset.slot);this.show('select');break;
   case'confirm-fighters':this.show('stage');break;
   case'stage-pick':this.stage=target.dataset.stage!;this.renderer.setStage(this.stage);this.show('stage');break;
   case'start':case'restart':this.startMatch();break;
   case'pause':this.pause();break;case'resume':this.show('fighting');break;
   case'select':this.arcadeIndex=0;this.arcadeRoster=[];this.battle=null;this.backStack=[];this.selectionSlot=0;this.show('select');break;
   case'controls':case'settings':case'credits':this.overlay(action);break;
   case'moves':this.moveCharacter=this.picks[0];this.overlay('moves');break;
   case'move-fighter':this.moveCharacter=Number(target.dataset.index);this.show('moves');break;
   case'default-settings':this.settings=structuredClone(defaults);this.applySettings();this.show('settings');break;
   case'preset':Object.assign(this.settings.graphics,target.dataset.preset==='low'?{scale:.75,shadows:false,effects:'low',bloom:false,antialias:false,motion:false}:{scale:1,shadows:true,effects:'high',bloom:true,antialias:true,motion:true});this.applySettings();this.show('settings');break;
   case'reset':if(this.battle&&this.mode==='training'){this.battle.reset();this.queuedInputs=[];this.input.flush();}break;
   case'debug':this.debug=!this.debug;break;
   case'toggle-lab':target.closest('.training-panel')?.classList.toggle('collapsed');break;
   case'next-bout':this.arcadeIndex++;this.picks[1]=this.arcadeRoster[this.arcadeIndex];this.stage=this.arcadeIndex%2?'vibe':'robinhood';this.startMatch();break;
   case'try-move':this.practice(Number(target.dataset.char),target.dataset.move!);break;
   case'reload':location.reload();break;
  }
 };
 private setSetting(target:HTMLInputElement|HTMLSelectElement){const key=target.dataset.setting;if(!key)return;const value=target instanceof HTMLInputElement&&target.type==='checkbox'?target.checked:target.type==='range'||['timer','roundsToWin','inputBuffer','motionLeniency'].includes(key)?Number(target.value):target.value;const parts=key.split('.');const destination=parts.length===2?(this.settings as unknown as Record<string,Record<string,unknown>>)[parts[0]]:this.settings as unknown as Record<string,unknown>;destination[parts.at(-1)!]=value;this.applySettings();if(target.type==='range'){const output=target.parentElement?.querySelector('output');if(output)output.textContent=`${Math.round(Number(value)*100)}%`;} }
 private onSlider=(event:Event)=>{const target=event.target as HTMLInputElement;if(target.type==='range')this.setSetting(target);};
 private onChange=(event:Event)=>{const target=event.target as HTMLInputElement|HTMLSelectElement;
  if(target.dataset.setting)this.setSetting(target);
  if(target.dataset.training&&this.battle){const key=target.dataset.training as keyof Settings['training'];const value=target instanceof HTMLInputElement?target.checked:target.value;Object.assign(this.settings.training,{[key]:value});Object.assign(this.battle.options.training,{[key]:value});saveSettings(this.settings);}
  if(target.dataset.padPlayer!==undefined){this.input.setGamepadAssignment(Number(target.dataset.padPlayer) as PlayerIndex,target.value==='auto'?null:Number(target.value));}
  if(target.dataset.padBind){this.input.setGamepadBinding(Number(target.dataset.player) as PlayerIndex,target.dataset.padBind,Number(target.value));this.show('controls');}
 };
 private onKey=(event:KeyboardEvent)=>{
  if(this.binding){event.preventDefault();event.stopImmediatePropagation();if(event.code!=='Escape'){if(['F3','KeyR','ControlLeft','ControlRight','AltLeft','AltRight','MetaLeft','MetaRight'].includes(event.code)){this.toast('Choose a regular key. Modifier keys, R and F3 are reserved.');return;}this.input.setBinding(this.binding.player,this.binding.action,event.code);}this.binding=null;this.show('controls');return;}
  if(['INPUT','SELECT','TEXTAREA'].includes((event.target as HTMLElement)?.tagName))return;
  const s=this.state.current;if(s==='fighting'||s==='paused'||s==='loading')return;
  if(event.code==='Escape'){event.preventDefault();this.back();return;}
  if(s==='select'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyA','KeyD','KeyW','KeyS'].includes(event.code)){event.preventDefault();const delta=['ArrowLeft','KeyA'].includes(event.code)?-1:['ArrowUp','KeyW'].includes(event.code)?-3:['ArrowDown','KeyS'].includes(event.code)?3:1;this.picks[this.selectionSlot]=(this.picks[this.selectionSlot]+delta+CHARACTERS.length)%CHARACTERS.length;this.show('select');this.audio.ui('move');}
  if(s==='stage'&&['ArrowLeft','ArrowRight','KeyA','KeyD'].includes(event.code)){event.preventDefault();this.stage=this.stage==='robinhood'?'vibe':'robinhood';this.renderer.setStage(this.stage);this.show('stage');this.audio.ui('move');}
  if(event.code==='Enter'&&!(event.target instanceof HTMLButtonElement)){event.preventDefault();void this.audio.unlock();if(s==='menu')this.chooseMode('cpu');else if(s==='select')this.show('stage');else if(s==='stage')this.startMatch();}
 };
 private practice(char:number,id:string){this.picks[0]=char;this.mode='training';const move=CHARACTERS[char].moves.find(m=>m.id===id);if(!move)return;this.startMatch();if(!this.battle)return;this.battle.options.training.infiniteMeter=true;this.battle.options.training.guard='none';this.battle.phase='fight';this.battle.phaseFrame=0;this.battle.announcement='';this.battle.fighters[0].x=-.7;this.battle.fighters[1].x=.7;this.battle.fighters[0].meter=300;this.queuedInputs=this.moveInputs(move);this.toast(`${move.name} · ${move.input}`);}
 private moveInputs(move:Move):InputFrame[]{const result:InputFrame[]=[];const push=(x:number,y:number,frames=3,button?:Button)=>{for(let i=0;i<frames;i++)result.push({x,y,pressed:button&&i===0?[button]:[],held:button?[button]:[]});};
  if(move.posture==='air'){push(0,1,1);push(0,0,10);}else if(move.posture==='crouch')push(0,-1,2);
  if(move.command){if(move.command.includes('[')){const hold=Number(move.command[1]),finish=Number(move.command[3]);push((hold-1)%3-1,Math.floor((hold-1)/3)-1,60);push((finish-1)%3-1,Math.floor((finish-1)/3)-1,1,move.button);return result;}for(const n of move.command.replace(/[^1-9]/g,'')){const value=Number(n);push((value-1)%3-1,Math.floor((value-1)/3)-1,3);} }
  const last=result.at(-1)||{x:0,y:0};push(last.x,move.posture==='crouch'?-1:last.y,1,move.button);push(0,0,1);return result;
 }
 private toast(message:string){document.querySelector('.toast')?.remove();const el=document.createElement('div');el.className='toast';el.textContent=message;document.body.append(el);clearTimeout(this.toastTimer);this.toastTimer=window.setTimeout(()=>el.remove(),2200);}
 private loop=(time:number)=>{
  requestAnimationFrame(this.loop);const elapsed=this.lastTime?Math.min((time-this.lastTime)/1000,.25):1/60;this.lastTime=time;this.fps+=(1/Math.max(.001,elapsed)-this.fps)*.035;
  if(this.input.consumePause()){if(this.state.current==='fighting')this.pause();else if(this.state.current==='paused')this.show('fighting');}
  if(this.input.consumeDebug())this.debug=!this.debug;
  if(this.input.consumeReset()&&this.mode==='training'&&this.state.current==='fighting'){this.battle?.reset();this.queuedInputs=[];this.input.flush();}
  if(this.state.simulates&&this.battle&&!document.hidden){this.accumulator+=elapsed;
   while(this.accumulator>=1/60){const p1=this.queuedInputs.shift()||this.input.sample(0);const p2=this.input.sample(1);this.renderer.capture(this.battle);this.battle.step([p1,p2]);this.accumulator-=1/60;const events=this.battle.drainEvents();if(events.length){this.renderer.onEvents(events);this.audio.onEvents(events);this.hud?.events(events);}if(this.battle.phase==='matchEnd'){this.show('results');break;}}
   if(time-this.lastHUD>50&&this.hud){this.hud.update(this.battle,this.settings,this.fps,this.debug);this.lastHUD=time;}
  }else this.accumulator=0;
  const visibleBattle=this.battle&&['fighting','paused','results'].includes(this.state.current)?this.battle:null;
  this.renderer.render(visibleBattle,this.state.current==='paused'?0:Math.min(elapsed,.05),this.settings.graphics,this.debug&&!!visibleBattle,this.state.simulates?this.accumulator*60:1);
 };
}
