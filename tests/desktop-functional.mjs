import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {makeFixture,openFixture,ready,pageIds,pageNames,card,target,chip,trayTile,writes,setZoom,select,settingsPanel,switchBook,currentState,uid,photoId,BOOK,OTHER,P1,P2,P3,F1,F2,EXTERNAL} from './desktop-fixture.mjs';
import {createApp} from '../server.mjs';

let browser;
before(async()=>{browser=await chromium.launch();});
after(async()=>{await browser?.close();});
const A=photoId(0),B=photoId(1),C=photoId(2),D=photoId(3);
const run=(name,options,fn)=>test(name,{timeout:120000},async()=>{
  const fixture=await makeFixture(createApp,options);
  let session;
  try{session=await openFixture(browser,fixture);await fn(session.page,fixture);}
  finally{try{await session?.close();}finally{await fixture.close();}}
});
const member=(f,tag,id)=>f.members.get(tag)?.has(id)===true;
const stateReady=async(page,fn,arg)=>{await page.waitForFunction(fn,arg);await ready(page);};
async function expectToast(page,pattern){
  await page.waitForFunction(p=>!document.getElementById('toast').hidden&&new RegExp(p).test(document.getElementById('toast').textContent),pattern.source);
}
async function expectPreview(page,id){
  await page.waitForFunction(id=>document.getElementById('preview').open&&document.getElementById('previewImage').src.includes('/'+id+'?'),id);
}
async function expectChip(page,id,tag,exists){
  await stateReady(page,({id,tag,exists})=>!!document.querySelector(`.photo[data-id="${id}"] .chip-remove[data-tag-id="${tag}"]`)===exists,{id,tag,exists});
}
async function accept(page,action,text){
  page.once('dialog',d=>text===undefined?d.accept():d.accept(text));
  await action();
}
async function reject(page,action){page.once('dialog',d=>d.dismiss());await action();}
async function expectOrder(page,ids){await page.waitForFunction(ids=>JSON.stringify([...document.querySelectorAll('#pages .page-button')].map(n=>n.id.slice(5)))===JSON.stringify(ids),ids);}
const searchCount=f=>f.calls.filter(c=>c.path==='/api/search/metadata'&&!c.body.tagIds).length;

run('Desktop: vollständige Bilder, mehrspaltige Ziele, Settings, adaptive Auflösung und exakte Zoomspalten',{pageCount:42,photoCount:36},async(page,f)=>{
  assert.equal(await page.locator('#settingsPanel').isVisible(),false);
  assert.equal(await page.locator('#pageTray').isVisible(),false);
  const layout=await page.evaluate(()=>{
    const s=document.getElementById('sidebar').getBoundingClientRect(),w=document.getElementById('workspace').getBoundingClientRect(),p=document.getElementById('pages');
    return {left:s.x,right:s.right,workspace:w.x,top:w.y,height:w.height,windowHeight:innerHeight,columns:getComputedStyle(p).gridTemplateColumns.split(' ').length,overflow:p.scrollHeight-p.clientHeight,formLast:p.lastElementChild.id};
  });
  assert.equal(layout.left,0);assert(Math.abs(layout.right-layout.workspace)<2);assert.equal(layout.top,0);
  assert(layout.height>=layout.windowHeight-2);assert(layout.columns>=2);assert(layout.overflow<=2);assert.equal(layout.formLast,'quickPageForm');
  assert.equal((await pageIds(page)).length,42);
  await settingsPanel(page);assert(await page.locator('#settingsPanel').isVisible());
  await page.keyboard.press('Escape');assert.equal(await page.locator('#settingsPanel').isVisible(),false);
  for(const zoom of [12,1,6]){
    await setZoom(page,zoom);
    await page.waitForFunction(n=>getComputedStyle(document.querySelector('.photo-grid')).gridTemplateColumns.split(' ').length===n,zoom);
    const img=card(page,A).locator('img');
    assert.equal(await img.evaluate(n=>getComputedStyle(n).objectFit),'contain');
    const size=zoom===1?'preview':'thumbnail';
    await page.waitForFunction(({id,size})=>document.querySelector(`.photo[data-id="${id}"] img`).src.endsWith('size='+size),{id:A,size});
  }
  assert.equal(await card(page,A).locator('img').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 255, 255)');
  for(const id of [A,B,C]){
    const shape=await card(page,id).locator('img').evaluate(async n=>{await n.decode();return n.naturalWidth/n.naturalHeight;});
    if(id===A)assert(shape<1);else if(id===B)assert(shape>1);else assert(shape>=3);
  }
  await select(page,P1);assert(await page.locator('#pageTray').isVisible());
  assert.equal(await target(page,P1).locator('.page-count').innerText(),'14');
  await page.locator('#clear').click();assert.equal(await page.locator('#pageTray').isVisible(),false);
  assert.equal(writes(f).length,0);
});

