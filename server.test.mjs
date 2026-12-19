import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createApp, pageTags, prefixOf } from './server.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const P1=id(1),P2=id(2),OUT=id(3),A=id(101),B=id(102);
const prefix='Fotobuch/Urlaub';
const tag=(id,value)=>({id,value});
async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return `http://127.0.0.1:${server.address().port}`;}
async function mock(t){
  const tags=[tag(P1,`${prefix}/Seite 01`),tag(P2,`${prefix}/Seite 02`),tag(OUT,'Privat/Andere')];
  const membership=new Map([[P1,new Set([A])],[P2,new Set([B])],[OUT,new Set([A])]]);
  const calls=[];
  const upstream=http.createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c);const b=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):null;
    calls.push({url:req.url,method:req.method,body:b});
    const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
    if(req.headers['x-api-key']!=='secret')return send({},403);
    if(req.url==='/api/tags'&&req.method==='GET')return send(tags);
    if(req.url==='/api/tags'&&req.method==='PUT'){for(const value of b.tags){if(!tags.some(x=>x.value===value)){const newId=id(tags.length+10);tags.push(tag(newId,value));membership.set(newId,new Set());}}return send(tags);}
    const tagRoute=req.url.match(/^\/api\/tags\/([^/]+)$/);
    if(tagRoute){
      const index=tags.findIndex(x=>x.id===tagRoute[1]);
      if(index<0)return send({},404);
      if(req.method==='PATCH'||req.method==='PUT'){
        const current=tags[index], parts=current.value.split('/');
        parts[parts.length-1]=b.name;
        current.value=parts.join('/');
        return send(current);
      }
      if(req.method==='DELETE'){
        membership.delete(tags[index].id);tags.splice(index,1);res.writeHead(204);return res.end();
      }
    }
    if(req.url==='/api/search/metadata'&&req.method==='POST'){
      const ids=b.tagIds?Array.from(membership.get(b.tagIds[0])||[]):[A,B];
      const items=(b.page===1?ids:[]).map(id=>({id,originalFileName:`${id}.jpg`,fileCreatedAt:'2026-01-02T10:00:00Z',localDateTime:'2026-01-02T11:00:00Z'}));
      return send({assets:{items,nextPage:null}});
    }
    const match=req.url.match(/^\/api\/tags\/([^/]+)\/assets$/);
    if(match){const set=membership.get(match[1]);return send(b.ids.map(id=>{if(id===idInvalid)return {id,success:false,error:'no_permission'};if(req.method==='PUT')set.add(id);else set.delete(id);return {id,success:true};}));}
    if(/^\/api\/assets\/[^/]+\/thumbnail\?size=(thumbnail|preview)$/.test(req.url)){
      res.writeHead(200,{'Content-Type':'image/png'});return res.end(Buffer.from('fake image'));
    }
    return send({},404);
  });
  const upstreamUrl=await listen(upstream);const server=createApp({IMMICH_URL:upstreamUrl,IMMICH_API_KEY:'secret',APP_USERNAME:'test',APP_PASSWORD:'pass'});const url=await listen(server);
  t.after(()=>{server.closeAllConnections();server.close();upstream.closeAllConnections();upstream.close();});
  async function req(path,method='GET',b,auth=true){const headers={...(auth?{Authorization:`Basic ${Buffer.from('test:pass').toString('base64')}`} : {}),...(b?{'Content-Type':'application/json','x-fotobuch-action':'1'}:{})};const r=await fetch(url+path,{method,headers,body:b?JSON.stringify(b):undefined});return {status:r.status,data:await r.json()};}
  return {req,membership,calls,tags,url};
}
const idInvalid=id(999);
const query=`prefix=${encodeURIComponent(prefix)}`;
test('Präfix isoliert direkte Seitentags, natürliche Sortierung',()=>{
  const actual=pageTags([tag(P2,`${prefix}/Seite 10`),tag(P1,`${prefix}/Seite 2`),tag(OUT,'Fotobuch/Urlaubsbilder/Seite 1'),tag(id(4),`${prefix}/Seite 2/Untertag`),tag(id(5),prefix)],prefix+'/');
  assert.deepEqual(actual.map(t=>t.id),[P1,P2]);assert.equal(prefixOf(' Fotobuch/Urlaub/ '),prefix);assert.throws(()=>prefixOf(''));
});
test('Timeline und Mitgliedschaft: nur Bilder, Datum, n:m-Erkennung und Entzug',async t=>{
  const {req,membership,calls}=await mock(t);
  const bounds='after=2026-01-01T00%3A00%3A00.000Z&before=2026-12-31T23%3A59%3A59.999Z';
  const timeline=await req(`/api/timeline?${bounds}&page=1`);assert.equal(timeline.status,200);assert.equal(timeline.data.items.length,2);
  const call=calls.find(c=>c.url==='/api/search/metadata');assert.equal(call.body.type,'IMAGE');assert.equal(call.body.takenAfter,'2026-01-01T00:00:00.000Z');assert.equal(call.body.order,'asc');assert.equal(call.body.visibility,'timeline');
  const initial=await req(`/api/memberships?${query}&${bounds}`);assert.deepEqual(initial.data,[{tagId:P1,assetIds:[A]},{tagId:P2,assetIds:[B]}]);
  const add=await req(`/api/pages/${P2}/assets`,'PUT',{prefix,ids:[A,idInvalid]});assert.deepEqual(add.data.successIds,[A]);assert.equal(add.data.failures[0].id,idInvalid);assert(membership.get(P1).has(A));assert(membership.get(P2).has(A));
  const both=await req(`/api/memberships?${query}`);assert(both.data.every(r=>r.assetIds.includes(A)));
  const remove=await req(`/api/pages/${P1}/assets`,'DELETE',{prefix,ids:[A]});assert.deepEqual(remove.data.successIds,[A]);assert(!membership.get(P1).has(A));assert(membership.get(P2).has(A));assert(membership.get(OUT).has(A));
});
test('Seitentags vorab anlegen, Upsert wiederholbar; fremde Ziele ablehnen',async t=>{
  const {req,calls,membership}=await mock(t);
  const create=await req('/api/pages','POST',{prefix,names:['Seite 03','Seite 01','Seite 03']});assert.equal(create.status,200);assert.equal(create.data.length,3);assert.deepEqual(calls.find(c=>c.url==='/api/tags'&&c.method==='PUT').body.tags,[`${prefix}/Seite 03`,`${prefix}/Seite 01`]);
  assert.equal((await req('/api/pages','POST',{prefix,names:['Seite 03']})).data.length,3);
  assert.equal((await req(`/api/pages/${OUT}/assets`,'DELETE',{prefix,ids:[A]})).status,403);assert(membership.get(OUT).has(A));
  assert.equal((await req('/api/pages','POST',{prefix,names:['a/b']})).status,400);
  assert.equal((await req('/api/pages')).status,400);
  assert.equal((await req('/api/timeline?page=0')).status,400);
  assert.equal((await req('/api/config','GET',undefined,false)).status,401);
  const cfg=await req('/api/config');assert(!JSON.stringify(cfg.data).includes('secret'));
});

