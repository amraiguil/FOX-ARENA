/// <reference types="vite/client" />
import './style.css';
import './portal.css';
import './account.css';
import './chapter.css';
import './electric.css';
import './world.css';
import { Portal } from './portal';
import { ContentStore } from './portal-store';

const canvas=document.querySelector<HTMLCanvasElement>('#arena')!;
const app=document.querySelector<HTMLElement>('#app')!;
const portal=document.querySelector<HTMLElement>('#portal')!;
const store=new ContentStore(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_ANON_KEY);
const isGame=location.hash==='#game'||location.pathname==='/game';
const gameOpen=isGame?(await store.settings().catch(()=>({game_enabled:true}))).game_enabled:true;
if(isGame&&gameOpen){
 document.body.classList.add('game-mode');
 portal.hidden=true;canvas.hidden=false;app.hidden=false;
 const back=document.createElement('a');back.id='portal-return';back.href='./';back.textContent='← FOX HUB';document.body.append(back);
 void import('./app').then(({GameApp})=>new GameApp().start());
}else{
 if(isGame&&!gameOpen)history.replaceState({},'','/game');
 document.body.classList.add('portal-mode');
 canvas.hidden=true;app.hidden=true;portal.hidden=false;new Portal(portal).start();
}
