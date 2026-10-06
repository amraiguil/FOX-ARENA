import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const colors=[0x17200e,0x17200e,0x17200e];
/** One persistent 3D stage; scrolling repositions the worlds rather than rebuilding WebGL. */
export class PortalScene {
 private renderer:T.WebGLRenderer;private scene=new T.Scene();private camera=new T.PerspectiveCamera(36,1,.1,70);
 private worlds:T.Group[]=[];private links:T.Line[]=[];private rings:T.Mesh[]=[];private starfield:T.Points;
 private bases:T.Mesh[]=[];private orbits:T.Mesh[]=[];private visible=true;
 private frame=0;private active=0;private target=0;private hero=true;private pointer=new T.Vector2();private clock=new T.Clock();private reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 private disposed=false;private models:T.Object3D[]=[];private cast=new T.Group();private castMembers:T.Group[]=[];private fox=new T.Group();private rowWidth=14;
 constructor(private canvas:HTMLCanvasElement){
  this.renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  this.renderer.outputColorSpace=T.SRGBColorSpace;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.05;
  this.camera.position.set(0,1.1,11);this.camera.lookAt(0,.55,0);
  this.scene.add(new T.HemisphereLight(0xffffff,0x495825,2.6));
  for(const [color,x,z] of [[0xffffff,5,4],[0xf5ffdc,-3,1],[0xffffff,1,-4]]){const light=new T.DirectionalLight(color,2.4);light.position.set(x,5,z);this.scene.add(light);}
  for(let i=0;i<3;i++){
   const group=new T.Group();this.scene.add(group);this.worlds.push(group);
   const base=new T.Mesh(new T.CylinderGeometry(1.38,1.48,.08,80),new T.MeshStandardMaterial({color:0xf2f6e8,metalness:.3,roughness:.35}));base.position.y=-1.42;group.add(base);this.bases.push(base);
   const ring=new T.Mesh(new T.TorusGeometry(1.58,.013,8,100),new T.MeshBasicMaterial({color:colors[i],transparent:true,opacity:.35}));ring.rotation.x=Math.PI/2;ring.position.y=-1.34;group.add(ring);this.rings.push(ring);
   const orbit=new T.Mesh(new T.TorusGeometry(1.8,.008,6,100),new T.MeshBasicMaterial({color:colors[i],transparent:true,opacity:.18}));orbit.rotation.set(.25,.25,.4);group.add(orbit);this.orbits.push(orbit);
   const node=new T.Mesh(new T.IcosahedronGeometry(.055,0),new T.MeshBasicMaterial({color:colors[i]}));node.position.set(1.8,0,0);orbit.add(node);
   const line=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3()]),new T.LineBasicMaterial({color:colors[i],transparent:true,opacity:.28}));this.scene.add(line);this.links.push(line);
  }
  this.book(this.worlds[2]);this.screen(this.worlds[1]);
  const points=new Float32Array(180*3);for(let i=0;i<points.length;i+=3){points[i]=(Math.random()-.5)*19;points[i+1]=(Math.random()-.5)*12;points[i+2]=-Math.random()*7-2;}
  this.starfield=new T.Points(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(points,3)),new T.PointsMaterial({color:0x17200e,size:.018,transparent:true,opacity:.2,depthWrite:false}));this.scene.add(this.starfield);
  window.addEventListener('resize',this.resize);window.addEventListener('pointermove',this.move,{passive:true});this.resize();
  this.worlds[0].add(this.fox,this.cast);
  void this.loadCast();this.frame=requestAnimationFrame(this.render);
 }
 private async loadCast(){
  await this.model('fox',this.fox,2.62);this.layoutRow();
  // Two decodes at a time keep the seven real meshes within a modest load budget.
  const ids=['mira','orin','nyx','bastion','null','pip'];
  for(let start=0;start<ids.length;start+=2){
   if(this.disposed)return;
   await Promise.all(ids.slice(start,start+2).map(async(id)=>{
    const group=new T.Group();group.userData.id=id;this.cast.add(group);this.castMembers.push(group);
    await this.model(id,group,2.62);this.layoutRow();
   }));
  }
  if(!this.disposed)this.canvas.dataset.castReady=String(this.castMembers.filter(g=>g.children.length).length);
 }
 private layoutRow(){
  const foxWidth=(this.fox.userData.width??1.8)*1.12,gap=.32;
  const widths=new Map(this.castMembers.map(g=>[g.userData.id,g]));
  const extent=(ids:string[],side:number)=>{let edge=foxWidth/2;for(const id of ids){const member=widths.get(id),width=member?.userData.width??1.5;const x=side*(edge+gap+width/2);if(member)member.userData.x=x;edge+=gap+width;}return edge;};
  // Place three neighbors on each side; FOX stays exactly at x=0 even if silhouettes differ.
  this.rowWidth=2*Math.max(extent(['nyx','orin','mira'],-1),extent(['bastion','null','pip'],1));
 }
 private async model(id:string,group:T.Group,height:number){
  try{const gltf=await new GLTFLoader().loadAsync(`/characters/${id}/model.glb`);if(this.disposed){this.release(gltf.scene);return;}const texture=await new T.TextureLoader().loadAsync(`/characters/${id}/basecolor.jpg`);if(this.disposed){texture.dispose();this.release(gltf.scene);return;}texture.colorSpace=T.SRGBColorSpace;texture.flipY=false;
   const model=gltf.scene;model.traverse(o=>{if((o as T.Mesh).isMesh){const mesh=o as T.Mesh;for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material])mat.dispose();mesh.material=new T.MeshStandardMaterial({map:texture,metalness:['fox','nyx','null','bastion'].includes(id)?.3:.06,roughness:.65});}});const box=new T.Box3().setFromObject(model);const factor=height/(box.max.y-box.min.y);const center=box.getCenter(new T.Vector3());group.userData.width=(box.max.x-box.min.x)*factor;model.scale.setScalar(factor);model.position.set(-center.x*factor,-1.35-box.min.y*factor,-center.z*factor);group.add(model);this.models.push(model);if(id==='fox')this.canvas.dataset.ready='true';
  }catch{if(!this.disposed&&id==='fox'){this.canvas.dataset.ready='fallback';this.worlds[0].add(new T.Mesh(new T.IcosahedronGeometry(1,1),new T.MeshStandardMaterial({color:colors[0],wireframe:true})));}}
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
  const small=innerWidth<=760;
  const heroSize=Math.min(1.05,this.camera.aspect*7.15*.9/this.rowWidth);
  const focusX=this.hero?0:small?0:Math.min(2.1,this.camera.aspect*1.8);
  // Fit the whole row inside the viewport and align every pair of feet to one baseline.
  const feet=small?245:innerHeight*.80;
  const baseline=(.5-feet/innerHeight)*7.15+.55;
  const focusY=this.hero?baseline+1.35*heroSize:small?-.75:.15;
  this.starfield.visible=!this.hero;
  this.cast.visible=this.hero;
  this.fox.scale.setScalar(this.hero?1.12:1);this.fox.position.y=this.hero?1.35*.12:0;
  this.castMembers.forEach((member,i)=>{member.position.set(member.userData.x??0,0,0);member.rotation.y=-.1+(!this.reduced?Math.sin(time*.5+i)*.025+this.pointer.x*.035:0);});
  this.worlds.forEach((group,i)=>{const influence=Math.max(0,1-Math.abs(this.active-i)),angle=i*Math.PI*2/3-.4;const satellite=new T.Vector3(focusX+Math.cos(angle)*(small?1.35:2.45),small?focusY+Math.sin(angle)*.7:Math.sin(angle)*1.75+.3,-1.7);const focus=new T.Vector3(focusX,focusY,0);group.position.copy(satellite.lerp(focus,influence));
   group.visible=!this.hero||i===0;this.bases[i].visible=!this.hero;this.rings[i].visible=!this.hero;this.orbits[i].visible=!this.hero;
   const size=(this.hero?heroSize:small?.63:Math.min(1,this.camera.aspect*.8))*(.32+influence*.68);group.scale.setScalar(size);group.rotation.y=this.hero?0:(i===0?-.12:i===1?-.2:.24)+(!this.reduced?Math.sin(time*.35+i)*.07+this.pointer.x*.13:0);if(!this.reduced)group.position.y+=Math.sin(time*.8+i)*.025;
   const line=this.links[i];const array=line.geometry.attributes.position as T.BufferAttribute;array.setXYZ(0,focusX,focusY,-.2);array.setXYZ(1,group.position.x,group.position.y,group.position.z);array.needsUpdate=true;line.visible=!this.hero&&influence<.95;
   this.rings[i].rotation.z=this.reduced?0:time*.06;
  });
  this.starfield.rotation.z=this.reduced?0:time*.003;this.renderer.render(this.scene,this.camera);
 };
 private release(root:T.Object3D){root.traverse(o=>{const mesh=o as T.Mesh;if(mesh.geometry)mesh.geometry.dispose();if(mesh.material){for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material]){const standard=mat as T.MeshStandardMaterial;standard.map?.dispose();mat.dispose();}}});}
 dispose(){this.disposed=true;cancelAnimationFrame(this.frame);window.removeEventListener('resize',this.resize);window.removeEventListener('pointermove',this.move);this.release(this.scene);this.renderer.dispose();}
}
