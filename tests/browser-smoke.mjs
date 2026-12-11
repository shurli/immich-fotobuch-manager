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
    const items=body.page===1?assets.filter(a=>!body.tagIds||members.get(body.tagIds[0]).has(a.id)):[];
    return send({assets:{items,nextPage:null}});
  }
  const assignment=url.pathname.match(/^\/api\/tags\/([^/]+)\/assets$/);
  if(assignment&&req.method==='PUT'){
    const set=members.get(assignment[1]);for(const id of body.ids)set.add(id);
    return send(body.ids.map(id=>({id,success:true})));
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
  await page.locator('.photo-image').first().click();
  await page.locator('#preview[open]').waitFor();
  assert.equal(await page.locator('#preview').evaluate(dialog=>dialog.matches(':modal')),false);
  assert.equal(await page.locator('#previewName').innerText(),'Hochformat.jpg');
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
  await page.dragAndDrop('#previewImage','#page-'+P2);
  await page.waitForFunction(id=>document.querySelector('#page-'+id).classList.contains('preview-used'),P2);
  assert(members.get(P2).has(B));
  assert(!members.get(P2).has(A));
  assert(await page.locator('#preview').evaluate(dialog=>dialog.open));
  await page.keyboard.press('Escape');
  await page.locator('#preview').waitFor({state:'hidden'});
  assert.equal(await page.locator('#timeline').evaluate(node=>node.inert),false);
  assert.deepEqual(errors,[]);
  console.log('Browser smoke test passed: full image, accessible sidebar, two real drag-and-drop assignments, keyboard navigation.');
}finally{
  await browser?.close();
  app.closeAllConnections();app.close();upstream.closeAllConnections();upstream.close();
}
