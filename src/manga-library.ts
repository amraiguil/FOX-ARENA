import type {Media} from './portal-store';
import {esc} from './portal-auth';

export function mangaLibrary(chapters:Media[]):string {
 const first=chapters.findIndex(chapter=>!!chapter.asset||!!chapter.pages?.length);
 return `<div class="manga-library">
  <section class="manga-series" aria-labelledby="manga-title">
   <div class="manga-series-cover"><img src="/branding/fox-read-v1.webp" alt="FOX: The Manga, featuring FOX, the white owl and PIP" fetchpriority="high"/></div>
   <div class="manga-series-info"><p class="story-kicker">FOX ORIGINAL / MANGA</p><h1 id="manga-title">FOX<br/>THE MANGA.</h1><p>Follow FOX, one chapter at a time.</p><span class="manga-series-count">${chapters.length} ${chapters.length===1?'CHAPTER':'CHAPTERS'} / READ IN ORDER</span>
    ${first>=0?`<button class="hub-button" data-open="${first}">START READING <span aria-hidden="true">↗</span></button>`:'<button class="hub-button" data-action="catalog">VIEW CHAPTERS <span aria-hidden="true">↓</span></button>'}
   </div>
  </section>
  <section class="manga-chapters" id="catalog" aria-labelledby="manga-chapters-title"><header><div><p class="story-kicker">THE STORY SO FAR</p><h2 id="manga-chapters-title">Chapters</h2></div><span>IN READING ORDER</span></header>
   ${chapters.length?`<ol class="manga-chapter-list">${chapters.map((chapter,index)=>{
    const ready=!!chapter.asset||!!chapter.pages?.length;
    return `<li class="manga-chapter" data-chapter-number="${chapter.number}"><span class="manga-chapter-number" aria-hidden="true">${String(chapter.number).padStart(2,'0')}</span><div class="manga-chapter-info"><h3>Chapter ${chapter.number}</h3><b>${esc(chapter.title)}</b>${chapter.description?`<p>${esc(chapter.description)}</p>`:''}${ready?`<span>${chapter.pages?.length?`${chapter.pages.length} ${chapter.pages.length===1?'PAGE':'PAGES'}`:'READY TO READ'}</span>`:''}</div>${ready?`<button class="manga-read-button" data-open="${index}" aria-label="Read chapter ${chapter.number}: ${esc(chapter.title)}">READ CHAPTER <span aria-hidden="true">↗</span></button>`:'<span class="manga-chapter-pending">COMING SOON</span>'}</li>`;
   }).join('')}</ol>`:'<p class="manga-empty">The first chapter is on its way. Come back here when it’s released.</p>'}
  </section>
 </div>`;
}
