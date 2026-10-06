import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const colors=[0x17200e,0x17200e,0x17200e];
/** One persistent 3D stage; scrolling repositions the worlds rather than rebuilding WebGL. */
export class PortalScene {
 private renderer:T.WebGLRenderer;private scene=new T.Scene();private camera=new T.PerspectiveCamera(36,1,.1,70);
 private worlds:T.Group[]=[];private links:T.Line[]=[];private rings:T.Mesh[]=[];private starfield:T.Points;
 private bases:T.Mesh[]=[];private heroRig=new T.Group();private heroRing:T.Mesh;private visible=true;
 private frame=0;private active=0;private target=0;private hero=true;private pointer=new T.Vector2();private clock=new T.Clock();private reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 private disposed=false;private models:T.Object3D[]=[];
 constructor(private canvas:HTMLCanvasElement){
  this.renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  this.renderer.outputColorSpace=T.SRGBColorSpace;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.05;
  this.camera.position.set(0,1.1,11);this.camera.lookAt(0,.55,0);
  this.scene.add(new T.HemisphereLight(0xffffff,0x495825,2.6));
  for(const [color,x,z] of [[0xffffff,5,4],[0xf5ffdc,-3,1],[0xffffff,1,-4]]){const light=new T.DirectionalLight(color,2.4);light.position.set(x,5,z);this.scene.add(light);}
  this.heroRing=new T.Mesh(new T.TorusGeometry(1.92,.16,24,120),new T.MeshStandardMaterial({color:0xfaffee,metalness:.65,roughness:.19}));this.heroRig.add(this.heroRing);
  const orbit=new T.Mesh(new T.TorusGeometry(2.13,.011,8,120),new T.MeshBasicMaterial({color:0x17200e,transparent:true,opacity:.22}));orbit.rotation.set(.5,-.4,.2);this.heroRig.add(orbit);
  for(let i=0;i<3;i++){const bead=new T.Mesh(new T.IcosahedronGeometry(i===0?.15:.09,1),new T.MeshStandardMaterial({color:i===0?0x17200e:0xffffff,metalness:.5,roughness:.25}));bead.position.set(Math.cos(i*2.1)*2.13,Math.sin(i*2.1)*2.13,.15);this.heroRig.add(bead);}
  this.scene.add(this.heroRig);
  for(let i=0;i<3;i++){
   const group=new T.Group();this.scene.add(group);this.worlds.push(group);
   const base=new T.Mesh(new T.CylinderGeometry(1.38,1.48,.08,80),new T.MeshStandardMaterial({color:0xf2f6e8,metalness:.3,roughness:.35}));base.position.y=-1.42;group.add(base);this.bases.push(base);
   const ring=new T.Mesh(new T.TorusGeometry(1.58,.013,8,100),new T.MeshBasicMaterial({color:colors[i],transparent:true,opacity:.35}));ring.rotation.x=Math.PI/2;ring.position.y=-1.34;group.add(ring);this.rings.push(ring);
   const orbit=new T.Mesh(new T.TorusGeometry(1.8,.008,6,100),new T.MeshBasicMaterial({color:colors[i],transparent:true,opacity:.18}));orbit.rotation.set(.25,.25,.4);group.add(orbit);
   const node=new T.Mesh(new T.IcosahedronGeometry(.055,0),new T.MeshBasicMaterial({color:colors[i]}));node.position.set(1.8,0,0);orbit.add(node);
   const line=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3()]),new T.LineBasicMaterial({color:colors[i],transparent:true,opacity:.28}));this.scene.add(line);this.links.push(line);
  }
  this.book(this.worlds[2]);this.screen(this.worlds[1]);
  const points=new Float32Array(180*3);for(let i=0;i<points.length;i+=3){points[i]=(Math.random()-.5)*19;points[i+1]=(Math.random()-.5)*12;points[i+2]=-Math.random()*7-2;}
  this.starfield=new T.Points(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(points,3)),new T.PointsMaterial({color:0x17200e,size:.018,transparent:true,opacity:.2,depthWrite:false}));this.scene.add(this.starfield);
  window.addEventListener('resize',this.resize);window.addEventListener('pointermove',this.move,{passive:true});this.resize();
  void this.model('fox',this.worlds[0],2.62);this.frame=requestAnimationFrame(this.render);
 }
 private async model(id:string,group:T.Group,height:number){
  try{const gltf=await new GLTFLoader().loadAsync(`/characters/${id}/model.glb`);if(this.disposed)return;const texture=await new T.TextureLoader().loadAsync(`/characters/${id}/basecolor.jpg`);texture.colorSpace=T.SRGBColorSpace;texture.flipY=false;
   const model=gltf.scene;model.traverse(o=>{if((o as T.Mesh).isMesh)(o as T.Mesh).material=new T.MeshStandardMaterial({map:texture,metalness:.3,roughness:.57});});const box=new T.Box3().setFromObject(model);const factor=height/(box.max.y-box.min.y);const center=box.getCenter(new T.Vector3());model.scale.setScalar(factor);model.position.set(-center.x*factor,-1.35-box.min.y*factor,-center.z*factor);group.add(model);this.models.push(model);this.canvas.dataset.ready='true';
  }catch{this.canvas.dataset.ready='fallback';this.worlds[0].add(new T.Mesh(new T.IcosahedronGeometry(1,1),new T.MeshStandardMaterial({color:colors[0],wireframe:true})));}
 }
 private screen(group:T.Group){
  const frame=new T.Mesh(new T.BoxGeometry(2.6,1.65,.13),new T.MeshStandardMaterial({color:0x211930,metalness:.8,roughness:.25}));frame.position.y=.2;group.add(frame);
  const texture=new T.TextureLoader().load('/stages/vibe/original.png');texture.colorSpace=T.SRGBColorSpace;
  const picture=new T.Mesh(new T.PlaneGeometry(2.4,1.45),new T.MeshBasicMaterial({map:texture}));picture.position.set(0,.2,.07);group.add(picture);
  const play=new T.Shape();play.moveTo(-.13,-.18);play.lineTo(.2,0);play.lineTo(-.13,.18);play.closePath();const icon=new T.Mesh(new T.ShapeGeometry(play),new T.MeshBasicMaterial({color:0xffffff}));icon.position.set(0,.2,.12);group.add(icon);
  const glow=new T.Mesh(new T.TorusGeometry(1.4,.02,8,80),new T.MeshBasicMaterial({color:colors[1]}));glow.position.z=-.3;group.add(glow);
 }
 private book(group:T.Group){
  const pages=new T.Mesh(new T.BoxGeometry(1.62,2.2,.24),new T.MeshStandardMaterial({color:0xddd8c8,roughness:.85}));group.add(pages);
  const cover=new T.Mesh(new T.BoxGeometry(1.72,2.28,.05),new T.MeshStandardMaterial({color:0xff997a,roughness:.45,metalness:.15}));cover.position.z=.15;group.add(cover);const back=cover.clone();back.position.z=-.15;group.add(back);
  const art=new T.TextureLoader().load('/stages/robinhood/background.png');art.colorSpace=T.SRGBColorSpace;const face=new T.Mesh(new T.PlaneGeometry(1.45,1.7),new T.MeshBasicMaterial({map:art}));face.position.set(0,.12,.177);group.add(face);
  const spine=new T.Mesh(new T.BoxGeometry(.1,2.28,.34),new T.MeshStandardMaterial({color:0x37231e}));spine.position.x=-.86;group.add(spine);
  for(let i=0;i<7;i++){const strip=new T.Mesh(new T.BoxGeometry(1.5,.009,.23),new T.MeshStandardMaterial({color:0x99978b}));strip.position.set(.07,-1+i*.02,0);group.add(strip);}
 }
 setView(progress:number,hero=false){this.target=T.MathUtils.clamp(progress,0,2);this.hero=hero;}
 setVisible(visible:boolean){this.visible=visible;}
 private move=(e:PointerEvent)=>{if(!this.reduced)this.pointer.set((e.clientX/innerWidth-.5)*2,(e.clientY/innerHeight-.5)*2);};
 private resize=()=>{this.renderer.setSize(innerWidth,innerHeight,false);this.camera.aspect=innerWidth/innerHeight;this.camera.updateProjectionMatrix();};
 private render=()=>{
  if(this.disposed)return;this.frame=requestAnimationFrame(this.render);if(document.hidden||!this.visible)return;
  const dt=Math.min(this.clock.getDelta(),.05),time=this.clock.elapsedTime;this.active=this.reduced?Math.round(this.target):T.MathUtils.lerp(this.active,this.target,1-Math.exp(-dt*6));
  const small=innerWidth<760;const focusX=small?0:this.hero?2.4:2.1;const focusY=small?(this.hero?-1.85:-.75):.15;
  this.heroRig.visible=this.hero;this.heroRig.position.set(focusX,focusY,-.5);this.heroRig.scale.setScalar(small?.67:1.16);
  this.heroRing.rotation.set(.24+this.pointer.y*.08,.52+this.pointer.x*.12,this.reduced?-.2:time*.12);this.heroRig.rotation.z=this.reduced?0:Math.sin(time*.3)*.08;
  this.starfield.visible=!this.hero;
  this.worlds.forEach((group,i)=>{const influence=Math.max(0,1-Math.abs(this.active-i)),angle=i*Math.PI*2/3-.4;const satellite=new T.Vector3(focusX+Math.cos(angle)*(small?1.35:2.45),small?focusY+Math.sin(angle)*.7:Math.sin(angle)*1.75+.3,-1.7);const focus=new T.Vector3(focusX,focusY,0);group.position.copy(satellite.lerp(focus,influence));
   group.visible=!this.hero||i===0;this.bases[i].visible=!this.hero;this.rings[i].visible=!this.hero;
   const size=(small?(this.hero?.72:.63):this.hero?1.17:1)*(.32+influence*.68);group.scale.setScalar(size);group.rotation.y=(i===0?-.12:i===1?-.2:.24)+(!this.reduced?Math.sin(time*.35+i)*.07+this.pointer.x*.13:0);if(!this.reduced)group.position.y+=Math.sin(time*.8+i)*.07;
   const line=this.links[i];const array=line.geometry.attributes.position as T.BufferAttribute;array.setXYZ(0,focusX,focusY,-.2);array.setXYZ(1,group.position.x,group.position.y,group.position.z);array.needsUpdate=true;line.visible=!this.hero&&influence<.95;
   this.rings[i].rotation.z=this.reduced?0:time*.06;
  });
  this.starfield.rotation.z=this.reduced?0:time*.003;this.renderer.render(this.scene,this.camera);
 };
 dispose(){this.disposed=true;cancelAnimationFrame(this.frame);window.removeEventListener('resize',this.resize);window.removeEventListener('pointermove',this.move);this.scene.traverse(o=>{const mesh=o as T.Mesh;if(mesh.geometry)mesh.geometry.dispose();if(mesh.material){for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material])mat.dispose();}});this.renderer.dispose();}
}
