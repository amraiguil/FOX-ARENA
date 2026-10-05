import * as T from 'three';
import type { CombatEvent, Projectile } from '../types';
interface Spark { active:boolean;x:number;y:number;z:number;vx:number;vy:number;vz:number;life:number;total:number;size:number;color:T.Color; }
export class Effects {
  private particles:Spark[]=Array.from({length:160},()=>({active:false,x:0,y:0,z:0,vx:0,vy:0,vz:0,life:0,total:0,size:0,color:new T.Color()}));
  private sparks:T.InstancedMesh;private shots:T.Group[]=[];private rings:{mesh:T.Mesh;life:number;total:number}[]=[];private matrix=new T.Matrix4();private pos=new T.Vector3();private scale=new T.Vector3();private quat=new T.Quaternion();
  private nextParticle=0;private nextRing=0;quality='high';
  constructor(scene:T.Scene){
    this.sparks=new T.InstancedMesh(new T.OctahedronGeometry(1),new T.MeshBasicMaterial({color:0xffffff,toneMapped:false,transparent:true,opacity:.9,blending:T.AdditiveBlending,depthWrite:false}),160);this.sparks.frustumCulled=false;scene.add(this.sparks);
    for(let i=0;i<16;i++){
      const group=new T.Group();const core=new T.Mesh(new T.SphereGeometry(.17,10,8),new T.MeshBasicMaterial({color:0xe9fbff,toneMapped:false}));group.add(core);
      const halo=new T.Mesh(new T.SphereGeometry(.27,12,8),new T.MeshBasicMaterial({color:0x63f5ff,toneMapped:false,transparent:true,opacity:.27,blending:T.AdditiveBlending,depthWrite:false}));halo.scale.set(1.5,1,1);group.add(halo);
      const trail=new T.Mesh(new T.ConeGeometry(.2,1.15,8),new T.MeshBasicMaterial({color:0x59dfee,transparent:true,opacity:.45,blending:T.AdditiveBlending,depthWrite:false}));trail.rotation.z=-Math.PI/2;trail.position.x=-.55;group.add(trail);group.visible=false;scene.add(group);this.shots.push(group);
    }
    for(let i=0;i<12;i++){const m=new T.Mesh(new T.RingGeometry(.78,1,32),new T.MeshBasicMaterial({color:0x78f4ff,side:T.DoubleSide,transparent:true,opacity:0,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false}));m.visible=false;scene.add(m);this.rings.push({mesh:m,life:0,total:.35});}
  }
  emit(event:CombatEvent){
    if(!['hit','block','counter','ko','super','throw','dash','land','jump','projectile'].includes(event.type))return;
    const block=event.type==='block',dust=['dash','land','jump'].includes(event.type);const color=new T.Color(block?0x65cfff:dust?0x9dacb4:event.type==='super'?0x6dfffb:0xffad62);
    const count=dust?6:Math.min(this.quality==='high'?28:12,8+event.strength*.3);
    for(let i=0;i<count;i++){
      const p=this.particles[this.nextParticle++%this.particles.length],a=Math.random()*Math.PI*2,speed=dust?1+Math.random():2+Math.random()*5;
      p.active=true;p.x=event.x;p.y=Math.max(.05,event.y);p.z=.3;p.vx=Math.cos(a)*speed;p.vy=Math.sin(a)*speed*.6+(dust?.7:1);p.vz=(Math.random()-.5)*2;p.life=p.total=dust?.4:.2+Math.random()*.2;p.size=dust?.045:.025+Math.random()*.055;p.color.copy(color);
    }
    if(!dust){const ring=this.rings[this.nextRing++%this.rings.length];ring.life=ring.total=event.type==='super'?.7:.28;ring.mesh.visible=true;ring.mesh.position.set(event.x,event.y,.28);ring.mesh.scale.setScalar(.1);(ring.mesh.material as T.MeshBasicMaterial).color.copy(color);}
  }
  update(dt:number,projectiles:Projectile[],time:number){
    for(let i=0;i<this.particles.length;i++){
      const p=this.particles[i];p.life-=dt;if(p.life<=0)p.active=false;
      if(p.active){p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vy-=8*dt;this.pos.set(p.x,p.y,p.z);this.scale.setScalar(p.size*Math.max(0,p.life/p.total));this.scale.x*=2.4;this.matrix.compose(this.pos,this.quat,this.scale);this.sparks.setColorAt(i,p.color);}
      else this.matrix.makeScale(0,0,0);this.sparks.setMatrixAt(i,this.matrix);
    }
    this.sparks.instanceMatrix.needsUpdate=true;if(this.sparks.instanceColor)this.sparks.instanceColor.needsUpdate=true;
    for(let i=0;i<this.shots.length;i++){const g=this.shots[i],p=projectiles[i];g.visible=!!p?.active;if(p?.active){g.position.set(p.x,p.y,.04);g.scale.set(p.vx>=0?1:-1,1,1);g.children[1].rotation.x=time*5;g.children[1].scale.y=1+Math.sin(time*24)*.12;}}
    for(const ring of this.rings){ring.life-=dt;ring.mesh.visible=ring.life>0;if(ring.life>0){ring.mesh.scale.setScalar(.2+(1-ring.life/ring.total)*.65);(ring.mesh.material as T.MeshBasicMaterial).opacity=ring.life/ring.total*.9;}}
  }
}
