import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createApp} from '../server.mjs';
import {makeFixture,openFixture,ready,pageIds,card,chip,target,settingsPanel,setZoom,uid,photoId,BOOK,OTHER,P1,P2,P3,F1,F2} from './desktop-fixture.mjs';

const bookUrl=(fixture,prefix=BOOK)=>fixture.url+'/api/book?prefix='+encodeURIComponent(prefix);
async function waitBook(fixture,predicate,prefix=BOOK){
  for(let i=0;i<100;i++){
    const record=await (await fetch(bookUrl(fixture,prefix))).json();
    if(record&&predicate(record))return record;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('Expected shared book state was not saved');
}
async function visibleAnchor(page,id){
  await page.waitForFunction(id=>{
    const card=document.querySelector(`.photo[data-id="${id}"]`),timeline=document.getElementById('timeline').getBoundingClientRect();
    if(!card)return false;const r=card.getBoundingClientRect();
    return r.bottom>timeline.top&&r.top<timeline.bottom;
  },id);
}
async function firstVisibleId(page){
  return page.locator('#timeline').evaluate(n=>{
    const t=n.getBoundingClientRect();
    return [...n.querySelectorAll('.photo')].find(card=>{const r=card.getBoundingClientRect();return r.bottom>t.top&&r.top<t.bottom;})?.dataset.id;
  });
}
async function longPress(page,cdp,id){
  const photo=card(page,id).locator('.photo-image');
  await photo.scrollIntoViewIfNeeded();
  const box=await photo.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await page.waitForFunction(id=>document.querySelector('.photo[data-id="'+id+'"] .photo-image')?.classList.contains('mobile-press-ready'),id);
  assert.equal(await page.locator('#mobileAssign').evaluate(n=>n.open),false,'The held finger must not be over newly opened dialog controls');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForFunction(()=>document.getElementById('mobileAssign').matches(':modal'));
  // Detect any delayed compatibility click after the long press.
  await page.waitForTimeout(350);
  assert.equal(await page.locator('#mobileAssign').evaluate(n=>n.matches(':modal')),true,'Releasing a long press must not close or activate the selection');

}
async function choose(page,label){
  await page.locator('#mobileAssignPages').getByRole('button',{name:label,exact:true}).tap();
  await page.locator('#mobileAssign').waitFor({state:'hidden'});await ready(page);
}
// Chromium intentionally consumes the next tap while a touch fling is still
// moving. Do not retry or force-click a failed control: first establish that
// the swipe has ended, then exercise the actual tap once.
async function waitForScrollIdle(page){
  await page.locator('#timeline').evaluate(node=>new Promise((resolve,reject)=>{
    let top=node.scrollTop,lastChange=performance.now(),start=lastChange;
    function frame(now){
      if(node.scrollTop!==top){top=node.scrollTop;lastChange=now;}
      if(now-lastChange>=300){resolve();return;}
      if(now-start>=10000){reject(new Error('Timeline did not settle after the touch swipe'));return;}
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }));
}
async function swipeUp(page,cdp){
  const box=await page.locator('#timeline').boundingBox(),x=box.x+box.width*.3,y=box.y+box.height*.7;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*35}]});await page.waitForTimeout(20);}
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
test('Desktop to mobile to desktop: server books, order, date and scroll, long press and hidden page management',{timeout:120000},async()=>{
  const browser=await chromium.launch();
  const fixture=await makeFixture(createApp,{photoCount:96,pageCount:8});
  const sessions=[];
  try{
    const desktop=await openFixture(browser,fixture);sessions.push(desktop);const dp=desktop.page;
    await settingsPanel(dp);await dp.locator('#from').fill('2026-01-02');await dp.locator('#to').fill('2026-01-04');
    await dp.locator('#apply').click();await ready(dp);await settingsPanel(dp,false);
    await target(dp,P3).focus();await dp.keyboard.press('Alt+ArrowUp');
    const order=[P1,P3,P2,...Array.from({length:5},(_,i)=>uid(i+4))];
    assert.deepEqual(await pageIds(dp),order);
    await setZoom(dp,6);
    await dp.locator('#timeline').evaluate(n=>{n.scrollTop=950;});
    await dp.waitForFunction(()=>document.getElementById('timeline').scrollTop>500);
    const desktopAnchor=await firstVisibleId(dp);assert(desktopAnchor&&desktopAnchor!==photoId(24));
    const saved=await waitBook(fixture,r=>JSON.stringify(r.order)===JSON.stringify(order)&&r.progress?.from==='2026-01-02'&&r.progress?.to==='2026-01-04'&&r.progress?.anchor?.id===desktopAnchor&&!!r.progress?.anchor?.height);
    await visibleAnchor(dp,saved.progress.anchor.id);
    // Register a second photobook on the same server, without any browser cache.
    const add=await fetch(fixture.url+'/api/book',{method:'POST',headers:{'Content-Type':'application/json','x-fotobuch-action':'1'},body:JSON.stringify({prefix:OTHER,order:[F2,F1],progress:{from:'2026-01-01',to:'2026-01-01',anchor:null}})});
    assert.equal(add.status,200);
    await desktop.close();sessions.pop();
    const mobile=await openFixture(browser,fixture,{viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2,state:{from:'2025-01-01',to:'2025-12-31',zoom:12,anchor:{id:photoId(0),page:1,offset:0}},order:[P2,P1,P3]});
    sessions.push(mobile);const page=mobile.page,cdp=await mobile.context.newCDPSession(page);
    await mobile.context.tracing.start({screenshots:true,snapshots:true,sources:true});
    assert.deepEqual(await pageIds(page),order);
    assert.equal(await page.locator('#from').inputValue(),'2026-01-02');assert.equal(await page.locator('#to').inputValue(),'2026-01-04');
    await visibleAnchor(page,saved.progress.anchor.id);
    assert.equal(await page.locator('#sidebar').isVisible(),false);assert.equal(await page.locator('#pageTray').isVisible(),false);
    assert.equal(await page.locator('#mobileBar').isVisible(),true);
    assert(await page.locator('#timeline').evaluate(n=>n.clientHeight>innerHeight-70));
    assert.equal(await page.locator('#photoPages').getAttribute('data-cols'),'2');
    await page.locator('#mobileColumns').tap();
    assert.equal(await page.locator('#photoPages').getAttribute('data-cols'),'1');
    await page.locator('#mobileColumns').tap();
    assert.equal(await page.locator('#photoPages').getAttribute('data-cols'),'2');
    const photo=photoId(30);
    const beforeLongPress=[...fixture.members.entries()].filter(([,ids])=>ids.has(photo)).map(([tag])=>tag);
    await longPress(page,cdp,photo);
    assert.deepEqual([...fixture.members.entries()].filter(([,ids])=>ids.has(photo)).map(([tag])=>tag),beforeLongPress,'Long press alone must not change any assignments');
    assert.equal(await page.locator('#preview').evaluate(n=>n.open),false);
    await choose(page,'Seite 02');
    assert(fixture.members.get(P2).has(photo));
    await chip(page,photo,P2).waitFor();
    await longPress(page,cdp,photo);
    assert.match(await page.locator('#mobileAssignHint').innerText(),/Bereits verwendet/);
    assert(await page.locator('#mobileAssignPages').getByRole('button',{name:'✓ Seite 02'}).isDisabled());
    await choose(page,'Seite 03');assert(fixture.members.get(P2).has(photo)&&fixture.members.get(P3).has(photo));
    await chip(page,photo,P2).tap();await ready(page);assert(!fixture.members.get(P2).has(photo));assert(fixture.members.get(P3).has(photo));
    // Short tap still opens the detail. Assignment there leaves the detail open.
    await card(page,photo).locator('.photo-image').tap();await page.locator('#preview[open]').waitFor();
    await page.locator('#mobilePreviewAssign').tap();await choose(page,'Seite 04');assert(fixture.members.get(uid(4)).has(photo));
    assert(await page.locator('#preview').evaluate(n=>n.open));
    await page.locator('#closePreview').tap();await page.locator('#preview').waitFor({state:'hidden'});
    // A real swipe must scroll and must never accidentally open the selection.
    await page.locator('#timeline').evaluate(n=>{n.scrollTop=0;});
    await swipeUp(page,cdp);
    await page.waitForFunction(()=>document.getElementById('timeline').scrollTop>50);
    assert.equal(await page.locator('#mobileAssign').isVisible(),false);
    assert.equal(await page.locator('#preview').evaluate(n=>n.open),false);
    await waitForScrollIdle(page);
    assert.equal(await page.locator('#mobileAssign').isVisible(),false);
    assert.equal(await page.locator('#sidebar').isVisible(),false);
    // Page creation and ordering are not present in the normal timeline.
    await page.locator('#mobileManageButton').tap();await page.locator('#sidebar').waitFor({state:'visible'});
    await page.getByRole('button',{name:'Seite 02 nach oben',exact:true}).tap();
    const reordered=[P1,P2,P3,...order.slice(3)];
    assert.deepEqual(await pageIds(page),reordered);
    await page.locator('#quickPageInput').fill('Mobil erstellt');await page.locator('#quickPageInput').press('Enter');
    await ready(page);await page.waitForFunction(()=>[...document.querySelectorAll('.page-name')].some(n=>n.textContent==='Mobil erstellt'));
    const newId=fixture.tags.find(t=>t.value===BOOK+'/Mobil erstellt').id;
    const finalOrder=[...reordered,newId];await waitBook(fixture,r=>JSON.stringify(r.order)===JSON.stringify(finalOrder));
    await page.locator('#mobileManageClose').tap();await page.locator('#sidebar').waitFor({state:'hidden'});
    // The centrally registered second book is selectable without local history.
    await page.locator('#mobileBookButton').tap();
    await page.waitForFunction(prefix=>[...document.getElementById('mobileBooks').options].some(o=>o.value===prefix),OTHER);
    await page.locator('#mobileBooks').selectOption(OTHER);await ready(page);
    await page.locator('#sidebar').waitFor({state:'hidden'});
    assert.deepEqual(await pageIds(page),[F2,F1]);assert.equal(await page.locator('#from').inputValue(),'2026-01-01');
    await page.locator('#mobileBookButton').tap();await page.locator('#mobileBooks').selectOption(BOOK);await ready(page);
    await page.locator('#sidebar').waitFor({state:'hidden'});assert.deepEqual(await pageIds(page),finalOrder);
    assert.equal(await page.locator('#from').inputValue(),'2026-01-02');
    await page.locator('#timeline').evaluate(n=>{n.scrollTop=1100;});
    const mobileAnchor=await firstVisibleId(page);assert(mobileAnchor&&mobileAnchor!==photoId(24));
    const mobileSaved=await waitBook(fixture,r=>r.progress?.anchor?.height>100&&r.progress.anchor.id===mobileAnchor);
    await mobile.context.tracing.stop();
    await mobile.close();sessions.pop();
    const back=await openFixture(browser,fixture,{state:{from:'2025-01-01',to:'2025-01-02',zoom:5},order:[P3,P2,P1]});
    sessions.push(back);
    assert.deepEqual(await pageIds(back.page),finalOrder);
    assert.equal(await back.page.locator('#from').inputValue(),'2026-01-02');assert.equal(await back.page.locator('#photoPages').getAttribute('data-cols'),'5');
    await visibleAnchor(back.page,mobileSaved.progress.anchor.id);
    assert(fixture.members.get(P3).has(photo));assert(fixture.members.get(uid(4)).has(photo));
    assert.equal(fixture.assets.length,96);
  }catch(error){
    await mkdir('test-results/mobile',{recursive:true});
    const active=sessions.at(-1);
    if(active){
      await active.page.screenshot({path:'test-results/mobile/failure.png',fullPage:true}).catch(()=>{});
      await active.context.tracing.stop({path:'test-results/mobile/trace.zip'}).catch(()=>{});
    }
    throw error;
  }finally{
    try{for(const session of sessions.reverse())await session.close();}
    finally{await fixture.close();await browser.close();}
  }
});
