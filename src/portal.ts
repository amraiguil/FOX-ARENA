import { PortalScene } from './portal-scene';
import { ContentStore, defaults, type Media, type Kind, type Settings } from './portal-store';
import { authPage, esc, type AuthMode } from './portal-auth';
import { AdminDashboard } from './portal-admin';
import { openMediaViewer } from './media-viewer';
const worlds=[
 {route:'game',label:'GAME',verb:'PLAY',title:'Make your\nnext move.',copy:'Six fighters. Two arenas. One place at the top. Step into the city and find your fighting spirit.',action:'ENTER THE ARENA',meta:'6 FIGHTERS / 2 ARENAS',color:'#c1ff63'},
 {route:'anime',label:'ANIME',verb:'WATCH',title:'Beyond the\nfinal frame.',copy:'Discover the worlds behind the battles. New faces, unexpected stories, and a universe in motion.',action:'EXPLORE ANIME',meta:'STORIES IN MOTION',color:'#c2a8ff'},
 {route:'manga',label:'MANGA',verb:'READ',title:'Every legend\nstarts here.',copy:'Turn the page on the FOX universe. Explore illustrated worlds, origin stories, and the chapters to come.',action:'EXPLORE MANGA',meta:'ONE CHAPTER AT A TIME',color:'#ff997a'},
];
const fighters=[
 {id:'fox',name:'KITSUNE',title:'THE NEON PHANTOM',style:'RUSH / TECHNICAL',color:'#d3ef9c',copy:'Speed, aerial chains and energy pressure. Find an opening and stay one step ahead.'},
 {id:'voxel',name:'MONOLITH',title:'THE LAST SENTINEL',style:'POWER / ARMOR',color:'#c7d7c7',copy:'Armored charges, command grabs and ground control. Make every close-range exchange count.'},
 {id:'zombie',name:'ZOMBIE',title:'THE NIGHT WALKER',style:'POWER / ARMOR',color:'#9fdfc8',copy:'Keep the pressure close. Armored attacks and punishing grabs reward a patient approach.'},
 {id:'cow',name:'BULLWARK',title:'THE VOXEL COW',style:'POWER / ARMOR',color:'#cebef0',copy:'The heavyweight of the roster. Trade mobility for sturdy defense and powerful hits.'},
 {id:'owl',name:'STRIX',title:'THE WINGED OWL',style:'RUSH / TECHNICAL',color:'#dddcc5',copy:'A nimble fighter with a wide wingspan. Use fast movement to create an opening.'},
 {id:'red',name:'REDLINE',title:'THE CRIMSON SPARK',style:'RUSH / TECHNICAL',color:'#f4b3a1',copy:'Fast pursuit with a little extra power. Turn a clean opening into a lasting advantage.'},
];

