import http from 'node:http';
import {once} from 'node:events';
import pngjs from 'pngjs';
import assert from 'node:assert/strict';
const {PNG}=pngjs;

export const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const BOOK='Fotobuch/Urlaub', OTHER='Fotobuch/Familie';
export const P1=uid(1),P2=uid(2),P3=uid(3),F1=uid(801),F2=uid(802),EXTERNAL=uid(900);
export const photoId=n=>uid(1000+n);
export const DEFAULT_FROM='2026-01-01',DEFAULT_TO='2026-01-31';
const images=new Map();
function fixtureImage(i,variant){
  const key=`${i%6}:${variant}`;
  if(images.has(key))return images.get(key);
  const shapes=[[2,3],[3,2],[4,1],[1,1],[3,4],[4,3]];
  const [a,b]=shapes[i%6],factor=(variant==='preview'?120:48);
  const png=new PNG({width:a*factor,height:b*factor});
  for(let y=0;y<png.height;y++)for(let x=0;x<png.width;x++){
    const p=(y*png.width+x)*4,u=x/png.width,v=y/png.height;
    const edge=u<.06||v<.06||u>.94||v>.94;
    const sun=(u-.76)**2+(v-.22)**2<.009;
    const hill=v>.48+.19*Math.sin(u*11+i%6);
    const lower=v>.75+.12*Math.cos(u*9);
    const rgb=edge?[245,184,80]:sun?[250,220,100]:lower?[55+i%6*18,105,73]:hill?[106,142,123]:[135+i%6*10,185,213];
    png.data[p]=rgb[0];png.data[p+1]=rgb[1];png.data[p+2]=rgb[2];png.data[p+3]=255;
  }
  const bytes=PNG.sync.write(png);images.set(key,bytes);return bytes;
}
async function listen(server){
  server.listen(0,'127.0.0.1');await once(server,'listening');
  return `http://127.0.0.1:${server.address().port}`;
}
function stop(server){return new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});}

export async function makeFixture(createApp,{photoCount=36,pageCount=42,seed=true}={}){
  const assets=Array.from({length:photoCount},(_,i)=>{
    const date=new Date(Date.UTC(2026,0,1+Math.floor(i/24),9, i%24)).toISOString();
    return {id:photoId(i),originalFileName:`Foto-${String(i+1).padStart(3,'0')}.jpg`,fileCreatedAt:date,localDateTime:date,type:'IMAGE',visibility:'timeline'};
  });
  const tags=Array.from({length:pageCount},(_,i)=>({id:uid(i+1),value:`${BOOK}/Seite ${String(i+1).padStart(2,'0')}`}));
  tags.push({id:F1,value:OTHER+'/Familie 01'},{id:F2,value:OTHER+'/Familie 02'},{id:EXTERNAL,value:'Privat/Favoriten'});
  const members=new Map(tags.map(t=>[t.id,new Set()]));
  if(seed){
    for(let i=0;i<Math.min(14,photoCount);i++)members.get(P1).add(photoId(i));
    if(pageCount>=2&&photoCount>1)members.get(P2).add(photoId(1));
    if(pageCount>=3&&photoCount>2)members.get(P3).add(photoId(2));
    if(photoCount)members.get(EXTERNAL).add(photoId(0));
    if(photoCount>1)members.get(F1).add(photoId(1));
  }
  const calls=[],faults=[],unexpected=[];
  let nextTag=10000;
  const upstream=http.createServer(async(req,res)=>{
    const u=new URL(req.url,'http://localhost'),path=u.pathname,method=req.method;
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):null;
    const call={path,method,body,query:Object.fromEntries(u.searchParams)};
    // Thumbnails are numerous and are not part of mutation accounting.
    if(!path.endsWith('/thumbnail'))calls.push(call);
    const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
    if(req.headers['x-api-key']!=='desktop-fixture')return send({error:'unauthorized'},403);
    const faultIndex=faults.findIndex(f=>f.method===method&&f.path===path);
    if(faultIndex>=0){const f=faults.splice(faultIndex,1)[0];return send({error:'fixture failure'},f.status||503);}
    if(path==='/api/tags'&&method==='GET')return send(tags);
    if(path==='/api/tags'&&method==='PUT'){
      for(const value of body.tags)if(!tags.some(t=>t.value===value)){
        const id=uid(nextTag++);tags.push({id,value});members.set(id,new Set());
      }
      return send(tags);
    }
    const tag=path.match(/^\/api\/tags\/([^/]+)$/);
    if(tag){
      const index=tags.findIndex(t=>t.id===tag[1]);if(index<0)return send({},404);
      if(method==='PATCH'||method==='PUT'){
        const t=tags[index];t.value=t.value.slice(0,t.value.lastIndexOf('/')+1)+body.name;
        return send(t);
      }
      if(method==='DELETE'){
        members.delete(tag[1]);tags.splice(index,1);res.writeHead(204);return res.end();
      }
    }
    if(path==='/api/search/metadata'&&method==='POST'){
      const matching=assets.filter(a=>
        (!body.type||a.type===body.type)&&(!body.visibility||a.visibility===body.visibility)&&
        (!body.takenAfter||a.fileCreatedAt>=body.takenAfter)&&(!body.takenBefore||a.fileCreatedAt<=body.takenBefore)&&
        (!body.tagIds||body.tagIds.every(id=>members.get(id)?.has(a.id))));
      if(body.order==='desc')matching.reverse();
      const start=(body.page-1)*body.size,items=matching.slice(start,start+body.size);
      return send({assets:{items,nextPage:start+body.size<matching.length?body.page+1:null}});
    }
    const assignment=path.match(/^\/api\/tags\/([^/]+)\/assets$/);
    if(assignment&&['PUT','DELETE'].includes(method)){
      const set=members.get(assignment[1]);if(!set)return send({},404);
      return send(body.ids.map(id=>{
        if(!assets.some(a=>a.id===id))return {id,success:false,error:'not_found'};
        if(method==='PUT'){if(set.has(id))return {id,success:false,error:'duplicate'};set.add(id);}
        else if(!set.delete(id))return {id,success:false,error:'not_found'};
        return {id,success:true};
      }));
    }
    const thumb=path.match(/^\/api\/assets\/([^/]+)\/thumbnail$/);
    if(thumb&&method==='GET'){
      const index=assets.findIndex(a=>a.id===thumb[1]);if(index<0)return send({},404);
      res.writeHead(200,{'Content-Type':'image/png'});return res.end(fixtureImage(index,u.searchParams.get('size')));
    }
    unexpected.push(call);return send({error:'Unexpected fixture request'},404);
  });
  const upstreamUrl=await listen(upstream);
  const app=createApp({IMMICH_URL:upstreamUrl,IMMICH_PUBLIC_URL:'https://immich.example.test',IMMICH_API_KEY:'desktop-fixture',FOTOBOOK_TAG_PREFIX:BOOK});
  const url=await listen(app),config=await (await fetch(url+'/api/config')).json();
  return {url,config,assets,tags,members,calls,faults,unexpected,async close(){await Promise.all([stop(app),stop(upstream)]);}};
}

