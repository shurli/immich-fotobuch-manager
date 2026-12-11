// The two native Immich image variants. Choose by rendered physical pixels,
// not only the column setting: wide screens and HiDPI need sharper previews.
export function photoImageSize(gridWidth, columns, devicePixelRatio=1, gap=10) {
  const count=Math.max(1,Math.trunc(Number(columns)||1));
  const width=Math.max(0,(Number(gridWidth)-Math.max(0,count-1)*gap)/count);
  const pixels=width*Math.max(1,Number(devicePixelRatio)||1);
  return pixels>250?'preview':'thumbnail';
}

// Dragging a page label onto a photo is an add, never a toggle.
// Dragging a photo from a page back onto the timeline removes only that tag.
export function dropAssignment(drag, target, assigned) {
  if(!drag||!target)return null;
  let id,tagId,remove=false;
  if(drag.kind==='page'&&target.kind==='photo'){
    id=target.id;tagId=drag.pageId;
  }else if(drag.kind==='photo'&&target.kind==='page'){
    id=drag.id;tagId=target.pageId;
  }else if(drag.kind==='photo'&&target.kind==='timeline'&&drag.source){
    id=drag.id;tagId=drag.source;remove=true;
  }else return null;
  if(!id||!tagId||assigned(id).has(tagId)===!remove)return null;
  return {id,tagId,remove};
}
