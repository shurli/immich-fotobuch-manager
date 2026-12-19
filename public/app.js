import {photoImageSize,dropAssignment,pageOrderStorageKey,reconcilePageOrder,movePage,fitPageGrid,clampTrayHeight,orderedTimelineAssets,previewNeighbor,quickPageName,trayWheelDelta,trayPhotoWidth,timelineLoadCandidate,movePageMembership} from './interaction.mjs';
import {SharedBooks,sharedProgress,localBookPrefixes,scaledAnchorOffset} from './books.mjs';
const $=id=>document.getElementById(id);
const mobileView=()=>window.matchMedia('(max-width:720px), (pointer:coarse) and (max-width:1024px)').matches;
const timeline=$('timeline'), photoPages=$('photoPages');
let config, prefix, from='', to='', selected=null, pages=[], memberships=new Map(), ready=false;
let loaded=new Map(), cards=new Map(), generation=0, loading=false, changing=false, saving=false, initialized=false;
let pending=new Set(), saveTimer, toastTimer, nextPage=null;
let loadingOlder=false, autoLoadFrame=0, lastTimelineTop=0;
const timelineRetryAfter=new Map();
let zoom=mobileView()?2:5, drag=null;
let sharedReady=false,mobileManage=false,mobileAssignmentId=null,lastMobileView=mobileView(),desktopZoom=5,mobileZoom=2;
let timelineImageSize='thumbnail', qualityTimer;
let trayHeight=160, settingsOpen=false, layoutFrame=0, trayResize=null, previewState=null, previewBusy=false;
let reviewState=null;
let trayScrollKey=null;const trayScrollPositions=new Map();
const key=()=>`immich-fotobuch:${config.scope}:${prefix}`;
const prefixKey=()=>`immich-fotobuch:${config.scope}:last-prefix`;
function read(key){try{return JSON.parse(localStorage.getItem(key));}catch{return null;}}
function write(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{if(!saving){saving=true;notify('Browser-Speicher nicht verfügbar; Wiederaufnahme wird nicht gespeichert.');}}}
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function status(message){$('status').textContent=message;}
function notify(message){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,5000);}
async function request(path,method='GET',body,options={}){const r=await fetch(path,{method,headers:body?{'Content-Type':'application/json','x-fotobuch-action':'1'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store',keepalive:!!options.keepalive});let d;try{d=await r.json();}catch{throw new Error(`HTTP ${r.status}: ungültige Serverantwort`);}if(!r.ok)throw new Error(d.error||`HTTP ${r.status}`);return d;}
const sharedBooks=new SharedBooks(request,notify);
function updateBookOptions(list){
  const values=[...new Set([...list,...(prefix?[prefix]:[])])].sort((a,b)=>a.localeCompare(b,'de',{numeric:true}));
  $('bookOptions').replaceChildren(...values.map(value=>{const option=el('option');option.value=value;return option;}));
  $('mobileBooks').replaceChildren(el('option','','Fotobuch auswählen …'),...values.map(value=>{const option=el('option','',value);option.value=value;return option;}));
  $('mobileBooks').value=values.includes(prefix)?prefix:'Fotobuch auswählen …';
}
async function refreshBookOptions(){
  try{updateBookOptions(await sharedBooks.list());}
  catch(error){notify('Fotobücher konnten nicht vom Server geladen werden: '+error.message);}
}
function localBookSeed(p,state){
  const order=read(pageOrderStorageKey(config.scope,p));
  const result={};
  if(Array.isArray(order))result.order=order;
  if(state&&typeof state.from==='string'&&typeof state.to==='string')result.progress=sharedProgress(state);
  return result;
}
async function migrateLocalBooks(){
  try{
    const existing=new Set(await sharedBooks.list());
    for(const p of localBookPrefixes(localStorage,config.scope)){
      if(existing.has(p)||p===prefix)continue;
      try{
        const normalized=normalizePrefix(p);
        if(normalized!==p)continue;
        await sharedBooks.open(p,localBookSeed(p,read(`immich-fotobuch:${config.scope}:${p}`)));
      }catch(error){notify('Ein lokales Fotobuch konnte nicht übernommen werden: '+error.message);}
    }
  }catch(error){notify('Server-Fotobuchliste momentan nicht erreichbar: '+error.message);}
}
function normalizePrefix(p){const v=p.trim().replace(/\/+$/,'');if(!v||v.split('/').some(s=>!s.trim()||s!==s.trim()))throw new Error('Bitte gültiges Präfix angeben, z. B. Fotobuch/2026.');return v;}
function query(includePrefix=false){const q=new URLSearchParams();if(includePrefix)q.set('prefix',prefix);if(from){const start=new Date(`${from}T00:00:00`);q.set('after',start.toISOString());}if(to){const end=new Date(`${to}T00:00:00`);end.setDate(end.getDate()+1);end.setMilliseconds(-1);q.set('before',end.toISOString());}return q;}
function anchor(){const v=timeline.getBoundingClientRect();for(const section of photoPages.children){if(section.getBoundingClientRect().bottom<=v.top)continue;for(const card of section.querySelectorAll('.photo')){const r=card.getBoundingClientRect();if(r.bottom>v.top&&r.top<v.bottom)return {id:card.dataset.id,page:Number(section.dataset.page),offset:r.top-v.top};}}return null;}
function progressFor(state){
  const height=state.anchor?cards.get(state.anchor.id)?.node.getBoundingClientRect().height:null;
  return sharedProgress(state,height);
}
function persist(sync=true){
  if(!config||!initialized||changing)return;
  write(prefixKey(),prefix);
  const previous=read(key())||{};
  if(mobileView())mobileZoom=zoom;else desktopZoom=zoom;
  const state={from,to,selected,zoom:mobileView()?(previous.zoom??desktopZoom):zoom,mobileZoom:mobileView()?zoom:(previous.mobileZoom??mobileZoom),trayHeight,anchor:anchor()||((previous.from===from&&previous.to===to)?previous.anchor:null)||null};
  write(key(),state);
  if(sync&&ready&&sharedReady)sharedBooks.progress(prefix,progressFor(state));
  return state;
}
function savePageOrder(){
  const order=pages.map(page=>page.id);write(pageOrderKey(),order);
  if(sharedReady)sharedBooks.order(prefix,order);
}
function restorePosition(a){if(!a)return;const card=cards.get(a.id)?.node;if(card){timeline.scrollTop+=card.getBoundingClientRect().top-timeline.getBoundingClientRect().top-scaledAnchorOffset(a,card.getBoundingClientRect().height);}else notify('Letztes Foto nicht gefunden; Timeline am gespeicherten Abschnitt geöffnet.');}
function assigned(id){return memberships.get(id)||new Set();}
function updateQuickPageControls(){
  const blocked=!config||!ready||changing||pending.size>0;
  $('quickPageInput').disabled=blocked;
  $('quickPageAdd').disabled=blocked||!$('quickPageInput').value.trim();
}
function focusQuickPage(){
  const input=$('quickPageInput');
  if(!input.disabled){
    input.focus({preventScroll:true});
    input.scrollIntoView({block:'nearest',inline:'nearest'});
  }
}
async function createQuickPage(e){
  e.preventDefault();
  if(!ready||changing||pending.size)return;
  const input=$('quickPageInput'),name=quickPageName(input.value);
  if(!name){notify('Gültigen Seitennamen ohne / eingeben.');input.focus();return;}
  if($('prefix').value.trim().replace(/\/+$/,'')!==prefix){notify('Bitte das geänderte Tag-Präfix zuerst anwenden.');return;}
  const existing=pages.find(page=>page.name===name);
  if(existing){notify('Diese Seite existiert bereits.');input.select();return;}
  const before=anchor(),previousIds=pages.map(page=>page.id);
  setBusy(true);refreshCards();
  let created=false;
  try{
    await sharedBooks.flush();
    const incoming=await request('/api/pages','POST',{prefix,names:[name]});
    if(!Array.isArray(incoming)||!incoming.some(page=>page.name===name))throw new Error('Immich hat die neue Seite nicht bestätigt.');
    // Preserve even a previously alphabetical order, then append newly seen tags.
    pages=reconcilePageOrder(incoming,previousIds);
    savePageOrder();
    const valid=new Set(pages.map(page=>page.id));
    for(const [id,set] of memberships){
      for(const tagId of set)if(!valid.has(tagId))set.delete(tagId);
      if(!set.size)memberships.delete(id);
    }
    if(!valid.has(selected))selected=null;
    created=true;input.value='';
    // Query only newly discovered tags; do not reload the timeline or all memberships.
    const newIds=pages.filter(page=>!previousIds.includes(page.id)).map(page=>page.id);
    if(newIds.length){
      const params=query(true);
      for(const id of newIds)params.append('tagId',id);
      const result=await request(`/api/memberships?${params}`);
      for(const row of result)for(const id of row.assetIds){
        if(!memberships.has(id))memberships.set(id,new Set());
        memberships.get(id).add(row.tagId);
      }
    }
    status(`${pages.length} Seiten · bereit`);
    notify(`Seite „${name}“ angelegt.`);
  }catch(err){
    if(created){ready=false;status('Seite angelegt · Zuordnungen bitte neu laden');notify('Seite angelegt, Zuordnungen konnten nicht vollständig geladen werden. Bitte neu laden.');}
    else notify(`${err.message} – bitte bei unklarem Status neu laden.`);
  }finally{
    setBusy(false);refreshCards();if(before)restorePosition(before);persist();
    requestAnimationFrame(focusQuickPage);
  }
}
$('quickPageInput').addEventListener('input',updateQuickPageControls);
$('quickPageForm').addEventListener('submit',createQuickPage);
function settingsKey(){return 'immich-fotobuch-settings:'+config.scope;}
function toggleSettings(open=!settingsOpen,save=true){
  settingsOpen=!!open;$('settingsPanel').hidden=!settingsOpen;
  $('settingsToggle').setAttribute('aria-expanded',String(settingsOpen));
  document.body.classList.toggle('mobile-settings',settingsOpen&&mobileView());
  if(config&&save&&!mobileView())write(settingsKey(),settingsOpen);
  if(config&&settingsOpen)refreshBookOptions();
}
function setMobileManage(open){
  mobileManage=!!open;document.body.classList.toggle('mobile-manage',mobileManage&&mobileView());
  if(!open&&mobileView())toggleSettings(false,false);
  if(open){renderPages();layoutPages();}
}
$('mobileManageButton').onclick=()=>setMobileManage(true);
$('mobileManageClose').onclick=()=>setMobileManage(false);
$('mobileBookButton').onclick=()=>toggleSettings(true,false);
$('mobileColumns').onclick=()=>zoomTo(zoom===1?2:1);
$('mobileBooks').onchange=()=>{
  const value=$('mobileBooks').value;
  if(!value||value==='Fotobuch auswählen …')return;
  $('prefix').value=value;applyFilters();
};
// Desktop keeps its original prefix input; native suggestions appear on focus.
$('prefix').addEventListener('focus',()=>{$('prefix').setAttribute('list','bookOptions');if(config)refreshBookOptions();});
$('prefix').addEventListener('blur',()=>$('prefix').removeAttribute('list'));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('review').open&&mobileView()&&mobileManage&&!settingsOpen&&!$('preview').open&&!$('mobileAssign').open)setMobileManage(false);});
$('settingsToggle').onclick=()=>toggleSettings();
$('closeSettings').onclick=()=>toggleSettings(false);
$('newPage').onclick=()=>{toggleSettings(true);$('createDetails').open=true;$('names').focus();};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('review').open&&!$('preview').open&&settingsOpen){toggleSettings(false);$('settingsToggle').focus();}});
function layoutPages(){
  const root=$('pages'),main=$('mainLayout'),mobile=mobileView();
  if(mobile){root.style.gridTemplateRows='';root.style.gridTemplateColumns='';root.dataset.overflow='false';return;}
  if(!root.clientHeight||!main.clientWidth)return;
  const fit=fitPageGrid(pages.length+1,root.clientHeight,main.clientWidth,mobile);
  main.style.setProperty('--sidebar-width',fit.sidebarWidth+'px');
  root.style.gridTemplateRows=`repeat(${fit.rows},${fit.rowHeight}px)`;
  root.style.gridTemplateColumns=`repeat(${fit.cols},minmax(0,1fr))`;
  root.dataset.overflow=String(fit.overflow);
}
function scheduleLayout(){
  if(layoutFrame)return;
  layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;layoutPages();applyTrayHeight(false);schedulePhotoQuality();scheduleTimelineLoad();});
}
function syncTrayScroll(){
  const root=$('trayPhotos'),slider=$('trayScroll');
  const max=Math.max(0,root.scrollWidth-root.clientWidth);
  slider.max=String(max);slider.value=String(Math.max(0,Math.min(max,root.scrollLeft)));
  slider.disabled=max<1;
  slider.setAttribute('aria-valuetext',max?Math.round(Number(slider.value)/max*100)+' %':'Alle Fotos sichtbar');
}
function sizeTrayPhotos(){
  const tray=$('pageTray'),root=$('trayPhotos');
  if(tray.hidden||!root.clientHeight)return;
  // Overlay scrollbars on macOS and similar platforms may disappear. In that
  // case show a permanent, synchronized horizontal range control instead.
  tray.dataset.overlayScrollbar=String(root.offsetHeight-root.clientHeight<2);
  const width=trayPhotoWidth(root.clientHeight);
  root.style.setProperty('--tray-tile-width',width+'px');
  syncTrayScroll();
}
const trayPhotos=$('trayPhotos');
trayPhotos.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey||!e.cancelable||trayPhotos.scrollWidth<=trayPhotos.clientWidth)return;
  const delta=trayWheelDelta(e.deltaX,e.deltaY,e.deltaMode,trayPhotos.clientWidth);
  if(!delta)return;
  e.preventDefault();trayPhotos.scrollLeft+=delta;
},{passive:false});
trayPhotos.addEventListener('scroll',syncTrayScroll,{passive:true});
$('trayScroll').addEventListener('input',()=>{trayPhotos.scrollLeft=Number($('trayScroll').value);});
trayPhotos.addEventListener('keydown',e=>{
  if(e.target!==trayPhotos||e.altKey||e.ctrlKey||e.metaKey)return;
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))return;
  e.preventDefault();
  const max=Math.max(0,trayPhotos.scrollWidth-trayPhotos.clientWidth);
  if(e.key==='Home')trayPhotos.scrollLeft=0;
  else if(e.key==='End')trayPhotos.scrollLeft=max;
  else{
    const direction=['ArrowLeft','ArrowUp','PageUp'].includes(e.key)?-1:1;
    const step=e.key.startsWith('Page')?trayPhotos.clientWidth:64;
    trayPhotos.scrollLeft+=step*direction;
  }
});
function applyTrayHeight(save=false,at=null){
  const workspace=$('workspace');
  const max=clampTrayHeight(700,workspace.clientHeight);
  const actual=clampTrayHeight(trayHeight,workspace.clientHeight);
  $('pageTray').style.height=actual+'px';sizeTrayPhotos();
  const handle=$('trayHandle');
  handle.setAttribute('aria-valuemax',String(max));handle.setAttribute('aria-valuenow',String(actual));
  if(at)restorePosition(at);
  if(save)persist();
}
function setTrayHeight(value,at=null,save=true){
  trayHeight=clampTrayHeight(value,$('workspace').clientHeight);
  applyTrayHeight(save,at);
  schedulePhotoQuality();
}
const trayHandle=$('trayHandle');
trayHandle.addEventListener('pointerdown',e=>{
  if(e.button!==0||trayResize)return;
  e.preventDefault();
  trayResize={id:e.pointerId,y:e.clientY,height:$('pageTray').getBoundingClientRect().height,anchor:anchor()};
  trayHandle.setPointerCapture(e.pointerId);document.body.classList.add('resizing-tray');
});
trayHandle.addEventListener('pointermove',e=>{
  if(!trayResize||trayResize.id!==e.pointerId)return;
  setTrayHeight(trayResize.height+e.clientY-trayResize.y,trayResize.anchor,false);
});
function endTrayResize(e){
  if(!trayResize||trayResize.id!==e.pointerId)return;
  trayResize=null;document.body.classList.remove('resizing-tray');persist();
}
for(const type of ['pointerup','pointercancel','lostpointercapture'])trayHandle.addEventListener(type,endTrayResize);
trayHandle.addEventListener('keydown',e=>{
  if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault();
  const h=$('pageTray').getBoundingClientRect().height,step=e.shiftKey?50:20;
  const value=e.key==='Home'?86:e.key==='End'?700:h+(e.key==='ArrowDown'?step:-step);
  setTrayHeight(value,anchor());
});
$('renameSelected').onclick=()=>{const page=pages.find(p=>p.id===selected);if(page)editPage(page);};
$('deleteSelected').onclick=()=>{const page=pages.find(p=>p.id===selected);if(page)editPage(page,true);};

