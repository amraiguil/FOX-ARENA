import * as T from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { CharacterDef } from '../types';

export interface Rig { root:T.Bone; hips:T.Bone; chest:T.Bone; head:T.Bone; armL:T.Bone; armR:T.Bone; foreL:T.Bone; foreR:T.Bone; legL:T.Bone; legR:T.Bone; shinL:T.Bone; shinR:T.Bone; }
export interface ModelAsset { model:T.Group; animations:T.AnimationClip[]; procedural:boolean; }

/** Cached source assets are immutable. Every fighter receives its own skeleton. */
export class AssetManager {
  private cache=new Map<string,Promise<ModelAsset>>();
  errors:string[]=[];
  async load(def:CharacterDef,progress:(n:number,label:string)=>void):Promise<ModelAsset>{
    let entry=this.cache.get(def.id);
    if(!entry){entry=this.loadSource(def,progress);this.cache.set(def.id,entry);}
    try{return await entry;}catch(error){this.cache.delete(def.id);throw error;}
  }
  private async loadSource(def:CharacterDef,progress:(n:number,label:string)=>void):Promise<ModelAsset>{
    try {
      const manager=new T.LoadingManager();
      manager.onError=url=>{this.errors.push(`Failed to load ${url}`);console.error(`[Assets] Failed to load ${url}`);};
      const loaderProgress=(event:ProgressEvent)=>progress(event.total?event.loaded/event.total*.7:.2,`Loading ${def.name} mesh`);
      let source:T.Group;let clips:T.AnimationClip[];
      if(/\.fbx$/i.test(def.model)){
        // Source FBX files reference exporter-local names. Resolve those relative to the character folder.
        const folder=def.model.slice(0,def.model.lastIndexOf('/')+1);
        manager.setURLModifier(url=>{if(/\.(jpeg|jpg|png)$/i.test(url)&&!url.startsWith('blob:'))return folder+url.replace(/\\/g,'/').split('/').pop();return url;});
        source=await new FBXLoader(manager).loadAsync(def.model,loaderProgress);clips=source.animations;
      } else {
        const gltf=await new GLTFLoader(manager).loadAsync(def.model,loaderProgress);source=gltf.scene;clips=gltf.animations;
      }
      progress(.73,`Loading ${def.name} surface`);
      const texture=def.texture?await new T.TextureLoader().loadAsync(def.texture):null;
      if(texture){texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;texture.flipY=!/\.gl(?:b|tf)$/i.test(def.model);}
      source.updateMatrixWorld(true);
      const bounds=new T.Box3().setFromObject(source);const height=bounds.max.y-bounds.min.y;
      const center=bounds.getCenter(new T.Vector3());const group=new T.Group();
      let hasRig=false;source.traverse(o=>{if((o as T.SkinnedMesh).isSkinnedMesh)hasRig=true;});
      if(hasRig){
        source.scale.multiplyScalar(2.75/height);source.position.set(-center.x*2.75/height,-bounds.min.y*2.75/height,-center.z*2.75/height);group.add(source);
      }else{
        // The supplied static models have no bones or clips. Generate a soft rig on their real surfaces.
        const meshes:T.Mesh[]=[];source.traverse(o=>{if((o as T.Mesh).isMesh)meshes.push(o as T.Mesh);});
        for(const mesh of meshes){
          const geometry=mesh.geometry.clone();geometry.applyMatrix4(mesh.matrixWorld);geometry.translate(-center.x,-bounds.min.y,-center.z);geometry.scale(1/height,1/height,1/height);
          const armored=['fox','nyx','bastion','null'].includes(def.id);
          const material=new T.MeshStandardMaterial({map:texture,roughness:armored?.66:.83,metalness:armored?.2:.04});
          const skinned=rigSurface(geometry,material,def.id);skinned.scale.setScalar(2.75*(def.scale||1));group.add(skinned);
        }
      }
      group.traverse(o=>{if((o as T.Mesh).isMesh){const mesh=o as T.Mesh;mesh.castShadow=true;mesh.receiveShadow=true;if(hasRig&&texture){const mats=Array.isArray(mesh.material)?mesh.material:[mesh.material];for(const material of mats){const mat=material as T.MeshStandardMaterial;mat.map=texture;mat.needsUpdate=true;}}}});
      progress(1,`${def.name} ready`);return {model:group,animations:clips,procedural:!hasRig};
    } catch(error){const message=`Unable to load ${def.name}: ${error instanceof Error?error.message:String(error)}. Check ${def.model} and its textures.`;this.errors.push(message);throw new Error(message);}
  }
  instantiate(asset:ModelAsset):{group:T.Group;rig:Rig|null;mixer:T.AnimationMixer|null;clips:T.AnimationClip[]}{
    const group=clone(asset.model) as T.Group;const named=new Map<string,T.Bone>();
    group.traverse(o=>{if((o as T.Bone).isBone)named.set(o.name,o as T.Bone);if((o as T.Mesh).isMesh){const m=o as T.Mesh;m.material=Array.isArray(m.material)?m.material.map(x=>x.clone()):m.material.clone();}});
    const rig=asset.procedural?Object.fromEntries(['root','hips','chest','head','armL','armR','foreL','foreR','legL','legR','shinL','shinR'].map(name=>[name,named.get(name)!])) as unknown as Rig:null;
    return {group,rig,mixer:asset.animations.length?new T.AnimationMixer(group):null,clips:asset.animations};
  }
}

