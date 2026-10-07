import { saveLocalFile, loadLocalFile } from './local-media';
export type Kind = 'anime' | 'manga';
export type Status = 'published' | 'draft' | 'archived';
export type Media = { id:string; type:Kind; title:string; description:string; cover:string; asset:string; pages?:string[]; number:number; status:Status; created_at?:string };
export const MAX_CHAPTER_PAGES=16;
export const CHAPTER_IMAGE_TYPES=['image/jpeg','image/png','image/webp'];
export type ChapterSource=File|string;
export function validateChapterFiles(files:File[],existing=0){
 if(existing+files.length>MAX_CHAPTER_PAGES)throw new Error('A manga chapter can contain a maximum of 16 images. Remove a page before adding more.');
 if(files.some(file=>!CHAPTER_IMAGE_TYPES.includes(file.type)||!file.size))throw new Error('Chapter pages must be JPG, PNG or WebP images.');
}
export type User = { id:string; email:string; name:string; access_token?:string; refresh_token?:string; expires_at?:number; admin:boolean };
export type Member = { id:string; email:string; name:string; role:string; created_at:string; last_sign_in_at?:string; banned_until?:string; provider:string };
export type Settings = { headline:string; tagline:string; announcement:string; anime_enabled:boolean; manga_enabled:boolean; game_enabled:boolean };
export const defaults:Settings = {headline:'ONE SPIRIT. THREE WORLDS.',tagline:'A place to play. A story to follow. A world waiting on the other side.',announcement:'',anime_enabled:true,manga_enabled:true,game_enabled:true};
const seed:Media[] = [
 {id:'a1',type:'anime',title:'Foxfire Chronicles',description:'A neon city, an ancient mask, and one fighter chosen by the fox spirit.',cover:'/branding/fox-logo.jpg',asset:'',number:1,status:'published'},
 {id:'a2',type:'anime',title:'Vibe District',description:'Seven friends defend their block with rhythm, courage, and impossible combos.',cover:'/stages/vibe/original.png',asset:'',number:2,status:'published'},
 {id:'m1',type:'manga',title:'Arena Zero',description:'The origin of FOX and the first underground championship.',cover:'/branding/fox-logo.jpg',asset:'',number:1,status:'published'},
 {id:'m2',type:'manga',title:'Robinhood Nights',description:'A moonlit tournament hides a conspiracy beneath the city.',cover:'/stages/robinhood/background.png',asset:'',number:2,status:'published'},
];
const readJSON = <T>(key:string,fallback:T):T => {try{return JSON.parse(localStorage.getItem(key)||'null')??fallback}catch{return fallback}};
const base64url = (bytes:Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export const validateMedia = (input:Omit<Media,'id'>) => {
 if(!['anime','manga'].includes(input.type)||!['published','draft','archived'].includes(input.status))throw new Error('Choose a valid world and release status.');
 if(!input.title.trim()||input.title.length>120||input.description.length>1500||!Number.isSafeInteger(input.number)||input.number<1)throw new Error('Check the title, description and chapter number.');
 if(input.pages!==undefined&&(!Array.isArray(input.pages)||input.pages.length>MAX_CHAPTER_PAGES||input.pages.some(page=>typeof page!=='string'||!page)||input.type!=='manga'&&input.pages.length))throw new Error('A manga chapter can contain a maximum of 16 images.');
};

export class ContentStore {
 private url:string; private key:string; private refreshing:Promise<User|null>|null=null;private localURLs=new Map<string,string>();
 constructor(url='',key=''){this.url=url.replace(/\/$/,'');this.key=key;}
 get cloud(){return !!(this.url&&this.key)}
 get preview(){return ['localhost','127.0.0.1'].includes(location.hostname)&&!this.cloud}
 get canAdmin(){return !!this.user()?.admin&&(this.preview||this.cloud)}
 user():User|null {const value=readJSON<User|null>('fox-user',null);return value&&(value.id||value.email)?value:null;}
 private saveUser(user:User|null){user?localStorage.setItem('fox-user',JSON.stringify(user)):localStorage.removeItem('fox-user');}
 private session(data:any){
  const u=data.user;if(!u?.id||!data.access_token)throw new Error('Please sign in again.');
  const user:User={id:u.id,email:u.email||'',name:u.user_metadata?.display_name||u.user_metadata?.full_name||u.email?.split('@')[0]||'FOX member',access_token:data.access_token,refresh_token:data.refresh_token,expires_at:Date.now()+Number(data.expires_in||3600)*1000,admin:u.app_metadata?.role==='admin'};
  this.saveUser(user);return user;
 }
 private async json(response:Response){const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.msg||data.error_description||data.message||data.error||'The request could not be completed.');return data;}
 private authPost(path:string,body:unknown){return fetch(`${this.url}/auth/v1/${path}`,{method:'POST',headers:{apikey:this.key,'Content-Type':'application/json'},body:JSON.stringify(body)}).then(r=>this.json(r));}
 async restore(){
  if(!this.cloud)return this.user();
  if(!this.user())return null;
  try{await this.token();const data=await this.json(await fetch(`${this.url}/auth/v1/user`,{headers:{apikey:this.key,Authorization:`Bearer ${this.user()?.access_token}`}}));const current=this.user()!;this.saveUser({...current,id:data.id,email:data.email||'',name:data.user_metadata?.display_name||data.user_metadata?.full_name||current.name,admin:data.app_metadata?.role==='admin'});return this.user();}
  catch{this.saveUser(null);return null;}
 }
 private async token(){
  const u=this.user();if(!u?.access_token)throw new Error('Please log in to continue.');
  if((u.expires_at||0)>Date.now()+60_000)return u.access_token;
  if(!u.refresh_token){this.saveUser(null);throw new Error('Your session expired. Please log in again.');}
  if(!this.refreshing)this.refreshing=this.authPost('token?grant_type=refresh_token',{refresh_token:u.refresh_token}).then(data=>this.session(data)).catch(error=>{this.saveUser(null);throw error;}).finally(()=>{this.refreshing=null;});
  return (await this.refreshing)!.access_token!;
 }
 async auth(mode:'login'|'signup',email:string,password:string,name=''){
  if(mode==='signup'&&password.length<8)throw new Error('Use a password with at least 8 characters.');
  if(!this.cloud){if(!this.preview)throw new Error('Account registration is not available yet. Please check back soon.');const user:User={id:'preview-owner',email,name:name||email.split('@')[0],admin:true};this.saveUser(user);return user;}
  const pkce=mode==='signup'?await this.pkce('signup'):{};
  const data=await this.authPost(mode==='signup'?`signup?redirect_to=${encodeURIComponent(location.origin+'/auth/callback')}`:'token?grant_type=password',{email,password,...(mode==='signup'?{data:{display_name:name},...pkce}:{})});
  if(!data.access_token)return null;
  return this.session(data);
 }
 private async pkce(intent:string){const verifier=base64url(crypto.getRandomValues(new Uint8Array(48)));localStorage.setItem('fox-pkce',JSON.stringify({verifier,intent,time:Date.now()}));return {code_challenge:base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)))),code_challenge_method:'s256'};}
 async oauth(provider:'google'|'x'){
  if(!this.cloud)throw new Error(`${provider==='google'?'Google':'X'} sign-in is being connected.${this.preview?' Use the email form to try the local preview.':' Please check back soon.'}`);
  const challenge=await this.pkce('oauth');const url=new URL(`${this.url}/auth/v1/authorize`);url.search=new URLSearchParams({provider,redirect_to:location.origin+'/auth/callback',...challenge}).toString();location.assign(url.href);
 }
 async callback(){
  const params=new URLSearchParams(location.search);const code=params.get('code');const state=readJSON<{verifier:string;intent:string;time:number}|null>('fox-pkce',null);
  history.replaceState({},'','/auth/callback');
  if(params.get('error')){localStorage.removeItem('fox-pkce');throw new Error('Sign-in was cancelled or could not be completed. Please try again.');}
  if(!this.cloud||!code||!state||Date.now()-state.time>24*60*60*1000)throw new Error('This sign-in link expired. Start again from the login page.');
  try{this.session(await this.authPost('token?grant_type=pkce',{auth_code:code,code_verifier:state.verifier}));return state.intent==='recovery'?'reset-password':'home';}finally{localStorage.removeItem('fox-pkce');}
 }
 async recover(email:string){if(!this.cloud)throw new Error('Password recovery is available once live accounts are connected.');await this.authPost(`recover?redirect_to=${encodeURIComponent(location.origin+'/auth/callback')}`,{email,...await this.pkce('recovery')});}
 async resetPassword(password:string){if(password.length<8)throw new Error('Use at least 8 characters.');await this.json(await fetch(`${this.url}/auth/v1/user`,{method:'PUT',headers:{apikey:this.key,Authorization:`Bearer ${await this.token()}`,'Content-Type':'application/json'},body:JSON.stringify({password})}));}
 async logout(){const token=this.user()?.access_token;this.saveUser(null);if(this.cloud&&token)await fetch(`${this.url}/auth/v1/logout?scope=local`,{method:'POST',headers:{apikey:this.key,Authorization:`Bearer ${token}`}}).catch(()=>{});}
 private async request(path:string,method='GET',body?:unknown,authenticated=true){
  const headers:Record<string,string>={apikey:this.key,'Content-Type':'application/json',Prefer:'return=representation'};if(authenticated)headers.Authorization=`Bearer ${await this.token()}`;
  return this.json(await fetch(`${this.url}/rest/v1/${path}`,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}));
 }
 private localMedia(){
  const items=readJSON<Media[]|null>('fox-media-v2',null)??[...readJSON<Media[]>('fox-media',[]).map(m=>({...m,status:'published' as Status})),...seed];
  // Correct untouched second demo releases, including copies saved by older previews.
  return items.map(item=>{
   const demo=item.id==='m2'||item.id==='a2'?seed.find(release=>release.id===item.id):null;
   return demo&&item.number===1&&item.type===demo.type&&item.title===demo.title&&item.description===demo.description&&item.cover===demo.cover&&item.status==='published'&&!item.asset&&!item.pages?.length?{...item,number:2}:item;
  });
 }
 private async resolveLocal(items:Media[]){
  const files=[...new Set(items.flatMap(item=>[item.cover,item.asset,...(item.pages||[])]))].filter(uri=>uri.startsWith('local://media/')&&!this.localURLs.has(uri));
  await Promise.all(files.map(async uri=>{const blob=await loadLocalFile(uri);if(blob)this.localURLs.set(uri,URL.createObjectURL(blob));}));return items;
 }
 async list(kind:Kind):Promise<Media[]>{if(!this.cloud)return this.resolveLocal(this.localMedia().filter(x=>x.type===kind&&x.status==='published'));return this.request(`media?type=eq.${kind}&status=eq.published&select=*&order=created_at.desc`,'GET',undefined,false);}
 async all():Promise<Media[]>{this.requireAdmin();return this.cloud?this.request('media?select=*&order=created_at.desc'):this.resolveLocal(this.localMedia());}
 private requireAdmin(){if(!this.canAdmin)throw new Error('An administrator account is required.');}
 private async upload(file:File|null,kind:Kind,label:string){
  if(!file)return '';
  if(!this.cloud){
   if(typeof indexedDB!=='undefined'){const uri=await saveLocalFile(file);this.localURLs.set(uri,URL.createObjectURL(file));return uri;}
   return new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Could not read the file.'));reader.readAsDataURL(file);});
  }
  const path=`${kind}/${crypto.randomUUID()}-${label}-${file.name.replace(/[^a-z0-9._-]/gi,'-')}`;
  await this.json(await fetch(`${this.url}/storage/v1/object/media/${path}`,{method:'POST',headers:{apikey:this.key,Authorization:`Bearer ${await this.token()}`,'Content-Type':file.type||'application/octet-stream'},body:file}));return `storage://media/${path}`;
 }
 async save(input:Omit<Media,'id'>,cover:File|null,asset:File|null,id?:string,chapter?:ChapterSource[]){
  this.requireAdmin();validateMedia(input);
  if(chapter!==undefined){
   if(input.type!=='manga')throw new Error('Multiple chapter images are only available for manga.');
   validateChapterFiles(chapter.filter((page):page is File=>page instanceof File),chapter.filter(page=>typeof page==='string').length);
   if(chapter.some(page=>typeof page==='string'&&page!==input.asset&&!input.pages?.includes(page)))throw new Error('One of the chapter pages is no longer available.');
   if(chapter.length&&asset)throw new Error('Choose chapter images or one PDF, rather than mixing both.');
  }
  if(cover&&!['image/jpeg','image/png','image/webp'].includes(cover.type))throw new Error('Use a JPG, PNG or WebP cover.');
  if(asset&&!(input.type==='anime'?/^video\//.test(asset.type):['application/pdf','image/jpeg','image/png','image/webp'].includes(asset.type)))throw new Error(input.type==='anime'?'Choose a video file for an anime episode.':'Choose a PDF, JPG, PNG or WebP for a manga chapter.');
  const files=[cover,asset,...(chapter?.filter((page):page is File=>page instanceof File)||[])];
  if(this.preview&&typeof indexedDB==='undefined'&&files.reduce((total,file)=>total+(file?.size||0),0)>2_000_000)throw new Error('This browser needs file storage enabled for larger chapters.');
  const pages=chapter===undefined?(asset?[]:input.pages||[]):await Promise.all(chapter.map((page,i)=>typeof page==='string'?page:this.upload(page,input.type,`page-${String(i+1).padStart(2,'0')}`)));
  const record={...input,title:input.title.trim(),pages,cover:await this.upload(cover,input.type,'cover')||input.cover,asset:chapter!==undefined?(pages[0]||''):await this.upload(asset,input.type,'release')||input.asset};
  if(this.cloud){await this.request(id?`media?id=eq.${encodeURIComponent(id)}`:'media',id?'PATCH':'POST',record);return;}
  const items=this.localMedia(),existing=items.findIndex(m=>m.id===id);if(id&&existing<0)throw new Error('This release no longer exists.');
  if(existing>=0)items[existing]={...items[existing],...record};else items.unshift({...record,id:crypto.randomUUID(),created_at:new Date().toISOString()});localStorage.setItem('fox-media-v2',JSON.stringify(items));
 }
 async status(id:string,status:Status){this.requireAdmin();if(!['published','draft','archived'].includes(status))throw new Error('Invalid release status.');if(this.cloud)await this.request(`media?id=eq.${encodeURIComponent(id)}`,'PATCH',{status});else{const items=this.localMedia();const item=items.find(x=>x.id===id);if(!item)throw new Error('Release not found.');item.status=status;localStorage.setItem('fox-media-v2',JSON.stringify(items));}}
 async settings():Promise<Settings>{if(!this.cloud)return {...defaults,...readJSON<Partial<Settings>>('fox-settings',{})};const rows=await this.request('site_settings?id=eq.1&select=value','GET',undefined,false);return {...defaults,...rows[0]?.value};}
 async saveSettings(settings:Settings){this.requireAdmin();if(!settings.headline.trim()||settings.headline.length>80||settings.tagline.length>200||settings.announcement.length>180)throw new Error('Check the length of your site text.');if(this.cloud)await this.request('site_settings?id=eq.1','PATCH',{value:settings});else localStorage.setItem('fox-settings',JSON.stringify(settings));}
 async members(page=1):Promise<{users:Member[];hasMore:boolean;owner:boolean}>{this.requireAdmin();if(!this.cloud){const u=this.user()!;return {users:[{id:u.id||'preview-owner',email:u.email,name:u.name||'Preview owner',role:'admin',created_at:new Date().toISOString(),provider:'preview'}],hasMore:false,owner:true};}return this.adminRequest(`?page=${page}`);}
 async changeMember(id:string,action:string){this.requireAdmin();if(!this.cloud)throw new Error('Member management requires live accounts.');return this.adminRequest('',{id,action});}
 mediaURL(item:Media,part:'asset'|'cover'|'page',page=0){
  const file=part==='page'?item.pages?.[page]||'':item[part];
  if(file.startsWith('local://media/'))return this.localURLs.get(file)||'';
  return this.cloud&&(file.startsWith('storage://media/')||file.startsWith(this.url+'/storage/'))?`/api/media?id=${encodeURIComponent(item.id)}&part=${part}${part==='page'?`&page=${page}`:''}`:file;
 }
 async previewURL(item:Media,part:'asset'|'cover'|'page'='asset',page=0){const url=this.mediaURL(item,part,page);if(!this.cloud||!url.startsWith('/api/media'))return url;const data=await this.json(await fetch(url+'&preview=1',{headers:{Authorization:`Bearer ${await this.token()}`}}));return data.url;}
 private async adminRequest(query:string,body?:unknown){return this.json(await fetch(`/api/admin${query}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${await this.token()}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}));}
}
