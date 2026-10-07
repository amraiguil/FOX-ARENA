import type {Kind,Media} from './portal-store';
import {esc} from './portal-auth';

/** Both series share the same layout and preserve the indexes used by their viewers. */
export function seriesLibrary(kind:Kind,releases:Media[]):string {
 const manga=kind==='manga',unit=manga?'Chapter':'Episode',units=manga?'Chapters':'Episodes';
 const verb=manga?'READ':'WATCH',order=manga?'READING':'WATCHING',row=manga?'manga-chapter':'anime-episode';
 const ready=(release:Media)=>!!release.asset||(manga&&!!release.pages?.length);
 const first=releases.findIndex(ready),title=manga?'MANGA':'ANIME';
 const cover=manga?'/branding/fox-read-v1.webp':'/branding/fox-watch-v2.webp';
 return `<div class="series-library ${kind}-library">
  <section class="series-header ${kind}-series" aria-labelledby="${kind}-title">
   <div class="series-cover ${kind}-series-cover"><img src="${cover}" alt="FOX: The ${manga?'Manga, featuring FOX, the white owl and PIP':'Anime, featuring FOX and the cast'}" fetchpriority="high"/></div>
   <div class="series-info"><p class="story-kicker">FOX ORIGINAL / ${title}</p><h1 id="${kind}-title">FOX<br/>THE ${title}.</h1><p>Follow FOX, one ${unit.toLowerCase()} at a time.</p><span class="series-count">${releases.length} ${releases.length===1?unit.toUpperCase():units.toUpperCase()} / ${verb} IN ORDER</span>
    ${first>=0?`<button class="hub-button" data-open="${first}">START ${order} <span aria-hidden="true">${manga?'↗':'▷'}</span></button>`:`<button class="hub-button" data-action="catalog">VIEW ${units.toUpperCase()} <span aria-hidden="true">↓</span></button>`}
   </div>
  </section>
  <section class="series-releases ${manga?'manga-chapters':'anime-episodes'}" id="catalog" aria-labelledby="${kind}-releases-title"><header><div><p class="story-kicker">THE STORY SO FAR</p><h2 id="${kind}-releases-title">${units}</h2></div><span>IN ${order} ORDER</span></header>
   ${releases.length?`<ol class="series-release-list">${releases.map((release,index)=>{
    const available=ready(release);
    return `<li class="series-release ${row}" data-${unit.toLowerCase()}-number="${release.number}"><span class="series-release-number" aria-hidden="true">${String(release.number).padStart(2,'0')}</span><div class="series-release-info"><h3>${unit} ${release.number}</h3><b>${esc(release.title)}</b>${release.description?`<p>${esc(release.description)}</p>`:''}${available?`<span>${manga&&release.pages?.length?`${release.pages.length} ${release.pages.length===1?'PAGE':'PAGES'}`:`READY TO ${verb}`}</span>`:''}</div>${available?`<button class="series-open-button" data-open="${index}" aria-label="${manga?'Read':'Watch'} ${unit.toLowerCase()} ${release.number}: ${esc(release.title)}">${verb} ${unit.toUpperCase()} <span aria-hidden="true">${manga?'↗':'▷'}</span></button>`:`<span class="series-release-pending ${row}-pending">COMING SOON</span>`}</li>`;
   }).join('')}</ol>`:`<p class="series-empty ${kind}-empty">The first ${unit.toLowerCase()} is on its way. Come back here when it’s released.</p>`}
  </section>
 </div>`;
}
