import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {createApp} from '../server.mjs';

const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const P1=uid(1),P2=uid(2),A=uid(101),B=uid(102);
const tags=[{id:P1,value:'Fotobuch/Anreise'},{id:P2,value:'Fotobuch/Hotel'}];
const members=new Map([[P1,new Set()],[P2,new Set()]]);
const assets=[{id:A,originalFileName:'Hochformat.jpg',fileCreatedAt:'2026-01-02T10:00:00Z'},{id:B,originalFileName:'Querformat.jpg',fileCreatedAt:'2026-01-02T11:00:00Z'}];
// The CSS object-fit assertion and actual browser drag/drop do not require a
// large image fixture; a valid raster ensures the image has loaded.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRuoAAAAASUVORK5CYII=','base64');
const upstream=http.createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):null;
  const url=new URL(req.url,'http://localhost');
  const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
  if(url.pathname==='/api/tags')return send(tags);
  if(url.pathname==='/api/search/metadata'){
    const matching=assets.filter(a=>!body.tagIds||members.get(body.tagIds[0]).has(a.id));
    const start=(body.page-1)*body.size,items=matching.slice(start,start+body.size);
    return send({assets:{items,nextPage:start+body.size<matching.length?body.page+1:null}});
  }
  const assignment=url.pathname.match(/^\/api\/tags\/([^/]+)\/assets$/);
  if(assignment&&['PUT','DELETE'].includes(req.method)){
    const set=members.get(assignment[1]);
    return send(body.ids.map(id=>{
      if(req.method==='PUT'){
        if(set.has(id))return {id,success:false,error:'duplicate'};
        set.add(id);
      }else if(!set.delete(id))return {id,success:false,error:'not_found'};
      return {id,success:true};
    }));
  }
  if(/^\/api\/assets\/[^/]+\/thumbnail$/.test(url.pathname)){res.writeHead(200,{'Content-Type':'image/png'});return res.end(png);}
  return send({},404);
});
async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return `http://127.0.0.1:${server.address().port}`;}
const upstreamUrl=await listen(upstream);
const app=createApp({IMMICH_URL:upstreamUrl,IMMICH_API_KEY:'browser-test',FOTOBOOK_TAG_PREFIX:'Fotobuch'});
const url=await listen(app);
let browser;
try{
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('dialog',dialog=>dialog.accept());
  await page.goto(url);
  await page.waitForFunction(()=>!document.getElementById('quickPageInput').disabled);
  await page.locator('.photo-image img').first().waitFor();
  assert.equal(await page.locator('.photo-image img').first().evaluate(img=>getComputedStyle(img).objectFit),'contain');
  await page.locator('#page-'+P1).click();
  await page.locator('#pageTray').waitFor();
  await page.locator('.photo-image').first().click();
  await page.locator('#preview[open]').waitFor();
  assert.equal(await page.locator('#preview').evaluate(dialog=>dialog.matches(':modal')),false);
  assert.equal(await page.locator('#previewName').innerText(),'Hochformat.jpg');
  assert.equal(await page.locator('#pageTray').evaluate(node=>{
    const r=node.getBoundingClientRect(),p=document.getElementById('preview').getBoundingClientRect();
    return !node.inert&&r.height>0&&r.bottom<=p.top+1&&node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),true);
  assert.equal(await page.locator('#page-'+P1).evaluate(node=>{
    const r=node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),true);
  await page.dragAndDrop('#previewImage','#page-'+P1);
  await page.waitForFunction(id=>document.querySelector('#page-'+id).classList.contains('preview-used'),P1);
  assert(members.get(P1).has(A));
  assert.equal(await page.locator('#previewName').innerText(),'Hochformat.jpg');
  assert(await page.locator('#preview').evaluate(dialog=>dialog.open));
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>document.getElementById('previewName').textContent==='Querformat.jpg');
  await page.dragAndDrop('#previewImage','#trayPhotos');
  await page.waitForFunction(id=>document.querySelector('#page-'+id).classList.contains('preview-used'),P1);
  assert(members.get(P1).has(B));
  assert(await page.locator('#preview').evaluate(dialog=>dialog.open));
  await page.dragAndDrop('#previewImage','#page-'+P2);
  await page.waitForFunction(id=>document.querySelector('#page-'+id).classList.contains('preview-used'),P2);
  assert(members.get(P2).has(B));
  assert(!members.get(P2).has(A));
  assert(await page.locator('#preview').evaluate(dialog=>dialog.open));

  // Moving from the open tray to the sidebar works even with the detail open.
  const tile=id=>page.locator('#trayPhotos .tray-image').filter({has:page.locator(`img[data-asset-id="${id}"]`)});
  await tile(A).dragTo(page.locator('#page-'+P2));
  await page.waitForFunction(id=>!document.querySelector(`#trayPhotos img[data-asset-id="${id}"]`),A);
  await page.waitForFunction(()=>!document.getElementById('quickPageInput').disabled);
  assert(members.get(P2).has(A));assert(!members.get(P1).has(A));
  assert.equal(await page.locator('#previewName').innerText(),'Querformat.jpg');
  // The target already has B: this must still remove the source assignment.
  await tile(B).dragTo(page.locator('#page-'+P2));
  await page.waitForFunction(id=>!document.querySelector(`#trayPhotos img[data-asset-id="${id}"]`),B);
  await page.waitForFunction(()=>!document.getElementById('quickPageInput').disabled);
  assert(members.get(P2).has(B));assert(!members.get(P1).has(B));

  // Explicit X in the detail view only removes the corresponding page tag.
  await page.locator(`#previewTags .chip-remove[data-tag-id="${P2}"]`).click();
  await page.waitForFunction(id=>!document.querySelector(`#previewTags .chip-remove[data-tag-id="${id}"]`),P2);
  assert(!members.get(P2).has(B));
  assert.equal(await page.locator('#previewName').innerText(),'Querformat.jpg');
  assert(await page.locator('#preview').evaluate(dialog=>dialog.open));
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(()=>document.getElementById('previewName').textContent==='Hochformat.jpg');
  await page.keyboard.press('Escape');
  await page.locator('#preview').waitFor({state:'hidden'});
  assert.equal(await page.locator('#timeline').evaluate(node=>node.inert),false);

  // Dragging a tray photo back to the timeline no longer removes it.
  await page.locator('#page-'+P2).click();
  await tile(A).dragTo(page.locator(`.photo[data-id="${B}"] .photo-image`));
  assert(members.get(P2).has(A));
  await page.locator(`.photo[data-id="${A}"] .chip-remove[data-tag-id="${P2}"]`).click();
  await page.waitForFunction(({id,tag})=>!document.querySelector(`.photo[data-id="${id}"] .chip-remove[data-tag-id="${tag}"]`),{id:A,tag:P2});
  assert(!members.get(P2).has(A));
  assert.equal(await page.locator('.photo').count(),2);
  assert.deepEqual(errors,[]);
  // Resume in the middle of search page 3, then scroll both ways. A prepend
  // must leave the former first visible image at the same viewport offset.
  for(let i=0;i<303;i++)assets.push({id:uid(1000+i),originalFileName:`Foto-${i}.jpg`,fileCreatedAt:'2026-01-03T10:00:00Z'});
  const config=await (await fetch(url+'/api/config')).json();
  // Isolate the pagination scenario from pending writes in the first browser.
  // Its empty selected page keeps the same tray/layout as the original test.
  const resumePrefix='Fotobuch/Scrolltest',resumeTag=uid(3);
  tags.push({id:resumeTag,value:resumePrefix+'/Testseite'});members.set(resumeTag,new Set());
  const seeded=await fetch(url+'/api/book',{method:'POST',headers:{'Content-Type':'application/json','x-fotobuch-action':'1'},body:JSON.stringify({prefix:resumePrefix,progress:{from:'2026-01-01',to:'2026-12-31',anchor:{id:assets[240].id,page:3,offset:10}}})});
  assert.equal(seeded.status,200);
  const resume=await browser.newPage({viewport:{width:1440,height:900}});
  resume.on('pageerror',err=>errors.push(err.message));
  await resume.addInitScript(({scope,id,selected,prefix})=>{
    localStorage.setItem(`immich-fotobuch:${scope}:last-prefix`,JSON.stringify(prefix));
    localStorage.setItem(`immich-fotobuch:${scope}:${prefix}`,JSON.stringify({from:'2026-01-01',to:'2026-12-31',selected,zoom:5,trayHeight:160,anchor:{id,page:3,offset:10}}));
  },{scope:config.scope,id:assets[240].id,selected:resumeTag,prefix:resumePrefix});
  await resume.goto(url);
  await resume.waitForFunction(()=>!document.getElementById('quickPageInput').disabled);
  assert.equal(await resume.locator('.timeline-page[data-page="3"]').count(),1);
  assert.equal(await resume.locator('.timeline-page[data-page="2"]').count(),0);
  assert.equal(await resume.locator('#older').evaluate(node=>node.tagName),'DIV');
  const firstId=assets[200].id;
  const offset=await resume.evaluate(id=>{
    const t=document.getElementById('timeline');t.scrollTop=0;
    return document.querySelector(`.photo[data-id="${id}"]`).getBoundingClientRect().top-t.getBoundingClientRect().top;
  },firstId);
  await resume.locator('.timeline-page[data-page="2"]').waitFor({state:'attached'});
  await resume.waitForFunction(()=>document.getElementById('timeline').scrollTop>500);
  const after=await resume.evaluate(id=>{
    const t=document.getElementById('timeline');
    return document.querySelector(`.photo[data-id="${id}"]`).getBoundingClientRect().top-t.getBoundingClientRect().top;
  },firstId);
  assert(Math.abs(offset-after)<=4,`Prepend shifted anchor: ${offset} -> ${after}`);
  await resume.locator('#timeline').evaluate(t=>{t.scrollTop=0;});
  await resume.locator('.timeline-page[data-page="1"]').waitFor({state:'attached'});
  await resume.waitForFunction(()=>document.getElementById('timeline').scrollTop>500);
  await resume.locator('#timeline').evaluate(t=>{t.scrollTop=t.scrollHeight;});
  await resume.locator('.timeline-page[data-page="4"]').waitFor({state:'attached'});
  assert.deepEqual(await resume.locator('.timeline-page').evaluateAll(nodes=>nodes.map(node=>Number(node.dataset.page))),[1,2,3,4]);
  assert.deepEqual(errors,[]);
  console.log('Browser smoke test passed: complete images, detail-to-sidebar and detail-to-tray assignments, tray moves, explicit chip removal, keyboard navigation, bidirectional timeline and stable prepend anchor.');
}finally{
  await browser?.close();
  app.closeAllConnections();app.close();upstream.closeAllConnections();upstream.close();
}
