import * as T from 'three';

/** Seamless slate paving, with recessed mortar and slick patches between worn stones. */
export function robinhoodPaving():T.MeshStandardMaterial {
 const size=1024,columns=8,rows=10,width=size/columns,height=size/rows;
 const canvas=()=>{const c=document.createElement('canvas');c.width=c.height=size;return c;};
 const color=canvas(),heightMap=canvas(),roughness=canvas();
 const ctx=color.getContext('2d')!,bump=heightMap.getContext('2d')!,wet=roughness.getContext('2d')!;
 let seed=731;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 ctx.fillStyle='#16191a';ctx.fillRect(0,0,size,size);
 bump.fillStyle='#333333';bump.fillRect(0,0,size,size);
 wet.fillStyle='#383838';wet.fillRect(0,0,size,size);
 for(let row=0;row<rows;row++)for(let column=-1;column<=columns;column++){
  const x=column*width+(row%2)*width/2,y=row*height,inset=3+random()*2;
  const tone=43+Math.floor(random()*19),warm=Math.floor(random()*5);
  const gradient=ctx.createLinearGradient(x,y,x+width,y+height);
  gradient.addColorStop(0,`rgb(${tone+warm+8},${tone+9},${tone+10})`);
  gradient.addColorStop(1,`rgb(${tone+warm},${tone+1},${tone+3})`);
  ctx.fillStyle=gradient;ctx.beginPath();ctx.roundRect(x+inset,y+inset,width-inset*2,height-inset*2,9);ctx.fill();
  ctx.strokeStyle='rgba(158,151,132,.15)';ctx.lineWidth=2;ctx.stroke();
  bump.fillStyle=`rgb(${190+Math.floor(random()*35)},${190},${190})`;
  bump.beginPath();bump.roundRect(x+inset,y+inset,width-inset*2,height-inset*2,9);bump.fill();
  const sheen=80+Math.floor(random()*65);wet.fillStyle=`rgb(${sheen},${sheen},${sheen})`;
  wet.beginPath();wet.roundRect(x+inset,y+inset,width-inset*2,height-inset*2,9);wet.fill();
  for(let fleck=0;fleck<100;fleck++){
   const px=x+inset+random()*(width-inset*2),py=y+inset+random()*(height-inset*2);
   ctx.fillStyle=random()>.5?'rgba(184,182,166,.06)':'rgba(0,0,0,.12)';
   ctx.fillRect(px,py,1+random()*3,1+random()*2);
  }
 }
 // Every channel uses the same paving coordinates; small variation keeps puddles from looking tiled.
 const texture=(c:HTMLCanvasElement,srgb=false)=>{const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(12,7.2);t.anisotropy=4;if(srgb)t.colorSpace=T.SRGBColorSpace;return t;};
 // A soft rear edge blends the live paving into the street in the original backdrop.
 const edge=canvas(),edgeContext=edge.getContext('2d')!,fade=edgeContext.createLinearGradient(0,0,0,size);
 fade.addColorStop(0,'#000');fade.addColorStop(.12,'#fff');fade.addColorStop(1,'#fff');edgeContext.fillStyle=fade;edgeContext.fillRect(0,0,size,size);
 const alphaMap=new T.CanvasTexture(edge);
 // Reflected warm lanterns and green city lights give the wet stone its arena palette.
 const faces=Array.from({length:6},(_,side)=>{
  const c=canvas();c.width=c.height=128;const context=c.getContext('2d')!;context.scale(128/size,128/size);const sky=context.createLinearGradient(0,0,0,size);
  sky.addColorStop(0,'#101822');sky.addColorStop(.5,'#282b27');sky.addColorStop(1,'#090d12');context.fillStyle=sky;context.fillRect(0,0,size,size);
  if(side!==3)for(let lamp=0;lamp<3;lamp++){
   const x=120+lamp*350,y=180+(lamp%2)*100,g=context.createRadialGradient(x,y,8,x,y,200);
   g.addColorStop(0,side%2?'rgba(215,242,66,.75)':'rgba(255,192,88,.95)');g.addColorStop(.25,'rgba(214,151,58,.3)');g.addColorStop(1,'rgba(0,0,0,0)');context.fillStyle=g;context.fillRect(x-200,y-200,400,400);
  }
  return c;
 });
 const environment=new T.CubeTexture(faces);environment.colorSpace=T.SRGBColorSpace;environment.needsUpdate=true;
 return new T.MeshStandardMaterial({map:texture(color,true),bumpMap:texture(heightMap),bumpScale:.055,roughnessMap:texture(roughness),roughness:.62,metalness:.22,color:0xc4cedd,envMap:environment,envMapIntensity:1.2,alphaMap,transparent:true,depthWrite:false});
}
