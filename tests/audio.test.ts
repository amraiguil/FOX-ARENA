import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../src/platform/AudioManager';

function harness(run:(audio:AudioManager,calls:any[],gains:Record<string,number[]>,synth:any)=>void){
  const original=['speechSynthesis','SpeechSynthesisUtterance'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)] as const);
  const calls:any[]=[],synth={cancelled:0,getVoices:()=>[{name:'Microsoft David',lang:'en-US'},{name:'Microsoft Zira',lang:'en-US'}],cancel(){this.cancelled++;},speak(utterance:any){calls.push(utterance);}};
  Object.defineProperties(globalThis,{speechSynthesis:{configurable:true,value:synth},SpeechSynthesisUtterance:{configurable:true,value:class{constructor(public text:string){}}}});
  const audio=new AudioManager(),gains:Record<string,number[]>={master:[],music:[],voice:[],effects:[]};
  const gain=(bus:string)=>({gain:{setTargetAtTime(value:number){gains[bus].push(value);}}});
  Object.assign(audio,{context:{currentTime:1,close:async()=>{}},master:gain('master'),buses:{music:gain('music'),voice:gain('voice'),effects:gain('effects')}});
  try{run(audio,calls,gains,synth);}finally{audio.dispose();for(const [key,value] of original){if(value)Object.defineProperty(globalThis,key,value);else Reflect.deleteProperty(globalThis,key);}}
}

test('announcer selects a different voice and ducks/restores the score around speech',()=>harness((audio,calls,gains)=>{
  audio.setVolumes({master:1,music:.5,effects:.8,voice:.7});audio.announce('Fight!');
  assert.equal(calls[0].voice.name,'Microsoft Zira');assert.equal(calls[0].volume,.7);
  calls[0].onstart();assert.equal(gains.music.at(-1),.2);
  audio.setVolumes({master:1,music:.4,effects:.8,voice:.7});assert.ok(Math.abs(gains.music.at(-1)!-.16)<1e-10);
  calls[0].onend();assert.equal(gains.music.at(-1),.4);
}));

test('cancelled speech cannot duck a new announcement and pause restores silence',()=>harness((audio,calls,gains,synth)=>{
  audio.announce('Round one');const stale=calls[0];audio.announce('Fight!');const current=calls[1];
  current.onstart();const level=gains.music.at(-1);stale.onend();assert.equal(gains.music.at(-1),level);
  audio.setPaused(true);assert.ok(synth.cancelled>=3);assert.equal(gains.music.at(-1),0);
  current.onend();assert.equal(gains.music.at(-1),0);
  audio.announce('K.O.');assert.equal(calls.length,2);
  audio.setPaused(false);assert.equal(gains.music.at(-1),audio.getVolumes().music);
}));

test('master/voice mute cancels commentary; duplicate calls and unavailable voices stay safe',()=>harness((audio,calls,gains,synth)=>{
  audio.announce('Training');audio.announce('Training');assert.equal(calls.length,1);
  calls[0].onstart();audio.setVolumes({master:1,music:.3,effects:1,voice:0});audio.announce('Fight!');assert.equal(calls.length,1);assert.equal(gains.music.at(-1),.3);
  audio.setVolumes({master:1,music:.3,effects:1,voice:.6});synth.getVoices=()=>[];audio.announce('Round two');assert.equal(calls.length,2);assert.equal(calls[1].voice,undefined);
  audio.setVolumes({master:0,music:.3,effects:1,voice:1});audio.announce('K.O.');assert.equal(calls.length,2);
}));