function pageOrderKey(){return pageOrderStorageKey(config.scope,prefix);}
function setPages(incoming){
  if(sharedReady){pages=incoming;write(pageOrderKey(),pages.map(page=>page.id));return;}
  const saved=read(pageOrderKey());
  pages=reconcilePageOrder(incoming,saved);
  // Only maintain a custom order after it has actually been created.
  if(Array.isArray(saved)){
    const ids=pages.map(page=>page.id);
    if(JSON.stringify(ids)!==JSON.stringify(saved))write(pageOrderKey(),ids);
  }
}
function reorderPages(sourceId,targetId,position,focus=false){
  if(changing||!ready||pending.size)return;
  const reordered=movePage(pages,sourceId,targetId,position);
  if(reordered===pages)return;
  const before=anchor();
  pages=reordered;savePageOrder();
  renderPages();refreshCards();if(before)restorePosition(before);persist();
  if(focus)document.getElementById('page-'+sourceId)?.focus({preventScroll:true});
}
function sortPosition(row,e){
  const bounds=row.getBoundingClientRect();
  return e.clientY<bounds.top+bounds.height/2?'before':'after';
}
function clearSortMarks(){
  document.querySelectorAll('.sort-before,.sort-after').forEach(node=>node.classList.remove('sort-before','sort-after'));
}
function pageOrderTarget(row,pageId){
  const accepts=()=>drag?.kind==='page'&&drag.gen===generation&&drag.pageId!==pageId&&ready&&!changing&&!pending.size;
  row.addEventListener('dragover',e=>{
    if(!accepts()){if(drag?.kind==='page')clearSortMarks();return;}
    e.preventDefault();e.stopPropagation();if(e.dataTransfer)e.dataTransfer.dropEffect='move';
    clearSortMarks();row.classList.add('sort-'+sortPosition(row,e));
  });
  row.addEventListener('dragleave',e=>{
    if(!e.relatedTarget||!row.contains(e.relatedTarget))row.classList.remove('sort-before','sort-after');
  });
  row.addEventListener('drop',e=>{
    if(!accepts())return;
    e.preventDefault();e.stopPropagation();
    const sourceId=drag.pageId,position=sortPosition(row,e);
    endDrag();reorderPages(sourceId,pageId,position);
  });
}
function sortWithKeyboard(e,page){
  if(!e.altKey||!['ArrowUp','ArrowDown'].includes(e.key))return;
  e.preventDefault();
  const index=pages.findIndex(p=>p.id===page.id),up=e.key==='ArrowUp';
  const neighbor=pages[index+(up?-1:1)];
  if(neighbor)reorderPages(page.id,neighbor.id,up?'before':'after',true);
}
function updateTimelineImage(img,id,size=timelineImageSize){
  if(img.dataset.size===size)return;
  img.dataset.size=size;img.src=`/api/thumbnail/${id}?size=${size}`;
}
function syncPhotoQuality(){
  timelineImageSize=photoImageSize(photoPages.clientWidth,zoom,window.devicePixelRatio||1);
  for(const [id,card] of cards)updateTimelineImage(card.img,id);
  const traySize=photoImageSize(trayPhotoWidth($('trayPhotos').clientHeight),1,window.devicePixelRatio||1,0);
  for(const img of $('trayPhotos').querySelectorAll('img[data-asset-id]'))updateTimelineImage(img,img.dataset.assetId,traySize);
}
function schedulePhotoQuality(){
  clearTimeout(qualityTimer);qualityTimer=setTimeout(syncPhotoQuality,120);
}
function zoomTo(value,keepPosition=true){
  const before=keepPosition?anchor():null;
  const n=Number(value),max=mobileView()?2:12;zoom=Number.isInteger(n)?Math.max(1,Math.min(max,n)):mobileView()?2:5;
  $('mobileColumns').textContent=zoom===1?'1 Spalte':'2 Spalten';
  photoPages.dataset.cols=String(zoom);$('zoom').value=String(zoom);$('zoomValue').textContent=String(zoom);
  if(before)restorePosition(before);
  if(keepPosition){schedulePhotoQuality();persist();maybeMore();}else syncPhotoQuality();
}
function endDrag(){
  drag=null;document.body.classList.remove('dragging-photo','dragging-page-label');
  document.querySelectorAll('.drop-active').forEach(n=>n.classList.remove('drop-active'));
  clearSortMarks();
}
function startDrag(e,id,source=null){
  if(mobileView()||changing||!ready||pending.size||!e.dataTransfer||(source&&!assigned(id).has(source))){e.preventDefault();return;}
  drag={kind:'photo',id,source,gen:generation};
  e.dataTransfer.effectAllowed=source?'move':'copy';
  e.dataTransfer.setData('application/x-immich-fotobuch-photo',JSON.stringify({id,source}));
  e.dataTransfer.setData('text/plain',id);
  document.body.classList.add('dragging-photo');
}
function startPageDrag(e,page){
  if(mobileView()||changing||!ready||pending.size||!e.dataTransfer){e.preventDefault();return;}
  drag={kind:'page',pageId:page.id,gen:generation};
  e.dataTransfer.effectAllowed='copyMove';
  e.dataTransfer.setData('application/x-immich-fotobuch-page',page.id);
  e.dataTransfer.setData('text/plain',page.name);
  document.body.classList.add('dragging-page-label');
}
function assignmentTarget(node,getTarget,effect){
  dragTarget(node,d=>!!dropAssignment(d,getTarget(),assigned),d=>{
    const action=dropAssignment(d,getTarget(),assigned);
    if(action)changeAssignment(action.id,action.tagId,action.remove,action.sourceTagId);
  },d=>d.kind==='photo'&&d.source?'move':effect);
}
function dragTarget(node,accept,handle,effect){
  node.addEventListener('dragover',e=>{
    if(!drag||drag.gen!==generation||!accept(drag)||changing||!ready||pending.size)return;
    e.preventDefault();e.stopPropagation();if(e.dataTransfer)e.dataTransfer.dropEffect=typeof effect==='function'?effect(drag):effect;if(drag.kind==='page')clearSortMarks();node.classList.add('drop-active');
  });
  node.addEventListener('dragleave',e=>{if(!node.contains(e.relatedTarget))node.classList.remove('drop-active');});
  node.addEventListener('drop',e=>{
    if(!drag||drag.gen!==generation||!accept(drag)||changing||!ready||pending.size)return;
    e.preventDefault();e.stopPropagation();const item=drag;endDrag();handle(item);
  });
}
function selectPage(id){
  if(changing||pending.size)return;const before=anchor();selected=id;renderPages();refreshCards();if(before)restorePosition(before);persist();
}
function renderTray(){
  const target=pages.find(p=>p.id===selected),root=$('trayPhotos'),tray=$('pageTray');
  if(trayScrollKey&&root.querySelector('.tray-tile'))trayScrollPositions.set(trayScrollKey,root.scrollLeft);
  trayScrollKey=target?JSON.stringify([prefix,target.id]):null;
  if(!target){tray.hidden=true;root.replaceChildren();return;}
  tray.hidden=false;applyTrayHeight(false);
  const ids=[];for(const [id,set] of memberships)if(set.has(target.id))ids.push(id);
  $('trayTitle').textContent=`${target.name} · ${ready?ids.length:'…'} Fotos`;
  const scroll=trayScrollPositions.get(trayScrollKey)||0;root.replaceChildren();
  if(!ready){root.append(el('span','muted small','Zuordnung wird geladen …'));sizeTrayPhotos();return;}
  if(!ids.length){root.append(el('span','muted small','Noch keine Fotos – ziehe ein Foto aus der Timeline hierher.'));sizeTrayPhotos();return;}
  for(const id of ids){
    const asset=cards.get(id)?.asset||{id,name:'Foto '+id.slice(0,8)};
    const tile=el('div','tray-tile');
    const b=el('button','tray-image');b.type='button';b.title=asset.name+' · Vorschau / auf eine andere Seite ziehen (verschieben)';b.setAttribute('aria-label',asset.name+' in Vorschau öffnen');
    b.draggable=!changing&&!pending.size;b.addEventListener('dragstart',e=>startDrag(e,id,target.id));b.addEventListener('dragend',endDrag);
    b.onclick=()=>showPreview(asset,'tray');const img=el('img');img.dataset.assetId=id;img.alt=asset.name;img.loading='lazy';img.draggable=false;updateTimelineImage(img,id,photoImageSize(trayPhotoWidth(root.clientHeight),1,window.devicePixelRatio||1,0));b.append(img);
    const remove=el('button','tray-remove','×');remove.type='button';remove.title=`Von ${target.name} entfernen`;remove.setAttribute('aria-label',remove.title);remove.disabled=changing||pending.size>0;
    remove.onclick=()=>changeAssignment(id,target.id,true);
    tile.append(b,remove);root.append(tile);
  }
  sizeTrayPhotos();root.scrollLeft=scroll;syncTrayScroll();schedulePhotoQuality();
}
async function editPage(page,remove=false){
  if(changing||pending.size)return;
  let payload={prefix};
  if(remove){
    if(!confirm(`Seite „${page.name}“ wirklich löschen? Alle Zuordnungen zu dieser Seite werden auch außerhalb des gewählten Datumsbereichs entfernt. Die Fotos und ihre anderen Tags bleiben erhalten.`))return;
    payload.confirm=page.value;
  }else{
    const name=prompt('Neuer Seitenname',page.name);if(name===null)return;
    const trimmed=name.trim();if(trimmed===page.name)return;
    if(!trimmed||trimmed.includes('/')||trimmed.length>100)return notify('Gültigen Seitennamen ohne / eingeben.');
    payload.name=trimmed;
  }
  const before=anchor();persist();setBusy(true);refreshCards();
  try{
    await sharedBooks.flush();
    const result=await request(`/api/pages/${page.id}`,remove?'DELETE':'PATCH',payload);setPages(result.pages);
    if(remove){for(const set of memberships.values())set.delete(page.id);if(selected===page.id)selected=null;}
    notify(remove?'Seite gelöscht. Fotos bleiben erhalten.':'Seite umbenannt.');
  }catch(e){notify(`${e.message} – bei unklarem Status bitte neu laden.`);}
  finally{setBusy(false);refreshCards();if(before)restorePosition(before);persist();}
}
assignmentTarget($('pageTray'),()=>({kind:'page',pageId:selected}),'copy');
$('zoom').addEventListener('input',()=>zoomTo($('zoom').value));
if(typeof ResizeObserver==='function'){
  new ResizeObserver(schedulePhotoQuality).observe(photoPages);
  const observer=new ResizeObserver(scheduleLayout);observer.observe($('mainLayout'));observer.observe($('pages'));observer.observe($('workspace'));
  new ResizeObserver(()=>{sizeTrayPhotos();schedulePhotoQuality();}).observe(trayPhotos);
}
window.addEventListener('resize',()=>{
  const mobile=mobileView();
  if(mobile!==lastMobileView){
    if(mobile)desktopZoom=zoom;else mobileZoom=zoom;
    lastMobileView=mobile;zoomTo(mobile?mobileZoom:desktopZoom);
  }
  document.body.classList.toggle('mobile-settings',mobile&&settingsOpen);
  document.body.classList.toggle('mobile-manage',mobile&&mobileManage);
  if(mobile&&zoom>2)zoomTo(2);
  scheduleLayout();refreshCards();
});
window.addEventListener('dragend',endDrag);