test('Seite umbenennen: gleiche Tag-ID, alle Zuordnungen bleiben, Konflikte ablehnen',async t=>{
  const {req,membership,calls,tags}=await mock(t);
  const rename=await req(`/api/pages/${P1}`,'PATCH',{prefix,name:'Ausflug'});
  assert.equal(rename.status,200);assert(rename.data.pages.some(p=>p.id===P1&&p.name==='Ausflug'));
  assert(membership.get(P1).has(A));assert(membership.get(OUT).has(A));
  assert.deepEqual(calls.find(c=>c.method==='PATCH').body,{name:'Ausflug'});
  assert.equal((await req(`/api/pages/${P1}`,'PATCH',{prefix,name:'Seite 02'})).status,409);
  assert.equal((await req(`/api/pages/${P1}`,'PATCH',{prefix,name:'x/y'})).status,400);
  assert.equal((await req(`/api/pages/${OUT}`,'PATCH',{prefix,name:'Fremd'})).status,403);
  tags.push(tag(id(9),`${prefix}/Ausflug/Untertag`));
  assert.equal((await req(`/api/pages/${P1}`,'PATCH',{prefix,name:'Anders'})).status,409);
  assert.equal((await req(`/api/pages/${P1}`,'DELETE',{prefix,confirm:`${prefix}/Ausflug`})).status,409);
});
test('Seite löschen: explizite Bestätigung, andere Tags und Fotos unberührt',async t=>{
  const {req,membership,calls}=await mock(t);
  assert.equal((await req(`/api/pages/${P1}`,'DELETE',{prefix})).status,400);
  assert.equal((await req(`/api/pages/${OUT}`,'DELETE',{prefix,confirm:'Privat/Andere'})).status,403);
  assert.equal((await req(`/api/pages/${P2}/assets`,'PUT',{prefix,ids:[A]})).status,200);
  const removed=await req(`/api/pages/${P1}`,'DELETE',{prefix,confirm:`${prefix}/Seite 01`});
  assert.equal(removed.status,200);assert(!removed.data.pages.some(p=>p.id===P1));assert(!membership.has(P1));
  assert(membership.get(P2).has(A));assert(membership.get(OUT).has(A));
  assert.equal(calls.filter(c=>c.method==='DELETE'&&c.url===`/api/tags/${P1}`).length,1);
  assert.equal((await req('/api/timeline')).data.items.length,2);
});

