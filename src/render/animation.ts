import * as T from 'three';
import type { Fighter } from '../types';
import type { Rig } from './assets';

export class AnimationController {
  private lastClip='';private action:T.AnimationAction|null=null;private restHip:number;
  private target:Rig|null;private initialized=false;private gait=0;
  constructor(private rig:Rig|null,private group:T.Group,private mixer:T.AnimationMixer|null,private clips:T.AnimationClip[]){
    this.restHip=rig?.hips.position.y??0;
    // Build poses separately: resetting the visible skeleton each frame defeats blending.
    this.target=rig?Object.fromEntries(Object.entries(rig).map(([key,bone])=>{const target=new T.Bone();target.position.copy(bone.position);return [key,target];})) as unknown as Rig:null;
  }
  update(fighter:Fighter|null,dt:number,time:number){
    if(dt<=0&&this.initialized)return; // Pause and hitstop freeze the displayed pose, too.
    dt=Math.max(0,Math.min(dt,.05));
    const state=fighter?.state??'idle';const frame=fighter?.stateFrame??time*60;const move=fighter?.move;
    if(this.mixer&&fighter){
      const wanted=fighter.character.animations[move?.animation??state]??move?.animation??state;
      if(wanted!==this.lastClip){const clip=this.clips.find(x=>x.name===wanted);if(clip){const next=this.mixer.clipAction(clip);next.reset().play();if(this.action)this.action.crossFadeTo(next,.09,false);this.action=next;this.lastClip=wanted;}}
      if(this.action&&move){this.action.paused=true;this.action.time=fighter.moveFrame/(move.startup+move.active+move.recovery)*this.action.getClip().duration;this.mixer.update(dt);}else{if(this.action)this.action.paused=false;this.mixer.update(dt);}
      this.initialized=true;
      return;
    }
    const r=this.target;if(!r||!this.rig)return;
    for(const bone of Object.values(r))bone.rotation.set(0,0,0);
    r.root.position.set(0,0,0);const breathe=Math.sin(time*2.8)*.005;r.hips.position.y=this.restHip+breathe;
    // The relaxed source meshes are posed into a readable fighter guard.
    r.armL.rotation.set(-.38,0,-.07);r.armR.rotation.set(-.25,0,.1);r.foreL.rotation.x=-1.25;r.foreR.rotation.x=-1.15;
    if(this.restHip<.3){r.foreL.rotation.x=-.35;r.foreR.rotation.x=-.3;r.armL.rotation.x=-.15;r.armR.rotation.x=-.1;}
    r.chest.rotation.y=.1;r.head.rotation.y=-.08;r.legL.rotation.x=-.12;r.legR.rotation.x=.09;r.shinL.rotation.x=.18;r.shinR.rotation.x=.1;
    let lean=0;
    if(state==='walk'||state==='dash'){
      // Keep the stride phase across walk/dash and direction changes.
      this.gait+=dt*(state==='dash'?28.8:14.4);
      const cycle=this.gait,stride=state==='dash'?.7:.46;const direction=(fighter?.vx??1)*(fighter?.facing??1)>=0?1:-1;
      r.legL.rotation.x=Math.sin(cycle)*stride*direction;r.legR.rotation.x=-Math.sin(cycle)*stride*direction;
      r.shinL.rotation.x=Math.max(0,Math.sin(cycle))*stride;r.shinR.rotation.x=Math.max(0,-Math.sin(cycle))*stride;r.chest.rotation.x=state==='dash'?.2:.07;
      r.hips.position.y+=Math.abs(Math.sin(cycle))*.018;
    }
    const crouching=state==='crouch'||state==='block'&&fighter!.currentInput.y<0||move?.posture==='crouch';
    if(crouching){r.root.position.y=-.19;r.legL.rotation.x=-.9;r.legR.rotation.x=-.8;r.shinL.rotation.x=1.3;r.shinR.rotation.x=1.3;r.chest.rotation.x=.15;}
    if(state==='jump'||state==='air_hitstun'){r.legL.rotation.x=-.75;r.legR.rotation.x=.3;r.shinL.rotation.x=.8;r.shinR.rotation.x=.7;r.armL.rotation.x=-.7;r.foreR.rotation.x=-1.7;}
    if(state==='block'||state==='blockstun'){r.armL.rotation.x=-.7;r.armR.rotation.x=-.75;r.foreL.rotation.x=-1.7;r.foreR.rotation.x=-1.7;r.chest.rotation.x=-.08;}
    if(move&&['attack','special','super','throw'].includes(state)){
      const mf=fighter!.moveFrame;
      // Anticipation flows into contact and follow-through; no .2 -> 1 discontinuity.
      const attack=mf<move.startup?smooth((mf-move.startup*.35)/Math.max(1,move.startup*.65)):mf<move.startup+move.active?1:1-smooth((mf-move.startup-move.active)/Math.max(1,move.recovery));
      const wind=mf<move.startup?Math.sin(mf/Math.max(1,move.startup)*Math.PI):0;
      const kick=move.button.endsWith('K');const heavy=move.button.startsWith('H');const alternate=move.button.startsWith('M');
      r.chest.rotation.y=(alternate?-.3:.3)*attack;r.chest.rotation.x=.11*attack-.1*wind;
      if(kick){
        const leg=alternate?r.legR:r.legL,shin=alternate?r.shinR:r.shinL;
        leg.rotation.x=-attack*(crouching?1.45:1.7);shin.rotation.x=(1-attack)*.45;
        r.armL.rotation.x=-.75+attack*.4;r.armR.rotation.x=-.6;
        if(heavy)r.hips.rotation.y=-attack*.3;
      }else{
        const arm=alternate?r.armR:r.armL,fore=alternate?r.foreR:r.foreL;
        arm.rotation.x=-.4-attack*(heavy?1.28:1.05)+wind*.25;arm.rotation.y=(alternate?-.1:.1)*attack;fore.rotation.x=-1.25*(1-attack);
      }
      if(move.animation.includes('uppercut')){r.armL.rotation.x=-.5-attack*2.35;r.foreL.rotation.x=-.35;r.chest.rotation.x=-attack*.2;r.legL.rotation.x=-.5;}
      if(move.projectile){r.armL.rotation.x=-.4-attack*1.1;r.armR.rotation.x=-.4-attack*1.1;r.foreL.rotation.x=-1.25*(1-attack);r.foreR.rotation.x=-1.25*(1-attack);}
      if(state==='super'){r.chest.rotation.y=Math.sin(mf*.16)*.3;r.armR.rotation.x=-.8-attack*.9;r.foreR.rotation.x=-.3;}
      if(state==='throw'){r.armL.rotation.x=-1.45;r.armR.rotation.x=-1.45;r.foreL.rotation.x=-.3;r.foreR.rotation.x=-.3;r.chest.rotation.y=Math.sin(mf*.12)*.5;}
      if(move.animation==='taunt'){r.armR.rotation.x=-2.2;r.foreR.rotation.x=-.5+Math.sin(mf*.2)*.5;r.head.rotation.z=Math.sin(mf*.1)*.1;}
    }
    if(['hitstun','air_hitstun','thrown'].includes(state)){r.chest.rotation.x=-.26;r.head.rotation.x=-.22;r.armL.rotation.x=.3;r.armR.rotation.x=.25;r.foreL.rotation.x=-.4;r.foreR.rotation.x=-.4;}
    if(state==='knockdown'||state==='ko'||state==='thrown'){lean=-(fighter?.facing??1)*smooth(frame/11)*1.5;r.root.position.y=.05;r.legL.rotation.x=-.25;r.shinR.rotation.x=.35;}
    if(state==='wakeup'){lean=-(fighter?.facing??1)*(1-smooth(frame/20))*1.5;}
    if(state==='victory'){r.armL.rotation.x=-2.8;r.foreL.rotation.x=-.3;r.armR.rotation.x=-2.65;r.foreR.rotation.x=-.35;r.hips.position.y+=Math.sin(frame*.14)*.015;}
    // Faster contact response, softer locomotion/recovery. Quaternion interpolation
    // follows the shortest rotation and remains consistent at 30, 60 or 120 Hz.
    const attacking=!!move&&['attack','special','super','throw'].includes(state);
    const rate=['hitstun','air_hitstun','blockstun','thrown'].includes(state)?60:attacking?48:26;
    const blend=this.initialized?1-Math.exp(-rate*dt):1;
    for(const key of Object.keys(r) as (keyof Rig)[])this.rig[key].quaternion.slerp(r[key].quaternion,blend);
    this.rig.root.position.lerp(r.root.position,blend);
    this.rig.hips.position.y=T.MathUtils.lerp(this.rig.hips.position.y,r.hips.position.y,blend);
    this.group.rotation.z=T.MathUtils.lerp(this.group.rotation.z,lean,blend);
    this.initialized=true;
  }
}
const smooth=(value:number)=>{const t=T.MathUtils.clamp(value,0,1);return t*t*(3-2*t);};
