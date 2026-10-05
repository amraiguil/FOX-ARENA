import test from 'node:test';
import assert from 'node:assert/strict';
import { InputManager, axisDirection, resolveDirections } from '../src/platform/InputManager.ts';

function harness(run:(input:InputManager,key:(type:string,code:string,extra?:Record<string,unknown>)=>Event,window:EventTarget,setPads:(pads:unknown[])=>void)=>void):void {
  const names=['window','document','navigator','localStorage'] as const;
  const original=Object.fromEntries(names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const fakeWindow=new EventTarget();const fakeDocument=Object.assign(new EventTarget(),{hidden:false});
  let pads:unknown[]=[];
  const storage=new Map<string,string>();
  Object.defineProperties(globalThis,{
    window:{configurable:true,value:fakeWindow},document:{configurable:true,value:fakeDocument},
    navigator:{configurable:true,value:{getGamepads:()=>pads}},
    localStorage:{configurable:true,value:{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value)}},
  });
  const input=new InputManager();
  const key=(type:string,code:string,extra:Record<string,unknown>={})=>{
    const event=new Event(type,{cancelable:true});Object.assign(event,{code,repeat:false,ctrlKey:false,altKey:false,metaKey:false,...extra});fakeWindow.dispatchEvent(event);return event;
  };
  try { run(input,key,fakeWindow,(next)=>{pads=next;}); }
  finally {
    input.destroy();
    for(const name of names){const descriptor=original[name];if(descriptor)Object.defineProperty(globalThis,name,descriptor);else Reflect.deleteProperty(globalThis,name);}
  }
}
function pad(index:number,pressed:number[]=[],axes=[0,0]) {
  return {index,id:`Controller ${index}`,connected:true,axes,buttons:Array.from({length:17},(_,button)=>({pressed:pressed.includes(button),value:pressed.includes(button)?1:0}))};
}