run('Seitenverwaltung: Drag-Sortierung, Tastatur, Schnellanlage, Validierung, Umbenennen, Löschen, Sammelanlage',{pageCount:6,photoCount:36},async(page,f)=>{
  const initial=await pageIds(page);
  await target(page,P3).dragTo(target(page,P1),{targetPosition:{x:16,y:3}});
  const sorted=[P3,P1,P2,...initial.slice(3)];await expectOrder(page,sorted);
  await target(page,P3).focus();await page.keyboard.press('Alt+ArrowDown');
  const reordered=[P1,P3,P2,...initial.slice(3)];await expectOrder(page,reordered);
  await select(page,P1);
  const searches=searchCount(f);
  await page.locator('#quickPageInput').fill('Anreise');await page.locator('#quickPageInput').press('Enter');
  await stateReady(page,()=>[...document.querySelectorAll('.page-name')].some(n=>n.textContent==='Anreise'));
  const added=f.tags.find(t=>t.value===BOOK+'/Anreise').id;
  await expectOrder(page,[...reordered,added]);
  assert.equal(searchCount(f),searches,'Quick create must not reload the timeline');
  await page.waitForFunction(()=>document.activeElement?.id==='quickPageInput');
  assert.equal(await page.locator('#quickPageInput').inputValue(),'');
  assert.equal(await target(page,P1).getAttribute('aria-pressed'),'true');
  const count=writes(f).length;
  await page.locator('#quickPageInput').fill('Anreise');await page.locator('#quickPageInput').press('Enter');
  await expectToast(page,/existiert bereits/);assert.equal(writes(f).length,count);
  await page.locator('#quickPageInput').fill('A/B');await page.locator('#quickPageInput').press('Enter');
  await expectToast(page,/Gültigen Seitennamen/);assert.equal(writes(f).length,count);
  await page.locator('#quickPageInput').fill('');
  await select(page,added);await accept(page,()=>page.locator('#renameSelected').click(),'Anreise neu');
  await stateReady(page,id=>document.querySelector('#page-'+id+' .page-name')?.textContent==='Anreise neu',added);
  assert.equal(f.tags.find(t=>t.id===added).value,BOOK+'/Anreise neu');
  await expectOrder(page,[...reordered,added]);
  await reject(page,()=>page.locator('#deleteSelected').click());assert(f.tags.some(t=>t.id===added));
  await accept(page,()=>page.locator('#deleteSelected').click());
  await stateReady(page,id=>!document.getElementById('page-'+id),added);
  assert(!f.tags.some(t=>t.id===added));assert.equal(f.assets.length,36);
  // Delete an assigned page; original photos and unrelated tags must survive.
  await select(page,P2);assert(member(f,P2,B));assert(member(f,F1,B));
  await accept(page,()=>page.locator('#deleteSelected').click());
  await stateReady(page,id=>!document.getElementById('page-'+id),P2);
  assert(!f.members.has(P2));assert(member(f,F1,B));assert.equal(f.assets.length,36);
  await page.locator('#newPage').click();assert(await page.locator('#createDetails').evaluate(n=>n.open));
  await page.locator('#count').fill('2');await page.locator('#generate').click();
  assert.equal(await page.locator('#names').inputValue(),'Seite 01\nSeite 02');
  await page.locator('#names').fill('Sammel A\nSammel B');await page.locator('#create').click();
  await stateReady(page,()=>[...document.querySelectorAll('.page-name')].some(n=>n.textContent==='Sammel B'));
  assert((await pageNames(page)).includes('Sammel A'));assert((await pageNames(page)).includes('Sammel B'));
  assert.equal(await page.locator('#createDetails').evaluate(n=>n.open),false);
  const saved=await pageIds(page);await page.reload();await ready(page);await expectOrder(page,saved);
});