function rigSurface(geometry:T.BufferGeometry,material:T.Material,profile:string):T.SkinnedMesh {
  const voxel=['voxel','zombie','cow','red'].includes(profile);
  const suppliedProfiles:Record<string,{hip:number;chest:number;head:number;shoulder:number;elbow:number;hand:number;knee:number;armX:number;hipX:number}>={
   mira:{hip:.42,chest:.59,head:.72,shoulder:.62,elbow:.49,hand:.38,knee:.22,armX:.17,hipX:.09},
   orin:{hip:.35,chest:.60,head:.78,shoulder:.68,elbow:.51,hand:.40,knee:.18,armX:.23,hipX:.11},
   bastion:{hip:.35,chest:.57,head:.76,shoulder:.67,elbow:.51,hand:.36,knee:.18,armX:.26,hipX:.12},
   pip:{hip:.40,chest:.61,head:.80,shoulder:.64,elbow:.52,hand:.39,knee:.21,armX:.19,hipX:.10},
  };
  const joints=suppliedProfiles[profile]??(profile==='red'?{hip:.18,chest:.29,head:.38,shoulder:.32,elbow:.24,hand:.17,knee:.09,armX:.235,hipX:.09}:voxel?{hip:.24,chest:.37,head:.47,shoulder:.4,elbow:.31,hand:.22,knee:.12,armX:.255,hipX:.09}:{hip:.44,chest:.66,head:.79,shoulder:.69,elbow:.54,hand:.4,knee:.23,armX:.19,hipX:.09});
  const bones:T.Bone[]=[];
  const bone=(name:string,x:number,y:number,z:number,parent?:T.Bone)=>{const b=new T.Bone();b.name=name;b.position.set(x,y,z);if(parent)parent.add(b);bones.push(b);return b;};
  const root=bone('root',0,0,0),hips=bone('hips',0,joints.hip,0,root),chest=bone('chest',0,joints.chest-joints.hip,0,hips),head=bone('head',0,joints.head-joints.chest,0,chest);
  const armL=bone('armL',joints.armX,joints.shoulder-joints.chest,0,chest),foreL=bone('foreL',.025,joints.elbow-joints.shoulder,.015,armL);
  const armR=bone('armR',-joints.armX,joints.shoulder-joints.chest,0,chest),foreR=bone('foreR',-.025,joints.elbow-joints.shoulder,.015,armR);
  const legL=bone('legL',joints.hipX,-.02,0,hips),shinL=bone('shinL',0,joints.knee-joints.hip+.02,0,legL);
  const legR=bone('legR',-joints.hipX,-.02,0,hips),shinR=bone('shinR',0,joints.knee-joints.hip+.02,0,legR);
  const pos=geometry.attributes.position;const skinIndices=new Uint16Array(pos.count*4),skinWeights=new Float32Array(pos.count*4);
  const index=(b:T.Bone)=>bones.indexOf(b);const clamp=T.MathUtils.clamp;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),ax=Math.abs(x);let a:T.Bone=hips,b:T.Bone=chest,w=clamp((y-joints.hip)/(joints.chest-joints.hip),0,1),limbInfluence=1;
    const torsoWeight=w;
    // The cape flares beside the wrists. Use its anterior edge, not only its back panel,
    // to keep those connected triangles out of the forearm and leg deformation.
    const isCape=!voxel&&y<.67&&(z<-.065||ax>.15&&z<.045);
    if(profile==='owl'&&ax>.26){a=chest;b=chest;w=0;}
    else if(y>joints.head-.025){a=chest;b=head;w=clamp((y-joints.head+.025)/.035,0,1);}
    else if(!isCape&&ax>(voxel?.205:.155)&&y>joints.hand-.055&&y<joints.shoulder+.04){a=x>0?armL:armR;b=x>0?foreL:foreR;w=1-clamp((y-joints.elbow+.045)/.09,0,1);if(voxel)limbInfluence=T.MathUtils.smoothstep(ax,.20,.32);else limbInfluence=T.MathUtils.smoothstep(z,.042,.085)*T.MathUtils.smoothstep(ax,.145,.18);}
    else if(!isCape&&y<joints.hip-.015){a=x>0?legL:legR;b=x>0?shinL:shinR;w=1-clamp((y-joints.knee+.04)/.09,0,1);}
    skinIndices[i*4]=index(a);skinIndices[i*4+1]=index(b);skinWeights[i*4]=(1-w)*limbInfluence;skinWeights[i*4+1]=w*limbInfluence;
    if(limbInfluence<1){skinIndices[i*4+2]=index(hips);skinIndices[i*4+3]=index(chest);skinWeights[i*4+2]=(1-limbInfluence)*(1-torsoWeight);skinWeights[i*4+3]=(1-limbInfluence)*torsoWeight;}
  }
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(skinIndices,4));geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(skinWeights,4));
  const mesh=new T.SkinnedMesh(geometry,material);mesh.add(root);mesh.bind(new T.Skeleton(bones));mesh.normalizeSkinWeights();mesh.frustumCulled=false;return mesh;
}