test('Timeline-Bildgrößen: beide Immich-Varianten werden weitergeleitet',async t=>{
  const {url,calls}=await mock(t);
  for(const size of ['thumbnail','preview']){
    const r=await fetch(`${url}/api/thumbnail/${A}?size=${size}`,{headers:{Authorization:`Basic ${Buffer.from('test:pass').toString('base64')}`}});
    assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');await r.arrayBuffer();
    assert(calls.some(c=>c.url===`/api/assets/${A}/thumbnail?size=${size}`));
  }
  const module=await fetch(`${url}/assets/interaction.mjs`,{headers:{Authorization:`Basic ${Buffer.from('test:pass').toString('base64')}`}});
  assert.equal(module.status,200);assert.match(await module.text(),/dropAssignment/);
});

test('Gezielte Zuordnungsabfrage für schnell angelegte Seiten',async t=>{
  const {req,calls}=await mock(t);
  const created=await req('/api/pages','POST',{prefix,names:['Anreise']});
  assert.equal(created.status,200);
  const page=created.data.find(p=>p.name==='Anreise');
  assert(page);
  const before=calls.length;
  const memberships=await req(`/api/memberships?${query}&tagId=${page.id}`);
  assert.equal(memberships.status,200);
  assert.deepEqual(memberships.data,[{tagId:page.id,assetIds:[]}]);
  const searches=calls.slice(before).filter(c=>c.url==='/api/search/metadata');
  assert.equal(searches.length,1);
  assert.deepEqual(searches[0].body.tagIds,[page.id]);
  assert.equal((await req(`/api/memberships?${query}&tagId=${OUT}`)).status,403);
  assert.equal((await req(`/api/memberships?${query}&tagId=invalid`)).status,400);
});