test('opposing directions cancel, diagonal inputs retain both axes and analog drift is ignored',()=>{
  assert.deepEqual(resolveDirections(true,true,true,false),{x:0,y:1});
  assert.deepEqual(resolveDirections(false,true,false,true),{x:1,y:-1});
  assert.equal(axisDirection(0.2),0);assert.equal(axisDirection(-0.7),-1);assert.equal(axisDirection(NaN),0);
});
test('complete taps between rendering frames survive exactly one simulation tick',()=>harness((input,key)=>{
  input.setEnabled(true);
  key('keydown','KeyU');key('keyup','KeyU');
  const first=input.sample(0);assert.deepEqual(first.pressed,['LP']);assert.deepEqual(first.held,[]);
  assert.deepEqual(input.sample(0).pressed,[]);
  key('keydown','KeyD');key('keyup','KeyD');assert.equal(input.sample(0).x,1);assert.equal(input.sample(0).x,0);
}));
test('held keys do not repeat attacks during fixed-step catchup or OS repeat',()=>harness((input,key)=>{
  input.setEnabled(true);key('keydown','KeyU');
  assert.deepEqual(input.sample(0).pressed,['LP']);
  key('keydown','KeyU',{repeat:true});
  for(let tick=0;tick<5;tick++){const frame=input.sample(0);assert.deepEqual(frame.pressed,[]);assert.deepEqual(frame.held,['LP']);}
  key('keyup','KeyU');key('keydown','KeyU');assert.deepEqual(input.sample(0).pressed,['LP']);
}));
test('keyboard players and simultaneous buttons remain independent',()=>harness((input,key)=>{
  input.setEnabled(true);key('keydown','KeyW');key('keydown','KeyD');key('keydown','KeyU');key('keydown','KeyJ');key('keydown','ArrowDown');key('keydown','Numpad9');
  assert.deepEqual(input.sample(0),{x:1,y:1,pressed:['LP','LK'],held:['LP','LK']});
  assert.deepEqual(input.sample(1),{x:0,y:-1,pressed:['HP'],held:['HP']});
  key('keydown','KeyA');assert.equal(input.sample(0).x,0);
}));
test('focus loss releases controls, drops stale edges, and pauses once',()=>harness((input,key,window)=>{
  input.setEnabled(true);key('keydown','KeyD');key('keydown','KeyQ');window.dispatchEvent(new Event('blur'));
  assert.deepEqual(input.sample(0),{x:0,y:0,pressed:[],held:[]});assert.equal(input.consumePause(),true);assert.equal(input.consumePause(),false);
}));
test('browser shortcuts are intercepted only in enabled combat and reserved commands consume once',()=>harness((input,key)=>{
  assert.equal(key('keydown','ArrowUp').defaultPrevented,false);assert.equal(input.sample(1).y,0);
  input.setEnabled(true);assert.equal(key('keydown','ArrowUp').defaultPrevented,true);assert.equal(input.sample(1).y,1);
  assert.equal(key('keydown','KeyL',{ctrlKey:true}).defaultPrevented,false);assert.deepEqual(input.sample(0).pressed,[]);
  key('keydown','Escape');key('keydown','KeyR');key('keydown','F3');
  assert.equal(input.consumePause(),true);assert.equal(input.consumeReset(),true);assert.equal(input.consumeDebug(),true);
  assert.equal(input.consumePause(),false);assert.equal(input.consumeReset(),false);assert.equal(input.consumeDebug(),false);
}));
test('remapping swaps collisions, persists, and preserves reserved pause/reset keys',()=>harness((input,key)=>{
  input.setBinding(0,'LP','KeyI');assert.equal(input.getBindings(0).LP,'KeyI');assert.equal(input.getBindings(0).MP,'KeyU');
  input.setBinding(0,'LP','Escape');assert.equal(input.getBindings(0).LP,'KeyI');
  const restored=new InputManager();assert.equal(restored.getBindings(0).LP,'KeyI');restored.destroy();
  input.setEnabled(true);key('keydown','KeyI');assert.deepEqual(input.sample(0).pressed,['LP']);
}));
test('automatic controller slots, keyboard coexistence, and controller press edges',()=>harness((input,key,_window,setPads)=>{
  input.setEnabled(true);setPads([null,pad(1,[2],[0.7,0]),pad(3,[0],[0,0.7])]);
  key('keydown','KeyI');
  assert.deepEqual(input.sample(0),{x:1,y:0,pressed:['MP','LP'],held:['LP','MP']});
  assert.deepEqual(input.sample(1),{x:0,y:-1,pressed:['LK'],held:['LK']});
  assert.deepEqual(input.sample(0).pressed,[]);
  setPads([null,pad(1),pad(3)]);input.sample(0);setPads([null,pad(1,[2]),pad(3)]);assert.deepEqual(input.sample(0).pressed,['LP']);
}));
test('explicit controller assignment enables keyboard versus first controller',()=>harness((input,_key,_window,setPads)=>{
  setPads([pad(0)]);input.setEnabled(true);input.setGamepadAssignment(0,-1);input.setGamepadAssignment(1,0);
  setPads([pad(0,[5])]);assert.deepEqual(input.sample(0).pressed,[]);assert.deepEqual(input.sample(1).pressed,['HP']);
  input.setGamepadBinding(1,'LP',5);assert.equal(input.getGamepadBindings(1).LP,5);assert.equal(input.getGamepadBindings(1).HP,2);
}));
test('controller pause is edge triggered and held attack does not retrigger after a flush',()=>harness((input,_key,_window,setPads)=>{
  input.setEnabled(true);setPads([pad(0,[2,9])]);assert.equal(input.consumePause(),true);assert.equal(input.consumePause(),false);
  input.flush();assert.deepEqual(input.sample(0).pressed,[]);assert.deepEqual(input.sample(0).held,['LP']);
  setPads([pad(0)]);assert.equal(input.consumePause(),false);setPads([pad(0,[9])]);assert.equal(input.consumePause(),true);
}));