function renderPages(){
  const root=$('pages'),scroll=root.scrollTop,quickForm=$('quickPageForm');
  // Keep the form mounted: rerendering target counts must not interrupt typing.
  for(const row of root.querySelectorAll('.page-row'))row.remove();
  const rows=document.createDocumentFragment();
  $('sidebarCount').textContent=String(pages.length);
  $('mobileBookButton').textContent=prefix||'Fotobuch';$('mobileBookButton').title=prefix||'Fotobuch auswählen';
  $('mobileManageButton').disabled=changing;
  updateReviewEntry();
  const counts=new Map();for(const set of memberships.values())for(const id of set)counts.set(id,(counts.get(id)||0)+1);
  for(const [index,page] of pages.entries()){
    const row=el('div','page-row');
    const b=el('button',`page-button${selected===page.id?' active':''}`);b.type='button';b.setAttribute('aria-pressed',String(selected===page.id));
    b.id='page-'+page.id;const order=el('span','page-position',String(index+1)+'.');order.setAttribute('aria-hidden','true');const label=el('span','page-label');label.append(order,el('span','page-name',page.name));b.append(label,el('span','page-count',ready?String(counts.get(page.id)||0):'…'));b.disabled=changing||pending.size>0;b.onclick=()=>selectPage(page.id);b.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown');b.setAttribute('aria-label',`Position ${index+1}: ${page.name}`);b.addEventListener('keydown',e=>sortWithKeyboard(e,page));
    row.title=page.name+' · Foto aus Timeline/Detail hinzufügen; aus Zielseitenleiste hierher verschieben. Seite ziehen zum Sortieren.';
    b.draggable=ready&&!changing&&!pending.size;
    b.addEventListener('dragstart',e=>startPageDrag(e,page));b.addEventListener('dragend',endDrag);
    assignmentTarget(row,()=>({kind:'page',pageId:page.id}),'copy');
    pageOrderTarget(row,page.id);
    row.append(b);
    const orderTools=el('div','mobile-order-tools');
    for(const [delta,label] of [[-1,'↑'],[1,'↓']]){
      const move=el('button','mobile-order-button',label);move.type='button';move.title=page.name+(delta<0?' nach oben':' nach unten');move.setAttribute('aria-label',move.title);
      const neighbor=pages[index+delta];move.disabled=!neighbor||!ready||changing||pending.size>0;
      move.onclick=()=>{if(neighbor)reorderPages(page.id,neighbor.id,delta<0?'before':'after');};orderTools.append(move);
    }
    row.append(orderTools);rows.append(row);
  }
  root.insertBefore(rows,quickForm);
  root.scrollTop=scroll;
  updateQuickPageControls();
  const page=pages.find(t=>t.id===selected);$('target').textContent=page?`Ziel: ${page.name}`:'Zielseite wählen';
  $('targetHint').textContent=page?'Foto nach oben ziehen oder Seitenlabel auf ein Foto ziehen.':'Foto auf eine Seite oder Seitenlabel auf ein Foto ziehen.';
  $('clear').disabled=!page||changing||pending.size>0;
  for(const id of ['renameSelected','deleteSelected'])$(id).disabled=!page||changing||pending.size>0;
  $('renameSelected').title=page?page.name+' umbenennen':'Ausgewählte Seite umbenennen';
  $('deleteSelected').title=page?page.name+' löschen':'Ausgewählte Seite löschen';
  layoutPages();renderTray();scheduleLayout();updatePreviewControls();
}
function assignmentChip(id,page){
  const chip=el('span','chip assignment-chip');
  chip.append(el('span','chip-label',page.name));
  const remove=el('button','chip-remove','×');remove.type='button';
  remove.title=`Zuordnung zu „${page.name}“ entfernen`;
  remove.setAttribute('aria-label',remove.title);remove.dataset.tagId=page.id;
  remove.disabled=!ready||changing||pending.size>0;
  remove.addEventListener('click',e=>{e.stopPropagation();changeAssignment(id,page.id,true);});
  chip.append(remove);return chip;
}
function refreshCard(id){const entry=cards.get(id);if(!entry)return;const {node,chips,button}=entry;const set=assigned(id);const target=pages.find(p=>p.id===selected);const onTarget=!!target&&set.has(target.id);const otherPages=pages.filter(p=>set.has(p.id)&&p.id!==selected);node.classList.toggle('assigned',onTarget);node.classList.toggle('other',otherPages.length>0);chips.replaceChildren();if(!ready){chips.append(el('span','muted small','Zuordnung wird geprüft …'));}else if(!set.size){chips.append(el('span','muted small','Noch nicht verwendet'));}else{for(const t of pages.filter(p=>set.has(p.id)))chips.append(assignmentChip(id,t));if(otherPages.length)chips.append(el('span','warning',selected?'Auch auf anderer Seite':'Bereits verwendet'));}button.textContent=pending.has(id)?'Speichern …':!target?'Zielseite wählen':onTarget?'✓ Entfernen':otherPages.length?'⚠ Zusätzlich hinzufügen':'+ Hinzufügen';button.className=`assign${onTarget?' selected':otherPages.length?' reuse':''}`;button.disabled=!ready||!target||changing||pending.size>0;button.title=target?`${onTarget?'Entfernen von':'Hinzufügen zu'} ${target.name}`:'Links Zielseite auswählen';if(mobileView()){button.textContent=pending.has(id)?'…':'+ Seite';button.disabled=!ready||changing||pending.size>0;button.title='Fotobuchseite wählen';}}
function refreshCards(){for(const id of cards.keys()){refreshCard(id);const imageButton=cards.get(id)?.node.querySelector('.photo-image');if(imageButton)imageButton.draggable=!mobileView();}}
function previewItems(state=previewState){
  if(!state)return [];
  if(state.source==='timeline')return orderedTimelineAssets(loaded);
  return state.trayItems||[];
}
function previewPageNumber(direction){
  if(!loaded.size)return null;
  return direction<0?Math.min(...loaded.keys())-1:nextPage;
}
function refreshPreviewAssignments(){
  const open=!!previewState&&$('preview').open;
  const set=open?assigned(previewState.id):new Set();
  for(const page of pages)$('page-'+page.id)?.classList.toggle('preview-used',open&&set.has(page.id));
  const root=$('previewTags');root.replaceChildren();
  if(!open)return;
  if(!ready){root.append(el('span','muted small','Zuordnung wird geprüft …'));}
  else{
    const used=pages.filter(page=>set.has(page.id));
    if(!used.length)root.append(el('span','muted small','Noch nicht verwendet'));
    else for(const page of used)root.append(assignmentChip(previewState.id,page));
  }
  $('previewImage').draggable=!mobileView()&&ready&&!changing&&!pending.size&&!previewBusy;
  $('mobilePreviewAssign').disabled=!ready||changing||pending.size>0||previewBusy;
}
function setPreviewWorkspace(open){
  // Only cover the timeline; the selected-page tray, its resize grip and
  // the toolbar remain interactive and keep their original layout.
  timeline.inert=open;updateReviewEntry();$('timelineArea').dataset.preview=String(open);
  setLoadButtons();
  if(!open)scheduleTimelineLoad();
}
function closePreview(restore=true){
  const state=previewState;
  previewState=null;previewBusy=false;previewWheel=0;lastPreviewWheel=0;
  if(drag)endDrag();
  if($('preview').open)$('preview').close();
  setPreviewWorkspace(false);$('previewImage').removeAttribute('src');refreshPreviewAssignments();
  if(restore&&state){
    if(state.source==='timeline'){
      const card=cards.get(state.id)?.node;
      if(card){card.scrollIntoView({block:'nearest',inline:'nearest'});card.querySelector('.photo-image')?.focus({preventScroll:true});}
      else timeline.focus({preventScroll:true});
    }else{
      const image=[...$('trayPhotos').querySelectorAll('img[data-asset-id]')].find(img=>img.dataset.assetId===state.id);
      if(image)image.closest('button')?.focus({preventScroll:true});else timeline.focus({preventScroll:true});
    }
    persist();
  }
}
function updatePreviewControls(){
  if(!previewState||!$('preview').open)return;
  refreshPreviewAssignments();
  const items=previewItems(),index=items.findIndex(a=>a.id===previewState.id);
  $('previewPosition').textContent=index<0?'':`${index+1} / ${items.length}${previewState.source==='timeline'?' geladen':''}`;
  for(const [id,direction] of [['previewPrev',-1],['previewNext',1]]){
    const page=previewState.source==='timeline'?previewPageNumber(direction):null;
    $(id).disabled=previewBusy||(!previewNeighbor(items,previewState.id,direction)&&!(page>0));
  }
}
function displayPreview(asset){
  previewState.id=asset.id;
  $('previewName').textContent=asset.name;
  $('previewImage').alt=asset.name;$('previewImage').src=`/api/thumbnail/${asset.id}?size=preview`;
  $('openImmich').href=`${config.publicUrl}/photos/${asset.id}`;
  if(!$('preview').open){
    if(settingsOpen)toggleSettings(false,false);
    $('preview').show();setPreviewWorkspace(true);$('closePreview').focus({preventScroll:true});
  }
  updatePreviewControls();
}
function showPreview(asset,source='timeline'){
  const trayItems=source==='tray'?[...memberships].filter(([,set])=>set.has(selected)).map(([id])=>cards.get(id)?.asset||{id,name:'Foto '+id.slice(0,8)}):null;
  // A tray preview retains its browsing sequence even if the current photo
  // is moved or its last assignment removed while the preview is open.
  previewState={id:asset.id,source,pageId:source==='tray'?selected:null,trayItems};
  previewBusy=false;displayPreview(asset);
}
async function navigatePreview(direction){
  if(!previewState||previewBusy||drag||!$('preview').open)return;
  const state=previewState;
  let next=previewNeighbor(previewItems(state),state.id,direction);
  if(!next&&state.source==='timeline'){
    const n=previewPageNumber(direction);
    if(!(n>0))return;
    if(loading){notify('Fotos werden gerade geladen.');return;}
    previewBusy=true;updatePreviewControls();
    try{
      await loadPage(n,generation,{prepend:direction<0});
      if(previewState!==state||!$('preview').open)return;
      next=previewNeighbor(previewItems(state),state.id,direction);
    }finally{
      if(previewState===state){previewBusy=false;updatePreviewControls();}
    }
  }
  if(next&&previewState===state&&$('preview').open)displayPreview(next);
}
$('previewPrev').onclick=()=>navigatePreview(-1);
$('previewNext').onclick=()=>navigatePreview(1);
// The preview is deliberately non-modal. Keep navigation working after a
// drop or after clicking a sidebar target, without hijacking editable fields.
document.addEventListener('keydown',e=>{
  if($('review').open||!$('preview').open||e.defaultPrevented||drag||$('mobileAssign').open)return;
  if(e.key==='Escape'){e.preventDefault();closePreview();return;}
  if(e.altKey||e.ctrlKey||e.metaKey||!['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'].includes(e.key))return;
  if(e.target instanceof HTMLElement&&(e.target.isContentEditable||e.target.matches('input,textarea,select')))return;
  e.preventDefault();navigatePreview(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1);
});
let previewWheel=0,lastPreviewWheel=0;
$('preview').querySelector('.preview-stage').addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey||drag||!e.cancelable)return;
  const delta=trayWheelDelta(e.deltaX,e.deltaY,e.deltaMode,$('preview').clientHeight);
  if(!delta)return;e.preventDefault();
  const now=performance.now();
  if(now-lastPreviewWheel<220||previewBusy)return;
  if(Math.sign(previewWheel)!==Math.sign(delta))previewWheel=0;
  previewWheel+=delta;
  if(Math.abs(previewWheel)<45)return;
  const direction=previewWheel<0?-1:1;previewWheel=0;lastPreviewWheel=now;
  navigatePreview(direction);
},{passive:false});
$('previewImage').addEventListener('dragstart',e=>{
  if(!previewState||previewBusy||!$('preview').open){e.preventDefault();return;}
  // A detail drag always copies the assignment; never removes a source tag.
  startDrag(e,previewState.id);
});
$('previewImage').addEventListener('dragend',endDrag);
assignmentTarget($('previewImage'),()=>({kind:'photo',id:previewState?.id}),'copy');


