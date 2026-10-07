import { ContentStore, type Media } from './portal-store';
import { esc } from './portal-auth';
import { isPDF } from './chapter-uploader';

export async function openMediaViewer(root:HTMLElement,store:ContentStore,item:Media,preview=false){
 if(!item.asset&&!item.pages?.length)return;
 const dialog=document.createElement('dialog');
 dialog.className=`media-dialog${item.type==='manga'&&item.pages?.length?' manga-reader':''}`;
 dialog.innerHTML=`<header><div><h2>${esc(item.title)}</h2><small>${item.type==='manga'?'CHAPTER':'EPISODE'} ${item.number}${item.type==='manga'&&item.pages?.length?` · ${item.pages.length} PAGES`:''}</small></div><button type="button" data-close-viewer data-action="close-media" aria-label="Close ${preview?'preview':'viewer'}">×</button></header><div class="media-viewer-body"><p class="viewer-loading" role="status">Opening your ${item.type==='manga'?'chapter':'episode'}…</p></div>`;
 root.append(dialog);dialog.showModal();
 dialog.addEventListener('cancel',()=>dialog.remove());dialog.querySelector('[data-close-viewer]')!.addEventListener('click',()=>dialog.remove());
 try{
  const urls=item.type==='manga'&&item.pages?.length?await Promise.all(item.pages.map((_,i)=>preview?store.previewURL(item,'page',i):store.mediaURL(item,'page',i))):[preview?await store.previewURL(item):store.mediaURL(item,'asset')];
  if(!dialog.isConnected)return;
  const body=dialog.querySelector<HTMLElement>('.media-viewer-body')!;
  body.innerHTML=item.type==='manga'&&item.pages?.length?`<div class="chapter-reader">${urls.map((url,i)=>`<figure><img src="${esc(url)}" alt="${esc(item.title)} — page ${i+1} of ${urls.length}" loading="${i===0?'eager':'lazy'}" decoding="async"/><figcaption>PAGE ${String(i+1).padStart(2,'0')} / ${String(urls.length).padStart(2,'0')}</figcaption></figure>`).join('')}<p class="chapter-reader-end">END OF CHAPTER ${item.number} <span>✦</span></p></div>`:item.type==='anime'?`<video controls ${preview?'':'autoplay'} src="${esc(urls[0])}"></video>`:isPDF(item.asset)?`<iframe title="${esc(item.title)}" src="${esc(urls[0])}"></iframe>`:`<img src="${esc(urls[0])}" alt="${esc(item.title)}"/>`;
  body.querySelectorAll('img,video,iframe').forEach(element=>element.addEventListener('error',()=>{if(element.nextElementSibling?.classList.contains('viewer-file-error'))return;const note=document.createElement('p');note.className='viewer-file-error';note.textContent='This file could not be loaded. Please close the reader and try again.';element.after(note);}));
 }catch(error){if(dialog.isConnected)dialog.querySelector('.media-viewer-body')!.textContent=error instanceof Error?error.message:'The release could not be opened.';}
}
