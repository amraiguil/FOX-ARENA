import { ContentStore, CHAPTER_IMAGE_TYPES, MAX_CHAPTER_PAGES, validateChapterFiles, type ChapterSource, type Kind, type Media } from './portal-store';
import { esc } from './portal-auth';
export const isPDF=(url:string)=>/\.pdf(?:\?|$)|^data:application\/pdf/i.test(url);
type Page={source:ChapterSource;url:string;name:string};

export class ChapterUploader{
 private kind:Kind;private pages:Page[]=[];private single:File|null=null;private changed=false;private message='';private alive=true;private generation=0;private locked=false;
 constructor(private root:HTMLElement,private store:ContentStore,private initial:Media|null,kind:Kind){
  this.kind=kind;
  root.addEventListener('change',event=>{const input=event.target as HTMLInputElement;if(input.name==='asset')this.select(Array.from(input.files||[]));});
  root.addEventListener('click',event=>this.click(event));
  this.resetPages();
 }
 get payload(){return {asset:this.single,pages:this.kind==='manga'&&(this.pages.length>0||this.changed&&!this.single)?this.pages.map(page=>page.source):undefined,changed:this.changed};}
 setBusy(busy:boolean){this.locked=busy;this.render();}
 setKind(kind:Kind){if(kind===this.kind)return;this.releaseURLs();this.kind=kind;this.single=null;this.changed=false;this.message='';this.resetPages();}
 private resetPages(){
  const generation=++this.generation;this.pages=[];
  const initial=this.initial?.type===this.kind?this.initial:null;
  if(this.kind==='manga'&&initial){
   const pages=initial.pages?.length?initial.pages:initial.asset&&!isPDF(initial.asset)?[initial.asset]:[];
   this.pages=pages.map((source,i)=>({source,url:initial.pages?.length?this.store.mediaURL(initial,'page',i):this.store.mediaURL(initial,'asset'),name:`Page ${i+1}`}));
   if(this.store.cloud){
    const entries=[...this.pages];
    entries.forEach((page,i)=>void this.store.previewURL(initial,initial.pages?.length?'page':'asset',i).then(url=>{if(this.alive&&generation===this.generation){page.url=url;this.render();}}).catch(()=>{if(this.alive&&generation===this.generation){this.message='Saved page previews could not be opened. Your pages are still retained.';this.render();}}));
   }
  }
  this.render();
 }
 private select(files:File[]){
  if(this.locked||!files.length)return;
  try{
   if(this.kind==='anime'){
    if(files.length!==1||!/^video\//.test(files[0].type)||!files[0].size)throw new Error('Choose one video file for an anime episode.');
    this.single=files[0];this.changed=true;
   }else if(files.some(file=>file.type==='application/pdf')){
    if(files.length!==1||files[0].type!=='application/pdf'||!files[0].size)throw new Error('Choose up to 16 chapter images, or one PDF. A PDF cannot be mixed with images.');
    this.releaseURLs();this.pages=[];this.single=files[0];this.changed=true;
   }else{
    validateChapterFiles(files,this.pages.length);
    this.single=null;this.changed=true;
    this.pages.push(...files.map(file=>({source:file,url:URL.createObjectURL(file),name:file.name})));
   }
   this.message='';
  }catch(error){this.message=error instanceof Error?error.message:'The files could not be added.';}
  this.render();
 }
 private click(event:Event){
  const button=(event.target as HTMLElement).closest<HTMLElement>('[data-page-action]');if(this.locked||!button)return;
  const index=Number(button.dataset.pageIndex),action=button.dataset.pageAction;
  if(action==='clear-file'){this.single=null;this.changed=false;this.message='';this.resetPages();return;}
  if(!this.pages[index])return;
  if(action==='remove'){const [page]=this.pages.splice(index,1);if(page.source instanceof File)URL.revokeObjectURL(page.url);}
  else{const next=index+(action==='up'?-1:1);if(next<0||next>=this.pages.length)return;[this.pages[index],this.pages[next]]=[this.pages[next],this.pages[index]];}
  this.changed=true;this.message='';this.render();
  const focusIndex=Math.min(index,this.pages.length-1);this.root.querySelector<HTMLButtonElement>(`[data-page-index="${focusIndex}"][data-page-action="${action==='remove'?'remove':action}"]`)?.focus({preventScroll:true});
 }
 private render(){
  const manga=this.kind==='manga',initial=this.initial?.type===this.kind?this.initial:null;
  const retainedPDF=manga&&!this.changed&&!this.pages.length&&initial?.asset&&isPDF(initial.asset);
  this.root.innerHTML=`<div class="chapter-upload"><label class="file-field"><span>${manga?'CHAPTER PAGES':'ANIME EPISODE'} <i>＋</i></span><input type="file" name="asset" ${manga?'multiple':''} accept="${manga?'.pdf,'+CHAPTER_IMAGE_TYPES.join(','):'video/mp4,video/webm,video/quicktime'}" aria-describedby="chapter-file-help chapter-file-message"/><small id="chapter-file-help">${manga?'Add JPG, PNG or WebP images · maximum 16 pages. You can also upload one PDF.':'Choose one video episode. MP4 or WebM recommended.'}${initial?' · saved files remain until you replace them':''}</small></label>${manga?`<div class="chapter-upload-heading"><div><b>Reading order</b><small>Add images in batches. Move or remove pages below.</small></div><span class="chapter-page-count" aria-live="polite">${this.pages.length} / ${MAX_CHAPTER_PAGES} PAGES</span></div>`:''}<p id="chapter-file-message" class="chapter-file-message" role="status">${esc(this.message)}</p>${this.pages.length?`<ol class="chapter-page-grid">${this.pages.map((page,i)=>`<li class="chapter-page"><div class="chapter-thumbnail">${page.url?`<img src="${esc(page.url)}" alt="Chapter page ${i+1}" decoding="async"/>`:'<span>Loading preview…</span>'}<b>${String(i+1).padStart(2,'0')}</b></div><div class="chapter-page-name" title="${esc(page.name)}">${esc(page.name)}</div><div class="chapter-page-actions"><button type="button" data-page-action="up" data-page-index="${i}" aria-label="Move page ${i+1} earlier" ${i===0?'disabled':''}>←</button><button type="button" data-page-action="down" data-page-index="${i}" aria-label="Move page ${i+1} later" ${i===this.pages.length-1?'disabled':''}>→</button><button type="button" data-page-action="remove" data-page-index="${i}" aria-label="Remove page ${i+1}">×</button></div></li>`).join('')}</ol>`:manga&&!this.single&&!retainedPDF?'<div class="chapter-upload-empty"><span>▧</span><p>Your chapter starts with the first page.</p><small>Select up to 16 images from your device.</small></div>':''}${this.single||retainedPDF?`<div class="chapter-single-file"><span>${manga?'PDF CHAPTER':'VIDEO EPISODE'}</span><b>${esc(this.single?.name||'Saved PDF chapter')}</b>${this.single?'<button type="button" data-page-action="clear-file">UNDO FILE SELECTION</button>':''}</div>`:''}</div>`;
  if(this.locked)this.root.querySelectorAll<HTMLInputElement|HTMLButtonElement>('input,button').forEach(control=>{control.disabled=true;});
 }
 private releaseURLs(){this.pages.forEach(page=>{if(page.source instanceof File)URL.revokeObjectURL(page.url);});}
 dispose(){this.alive=false;this.generation++;this.releaseURLs();}
}
