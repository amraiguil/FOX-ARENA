import type {AudioOptions,Difficulty,GraphicsOptions,TrainingOptions} from './types';
export interface Settings {
 graphics:GraphicsOptions; audio:AudioOptions; difficulty:Difficulty; timer:number; roundsToWin:number;
 fps:boolean; inputDisplay:boolean; inputBuffer:number; motionLeniency:number; negativeEdge:boolean; training:TrainingOptions;
}
export const defaults:Settings={graphics:{scale:1,shadows:true,effects:'high',bloom:false,motion:true,shake:.65,antialias:true},audio:{master:.65,music:.25,effects:.75,voice:.55},difficulty:'normal',timer:99,roundsToWin:2,fps:false,inputDisplay:true,inputBuffer:7,motionLeniency:24,negativeEdge:false,training:{guard:'none',infiniteHealth:true,infiniteMeter:true,counter:false,dummy:'idle'}};
export function loadSettings():Settings {
 try { const d=JSON.parse(localStorage.getItem('neon-rivals-settings')||'null'); if(!d)return structuredClone(defaults);
 // Existing installations move once to the direct-render compatibility default.
 if(d.renderingVersion!==2){d.graphics={...d.graphics,bloom:false};d.renderingVersion=2;localStorage.setItem('neon-rivals-settings',JSON.stringify(d));}
 const out={...structuredClone(defaults),...d,graphics:{...defaults.graphics,...d.graphics},audio:{...defaults.audio,...d.audio},training:{...defaults.training,...d.training}};
 out.timer=[30,60,99,0].includes(out.timer)?out.timer:99; out.roundsToWin=[1,2,3].includes(out.roundsToWin)?out.roundsToWin:2;
 for(const k of ['master','music','effects','voice'] as const)out.audio[k]=Math.max(0,Math.min(1,Number(out.audio[k])||0));
 out.graphics.scale=Math.max(.5,Math.min(1.5,Number(out.graphics.scale)||1));return out;
 }catch{return structuredClone(defaults);}
}
export function saveSettings(s:Settings){try{localStorage.setItem('neon-rivals-settings',JSON.stringify({...s,renderingVersion:2}));}catch{/* Game remains usable with browser storage disabled. */}}