run('Arbeitsstand: Datum, Zoom, Zielseite, Höhe, Reihenfolge und Scrollanker pro Buch',{pageCount:6,photoCount:130},async(page,f)=>{
  await settingsPanel(page);
  await page.locator('#from').fill('2026-01-02');await page.locator('#to').fill('2026-01-04');
  await page.locator('#apply').click();await ready(page);
  await page.waitForFunction(()=>document.querySelectorAll('.photo').length===72);
  assert.equal(await card(page,photoId(0)).count(),0);
  assert.equal(await card(page,photoId(24)).count(),1);
  const filtered=f.calls.findLast(c=>c.path==='/api/search/metadata'&&!c.body.tagIds);
  assert.equal(filtered.body.takenAfter,'2026-01-01T23:00:00.000Z');assert.equal(filtered.body.takenBefore,'2026-01-04T22:59:59.999Z');
  // Close the overlay before interacting with the covered sidebar.
  await settingsPanel(page,false);
  await select(page,P2);await setZoom(page,6);
  await page.locator('#trayHandle').focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowDown');
  await target(page,P3).focus();await page.keyboard.press('Alt+ArrowUp');
  const order=await pageIds(page);
  assert.equal(order[1],P3);
  await settingsPanel(page,false);
  await page.locator('#timeline').evaluate(n=>{n.scrollTop=780;});
  await page.waitForFunction(({scope,book})=>JSON.parse(localStorage.getItem(`immich-fotobuch:${scope}:${book}`))?.anchor?.page===1&&document.getElementById('timeline').scrollTop>500,{scope:f.config.scope,book:BOOK});
  // Wait for the debounced browser persistence, not just the scroll event.
  const visible=await page.locator('#timeline').evaluate(n=>{const t=n.getBoundingClientRect();return [...n.querySelectorAll('.photo')].find(x=>x.getBoundingClientRect().bottom>t.top&&x.getBoundingClientRect().top<t.bottom)?.dataset.id;});
  await page.waitForFunction(({scope,book,id})=>JSON.parse(localStorage.getItem(`immich-fotobuch:${scope}:${book}`))?.anchor?.id===id,{scope:f.config.scope,book:BOOK,id:visible});
  const saved=await currentState(page,f.config.scope);
  assert.equal(saved.from,'2026-01-02');assert.equal(saved.to,'2026-01-04');assert.equal(saved.selected,P2);assert.equal(saved.zoom,6);assert.equal(saved.trayHeight,200);
  await switchBook(page,OTHER);assert.deepEqual(await pageIds(page),[F1,F2]);
  await settingsPanel(page,false);
  await select(page,F2);await setZoom(page,4);
  await target(page,F2).focus();await page.keyboard.press('Alt+ArrowUp');await expectOrder(page,[F2,F1]);
  await settingsPanel(page);
  await page.locator('#from').fill('2026-01-03');await page.locator('#to').fill('2026-01-03');await page.locator('#apply').click();await ready(page);
  await page.waitForFunction(()=>document.querySelectorAll('.photo').length===24);
  await switchBook(page,BOOK);await expectOrder(page,order);
  assert.equal(await page.locator('#from').inputValue(),saved.from);assert.equal(await page.locator('#to').inputValue(),saved.to);
  assert.equal(await page.locator('#zoom').inputValue(),'6');assert.equal(await target(page,P2).getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#trayHandle').getAttribute('aria-valuenow'),'200');
  const offset=await card(page,saved.anchor.id).evaluate(n=>n.getBoundingClientRect().top-document.getElementById('timeline').getBoundingClientRect().top);
  assert(Math.abs(offset-saved.anchor.offset)<=5,`Saved anchor shifted: ${offset} vs ${saved.anchor.offset}`);
  await page.reload();await ready(page);await expectOrder(page,order);
  assert.equal(await target(page,P2).getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#zoom').inputValue(),'6');
  await switchBook(page,OTHER);await expectOrder(page,[F2,F1]);
  assert.equal(await page.locator('#from').inputValue(),'2026-01-03');assert.equal(await page.locator('#zoom').inputValue(),'4');
  assert.equal(await target(page,F2).getAttribute('aria-pressed'),'true');
  await page.locator('#from').fill('2026-02-01');await page.locator('#to').fill('2026-01-01');await page.locator('#apply').click();
  await expectToast(page,/Von-Datum/);
  await page.locator('#from').fill('2026-02-01');await page.locator('#to').fill('2026-02-02');await page.locator('#apply').click();await ready(page);
  await page.locator('#empty').waitFor({state:'visible'});assert.equal(await page.locator('.photo').count(),0);
});

run('Zielseitenleiste: echtes Resize-Handle, Bildauflösung, horizontales Rad/Keyboard und Seitenposition',{pageCount:6,photoCount:36},async(page,f)=>{
  await select(page,P1);const tray=page.locator('#pageTray'),photos=page.locator('#trayPhotos');
  const original=await tray.boundingBox(),handle=await page.locator('#trayHandle').boundingBox();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);
  await page.mouse.down();await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2+170,{steps:10});await page.mouse.up();
  await page.waitForFunction(h=>document.getElementById('pageTray').getBoundingClientRect().height>=h+165,original.height);
  await page.waitForFunction(()=>document.querySelector('#trayPhotos img').src.endsWith('size=preview'));
  assert(await photos.evaluate(n=>n.scrollWidth>n.clientWidth));
  assert.equal(await photos.evaluate(n=>getComputedStyle(n).overflowX),'scroll');
  const top=await page.locator('#timeline').evaluate(n=>n.scrollTop);
  await photos.hover();await page.mouse.wheel(0,480);await page.waitForFunction(()=>document.getElementById('trayPhotos').scrollLeft>100);
  assert.equal(await page.locator('#timeline').evaluate(n=>n.scrollTop),top);
  await photos.focus();await page.keyboard.press('End');
  await page.waitForFunction(()=>{const n=document.getElementById('trayPhotos');return Math.abs(n.scrollLeft-(n.scrollWidth-n.clientWidth))<2;});
  await page.keyboard.press('Home');await page.waitForFunction(()=>document.getElementById('trayPhotos').scrollLeft===0);
  await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.getElementById('trayPhotos').scrollLeft>=63);
  const x=await photos.evaluate(n=>n.scrollLeft);
  await select(page,P2);assert.equal(await photos.evaluate(n=>n.scrollLeft),0);
  await select(page,P1);assert(Math.abs(await photos.evaluate(n=>n.scrollLeft)-x)<=2);
  if(await page.locator('#trayScroll').isVisible()){
    await page.locator('#trayScroll').fill('0');await page.waitForFunction(()=>document.getElementById('trayPhotos').scrollLeft===0);
  }
  await trayTile(page,A).locator('.tray-remove').click();await ready(page);await expectChip(page,A,P1,false);
  assert(!member(f,P1,A));assert(member(f,EXTERNAL,A));assert.equal(await target(page,P1).locator('.page-count').innerText(),'13');
  await page.locator('#trayHandle').focus();await page.keyboard.press('Home');
  await page.waitForFunction(()=>document.getElementById('trayHandle').getAttribute('aria-valuenow')==='86');
  await page.waitForFunction(()=>document.querySelector('#trayPhotos img').src.endsWith('size=thumbnail'));
});