export class Portal{
 private store=new ContentStore(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_ANON_KEY);private settings:Settings={...defaults};private route='home';private scene:PortalScene|null=null;private observer:IntersectionObserver|null=null;private request=0;private libraryItems:Media[]=[];private dashboard:AdminDashboard|null=null;private fighter=0;
 constructor(private root:HTMLElement){
  this.root.addEventListener('pointermove',event=>{
   if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
   const card=(event.target as HTMLElement).closest<HTMLElement>('[data-tilt]');if(!card)return;const rect=card.getBoundingClientRect();
   card.style.setProperty('--rx',`${-(event.clientY-rect.top-rect.height/2)/rect.height*8}deg`);card.style.setProperty('--ry',`${(event.clientX-rect.left-rect.width/2)/rect.width*8}deg`);
  });
  this.root.addEventListener('pointerout',event=>{const card=(event.target as HTMLElement).closest<HTMLElement>('[data-tilt]');if(card&&!(event.relatedTarget instanceof Node&&card.contains(event.relatedTarget))){card.style.setProperty('--rx','0deg');card.style.setProperty('--ry','0deg');}});
  this.root.addEventListener('keydown',event=>{if(!(event.target as HTMLElement).closest('.fighter-gallery')||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();this.selectFighter(this.fighter+(event.key==='ArrowRight'?1:-1));});
 }
 async start(){
  window.addEventListener('popstate',()=>this.navigate(location.pathname.slice(1)||'home',false));
  this.root.addEventListener('click',e=>this.click(e));this.root.addEventListener('submit',e=>void this.submit(e));
  this.root.addEventListener('input',event=>{const input=event.target as HTMLInputElement;if(input.name!=='password')return;const meter=this.root.querySelector<HTMLElement>('.password-strength');if(!meter)return;const value=input.value;let strength=value.length>=8?1:0;if(strength&&/[a-z]/.test(value)&&/[A-Z]/.test(value))strength++;if(strength&&/\d/.test(value))strength++;if(strength&&/[^a-z0-9]/i.test(value)&&value.length>=12)strength++;meter.dataset.strength=String(strength);meter.querySelector('small')!.textContent=value.length===0?'Use 8+ characters. Mix letters, numbers and symbols.':value.length<8?'Add '+(8-value.length)+' more characters.':['','Fair password · try a longer, mixed password.','Good password · a little more variety helps.','Strong password','Very strong password'][strength];});
  window.addEventListener('scroll',this.scroll,{passive:true});window.addEventListener('resize',this.scroll);
  await this.store.restore();this.settings=await this.store.settings().catch(()=>({...defaults}));
  if(location.pathname==='/auth/callback'){
   this.root.innerHTML='<section class="empty-page"><h1>Connecting your account…</h1></section>';
   try{const destination=await this.store.callback();this.navigate(destination);}
   catch(error){this.navigate('login');await new Promise(r=>setTimeout(r,0));const message=this.root.querySelector('.form-message');if(message)message.textContent=error instanceof Error?error.message:'Sign-in failed. Please try again.';}return;
  }
  this.navigate(location.pathname.slice(1)||'home',false);
 }
 private link(route:string,label:string,classes=''){return `<a href="${route==='home'?'/':`/${route}`}" data-route="${route}" class="${classes}">${label}</a>`;}
 private shell(body:string){const user=this.store.user();return `<a class="skip-link" href="#hub-content">Skip to content</a><nav class="hub-nav" aria-label="Main navigation">${this.link('home','<img src="/branding/fox-logo.jpg" alt=""/><b>FOX<span>UNIVERSE</span></b>','hub-brand')}<div class="hub-world-nav">${worlds.map((w,i)=>this.link(w.route,`<small>0${i+1}</small>${w.label}`,this.route===w.route?'active':'')).join('')}</div><div class="hub-account">${user?`${this.store.canAdmin?this.link('admin','STUDIO'):''}<button data-action="logout">LOG OUT</button>`:`${this.link('login','LOG IN')}${this.link('signup','JOIN FOX <span>↗</span>','hub-signup')}`}</div></nav><div id="hub-content">${body}</div><footer class="hub-footer"><div>${this.link('home','FOX<span>UNIVERSE</span>','footer-brand')}<p>Three worlds. One fighting spirit.</p></div><div>${worlds.map(w=>this.link(w.route,w.label)).join('')}</div><small>© 2026 FOX UNIVERSE</small><button data-action="top" aria-label="Back to top">↑</button></footer>`;}
 private navigate(route:string,push=true){if(route==='game'&&this.settings.game_enabled){location.assign('/game');return;}this.route=['home','game','anime','manga','login','signup','admin','forgot-password','reset-password'].includes(route)?route:'home';if(push)history.pushState({},'',this.route==='home'?'/':`/${this.route}`);window.scrollTo({top:0,behavior:'instant'});void this.render();}
 private async render(){
  this.dashboard?.dispose();this.dashboard=null;
  const request=++this.request;this.scene?.dispose();this.scene=null;this.observer?.disconnect();document.body.dataset.page=this.route;
  let content='';if(this.route==='home')content=this.home();else if(['game','anime','manga'].includes(this.route)&&!this.settings[`${this.route as 'game'|'anime'|'manga'}_enabled`])content=`<section class="empty-page"><p class="story-kicker">FOX ${esc(this.route.toUpperCase())}</p><h1>A new chapter<br/>is <em>coming.</em></h1><p>This world is getting ready for its next release.</p>${this.link('home','EXPLORE FOX ↗','hub-button')}</section>`;
  else if(this.route==='anime'||this.route==='manga')content=await this.library(this.route).catch(()=>'<section class="empty-page"><h1>The library is taking a breather.</h1><p>Please try again soon.</p></section>');else if(this.route==='admin')content=this.admin();else content=authPage(this.route as AuthMode,this.store);
  if(request!==this.request)return;this.root.innerHTML=this.shell(content);
  const workspace=this.root.querySelector<HTMLElement>('#admin-workspace');if(workspace){this.dashboard=new AdminDashboard(workspace,this.store,this.settings,settings=>{this.settings=settings;});void this.dashboard.start();}
  this.root.classList.remove('scene-fallback');
  const canvas=this.root.querySelector<HTMLCanvasElement>('#portal-canvas');if(canvas){try{this.scene=new PortalScene(canvas);}catch{canvas.remove();this.root.classList.add('scene-fallback');}}
  this.observer=new IntersectionObserver(entries=>{entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('revealed');this.observer?.unobserve(e.target);}});},{threshold:.12});this.root.querySelectorAll('.reveal').forEach(e=>this.observer!.observe(e));this.selectFighter(this.fighter);this.scroll();
 }
 private home(){return `<div class="scene-backdrop" aria-hidden="true"><img src="/branding/fox-world-v1.webp" alt="" fetchpriority="high"/><div></div></div><canvas id="portal-canvas" aria-hidden="true"></canvas>
  <section class="electric-hero" aria-labelledby="electric-title">
   ${this.settings.announcement?`<div class="home-announcement">${esc(this.settings.announcement)}</div>`:''}
   <div class="hero-edition electric-enter" style="--delay:0ms"><span>THE FOX ARENA</span><span>PLAY / WATCH / READ</span></div>
   <div class="electric-copy"><p class="electric-kicker electric-enter" style="--delay:0ms"><span class="electric-dot"></span> WELCOME TO FOX</p>
    <h1 id="electric-title" class="electric-enter" style="--delay:90ms">${this.settings.headline===defaults.headline?'<span class="hero-lead">ONE SPIRIT.</span><span>THREE</span><span>WORLDS.</span>':esc(this.settings.headline)}</h1>
    <p class="electric-description electric-enter" style="--delay:180ms">${esc(this.settings.tagline)}</p>
    <div class="electric-actions electric-enter" style="--delay:270ms">${this.link('game','ENTER THE ARENA <span aria-hidden="true">↗</span>','electric-play')}<button class="electric-explore" data-action="explore">Explore FOX <span aria-hidden="true">↓</span></button></div>
   </div>
   <div class="arena-sticker electric-enter" style="--delay:360ms"><small>MEET YOUR NEXT MAIN</small><b>6</b><span>FIGHTERS / 2 ARENAS</span></div>
   <div class="hero-fighter-label"><span class="live-dot"></span><div><small>01 / THE NEON PHANTOM</small><b>KITSUNE</b></div><span class="hero-live-label">LIVE 3D</span></div>
   <img class="hero-fallback" src="/characters/fox/portrait-v1.png" alt="" aria-hidden="true"/>
  </section>
  <div class="world-strip" aria-label="Explore the FOX universe">${worlds.map((w,i)=>`<button data-jump="${i}"><small>0${i+1} / ${w.verb}</small><b>${w.label}</b><span>${w.meta}</span><i aria-hidden="true">↗</i></button>`).join('')}</div>
  <section class="world-journey" id="world-journey" aria-label="Three connected worlds"><div class="journey-sticky"><div class="journey-rail"><span>FIND YOUR WORLD</span><b id="journey-count">01 / 03</b></div>
   ${worlds.map((w,i)=>`<article class="world-story ${i===0?'is-active':''}" data-world="${i}" ${i?'aria-hidden="true" inert':''}><p class="story-kicker">0${i+1} / FOX ${w.label}</p><h2>${w.title.replace('\n','<br/>')}</h2><p class="story-copy">${w.copy}</p>${this.link(w.route,`${w.action}<span aria-hidden="true">↗</span>`,'hub-button')}<small class="story-meta">${w.meta}</small></article>`).join('')}
   <div class="journey-nodes">${worlds.map((w,i)=>`<button class="journey-node ${i===0?'is-active':''}" data-jump="${i}"><small>0${i+1}</small>${w.label}</button>`).join('')}</div><div class="journey-progress"><i></i></div><span class="journey-hint">KEEP SCROLLING ↓</span></div></section>
  ${this.fighterGallery()}
  <section class="world-grid reveal"><header><p class="story-kicker">03 / KEEP EXPLORING</p><h2>Pick your world.</h2><p>Play the game. Follow the stories.</p></header><div class="destination-cards">${worlds.map((w,i)=>`<a href="/${w.route}" data-route="${w.route}" data-tilt class="destination destination-${w.route}"><span class="card-num">0${i+1}<i aria-hidden="true">↗</i></span><div class="destination-art"></div><div class="card-text"><small>FOX ${w.label}</small><h3>${w.verb}.</h3><p>${w.meta}</p></div></a>`).join('')}</div></section>
  <section class="hub-callout reveal"><div><p class="story-kicker">04 / YOUR PLACE IN FOX</p><h2>Come for the fight.<br/>Stay for the story.</h2><p>One account for the arena, the episodes and every new chapter.</p>${this.link('signup','JOIN FOX <span aria-hidden="true">↗</span>','hub-button')}</div><div class="callout-portrait" aria-hidden="true"><img src="/characters/fox/portrait-v1.png" alt="" loading="lazy"/><span>SEE YOU<br/>IN THE ARENA.</span></div></section>`;}
 private fighterGallery(){return `<section class="fighter-gallery" aria-labelledby="fighter-heading"><header class="reveal"><p class="story-kicker">02 / THE ROSTER</p><h2 id="fighter-heading">Six fighters.<br/>Find your fighting spirit.</h2><p>A different style for every kind of player.</p></header><div class="fighter-stage" aria-label="Choose a fighter"><div class="fighter-fan">${fighters.map((f,i)=>`<button class="fighter-card" data-fighter="${i}" style="--fighter-color:${f.color}" aria-label="Select ${f.name}" aria-pressed="${i===this.fighter}"><small>FOX ARENA / 0${i+1}</small><img src="/characters/${f.id}/portrait-v1.png" alt="${f.name}, ${f.title.toLowerCase()}" loading="lazy"/><span>${f.name}</span></button>`).join('')}</div><button class="fighter-arrow fighter-prev" data-action="fighter-prev" aria-label="Previous fighter">←</button><button class="fighter-arrow fighter-next" data-action="fighter-next" aria-label="Next fighter">→</button></div><div class="fighter-thumbs" aria-label="Fighter selection">${fighters.map((f,i)=>`<button data-fighter="${i}" aria-label="Select ${f.name}" aria-pressed="${i===this.fighter}" style="--fighter-color:${f.color}"><img src="/characters/${f.id}/portrait-v1.png" alt="" loading="lazy"/></button>`).join('')}</div><div class="fighter-caption"><div aria-live="polite" aria-atomic="true"><p class="story-kicker" id="fighter-title"></p><h3 id="fighter-name"></h3><p id="fighter-copy"></p></div><div><span id="fighter-style"></span>${this.link('game','PLAY THE FOX ARENA <span aria-hidden="true">↗</span>','hub-button')}</div></div></section>`;}
 private selectFighter(index:number){
  this.fighter=(index+fighters.length)%fighters.length;const fighter=fighters[this.fighter];
  this.root.querySelectorAll<HTMLElement>('[data-fighter]').forEach(card=>{const selected=Number(card.dataset.fighter)===this.fighter;card.setAttribute('aria-pressed',String(selected));if(card.classList.contains('fighter-card')){const distance=(Number(card.dataset.fighter)-this.fighter+fighters.length+2)%fighters.length-2;card.dataset.position=String(distance);card.inert=Math.abs(distance)>2;}});
  for(const [id,text] of [['fighter-title',fighter.title],['fighter-name',fighter.name],['fighter-copy',fighter.copy],['fighter-style',fighter.style]]){const element=this.root.querySelector(`#${id}`);if(element)element.textContent=text;}
 }
 private async library(kind:Kind){
  this.libraryItems=await this.store.list(kind);const items=this.libraryItems,first=items[0],anime=kind==='anime';
  return `<section class="library-hero ${kind}" style="--cover:url('${esc(first?this.store.mediaURL(first,'cover'):'/stages/robinhood/background.png')}')"><div class="library-backdrop"></div><div class="library-intro"><p class="story-kicker">0${anime?'2':'3'} / FOX ${kind.toUpperCase()}</p><h1>${anime?'STORIES<br/>IN <em>MOTION.</em>':'WORLDS<br/>IN <em>INK.</em>'}</h1><p>${anime?'Take a seat. Your next story is waiting.':'Every page opens another world.'}</p><button class="hub-button" data-action="catalog">EXPLORE THE LIBRARY <span>↓</span></button></div><div class="featured-label"><small>FROM THE FOX UNIVERSE</small><b>${esc(first?.title||'A new chapter begins')}</b><span>${anime?'ANIME COLLECTION':'MANGA COLLECTION'} / 2026</span></div></section><section class="catalog" id="catalog"><header class="reveal"><div><p class="story-kicker">THE COLLECTION</p><h2>${anime?'Find your next watch.':'Find your next read.'}</h2></div><span>${items.length.toString().padStart(2,'0')} ${anime?'EPISODES':'CHAPTERS'}</span></header><div class="media-grid">${items.map((x,i)=>`<article class="media-card reveal"><div class="media-cover"><img loading="lazy" src="${esc(this.store.mediaURL(x,'cover'))}" alt="${esc(x.title)} cover"/><span>${anime?'EPISODE':'CHAPTER'} ${String(x.number).padStart(2,'0')}</span>${x.asset?`<button class="media-play" data-open="${i}" aria-label="${anime?'Watch':'Read'} ${esc(x.title)}">${anime?'▷':'↗'}</button>`:'<span class="coming-soon">COMING SOON</span>'}</div><div class="media-caption"><small>FOX ORIGINAL</small><h3>${esc(x.title)}</h3><p>${esc(x.description)}</p>${x.asset?`<button class="text-link" data-open="${i}">${anime?'WATCH EPISODE':'READ CHAPTER'} ↗</button>`:'<span class="media-status">THE STORY IS ON ITS WAY</span>'}</div></article>`).join('')}</div></section>`;
 }
 private admin(){const user=this.store.user();if(!this.store.canAdmin||!user)return `<section class="empty-page"><p class="story-kicker">FOX CONTROL ROOM</p><h1>A world<br/>to <em>create.</em></h1><p>Log in with your administrator account to manage the universe.</p>${this.link('login','ADMIN LOG IN <span>↗</span>','hub-button')}</section>`;return '<div id="admin-workspace"></div>';}
 private click(event:Event){
  const target=(event.target as HTMLElement).closest<HTMLElement>('[data-route],[data-action],[data-jump],[data-open],[data-provider],[data-fighter]');if(!target)return;
  if(target.dataset.fighter!==undefined){this.selectFighter(Number(target.dataset.fighter));return;}
  if(target.dataset.route){if(event instanceof MouseEvent&&(event.metaKey||event.ctrlKey||event.button!==0))return;event.preventDefault();this.navigate(target.dataset.route);}
  if(target.dataset.provider){void this.social(target,target.dataset.provider as 'google'|'x');return;}
  const smooth=matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
  if(target.dataset.jump){const journey=this.root.querySelector<HTMLElement>('.world-journey');if(journey)window.scrollTo({top:journey.offsetTop+(journey.offsetHeight-innerHeight)*Number(target.dataset.jump)/2,behavior:smooth});}
  switch(target.dataset.action){case'fighter-prev':this.selectFighter(this.fighter-1);break;case'fighter-next':this.selectFighter(this.fighter+1);break;case'logout':void this.store.logout().then(()=>this.navigate('home'));break;case'top':window.scrollTo({top:0,behavior:smooth});break;case'explore':this.root.querySelector('#world-journey')?.scrollIntoView({behavior:smooth});break;case'catalog':this.root.querySelector('#catalog')?.scrollIntoView({behavior:smooth});break;case'password':{const input=this.root.querySelector<HTMLInputElement>('input[name=password]')!;input.type=input.type==='password'?'text':'password';target.textContent=input.type==='password'?'SHOW':'HIDE';target.setAttribute('aria-pressed',String(input.type==='text'));target.setAttribute('aria-label',input.type==='password'?'Show password':'Hide password');break;}case'close-media':this.root.querySelector('dialog')?.remove();break;}
  if(target.dataset.open){const item=this.libraryItems[Number(target.dataset.open)];if(item)void openMediaViewer(this.root,this.store,item);}
 }
 private async social(button:HTMLElement,provider:'google'|'x'){
  const message=this.root.querySelector<HTMLElement>('.oauth-message')!;button.setAttribute('disabled','');message.textContent='Connecting…';
  try{await this.store.oauth(provider);}catch(error){message.textContent=error instanceof Error?error.message:'Sign-in could not be completed.';button.removeAttribute('disabled');}
 }
 private async submit(event:SubmitEvent){
  const form=event.target as HTMLFormElement;if(form.dataset.form!=='auth')return;event.preventDefault();const message=form.querySelector<HTMLElement>('.form-message')!,button=form.querySelector<HTMLButtonElement>('button[type=submit]')!;button.disabled=true;message.textContent='Connecting…';
  try{const data=new FormData(form);const mode=form.dataset.mode;
   if(mode==='forgot-password'){await this.store.recover(String(data.get('email')));message.textContent='If this email has an account, a reset link is on its way.';}
   else if(mode==='reset-password'){await this.store.resetPassword(String(data.get('password')));message.textContent='Password updated. You can now log in with your new password.';}
   else{const user=await this.store.auth(mode as 'login'|'signup',String(data.get('email')),String(data.get('password')),String(data.get('name')||''));if(user)this.navigate(user.admin?'admin':'home');else message.textContent='Check your inbox to confirm your email, then log in.';}
  }catch(error){message.textContent=error instanceof Error?error.message:'Something went wrong. Please try again.';}finally{button.disabled=false;}
 }
 private scroll=()=>{
  if(this.route!=='home')return;const journey=this.root.querySelector<HTMLElement>('.world-journey');if(!journey)return;const top=journey.getBoundingClientRect().top;const p=Math.max(0,Math.min(1,-top/(journey.offsetHeight-innerHeight))),active=Math.round(p*2);
  const heroElement=this.root.querySelector<HTMLElement>('.electric-hero');const heroView=heroElement?heroElement.getBoundingClientRect().bottom>innerHeight*.45:top>innerHeight*.25;
  this.scene?.setView(p*2,heroView);
  this.scene?.setVisible(journey.getBoundingClientRect().bottom>0);
  const hero=this.root.querySelector<HTMLElement>('.electric-hero');if(hero)hero.style.setProperty('--scroll',matchMedia('(prefers-reduced-motion: reduce)').matches?'0':String(Math.min(1,scrollY/innerHeight)));
  const backdrop=this.root.querySelector<HTMLElement>('.scene-backdrop');if(backdrop)backdrop.style.opacity=String(Math.max(0,1-scrollY/(innerHeight*.7)));
  const count=this.root.querySelector('#journey-count');if(count)count.textContent=`0${active+1} / 03`;
  this.root.querySelectorAll<HTMLElement>('.world-story').forEach((story,i)=>{story.classList.toggle('is-active',active===i);story.setAttribute('aria-hidden',String(active!==i));story.inert=active!==i;});
  this.root.querySelectorAll('.journey-node').forEach((node,i)=>{node.classList.toggle('is-active',active===i);node.setAttribute('aria-pressed',String(active===i));});this.root.querySelector<HTMLElement>('.journey-sticky')?.style.setProperty('--progress',String(p));
  const canvas=this.root.querySelector<HTMLElement>('#portal-canvas');if(canvas)canvas.style.opacity=String(Math.max(0,Math.min(1,(journey.getBoundingClientRect().bottom-innerHeight*.2)/innerHeight)));
 };
}