function toggle(id){if(mobileView()){openMobileAssignment(id);return;}if(selected)changeAssignment(id,selected,assigned(id).has(selected));}
async function changeAssignment(id,target,remove,sourceTagId=null,confirmedReuse=false){
  if(!ready||changing||pending.size||!target)return;
  const page=pages.find(p=>p.id===target);if(!page)return;
  const set=assigned(id);
  const source=sourceTagId?pages.find(p=>p.id===sourceTagId):null;
  if(sourceTagId){
    if(!source||sourceTagId===target||!set.has(sourceTagId)||remove)return;
  }else if(set.has(target)===!remove)return;
  const other=pages.filter(p=>set.has(p.id)&&p.id!==target);
  if(!source&&!remove&&!confirmedReuse&&other.length&&!confirm(`Dieses Foto ist bereits auf ${other.map(p=>p.name).join(', ')}. Zusätzlich auf ${page.name} verwenden?`))return;
  const before=anchor();pending.add(id);renderPages();refreshCards();persist();
  const write=async(tagId,removeTag)=>{
    const result=await request(`/api/pages/${tagId}/assets`,removeTag?'DELETE':'PUT',{prefix,ids:[id]});
    if(!result.successIds.includes(id))throw new Error(result.failures[0]?.error||'Zuordnung fehlgeschlagen.');
  };
  try{
    if(source){
      const result=await movePageMembership(set,source.id,target,write);
      if(result.status==='moved')notify(`Von ${source.name} nach ${page.name} verschoben.`);
      else if(result.status==='target-failed')notify(`Zielseite nicht bestätigt; Quellseite wurde nicht entfernt. ${result.error.message} – bitte neu laden.`);
      else if(result.status==='source-failed')notify(`Auf ${page.name} gespeichert; Entfernen von ${source.name} nicht bestätigt. Bitte neu laden.`);
    }else{
      await write(target,remove);
      if(remove)set.delete(target);else set.add(target);
      notify(remove?`Von ${page.name} entfernt.`:`Zu ${page.name} hinzugefügt.`);
    }
    memberships.set(id,set);
  }catch(e){notify(`${e.message} – bei unklarem Status bitte neu laden.`);}
  finally{pending.delete(id);renderPages();refreshCards();if(before)restorePosition(before);persist();}
}
// Mobile assignment: long-press opens a real modal; ordinary touch scrolling
// cancels the gesture and a normal tap still opens the detail photo.
function closeMobileAssignment(){
  const id=mobileAssignmentId;mobileAssignmentId=null;
  if(id)cards.get(id)?.node.classList.remove('mobile-marked');
  if($('mobileAssign').open)$('mobileAssign').close();
}
function openMobileAssignment(id){
  if(!mobileView()||!id||!ready||changing||pending.size||$('mobileAssign').open)return false;
  mobileAssignmentId=id;cards.get(id)?.node.classList.add('mobile-marked');
  const used=assigned(id),root=$('mobileAssignPages');root.replaceChildren();
  $('mobileAssignName').textContent=cards.get(id)?.asset.name||$('previewName').textContent||'Foto';
  const names=pages.filter(page=>used.has(page.id)).map(page=>page.name);
  $('mobileAssignHint').textContent=names.length?'Bereits verwendet auf '+names.join(', ')+'. Eine weitere Auswahl fügt das Foto zusätzlich hinzu.':'Seite auswählen – danach geht es direkt in der Timeline weiter.';
  for(const page of pages){
    const button=el('button','mobile-choice',used.has(page.id)?'✓ '+page.name:page.name);
    button.type='button';button.disabled=used.has(page.id);
    button.onclick=()=>{closeMobileAssignment();changeAssignment(id,page.id,false,null,true);};
    root.append(button);
  }
  if(!pages.length)root.append(el('p','muted','Noch keine Seiten angelegt. Über „Seiten“ kannst du neue Seiten erstellen.'));
  $('mobileAssign').showModal();return true;
}
$('mobileAssignClose').onclick=closeMobileAssignment;
$('mobileAssign').addEventListener('cancel',e=>{e.preventDefault();closeMobileAssignment();});
$('mobileAssign').addEventListener('close',()=>{if(mobileAssignmentId)closeMobileAssignment();});
$('mobilePreviewAssign').onclick=()=>openMobileAssignment(previewState?.id);
// A long press arms the photo while the finger is down. Open the dialog only
// on release, so its controls cannot receive the remainder of that gesture.
// A browser-generated click after pointerup is not a new intentional tap.
let ignoreMobileReleaseClick=false;
document.addEventListener('pointerdown',()=>{ignoreMobileReleaseClick=false;},true);
document.addEventListener('click',e=>{
  if(mobileView()&&ignoreMobileReleaseClick&&(e.detail>0||e.pointerType)){
    ignoreMobileReleaseClick=false;e.preventDefault();e.stopImmediatePropagation();
  }
},true);
function attachMobilePress(node,getId,onTap=null){
  let press=null;
  const cancel=()=>{
    if(press)clearTimeout(press.timer);
    press=null;node.classList.remove('mobile-press-ready');
  };
  node.addEventListener('pointerdown',e=>{
    if(!mobileView()||!e.isPrimary||e.button!==0)return;
    cancel();
    const start={pointer:e.pointerId,x:e.clientX,y:e.clientY,timer:null,armed:false};
    start.timer=setTimeout(()=>{
      if(press!==start||!ready||changing||pending.size)return;
      start.armed=true;node.classList.add('mobile-press-ready');
    },500);
    press=start;
  });
  node.addEventListener('pointermove',e=>{
    if(press&&e.pointerId===press.pointer&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)cancel();
  });
  node.addEventListener('pointerup',e=>{
    if(!press||e.pointerId!==press.pointer)return;
    const armed=press.armed;
    cancel();
    if(armed&&mobileView()){
      ignoreMobileReleaseClick=true;
      e.preventDefault();
      openMobileAssignment(getId());
    }
  });
  for(const name of ['pointercancel','pointerleave','lostpointercapture'])node.addEventListener(name,cancel);
  node.addEventListener('contextmenu',e=>{if(mobileView())e.preventDefault();});
  node.addEventListener('dragstart',e=>{if(mobileView())e.preventDefault();});
  if(onTap)node.addEventListener('click',e=>{
    if(mobileView()&&$('mobileAssign').open){e.preventDefault();e.stopPropagation();return;}
    onTap();
  });
}
attachMobilePress($('previewImage'),()=>previewState?.id);
function dayLabel(raw){const day=String(raw||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return 'Unbekanntes Datum';const d=new Date(`${day}T12:00:00`);return Number.isNaN(+d)?day:new Intl.DateTimeFormat('de-AT',{dateStyle:'full'}).format(d);}
function makeCard(asset){const node=el('article','photo');node.dataset.id=asset.id;const preview=el('button','photo-image');preview.type='button';preview.setAttribute('aria-label',`${asset.name} in Vorschau öffnen`);attachMobilePress(preview,()=>asset.id,()=>showPreview(asset));preview.draggable=!mobileView();preview.addEventListener('dragstart',e=>startDrag(e,asset.id));preview.addEventListener('dragend',endDrag);const img=el('img');img.draggable=false;img.loading='lazy';img.decoding='async';updateTimelineImage(img,asset.id);img.alt=asset.name;preview.append(img);const info=el('div','photo-info');const name=el('span','file-name',asset.name);name.title=asset.name;const chips=el('div','chips');const button=el('button','assign');button.type='button';button.onclick=()=>toggle(asset.id);info.append(name,chips,button);node.append(preview,info);cards.set(asset.id,{node,chips,button,asset,img});assignmentTarget(node,()=>({kind:'photo',id:asset.id}),'copy');refreshCard(asset.id);return node;}
function appendSection(page,items){const section=el('section','timeline-page');section.dataset.page=String(page);let lastDay=null,grid;for(const a of items){if(cards.has(a.id))continue;const day=String(a.date||'').slice(0,10);if(day!==lastDay){lastDay=day;section.append(el('h3','day',dayLabel(a.date)));grid=el('div','photo-grid');section.append(grid);}grid.append(makeCard(a));}const following=[...photoPages.children].find(n=>Number(n.dataset.page)>page);photoPages.insertBefore(section,following||null);schedulePhotoQuality();}
function setLoadButtons(){
  $('older').hidden=!(loading&&loadingOlder)||$('preview').open;
  $('more').hidden=nextPage===null;$('more').disabled=loading||changing;
}
async function loadPage(n,gen,{prepend=false,initial=false}={}){
  if(loading||loaded.has(n)||n<1)return;
  loading=true;loadingOlder=prepend;setLoadButtons();
  let success=false;
  try{
    const q=query();q.set('page',String(n));
    const result=await request(`/api/timeline?${q}`);
    if(gen!==generation)return;
    // Capture the anchor immediately before insertion, not before the network
    // request, so scrolling during a slow request is preserved as well.
    const before=prepend?anchor():null,oldTop=timeline.scrollTop,oldHeight=photoPages.scrollHeight;
    if(!prepend)nextPage=result.nextPage;
    loaded.set(n,result);appendSection(n,result.items);
    if(prepend){
      if(before)restorePosition(before);
      else timeline.scrollTop=oldTop+Math.max(0,photoPages.scrollHeight-oldHeight);
      lastTimelineTop=timeline.scrollTop;
    }
    $('empty').hidden=cards.size>0||nextPage!==null;
    timelineRetryAfter.delete(n);success=true;return result;
  }catch(e){
    if(gen===generation){timelineRetryAfter.set(n,Date.now()+2500);notify(e.message);if(initial)throw e;}
  }finally{
    if(gen===generation){
      loading=false;loadingOlder=false;setLoadButtons();updatePreviewControls();
      if(!changing){persist();if(success)scheduleTimelineLoad();}
    }
  }
}
async function refreshMembership(gen){const result=await request(`/api/memberships?${query(true)}`);if(gen!==generation)return;const map=new Map();for(const row of result)for(const id of row.assetIds){if(!map.has(id))map.set(id,new Set());map.get(id).add(row.tagId);}memberships=map;ready=true;renderPages();refreshCards();}
function setBusy(value){changing=value;if(value)endDrag();for(const id of ['apply','refresh','create','generate','prefix','from','to','zoom','newPage','mobileColumns','mobileBookButton','mobileBooks'])$(id).disabled=value;renderPages();setLoadButtons();}
async function reset(p,f,t,{resume=null,keep=false}={}){
  if(changing||pending.size)return;
  if($('mobileAssign').open)closeMobileAssignment();
  if($('preview').open)closePreview(false);
  if(initialized)persist();
  const gen=++generation;loading=false;loadingOlder=false;timelineRetryAfter.clear();lastTimelineTop=0;setBusy(true);
  await sharedBooks.flush();
  if(prefix!==p)$('quickPageInput').value='';
  prefix=p;sharedReady=false;
  try{
    const record=await sharedBooks.open(p,localBookSeed(p,resume||{from:f,to:t,anchor:null}));
    sharedReady=true;write(pageOrderKey(),record.order);
    if(!keep&&record.progress){f=record.progress.from;t=record.progress.to;resume={...(resume||{}),anchor:record.progress.anchor};}
    if(record.progress)sharedBooks.remember(p,record.progress);
    refreshBookOptions();
  }catch(error){notify('Server-Arbeitsstand nicht erreichbar; lokaler Stand wird verwendet. '+error.message);}
  from=f;to=t;$('prefix').value=p;$('from').value=f;$('to').value=t;
  selected=resume?.selected||(keep?selected:null);
  desktopZoom=resume?.zoom??desktopZoom;mobileZoom=resume?.mobileZoom??mobileZoom;
  zoomTo(mobileView()?mobileZoom:desktopZoom,false);trayHeight=resume?.trayHeight??(keep?trayHeight:160);applyTrayHeight(false);
  pages=[];memberships=new Map();ready=false;loaded=new Map();cards=new Map();nextPage=null;
  photoPages.replaceChildren();timeline.scrollTop=0;$('empty').hidden=true;renderPages();status('Seiten und Fotos laden …');
  const a=resume?.anchor;
  try{
    const tagQuery=new URLSearchParams({prefix});setPages(await request(`/api/pages?${tagQuery}`));
    if(!pages.some(t=>t.id===selected))selected=null;
    renderPages();
    const indexPromise=refreshMembership(gen).then(()=>null,e=>e);
    let n=Math.max(1,Math.min(100000,Number(a?.page)||1));
    try{
      let result=await loadPage(n,gen,{initial:true});
      if(n>1&&!result?.items.length){loaded.clear();cards.clear();photoPages.replaceChildren();n=1;result=await loadPage(n,gen,{initial:true});}
      if(a&&n>1&&!cards.has(a.id))await loadPage(n-1,gen,{prepend:true});
      if(a&&!cards.has(a.id)&&nextPage!==null)await loadPage(nextPage,gen);
    }catch(error){status(error.message);await indexPromise;throw error;}
    const indexError=await indexPromise;if(indexError)throw indexError;
    restorePosition(a);status(`${pages.length} Seiten · bereit`);
  }catch(error){status(error.message);notify(error.message);ready=false;}
  finally{
    if(gen===generation){
      initialized=true;setBusy(false);refreshCards();
      const state=persist(false);
      if(ready&&sharedReady&&state){
        if(keep)sharedBooks.progress(prefix,progressFor(state));
        else sharedBooks.remember(prefix,progressFor(state));
      }
      if(!ready)status(`${$('status').textContent} · Neu laden zum Wiederholen`);
      maybeMore();
    }
  }
}
function maybeMore(direction=0){
  if(changing||loading||!loaded.size||$('preview').open||$('review').open)return;
  const first=Math.min(...loaded.keys());
  const canLoad=n=>Number.isSafeInteger(n)&&n>0&&!loaded.has(n)&&(timelineRetryAfter.get(n)||0)<=Date.now();
  const candidate=timelineLoadCandidate({
    firstPage:canLoad(first-1)?first:null,nextPage:canLoad(nextPage)?nextPage:null,
    scrollTop:timeline.scrollTop,scrollHeight:timeline.scrollHeight,
    clientHeight:timeline.clientHeight,direction
  });
  if(candidate)loadPage(candidate.page,generation,{prepend:candidate.prepend});
}
function scheduleTimelineLoad(){
  if(autoLoadFrame)return;
  autoLoadFrame=requestAnimationFrame(()=>{autoLoadFrame=0;maybeMore();});
}
async function applyFilters(){
  if(changing||pending.size)return;
  try{
    const p=normalizePrefix($('prefix').value),f=$('from').value,t=$('to').value;
    if(f&&t&&f>t)throw new Error('Von-Datum darf nicht nach Bis-Datum liegen.');
    persist();
    if(p!==prefix){const stored=read(`immich-fotobuch:${config.scope}:${p}`);await reset(p,stored?.from??f,stored?.to??t,{resume:stored});}
    else if(f!==from||t!==to)await reset(p,f,t,{keep:true});
    else await reset(p,f,t,{resume:read(key())});
    if(mobileView()&&ready)setMobileManage(false);
  }catch(e){notify(e.message);}
}
$('apply').onclick=()=>{applyFilters();};$('refresh').onclick=()=>{if(!changing&&!pending.size){persist();reset(prefix,from,to,{resume:read(key())});}};$('clear').onclick=()=>selectPage(null);$('more').onclick=()=>{if(nextPage!==null)loadPage(nextPage,generation);};timeline.addEventListener('scroll',()=>{
  const direction=Math.sign(timeline.scrollTop-lastTimelineTop);
  lastTimelineTop=timeline.scrollTop;
  clearTimeout(saveTimer);saveTimer=setTimeout(persist,150);maybeMore(direction);
},{passive:true});
// Wheel events also fire at the scroll limit, where another scroll event
// might not occur (e.g. a very short saved search page or a failed request).
timeline.addEventListener('wheel',e=>{
  if(!e.ctrlKey&&!e.metaKey&&e.deltaY)maybeMore(Math.sign(e.deltaY));
},{passive:true});window.addEventListener('pagehide',()=>{persist();sharedBooks.flush();});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){persist();sharedBooks.flush();}});
$('generate').onclick=()=>{const n=Number($('count').value);if(!Number.isInteger(n)||n<1||n>200)return notify('Anzahl 1–200 wählen.');$('names').value=Array.from({length:n},(_,i)=>`Seite ${String(i+1).padStart(Math.max(2,String(n).length),'0')}`).join('\n');};
$('createForm').onsubmit=async e=>{e.preventDefault();if(changing||pending.size)return;const names=$('names').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(!names.length)return notify('Bitte Seitennamen angeben.');if($('prefix').value.trim().replace(/\/+$/,'')!==prefix)return notify('Bitte das geänderte Präfix zuerst anwenden.');persist();const resume=read(key());setBusy(true);try{await sharedBooks.flush();await request('/api/pages','POST',{prefix,names});$('names').value='';$('createDetails').open=false;notify('Seitentags angelegt.');setBusy(false);await reset(prefix,from,to,{resume});}catch(e){notify(e.message);setBusy(false);}};
$('closePreview').onclick=()=>closePreview();$('preview').addEventListener('close',()=>{if(!$('preview').open&&previewState)closePreview();});
(async()=>{try{config=await request('/api/config');$('version').textContent=config.version;toggleSettings((!mobileView()&&read(settingsKey())===true)||!config.configured,false);prefix=normalizePrefix(read(prefixKey())||config.defaultPrefix);await migrateLocalBooks();const saved=read(key());const now=new Date();const year=String(now.getFullYear());await reset(prefix,saved?.from??`${year}-01-01`,saved?.to??`${year}-12-31`,{resume:saved});}catch(e){status(e.message);notify(e.message);}})();


