import * as T from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { BattleView, CharacterDef, CombatEvent, Fighter, GraphicsOptions, Box } from '../types';
import { hurtbox, pushbox, attackBox } from '../engine/collision';
import { AssetManager, type ModelAsset } from './assets';
import { AnimationController } from './animation';
import { FighterPresentation } from './presentation';
import { Effects } from './effects';
import { Stage } from './arena-stage';

interface Actor {id:string;root:T.Group;model:T.Group;animation:AnimationController;shadow:T.Mesh;materials:T.MeshStandardMaterial[];}
const look=new T.Vector3();const destination=new T.Vector3();
export class Renderer {
  private presentation=new FighterPresentation();
  private hitstopFrozen=false;
  private presentedView:BattleView|null=null;
  private webgl:T.WebGLRenderer;private scene=new T.Scene();private camera=new T.PerspectiveCamera(38,1,.1,150);private stage:Stage;private assets=new AssetManager();
  private templates=new Map<string,ModelAsset>();private characters:CharacterDef[]=[];private actors:Actor[]=[];private effects:Effects;private time=0;private cinematic=0;private cinematicX=0;private shake=0;private currentStage='robinhood';
  private composer:EffectComposer;private bloom:UnrealBloomPass;private pixelRatio=0;private lastWidth=0;private lastHeight=0;private portraits=new Map<string,string>();
  private debugGroup=new T.Group();private boxes:T.LineSegments[]=[];private resizeObserver:ResizeObserver;private attract=true;
  constructor(private canvas:HTMLCanvasElement){
    this.webgl=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});this.webgl.setClearColor(0x07101c);this.webgl.outputColorSpace=T.SRGBColorSpace;this.webgl.toneMapping=T.ACESFilmicToneMapping;this.webgl.toneMappingExposure=1.12;this.webgl.shadowMap.enabled=true;this.webgl.shadowMap.type=T.PCFSoftShadowMap;
    this.camera.position.set(0,3.1,11.7);this.stage=new Stage(this.scene);this.effects=new Effects(this.scene);
    // Use ordinary RGBA8 attachments. Float multisample resolves can produce black tiles
    // on ANGLE drivers, especially inside embedded Chromium browsers.
    const target=new T.WebGLRenderTarget(1,1,{type:T.UnsignedByteType,depthBuffer:true});
    this.composer=new EffectComposer(this.webgl,target);this.composer.addPass(new RenderPass(this.scene,this.camera));this.bloom=new UnrealBloomPass(new T.Vector2(800,600),.24,.45,1.35);this.composer.addPass(this.bloom);
    // Bloom needs no depth, stencil or multisample attachments in its fullscreen buffers.
    const bloomTargets=[this.bloom.renderTargetBright,...this.bloom.renderTargetsHorizontal,...this.bloom.renderTargetsVertical];
    for(const target of bloomTargets){target.texture.type=T.UnsignedByteType;target.depthBuffer=false;target.stencilBuffer=false;target.samples=0;target.dispose();}
    for(const material of [this.bloom.materialHighPassFilter,this.bloom.compositeMaterial,this.bloom.blendMaterial,...this.bloom.separableBlurMaterials]){material.depthTest=false;material.depthWrite=false;}

    const output=new OutputPass();output.material.depthTest=false;output.material.depthWrite=false;output.clear=true;this.composer.addPass(output);
    for(let i=0;i<40;i++){const box=new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(1,1,.12)),new T.LineBasicMaterial({color:[0x5dff8b,0x51a3ff,0xff5947][i%3],depthTest:false,transparent:true,opacity:.9}));box.renderOrder=99;box.visible=false;this.debugGroup.add(box);this.boxes.push(box);}this.scene.add(this.debugGroup);
    const bounds=new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(16,6,.1)),new T.LineBasicMaterial({color:0xf6d24e,transparent:true,opacity:.35,depthTest:false}));bounds.position.set(0,3,.2);this.debugGroup.add(bounds);
    this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(canvas);this.resize();
  }
  async load(chars:CharacterDef[],onProgress:(n:number,label:string)=>void):Promise<void>{
    this.characters=chars;const progress=chars.map(()=>0);
    // Serial loading keeps memory predictable during source decode; promises cache each completed character.
    for(let i=0;i<chars.length;i++){const asset=await this.assets.load(chars[i],(n,label)=>{progress[i]=n;onProgress(progress.reduce((a,b)=>a+b,0)/chars.length*.82,label);});this.templates.set(chars[i].id,asset);}
    await this.stage.load((n,label)=>onProgress(.82+n*.18,label));
    this.setActors(chars[0],chars[1]??chars[0]);
    for(const character of chars){try{this.portraits.set(character.id,this.makePortrait(character));}catch(error){console.warn('[Portrait]',error);}}
    onProgress(1,'Arena ready');
  }
  portrait(id:string):string|null{return this.portraits.get(id)??null;}
  setStage(id:string){if(this.currentStage!==id){this.currentStage=id;this.stage.set(id);}}
  private setActors(a:CharacterDef,b:CharacterDef){
    const defs=[a,b];for(let i=0;i<2;i++){
      if(this.actors[i]?.id===defs[i].id)continue;const old=this.actors[i];if(old){this.scene.remove(old.root,old.shadow);for(const mat of old.materials)mat.dispose();}
      const source=this.templates.get(defs[i].id);if(!source)continue;
      const instance=this.assets.instantiate(source),root=new T.Group();root.add(instance.group);this.scene.add(root);
      const shadow=new T.Mesh(new T.PlaneGeometry(1.85,1.15),new T.MeshBasicMaterial({map:shadowTexture(),transparent:true,opacity:.6,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.023;this.scene.add(shadow);
      const materials:T.MeshStandardMaterial[]=[];instance.group.traverse(o=>{if((o as T.Mesh).isMesh){const m=(o as T.Mesh).material;for(const mat of Array.isArray(m)?m:[m])if((mat as T.MeshStandardMaterial).isMeshStandardMaterial)materials.push(mat as T.MeshStandardMaterial);}});
      this.actors[i]={id:defs[i].id,root,model:instance.group,animation:new AnimationController(instance.rig,instance.group,instance.mixer,instance.clips),shadow,materials};
    }
  }
  capture(view:BattleView){this.presentation.capture(view);}
  render(view:BattleView|null,dt:number,options:GraphicsOptions,debug:boolean,alpha=1){
    dt=Math.min(dt,.05);this.time+=dt;this.resize(options.scale*(options.antialias?1.15:1));this.webgl.shadowMap.enabled=options.shadows;this.stage.shadows(options.shadows);this.bloom.enabled=options.bloom;this.effects.quality=options.effects;
    if(view){this.setActors(view.fighters[0].character,view.fighters[1].character);this.setStage(view.options.stage);}
    else if(this.characters.length>=2)this.setActors(this.characters[0],this.characters[1]);
    // Display the contact reaction once, then hold that pose throughout hitstop.
    const hitstop=!!view?.hitstop,poseDt=hitstop&&this.hitstopFrozen?0:dt;this.hitstopFrozen=hitstop;
    for(let i=0;i<this.actors.length;i++){
      const actor=this.actors[i],fighter=view?this.presentation.sample(view,i,alpha):null;
      if(dt>0||this.presentedView!==view)actor.root.position.set(fighter?.x??(i?5.3:2.7),fighter?.y??0,view?0:(i?-2:.4));
      const facing=fighter?(fighter.character.modelForward??0)+fighter.facing*1.16:(i?-.46:-.25);
      actor.root.rotation.y=T.MathUtils.lerp(actor.root.rotation.y,facing,1-Math.exp(-poseDt*24));actor.root.scale.setScalar(view?1:(i?1.13:1.3));
      actor.animation.update(fighter,poseDt,this.time+i*1.7);
      actor.shadow.position.x=actor.root.position.x;actor.shadow.position.z=actor.root.position.z;actor.shadow.scale.setScalar((view?1:1.3)/(1+(fighter?.y??0)*.15));(actor.shadow.material as T.MeshBasicMaterial).opacity=.58/(1+(fighter?.y??0)*.3);
      const flash=fighter&&['hitstun','air_hitstun'].includes(fighter.state)&&fighter.stateFrame<6;
      for(const material of actor.materials){material.emissive.setHex(flash?0xff8b55:0x000000);material.emissiveIntensity=flash?.7:0;}
    }
    this.presentedView=view;
    this.updateCamera(view,dt,options);this.stage.resize(this.camera.aspect);this.stage.update(this.time,options.motion,dt,view?.phase==='fight');this.effects.update(dt,view?.projectiles??[],this.time);this.updateBoxes(view,debug);
    // Native canvas MSAA handles the direct path. Bloom uses single-sample RGBA8 buffers.
    this.webgl.setRenderTarget(null);this.webgl.setScissorTest(false);
    if(options.bloom)this.composer.render(dt);else this.webgl.render(this.scene,this.camera);
  }
  private updateCamera(view:BattleView|null,dt:number,options:GraphicsOptions){
    this.cinematic=Math.max(0,this.cinematic-dt);this.shake=Math.max(0,this.shake-dt*5);
    if(!view){destination.set(-.2,3.0,11.4);look.set(.1,1.6,-.3);}else{
      const [a,b]=view.fighters,mid=T.MathUtils.clamp((a.x+b.x)/2,-3.8,3.8),distance=Math.abs(a.x-b.x),height=Math.max(a.y,b.y);
      // Horizontal frustum grows for distance and narrow windows; no fighter leaves the camera.
      const width=distance+5.3;const z=Math.max(10.6,width/(2*Math.tan(T.MathUtils.degToRad(19))*this.camera.aspect));
      destination.set(mid,3.3+height*.35,z);look.set(mid,1.3+height*.34,0);
      if(this.cinematic>0&&options.motion){const amount=Math.sin(Math.min(1,this.cinematic/.85)*Math.PI*.5);destination.x+=T.MathUtils.clamp(this.cinematicX-mid,-1,1)*amount*.4;destination.y-=amount*.5;destination.z-=Math.min(1.4,z-9.5)*amount;look.y+=amount*.2;}
    }
    if(this.attract!==!view){this.camera.position.copy(destination);this.attract=!view;}
    this.camera.position.lerp(destination,1-Math.exp(-dt*7));
    if(options.motion&&this.shake>0){const amount=this.shake*.038*options.shake;this.camera.position.x+=Math.sin(this.time*121)*amount;this.camera.position.y+=Math.cos(this.time*157)*amount;}
    this.camera.lookAt(look);
  }
  onEvents(events:CombatEvent[]){this.stage.onEvents(events);for(const event of events){this.effects.emit(event);if(['hit','counter','ko','throw'].includes(event.type))this.shake=Math.min(1.8,.3+event.strength/80);if(event.type==='super'){this.cinematic=.85;this.cinematicX=event.x;this.shake=.8;}if(event.type==='ko'){this.cinematic=.65;this.cinematicX=event.x;}}}
  private updateBoxes(view:BattleView|null,enabled:boolean){
    this.debugGroup.visible=enabled&&!!view;if(!enabled||!view)return;for(const box of this.boxes)box.visible=false;let next=0;
    const show=(data:Box|null,color:number)=>{if(!data)return;const box=this.boxes[next++];if(!box)return;box.visible=true;box.position.set(data.x,data.y,.55);box.scale.set(data.w,data.h,1);(box.material as T.LineBasicMaterial).color.setHex(color);};
    for(const fighter of view.fighters){show(hurtbox(fighter),0x5dff8b);show(pushbox(fighter),0x61a9ff);show(attackBox(fighter),fighter.move?.kind==='throw'?0xff68f0:0xff5947);}
    for(const p of view.projectiles)if(p.active)show({x:p.x,y:p.y,w:p.radius*2,h:p.radius*2},0xffef7d);
  }
  resize(scale=1){
    const width=Math.max(1,this.canvas.clientWidth),height=Math.max(1,this.canvas.clientHeight);const ratio=Math.min(window.devicePixelRatio||1,1.5)*scale;
    if(width===this.lastWidth&&height===this.lastHeight&&ratio===this.pixelRatio)return;
    this.lastWidth=width;this.lastHeight=height;this.pixelRatio=ratio;this.webgl.setPixelRatio(ratio);this.webgl.setSize(width,height,false);this.composer.setPixelRatio(ratio);this.composer.setSize(width,height);this.camera.aspect=width/height;this.stage.resize(width/height);this.camera.updateProjectionMatrix();
  }
  private makePortrait(def:CharacterDef):string{
    const asset=this.templates.get(def.id)!;const instance=this.assets.instantiate(asset);const scene=new T.Scene();instance.group.rotation.y=-.18;scene.add(instance.group);scene.add(new T.HemisphereLight(0xd6eaff,0x344752,3));const key=new T.DirectionalLight(0xffe9d1,4);key.position.set(2,4,5);scene.add(key);const rim=new T.DirectionalLight(0x59ecff,3);rim.position.set(-3,3,-2);scene.add(rim);
    const camera=new T.PerspectiveCamera(33,1,.1,20);camera.position.set(0,1.7,5.3);camera.lookAt(0,1.48,0);const target=new T.WebGLRenderTarget(384,384);const previous=this.webgl.getRenderTarget(),clear=this.webgl.getClearColor(new T.Color()),alpha=this.webgl.getClearAlpha();
    this.webgl.setRenderTarget(target);this.webgl.setClearColor(0x000000,0);this.webgl.render(scene,camera);const pixels=new Uint8Array(384*384*4);this.webgl.readRenderTargetPixels(target,0,0,384,384,pixels);this.webgl.setRenderTarget(previous);this.webgl.setClearColor(clear,alpha);target.dispose();
    const canvas=document.createElement('canvas');canvas.width=canvas.height=384;const context=canvas.getContext('2d')!,image=context.createImageData(384,384);for(let row=0;row<384;row++)image.data.set(pixels.subarray((383-row)*384*4,(384-row)*384*4),row*384*4);context.putImageData(image,0,0);return canvas.toDataURL('image/png');
  }
  dispose(){this.resizeObserver.disconnect();this.composer.dispose();this.scene.traverse(o=>{if((o as T.Mesh).isMesh){const m=o as T.Mesh;m.geometry.dispose();const list=Array.isArray(m.material)?m.material:[m.material];list.forEach(mat=>mat.dispose());}});this.webgl.dispose();}
}
let shadowMap:T.CanvasTexture|undefined;
function shadowTexture(){if(shadowMap)return shadowMap;const c=document.createElement('canvas');c.width=c.height=128;const ctx=c.getContext('2d')!,g=ctx.createRadialGradient(64,64,10,64,64,64);g.addColorStop(0,'rgba(0,0,0,.9)');g.addColorStop(.45,'rgba(0,0,0,.5)');g.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=g;ctx.fillRect(0,0,128,128);return shadowMap=new T.CanvasTexture(c);}