test('Server-Fotobücher: Migration, zentrale Reihenfolge, Arbeitsstand und Präfix-Isolation',async t=>{
  const {req,tags,membership}=await mock(t);
  const initial={from:'2026-01-01',to:'2026-12-31',anchor:{id:A,page:1,offset:-25,height:200}};
  const updated={from:'2026-01-02',to:'2026-12-31',anchor:{id:B,page:3,offset:-18,height:180}};
  assert.deepEqual((await req('/api/books')).data,[]);
  const registered=await req('/api/book','POST',{prefix,order:[P2,P1,OUT],progress:initial});
  assert.equal(registered.status,200);assert.deepEqual(registered.data.order,[P2,P1]);assert.deepEqual(registered.data.progress,initial);
  assert.deepEqual((await req('/api/books')).data,[{prefix}]);
  assert.deepEqual((await req('/api/pages?'+query)).data.map(p=>p.id),[P2,P1]);
  assert.equal((await req('/api/book','PATCH',{prefix,progress:updated})).status,200);
  const reopened=await req('/api/book','POST',{prefix,order:[P1,P2],progress:initial});
  assert.deepEqual(reopened.data.order,[P2,P1]);assert.deepEqual(reopened.data.progress,updated);
  const family='Fotobuch/Familie',F=id(100);
  tags.push(tag(F,family+'/Seite 01'));membership.set(F,new Set());
  await req('/api/book','POST',{prefix:family,progress:initial});
  await req('/api/book','PATCH',{prefix,order:[P1,P2]});
  assert.deepEqual((await req('/api/book?prefix='+encodeURIComponent(family))).data.order,[F]);
  assert.deepEqual((await req('/api/book?prefix='+encodeURIComponent(family))).data.progress,initial);
  const created=await req('/api/pages','POST',{prefix,names:['Anreise']});
  const newId=created.data.find(p=>p.name==='Anreise').id;
  assert.deepEqual((await req('/api/book?'+query)).data.order,[P1,P2,newId]);
  await req(`/api/pages/${P1}`,'PATCH',{prefix,name:'Zug'});
  assert.deepEqual((await req('/api/book?'+query)).data.order,[P1,P2,newId]);
  await req(`/api/pages/${P2}`,'DELETE',{prefix,confirm:prefix+'/Seite 02'});
  assert.deepEqual((await req('/api/book?'+query)).data.order,[P1,newId]);
  assert.deepEqual((await req('/api/book?'+query)).data.progress,updated);
  assert.equal((await req('/api/book','PATCH',{prefix,progress:{...initial,from:'2026-02-31'}})).status,400);
  assert.equal((await req('/api/book','PATCH',{prefix,progress:{...initial,anchor:{...initial.anchor,page:0}}})).status,400);
  assert.equal((await req('/api/book','PATCH',{prefix,order:['invalid']})).status,400);
  assert.equal((await req('/api/books','GET',undefined,false)).status,401);
});

test('Review ohne Timeline-Grenzen, Aufnahmezeit und serverseitiger JSON-Export',async t=>{
  const {req,calls,tags}=await mock(t);
  const review=await req('/api/review?'+query+'&tagId='+P1+'&after=2030-01-01');
  assert.equal(review.status,200);
  assert.deepEqual(review.data.items,[{id:A,name:A+'.jpg',localDateTime:'2026-01-02T11:00:00Z',takenAt:'2026-01-02T10:00:00Z'}]);
  const search=calls.find(c=>c.url==='/api/search/metadata').body;
  assert.deepEqual(search.tagIds,[P1]);assert.equal(search.type,'IMAGE');assert.equal(search.takenAfter,undefined);assert.equal(search.visibility,undefined);
  assert.equal((await req('/api/review?'+query+'&tagId='+OUT)).status,403);
  assert.equal((await req('/api/review?'+query+'&tagId=bad')).status,400);
  assert.equal((await req('/api/review?'+query+'&tagId='+P1+'&page=0')).status,400);
  assert.equal((await req('/api/review?'+query+'&tagId='+P1,'GET',undefined,false)).status,401);
  await req('/api/book','POST',{prefix,order:[P2,P1]});
  tags.push(tag(id(44),prefix+'/Anreise'));
  const result=await req('/api/book/export?'+query);
  assert.deepEqual(result.data,{version:1,prefix,pages:[
    {position:1,name:'Seite 02',tag:prefix+'/Seite 02',tagId:P2},
    {position:2,name:'Seite 01',tag:prefix+'/Seite 01',tagId:P1},
    {position:3,name:'Anreise',tag:prefix+'/Anreise',tagId:id(44)}
  ]});
  assert.equal((await req('/api/book/export?'+query,'GET',undefined,false)).status,401);
});
