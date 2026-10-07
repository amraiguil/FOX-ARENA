import * as T from 'three';
import type {CombatEvent} from '../types';
import {robinhoodPaving} from './stone-floor';
interface Spectator {group:T.Group;mesh:T.Mesh<T.PlaneGeometry,T.MeshBasicMaterial>;base:Float32Array;phase:number;height:number;width:number;}
const mat=(color:number,roughness=.7,metalness=.15)=>new T.MeshStandardMaterial({color,roughness,metalness});
function textMaterial(text:string,color:string){const c=document.createElement('canvas');c.width=1024;c.height=192;const ctx=c.getContext('2d')!;ctx.fillStyle=color;ctx.font='bold 110px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,512,96);const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;return new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,side:T.DoubleSide,toneMapped:false});}
/** Original artwork forms each arena; independent alpha sprites animate the Vibe crowd. */
export class Stage {
 readonly group=new T.Group();private vibe=new T.Group();private id='robinhood';private backgrounds=new Map<string,T.Texture>();private spectators:Spectator[]=[];
 private deck:T.Mesh;private floor:T.Mesh;private street:T.Mesh;private platformDetails=new T.Group();private key:T.DirectionalLight;private rim:T.DirectionalLight;private ambient:T.HemisphereLight;
 private borderMaterial:T.MeshStandardMaterial;private gridMaterial:T.LineBasicMaterial;private energy=0;private confetti:T.InstancedMesh;private dummy=new T.Object3D();private aspect=0;
 constructor(private scene:T.Scene){
  scene.background=new T.Color(0x11160c);scene.fog=null;scene.add(this.group);this.group.add(this.vibe);
  this.ambient=new T.HemisphereLight(0xc4dded,0x293125,2.2);scene.add(this.ambient);
  this.key=new T.DirectionalLight(0xffe7b1,3.6);this.key.position.set(-3,9,8);this.key.castShadow=true;this.key.shadow.mapSize.set(2048,2048);Object.assign(this.key.shadow.camera,{left:-12,right:12,top:9,bottom:-9,near:.5,far:35});this.key.shadow.normalBias=.035;this.key.shadow.bias=-.0002;scene.add(this.key);
  this.rim=new T.DirectionalLight(0xcaff45,2.8);this.rim.position.set(5,5,-4);scene.add(this.rim);const fill=new T.DirectionalLight(0xadc7eb,1.1);fill.position.set(4,3,10);scene.add(fill);
  this.deck=new T.Mesh(new T.CylinderGeometry(12,12.3,.55,96),mat(0x253025,.55,.4));this.deck.position.y=-.31;this.deck.receiveShadow=true;this.group.add(this.deck);
  this.floor=new T.Mesh(new T.CylinderGeometry(11.85,11.85,.03,96),mat(0x162019,.55,.32));this.floor.position.y=-.018;this.floor.receiveShadow=true;this.group.add(this.floor);
  this.street=new T.Mesh(new T.PlaneGeometry(60,36),robinhoodPaving());this.street.name='Robinhood stone street';this.street.rotation.x=-Math.PI/2;this.street.position.set(0,-.012,12);this.street.receiveShadow=true;this.street.renderOrder=-1;this.group.add(this.street,this.platformDetails);
  this.borderMaterial=new T.MeshStandardMaterial({color:0xc1ef3a,emissive:0x7ca521,emissiveIntensity:1.4,roughness:.4});
  for(const radius of [11.75,8.8]){const ring=new T.Mesh(new T.TorusGeometry(radius,.022,6,128),this.borderMaterial);ring.rotation.x=-Math.PI/2;ring.position.y=.012;this.platformDetails.add(ring);}
  const points:number[]=[];for(let i=-11;i<=11;i++){const len=Math.sqrt(121-i*i);points.push(i,.006,-len,i,.006,len,-len,.006,i,len,.006,i);}
  this.gridMaterial=new T.LineBasicMaterial({color:0x566645,transparent:true,opacity:.22});this.platformDetails.add(new T.LineSegments(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(points,3)),this.gridMaterial));
  const floorBrand=new T.Mesh(new T.PlaneGeometry(4.7,.9),textMaterial('THE FOX ARENA','#b8cc8a'));floorBrand.rotation.x=-Math.PI/2;floorBrand.position.set(0,.026,3.7);this.platformDetails.add(floorBrand);
  const railMat=mat(0x685139);for(const x of [-10,-5,0,5,10]){const p=new T.Mesh(new T.BoxGeometry(.1,.7,.1),railMat);p.position.set(x,.35,-4.65);this.vibe.add(p);}for(const h of [.35,.68]){const rail=new T.Mesh(new T.BoxGeometry(20,.055,.055),railMat);rail.position.set(0,h,-4.65);this.vibe.add(rail);}
  this.confetti=new T.InstancedMesh(new T.PlaneGeometry(.075,.14),new T.MeshBasicMaterial({side:T.DoubleSide,toneMapped:false}),90);this.confetti.frustumCulled=false;const colors=[0xffa32c,0xf6ed24,0x7ce352,0x4ecbff,0xfb70d1,0xb185ff];for(let i=0;i<90;i++)this.confetti.setColorAt(i,new T.Color(colors[i%colors.length]));this.vibe.add(this.confetti);this.set('robinhood');
 }
 async load(progress:(n:number,label:string)=>void){
  const paths=[['robinhood','/stages/robinhood/background.png'],['vibe','/stages/vibe/street.png'],['crowd','/stages/vibe/crowd-atlas.png']];
  for(let i=0;i<paths.length;i++){const [key,path]=paths[i];progress(i/paths.length,`Loading ${key==='robinhood'?'Robinhood Arena':key==='vibe'?'Vibe Arena':'cheering spectators'}`);const texture=await new T.TextureLoader().loadAsync(path).catch(()=>{throw new Error('Unable to load arena artwork: '+path);});texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;if(key==='crowd')this.makeCrowd(texture);else this.backgrounds.set(key,texture);}
  this.set(this.id);progress(1,'Arenas ready');
 }
 private makeCrowd(atlas:T.Texture){
  const rectangles=[[0,40,424,455],[410,45,370,450],[780,45,368,455],[1143,60,390,440],[0,505,465,485],[465,515,420,470],[865,510,430,480]];
  for(let i=0;i<rectangles.length;i++){const [x,y,w,h]=rectangles[i],texture=atlas.clone();texture.needsUpdate=true;texture.repeat.set(w/1536,h/1024);texture.offset.set(x/1536,1-(y+h)/1024);const height=2.05+(i%3)*.13,width=height*w/h;
   const geometry=new T.PlaneGeometry(width,height,14,18);geometry.translate(0,height/2,0);const material=new T.MeshBasicMaterial({map:texture,transparent:true,alphaTest:.15,depthWrite:false,side:T.DoubleSide,toneMapped:false});const mesh=new T.Mesh(geometry,material);const group=new T.Group();group.position.set(-7.5+i*2.5,.13,-5.6-(i%2)*.4);group.add(mesh);this.vibe.add(group);this.spectators.push({group,mesh,base:new Float32Array(geometry.attributes.position.array),phase:i*1.67,height,width});
  }
 }
 set(id:string){this.id=id==='vibe'||id==='reactor'?'vibe':'robinhood';this.vibe.visible=this.id==='vibe';const day=this.id==='vibe',texture=this.backgrounds.get(this.id);if(texture)this.scene.background=texture;
  this.street.visible=!day;this.deck.visible=day;this.floor.visible=day;this.platformDetails.visible=day;
  (this.deck.material as T.MeshStandardMaterial).color.setHex(day?0xbfa178:0x253025);(this.floor.material as T.MeshStandardMaterial).color.setHex(day?0x98856c:0x162019);this.gridMaterial.color.setHex(day?0x615747:0x566645);this.gridMaterial.opacity=day?.16:.22;
  this.borderMaterial.color.setHex(day?0xffde55:0xc1ef3a);this.borderMaterial.emissive.setHex(day?0xa27922:0x7ca521);this.borderMaterial.emissiveIntensity=day?.55:1.4;
  this.ambient.intensity=day?2.8:1.95;this.key.intensity=day?3.1:3.6;this.key.color.setHex(day?0xfff0d3:0xffe7b1);this.rim.color.setHex(day?0x8ad7ff:0xcaff45);this.rim.intensity=day?1.5:2.8;this.aspect=0;
 }
 resize(aspect:number){if(aspect===this.aspect)return;this.aspect=aspect;for(const texture of this.backgrounds.values()){const image=texture.image as {width:number;height:number};const sourceAspect=image.width/image.height;texture.repeat.set(Math.min(1,aspect/sourceAspect),Math.min(1,sourceAspect/aspect));texture.offset.set((1-texture.repeat.x)/2,(1-texture.repeat.y)/2);}}
 onEvents(events:CombatEvent[]){if(this.id!=='vibe')return;for(const e of events){if(['hit','counter','throw'].includes(e.type))this.energy=Math.max(this.energy,.65);if(e.type==='super')this.energy=1.5;if(e.type==='ko'||e.type==='round')this.energy=2;}}
 update(time:number,motion:boolean,dt=1/60,fighting=false){
  this.energy=Math.max(0,this.energy-dt*.75);if(!this.vibe.visible)return;const active=motion&&(fighting||this.energy>0),intensity=(fighting?.45:.12)+this.energy;
  for(const fan of this.spectators){const cycle=time*(3.6+intensity)+fan.phase;fan.group.position.y=.13+(active?Math.max(0,Math.sin(cycle))*(.08+intensity*.15):0);fan.group.rotation.z=active?Math.sin(cycle*.65)*(.025+intensity*.018):0;
   const positions=fan.mesh.geometry.attributes.position as T.BufferAttribute;for(let j=0;j<positions.count;j++){const x=fan.base[j*3],y=fan.base[j*3+1],side=T.MathUtils.smoothstep(Math.abs(x)/fan.width,.2,.42),armZone=Math.max(0,1-Math.abs(y/fan.height-.60)/.26),wave=active?Math.sin(cycle*1.5+(x>0?1.8:0))*side*armZone*(.07+intensity*.07):0;positions.setXYZ(j,x+Math.sign(x)*wave*.24,y+wave,0);}positions.needsUpdate=true;
  }
  this.confetti.visible=motion;for(let i=0;i<90;i++){const speed=.55+(i%7)*.06,y=9-((time*speed+i*.73)%9);this.dummy.position.set(-10+(i*7.17)%20+Math.sin(time*.4+i)*.35,y,-5-(i%4)*1.1);this.dummy.rotation.set(time*.7+i,time*.5+i*.3,time*.8+i*.2);this.dummy.scale.setScalar(1+this.energy*.25);this.dummy.updateMatrix();this.confetti.setMatrixAt(i,this.dummy.matrix);}this.confetti.instanceMatrix.needsUpdate=true;
 }
 shadows(enabled:boolean){this.key.castShadow=enabled;}
}