run('Alle Desktop-Drop-Richtungen, Mehrfachwarnung, Verschieben, X-Schaltflächen und unveränderte Originale',{pageCount:6,photoCount:12,seed:false},async(page,f)=>{
  // The initial UI is empty; assign explicitly using only public UI gestures.
  await select(page,P1);
  await card(page,A).locator('.photo-image').dragTo(target(page,P1));await expectChip(page,A,P1,true);
  await target(page,P2).dragTo(card(page,B).locator('.photo-image'));await expectChip(page,B,P2,true);
  await card(page,C).locator('.photo-image').dragTo(page.locator('#trayPhotos'));await expectChip(page,C,P1,true);
  const before=writes(f).length;
  await reject(page,()=>target(page,P2).dragTo(card(page,C).locator('.photo-image')));
  assert.equal(writes(f).length,before);assert(!member(f,P2,C));
  await accept(page,()=>target(page,P2).dragTo(card(page,C).locator('.photo-image')));
  await expectChip(page,C,P2,true);assert(member(f,P1,C));
  await trayTile(page,C).locator('.tray-image').dragTo(target(page,P2));
  await expectChip(page,C,P1,false);assert(member(f,P2,C));
  const moveStart=writes(f).length;
  await trayTile(page,A).locator('.tray-image').dragTo(target(page,P3));await expectChip(page,A,P1,false);assert(member(f,P3,A));
  assert.deepEqual(writes(f).slice(moveStart).map(c=>[c.method,c.path]),[['PUT',`/api/tags/${P3}/assets`],['DELETE',`/api/tags/${P1}/assets`]]);
  await select(page,P3);
  const noDelete=writes(f).length;
  await trayTile(page,A).locator('.tray-image').dragTo(card(page,B).locator('.photo-image'));
  assert.equal(writes(f).length,noDelete);assert(member(f,P3,A));
  await card(page,D).locator('.photo-image').click();await expectPreview(page,D);
  assert.equal(await page.locator('#preview').evaluate(n=>n.matches(':modal')),false);
  await page.locator('#previewImage').dragTo(target(page,P1));await ready(page);assert(member(f,P1,D));await expectPreview(page,D);
  await accept(page,()=>page.locator('#previewImage').dragTo(page.locator('#trayPhotos')));
  await ready(page);assert(member(f,P3,D));await expectPreview(page,D);
  await accept(page,()=>target(page,P2).dragTo(page.locator('#previewImage')));await ready(page);assert(member(f,P2,D));
  assert(await target(page,P1).evaluate(n=>n.classList.contains('preview-used')));
  await page.locator(`#previewTags .chip-remove[data-tag-id="${P1}"]`).click();await ready(page);
  assert(!member(f,P1,D));assert(member(f,P2,D));assert(member(f,P3,D));await expectPreview(page,D);
  await page.keyboard.press('ArrowLeft');await expectPreview(page,C);
  await page.locator('#previewNext').click();await expectPreview(page,D);
  assert.equal(await page.locator('#openImmich').getAttribute('href'),'https://immich.example.test/photos/'+D);
  await page.locator('#previewImage').hover();await page.mouse.wheel(0,-120);await expectPreview(page,C);
  await page.keyboard.press('Escape');await page.locator('#preview').waitFor({state:'hidden'});
  await chip(page,D,P2).click();await expectChip(page,D,P2,false);assert(member(f,P3,D));
  await select(page,P3);await trayTile(page,D).locator('.tray-remove').click();await expectChip(page,D,P3,false);
  assert.equal(f.assets.length,12);assert.equal(await page.locator('.photo').count(),12);
  assert(writes(f).every(c=>c.path.startsWith('/api/tags/')));
});