// Page review uses a separate, unfiltered asset list and never changes the
// timeline's selection, filters, loaded search pages or saved scroll anchor.
function updateReviewEntry(){
  const blocked=!ready||changing||pending.size>0||$('preview').open;
  for(const id of ['desktopReview','mobileReview','settingsExport'])$(id).disabled=blocked;
}
function reviewTimestamp(asset){
  // Immich localDateTime represents the capture's wall-clock time, not the
  // viewer's current timezone. Do not convert it a second time.
  const local=String(asset.localDateTime||'').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if(local)return local[3]+'.'+local[2]+'.'+local[1]+' · '+local[4]+':'+local[5]+':'+local[6];
  const taken=asset.takenAt?new Date(asset.takenAt):null;
  return taken&&!Number.isNaN(+taken)?new Intl.DateTimeFormat('de-AT',{dateStyle:'medium',timeStyle:'medium',timeZone:'UTC'}).format(taken)+' UTC':'Aufnahmedatum unbekannt';
}
function reviewOption(value,label){
  const option=el('option','',label);option.value=value;return option;
}
async function exportPageOrder(button){
  button.disabled=true;
  try{
    await sharedBooks.flush();
    const result=await request('/api/book/export?'+new URLSearchParams({prefix}));
    const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)+'\n'],{type:'application/json'}));
    const a=el('a');a.href=url;a.download='fotobuch-seiten.json';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(error){
    if($('review').open)$('reviewStatus').textContent='Export fehlgeschlagen: '+error.message;
    else notify('Export fehlgeschlagen: '+error.message);
  }finally{button.disabled=false;}
}
function reviewControls(){
  const s=reviewState;if(!s)return;
  const i=s.pages.findIndex(p=>p.id===s.tagId);
  $('reviewPage').disabled=s.busy||!s.pages.length;
  $('reviewPrev').disabled=s.busy||i<=0;
  $('reviewNext').disabled=s.busy||i<0||i>=s.pages.length-1;
  $('reviewClose').disabled=s.busy;
  $('reviewBack').disabled=s.busy;
  const index=s.items.findIndex(a=>a.id===s.photoId);
  $('reviewPhotoPrev').disabled=s.busy||index<=0;
  $('reviewPhotoNext').disabled=s.busy||index<0||index>=s.items.length-1;
  $('reviewDestination').disabled=s.busy||s.pages.length<2;
  for(const id of ['reviewAdd','reviewMove'])$(id).disabled=s.busy||!s.items[index]||!$('reviewDestination').value;
  $('reviewRemove').disabled=s.busy||!s.items[index];
}
function reviewShowGrid(){
  const s=reviewState;if(!s)return;
  s.photoId=null;
  $('reviewDetail').hidden=true;$('reviewImage').removeAttribute('src');$('reviewGrid').hidden=false;
  const grid=$('reviewGrid');grid.replaceChildren();
  for(const asset of s.items){
    const button=el('button','review-card');button.type='button';button.dataset.id=asset.id;
    const image=el('img');image.src='/api/thumbnail/'+asset.id+'?size=preview';image.alt=asset.name;image.loading='lazy';
    button.append(image,el('span','',asset.name),el('span','muted',reviewTimestamp(asset)));
    button.onclick=()=>reviewShowPhoto(asset.id);grid.append(button);
  }
  reviewControls();
}
function reviewShowPhoto(id){
  const s=reviewState;if(!s||s.busy)return;
  const i=s.items.findIndex(a=>a.id===id);if(i<0)return;
  const asset=s.items[i];s.photoId=id;
  $('reviewGrid').hidden=true;$('reviewDetail').hidden=false;
  $('reviewPhotoTitle').textContent=(i+1)+' / '+s.items.length+' · '+asset.name;
  $('reviewDate').textContent='Aufnahme: '+reviewTimestamp(asset);
  $('reviewImage').src='/api/thumbnail/'+id+'?size=preview';$('reviewImage').alt=asset.name;
  reviewControls();$('reviewBack').focus({preventScroll:true});
}
async function loadReviewPage(tagId){
  const s=reviewState;if(!s||s.busy)return;
  s.tagId=tagId;s.items=[];s.busy=true;
  $('reviewPage').value=tagId||'';
  $('reviewDestination').replaceChildren(reviewOption('','Andere Seite wählen …'),...s.pages.filter(p=>p.id!==tagId).map(p=>reviewOption(p.id,p.name)));
  reviewShowGrid();$('reviewGrid').scrollTop=0;
  $('reviewStatus').textContent=tagId?'Fotos werden geladen …':'Noch keine Fotobuchseiten vorhanden.';
  try{
    if(tagId){
      let n=1;const unique=new Map();
      while(n!==null){
        const result=await request('/api/review?'+new URLSearchParams({prefix:s.prefix,tagId,page:n}));
        const before=unique.size;
        for(const asset of result.items)unique.set(asset.id,asset);
        if(result.nextPage!==null&&(result.nextPage<=n||unique.size===before))throw new Error('Immich liefert wiederholte Suchseiten.');
        n=result.nextPage;
      }
      s.items=[...unique.values()];
      $('reviewStatus').textContent=s.items.length?s.items.length+' Fotos · gesamter Zeitraum':'Noch keine Fotos auf dieser Seite.';
    }
  }catch(error){$('reviewStatus').textContent='Fotos konnten nicht geladen werden: '+error.message;}
  finally{s.busy=false;reviewShowGrid();}
}
async function openReview(){
  if(!ready||changing||pending.size||reviewState||$('preview').open)return;
  persist();
  const s=reviewState={prefix,pages:[],tagId:null,items:[],photoId:null,busy:true,dirty:false,anchor:anchor(),scroll:timeline.scrollTop};
  $('reviewBook').textContent=prefix;$('reviewStatus').textContent='Seiten werden geladen …';
  $('reviewPage').replaceChildren();reviewShowGrid();
  $('review').showModal();
  try{
    await sharedBooks.flush();
    s.pages=await request('/api/pages?'+new URLSearchParams({prefix:s.prefix}));
    $('reviewPage').replaceChildren(...s.pages.map((p,i)=>reviewOption(p.id,(i+1)+' / '+s.pages.length+' · '+p.name)));
    s.busy=false;await loadReviewPage(s.pages.find(p=>p.id===selected)?.id||s.pages[0]?.id||null);
  }catch(error){s.busy=false;reviewControls();$('reviewStatus').textContent='Seiten konnten nicht geladen werden: '+error.message;}
}
async function reviewAssignment(action){
  const s=reviewState;if(!s||s.busy||!s.photoId)return;
  const id=s.photoId,source=s.tagId,target=$('reviewDestination').value;
  if(action!=='remove'&&(!target||target===source||!s.pages.some(p=>p.id===target)))return;
  s.busy=true;s.dirty=true;reviewControls();
  const write=async(tagId,remove)=>{
    const result=await request('/api/pages/'+tagId+'/assets',remove?'DELETE':'PUT',{prefix:s.prefix,ids:[id]});
    if(!result.successIds.includes(id))throw new Error(result.failures[0]?.error||'Zuordnung fehlgeschlagen.');
  };
  let message='';
  try{
    if(action!=='remove'){
      await write(target,false);
      message='Zusätzlich zugeordnet.';
    }
    // Never remove the source until the destination is positively confirmed.
    if(action!=='add'){
      try{await write(source,true);}
      catch(error){throw new Error((action==='move'?'Zielseite gespeichert, Quelle nicht bestätigt: ':'')+error.message);}
      s.items=s.items.filter(a=>a.id!==id);
      message=action==='move'?'Foto verschoben.':'Zuordnung entfernt.';
    }
  }catch(error){message='Zuordnung nicht vollständig bestätigt: '+error.message;}
  finally{
    s.busy=false;
    // Reload on every write, including uncertain or partially successful writes.
    await loadReviewPage(source);
    if(s.items.some(a=>a.id===id))reviewShowPhoto(id);
    $('reviewStatus').textContent=message+' '+$('reviewStatus').textContent;
  }
}
async function closeReview(){
  const s=reviewState;if(!s||s.busy)return;
  s.busy=true;reviewControls();
  if(s.dirty){
    try{await refreshMembership(generation);}
    catch(error){ready=false;renderPages();refreshCards();notify('Timeline-Zuordnungen nicht aktualisiert: '+error.message+' – bitte neu laden.');}
  }
  reviewState=null;$('review').close();$('reviewImage').removeAttribute('src');$('reviewGrid').replaceChildren();
  if(s.anchor)restorePosition(s.anchor);else timeline.scrollTop=s.scroll;
  persist();updateReviewEntry();
}
$('desktopReview').onclick=openReview;$('mobileReview').onclick=openReview;
$('settingsExport').onclick=()=>exportPageOrder($('settingsExport'));
$('reviewExport').onclick=()=>exportPageOrder($('reviewExport'));
$('reviewClose').onclick=closeReview;
$('review').addEventListener('cancel',e=>{e.preventDefault();closeReview();});
$('reviewPage').onchange=()=>loadReviewPage($('reviewPage').value);
for(const [id,delta] of [['reviewPrev',-1],['reviewNext',1]])$(id).onclick=()=>{
  const s=reviewState;if(!s)return;const next=s.pages[s.pages.findIndex(p=>p.id===s.tagId)+delta];if(next)loadReviewPage(next.id);
};
for(const [id,delta] of [['reviewPhotoPrev',-1],['reviewPhotoNext',1]])$(id).onclick=()=>{
  const s=reviewState;if(!s)return;const next=s.items[s.items.findIndex(a=>a.id===s.photoId)+delta];if(next)reviewShowPhoto(next.id);
};
$('reviewBack').onclick=reviewShowGrid;
$('reviewDestination').onchange=reviewControls;
for(const [id,action] of [['reviewAdd','add'],['reviewMove','move'],['reviewRemove','remove']])$(id).onclick=()=>reviewAssignment(action);
