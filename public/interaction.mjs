// The two native Immich image variants. Choose by rendered physical pixels,
// not only the column setting: wide screens and HiDPI need sharper previews.
export function photoImageSize(gridWidth, columns, devicePixelRatio=1, gap=10) {
  const count=Math.max(1,Math.trunc(Number(columns)||1));
  const width=Math.max(0,(Number(gridWidth)-Math.max(0,count-1)*gap)/count);
  const pixels=width*Math.max(1,Number(devicePixelRatio)||1);
  return pixels>250?'preview':'thumbnail';
}

// Timeline/detail photos and page labels add assignments. A photo dragged
// from the selected-page tray moves only its source assignment.
// No drop outside a page may remove an assignment.
export function dropAssignment(drag,target,assigned){
  if(!drag||!target)return null;
  let id,tagId;
  if(drag.kind==='page'&&target.kind==='photo'){
    id=target.id;tagId=drag.pageId;
  }else if(drag.kind==='photo'&&target.kind==='page'){
    id=drag.id;tagId=target.pageId;
    if(drag.source){
      if(!id||!tagId||tagId===drag.source||!assigned(id).has(drag.source))return null;
      // Even if the target already contains the photo, the source can be removed.
      return {id,tagId,remove:false,sourceTagId:drag.source};
    }
  }else return null;
  if(!id||!tagId||assigned(id).has(tagId))return null;
  return {id,tagId,remove:false};
}

// Immich has separate tag add/remove calls. Always confirm the target first,
// including an idempotent add when it already contains the photo. Never
// remove the source after a failed/uncertain add. Track only confirmed steps.
export async function movePageMembership(set,source,target,write){
  if(!source||!target||source===target||!set.has(source))return {status:'unchanged'};
  try{await write(target,false);set.add(target);}
  catch(error){return {status:'target-failed',error};}
  try{await write(source,true);set.delete(source);}
  catch(error){return {status:'source-failed',error};}
  return {status:'moved'};
}

// Separate from the timeline state: sorting never alters an Immich tag.
export function pageOrderStorageKey(scope,prefix){
  return 'immich-fotobuch-page-order:'+JSON.stringify([scope,prefix]);
}

// Keep known IDs in saved order; append new pages in the order received.
export function reconcilePageOrder(pages,savedOrder){
  const remaining=new Map(pages.map(page=>[page.id,page]));
  const result=[];
  if(Array.isArray(savedOrder)){
    for(const id of savedOrder){
      if(remaining.has(id)){result.push(remaining.get(id));remaining.delete(id);}
    }
  }
  return result.concat([...remaining.values()]);
}

// Same constraints as the server's page-name validation.
export function quickPageName(raw){
  if(typeof raw!=='string')return null;
  const name=raw.trim();
  return name&&name.length<=100&&!name.includes('/')&&!/[\x00-\x1f]/.test(name)?name:null;
}
export function movePage(pages,sourceId,targetId,position){
  if(sourceId===targetId||!['before','after'].includes(position))return pages;
  const source=pages.find(page=>page.id===sourceId);
  if(!source||!pages.some(page=>page.id===targetId))return pages;
  const result=pages.filter(page=>page.id!==sourceId);
  const target=result.findIndex(page=>page.id===targetId);
  result.splice(target+(position==='after'?1:0),0,source);
  return result.every((page,index)=>page.id===pages[index].id)?pages:result;
}

// Fill columns from top to bottom, reducing row height and column width before
// allowing overflow on a display that physically cannot fit all the targets.
export function fitPageGrid(count,height,width,mobile=false){
  const n=Math.max(1,Math.trunc(Number(count)||0));
  const h=Math.max(24,Math.floor(Number(height)||0));
  const w=Math.max(90,Math.floor(Number(width)||0));
  const limit=mobile?w:Math.max(90,Math.min(Math.floor(w*0.68),w-300));
  const padding=16,gap=4,minCol=104,preferredCol=164;
  const maxCols=Math.max(1,Math.floor((limit-padding+gap)/(minCol+gap)));
  let rowHeight=32,rows=1,cols=1;
  for(const size of [32,28,24]){
    rowHeight=size;rows=Math.max(1,Math.floor((h+gap)/(size+gap)));cols=Math.ceil(n/rows);
    if(cols<=maxCols)break;
  }
  if(cols>maxCols){cols=maxCols;rows=Math.ceil(n/cols);}
  else rows=Math.min(rows,n);
  const sidebarWidth=mobile?w:Math.min(limit,cols*preferredCol+(cols-1)*gap+padding);
  return {rows,cols,rowHeight,sidebarWidth,overflow:rows*rowHeight+(rows-1)*gap>h};
}

export function clampTrayHeight(value,workspaceHeight){
  const max=Math.max(86,Math.min(700,Math.floor(workspaceHeight)-120));
  const requested=Number(value);
  return Math.round(Math.max(86,Math.min(max,Number.isFinite(requested)?requested:160)));
}

export function orderedTimelineAssets(loaded){
  const seen=new Set(),result=[];
  for(const [,page] of [...loaded.entries()].sort((a,b)=>a[0]-b[0])){
    for(const asset of page.items||[]){
      if(!asset?.id||seen.has(asset.id))continue;
      seen.add(asset.id);result.push(asset);
    }
  }
  return result;
}
export function previewNeighbor(items,id,direction){
  const index=items.findIndex(asset=>asset.id===id);
  if(index<0||![-1,1].includes(direction))return null;
  return items[index+direction]||null;
}

// Convert a vertical mouse wheel to horizontal tray movement. Preserve the
// dominant axis of a trackpad gesture and normalize line/page wheel units.
export function trayWheelDelta(deltaX,deltaY,deltaMode=0,viewport=0){
  const x=Number(deltaX)||0,y=Number(deltaY)||0;
  const delta=Math.abs(x)>=Math.abs(y)?x:y;
  const unit=deltaMode===1?16:deltaMode===2?Math.max(1,Number(viewport)||0):1;
  return delta*unit;
}
export function trayPhotoWidth(clientHeight){
  return Math.max(30,Math.floor(Math.max(0,Number(clientHeight)-4)*4/3));
}

// Both ends of the loaded timeline can request another search page.
// When both edges are close, prefer the user's scroll direction.
export function timelineLoadCandidate({firstPage,nextPage,scrollTop,scrollHeight,clientHeight,direction=0,threshold=650}){
  if(!(clientHeight>0))return null;
  const top=Math.max(0,scrollTop),bottom=Math.max(0,scrollHeight-scrollTop-clientHeight);
  const older=Number.isSafeInteger(firstPage)&&firstPage>1&&top<=threshold;
  const newer=Number.isSafeInteger(nextPage)&&nextPage>0&&bottom<=threshold;
  if(older&&(!newer||direction<0||(direction===0&&top<=bottom)))return {page:firstPage-1,prepend:true};
  if(newer)return {page:nextPage,prepend:false};
  return null;
}