run('Fehlersicherheit: fehlgeschlagenes Ziel, teilweise Verschiebung, Reload und Entfernen aus offener Vorschau',{pageCount:6,photoCount:12},async(page,f)=>{
  await select(page,P1);
  f.faults.push({method:'PUT',path:`/api/tags/${P3}/assets`});
  const n=writes(f).length;
  await trayTile(page,A).locator('.tray-image').dragTo(target(page,P3));await expectToast(page,/Quellseite wurde nicht entfernt/);await ready(page);
  assert(member(f,P1,A));assert(!member(f,P3,A));assert.deepEqual(writes(f).slice(n).map(c=>c.method),['PUT']);
  f.faults.push({method:'DELETE',path:`/api/tags/${P1}/assets`});
  await trayTile(page,A).locator('.tray-image').dragTo(target(page,P3));await expectToast(page,/nicht bestätigt/);await ready(page);
  assert(member(f,P1,A));assert(member(f,P3,A));assert(member(f,EXTERNAL,A));
  await page.locator('#refresh').click();await ready(page);await expectChip(page,A,P3,true);
  await trayTile(page,A).locator('.tray-image').click();await expectPreview(page,A);
  await page.locator(`#previewTags .chip-remove[data-tag-id="${P1}"]`).click();await ready(page);await expectPreview(page,A);
  assert(!member(f,P1,A));assert(member(f,P3,A));assert(member(f,EXTERNAL,A));
  await page.keyboard.press('ArrowRight');await expectPreview(page,B);
  await page.keyboard.press('Escape');await page.locator('#preview').waitFor({state:'hidden'});
  assert.equal(f.assets.length,12);
});