export async function openFixture(browser,fixture,{viewport={width:1440,height:900},colorScheme='light',deviceScaleFactor=1,hasTouch=false,isMobile=false,book=BOOK,state={},order=null,settings=false}={}){
  const context=await browser.newContext({viewport,colorScheme,deviceScaleFactor,hasTouch,isMobile,locale:'de-AT',timezoneId:'Europe/Vienna',reducedMotion:'reduce'});
  const page=await context.newPage();page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(({scope,book,state,order,settings,from,to})=>{
    const prefixKey=`immich-fotobuch:${scope}:last-prefix`;
    if(localStorage.getItem(prefixKey)!==null)return;
    localStorage.setItem(prefixKey,JSON.stringify(book));
    localStorage.setItem(`immich-fotobuch:${scope}:${book}`,JSON.stringify({from,to,selected:null,zoom:5,trayHeight:160,anchor:null,...state}));
    if(order)localStorage.setItem('immich-fotobuch-page-order:'+JSON.stringify([scope,book]),JSON.stringify(order));
    localStorage.setItem('immich-fotobuch-settings:'+scope,JSON.stringify(settings));
  },{scope:fixture.config.scope,book,state,order,settings,from:DEFAULT_FROM,to:DEFAULT_TO});
  await page.goto(fixture.url);await ready(page);
  return {page,context,errors,async close(){
    try{assert.deepEqual(errors,[],'Unexpected browser exceptions');assert.deepEqual(fixture.unexpected,[],'Unexpected Immich requests');}
    finally{await context.close();}
  }};
}
export async function ready(page){await page.waitForFunction(()=>!document.getElementById('quickPageInput').disabled);}
export async function pageIds(page){return page.locator('#pages .page-button').evaluateAll(nodes=>nodes.map(n=>n.id.slice(5)));}
export async function pageNames(page){return page.locator('#pages .page-name').allTextContents();}
export const card=(page,id)=>page.locator(`.photo[data-id="${id}"]`);
export const target=(page,id)=>page.locator('#page-'+id);
export const chip=(page,id,tagId)=>card(page,id).locator(`.chip-remove[data-tag-id="${tagId}"]`);
export const trayTile=(page,id)=>page.locator('.tray-tile').filter({has:page.locator(`img[data-asset-id="${id}"]`)});
export const writes=fixture=>fixture.calls.filter(c=>c.method!=='GET'&&c.path!=='/api/search/metadata');
export async function waitCount(locator,n){await locator.page().waitForFunction(({selector,count})=>document.querySelectorAll(selector).length===count,{selector:locator,count:n});}
export async function setZoom(page,value){
  await page.locator('#zoom').fill(String(value));
  await page.waitForFunction(v=>document.getElementById('photoPages').dataset.cols===String(v),value);
}
export async function select(page,id){await target(page,id).click();await page.waitForFunction(id=>document.getElementById('page-'+id).getAttribute('aria-pressed')==='true',id);}
export async function settingsPanel(page,open=true){
  if(await page.locator('#settingsPanel').isVisible()!==open)await page.locator('#settingsToggle').click();
}
export async function switchBook(page,prefix){
  await settingsPanel(page);await page.locator('#prefix').fill(prefix);await page.locator('#apply').click();await ready(page);
}
export async function currentState(page,scope,book=BOOK){return page.evaluate(({scope,book})=>JSON.parse(localStorage.getItem(`immich-fotobuch:${scope}:${book}`)),{scope,book});}
export async function settle(page){
  await page.evaluate(async()=>{
    await document.fonts.ready;
    document.activeElement?.blur();
    document.getElementById('toast').hidden=true;
    document.getElementById('version').textContent='0.3.5';
    const images=[...document.querySelectorAll('img[src]')].filter(img=>img.getClientRects().length&&getComputedStyle(img).visibility!=='hidden');
    for(const img of images)img.loading='eager';
    await Promise.all(images.map(img=>img.decode()));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
}
