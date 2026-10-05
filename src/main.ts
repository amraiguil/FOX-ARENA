/// <reference types="vite/client" />
import './style.css';
import './portal.css';
import { Portal } from './portal';

const canvas=document.querySelector<HTMLCanvasElement>('#arena')!;
const app=document.querySelector<HTMLElement>('#app')!;
const portal=document.querySelector<HTMLElement>('#portal')!;
if(location.hash==='#game'||location.pathname==='/game'){
 document.body.classList.add('game-mode');
 portal.hidden=true;canvas.hidden=false;app.hidden=false;
 const back=document.createElement('a');back.id='portal-return';back.href='./';back.textContent='← FOX HUB';document.body.append(back);
 void import('./app').then(({GameApp})=>new GameApp().start());
}else{
 document.body.classList.add('portal-mode');
 canvas.hidden=true;app.hidden=true;portal.hidden=false;new Portal(portal).start();
}
