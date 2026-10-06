import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { AnimationController } from '../src/render/animation';
import { FighterPresentation } from '../src/render/presentation';
import type { Rig } from '../src/render/assets';
import { Battle } from '../src/engine/battle';
import { CHARACTERS } from '../src/data/characters';
import { neutralInput, type BattleOptions } from '../src/types';

const options:BattleOptions={mode:'versus',difficulty:'normal',timer:99,roundsToWin:2,stage:'vibe',inputBuffer:8,motionLeniency:16,negativeEdge:false,training:{guard:'none',infiniteHealth:false,infiniteMeter:false,counter:false,dummy:'idle'}};
function setup(){
  const b=new Battle([CHARACTERS[0],CHARACTERS[6]],options);b.phase='fight';
  const rig=Object.fromEntries(['root','hips','chest','head','armL','armR','foreL','foreR','legL','legR','shinL','shinR'].map(key=>[key,new T.Bone()])) as unknown as Rig;
  rig.hips.position.y=.44;
  const group=new T.Group(),controller=new AnimationController(rig,group,null,[]);
  controller.update(b.fighters[0],1/60,0);
  return {b,f:b.fighters[0],rig,group,controller};
}

test('guard/crouch transitions blend without snapping and converge at all display rates',()=>{
  const poses=[];
  for(const fps of [30,60,120]){
    const {f,rig,controller}=setup();const old=rig.legL.quaternion.clone();f.state='crouch';
    controller.update(f,1/fps,0);
    assert.ok(rig.legL.quaternion.angleTo(old)<.78,'first crouch frame must not jump to the final pose');
    for(let i=1;i<fps/2;i++)controller.update(f,1/fps,0);
    poses.push({leg:rig.legL.quaternion.clone(),y:rig.root.position.y});
  }
  for(const pose of poses.slice(1)){assert.ok(pose.leg.angleTo(poses[0].leg)<1e-6);assert.ok(Math.abs(pose.y-poses[0].y)<1e-8);}
});

test('strike contact and recovery stay continuous for all twelve fighters',()=>{
  for(const character of CHARACTERS){
    const {f,rig,controller}=setup();f.character=character;f.state='attack';f.move=character.moves.find(m=>m.button==='HP'&&m.posture==='stand')!;
    let previous=rig.armL.quaternion.clone(),largest=0;
    const total=f.move.startup+f.move.active+f.move.recovery;
    for(let frame=0;frame<=total;frame+=.25){
      f.moveFrame=frame;controller.update(f,1/240,frame/60);
      largest=Math.max(largest,previous.angleTo(rig.armL.quaternion));previous.copy(rig.armL.quaternion);
    }
    assert.ok(largest<.24,`${character.name} snapped ${largest} radians in one display frame`);
    f.state='idle';f.move=null;for(let i=0;i<60;i++)controller.update(f,1/120,0);
    assert.ok(Math.abs(rig.armL.rotation.x+.38)<.002);
  }
});

test('pause and hitstop preserve every displayed bone and group transform',()=>{
  const {f,rig,group,controller}=setup();f.state='walk';f.vx=3;
  for(let i=0;i<10;i++)controller.update(f,1/60,i/60);
  const before=Object.values(rig).map(bone=>[...bone.quaternion.toArray(),...bone.position.toArray()]);const angle=group.rotation.z;
  f.state='knockdown';f.stateFrame=20;
  for(let i=0;i<8;i++)controller.update(f,0,8+i);
  assert.deepEqual(Object.values(rig).map(bone=>[...bone.quaternion.toArray(),...bone.position.toArray()]),before);assert.equal(group.rotation.z,angle);
});

test('presentation interpolates movement between ticks without touching combat state',()=>{
  const {b,f}=setup(),display=new FighterPresentation();display.capture(b);
  const x=f.x;b.step([{x:1,y:0,pressed:[],held:[]},neutralInput()]);const end=f.x;
  assert.ok(end>x);
  const a=display.sample(b,0,0),mid=display.sample(b,0,.5),z=display.sample(b,0,1);
  assert.equal(a.x,x);assert.equal(mid.x,(x+end)/2);assert.equal(z.x,end);assert.equal(f.x,end);
  assert.ok(display.sample(b,0,.25).x<display.sample(b,0,.75).x);
  display.capture(b);b.step([{x:1,y:0,pressed:[],held:[]},neutralInput()]);
  const pose=display.sample(b,0,.5);assert.equal(pose.stateFrame,b.fighters[0].stateFrame-.5);
});

test('new matches, resets, round relocations and hitstop bypass stale interpolation',()=>{
  const {b,f}=setup(),display=new FighterPresentation();display.capture(b);b.frame++;f.x+=.2;b.hitstop=4;
  assert.equal(display.sample(b,0,0).x,f.x);
  b.hitstop=0;b.round++;assert.equal(display.sample(b,0,0),f);
  display.capture(b);b.frame++;f.x+=7;assert.equal(display.sample(b,0,0),f);
  b.reset();assert.equal(display.sample(b,0,0),b.fighters[0]);
  const next=new Battle([CHARACTERS[0],CHARACTERS[6]],options);assert.equal(display.sample(next,0,0),next.fighters[0]);
});
