import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { timingSafeEqual, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createBookStore } from './book-store.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIZE = 100;
const TAG_SIZE = 500;
const VERSION = '0.5.0';
const fail = (status, message) => Object.assign(new Error(message), { status });
const digest = value => createHash('sha256').update(value).digest();
const safeEqual = (a, b) => timingSafeEqual(digest(a), digest(b));
const compare = (a, b) => a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' });

export function prefixOf(raw) {
  const value = String(raw ?? '').trim().replace(/\/+$/, '');
  if (!value || value.length > 150 || value.split('/').some(s => !s.trim() || s !== s.trim() || /[\x00-\x1f]/.test(s))) throw fail(400, 'Gültiges, nicht leeres Tag-Präfix angeben.');
  return value;
}
export function pageTags(tags, prefix) {
  const start = `${prefixOf(prefix)}/`;
  if (!Array.isArray(tags)) throw fail(502, 'Unerwartete Antwort der Immich-Tag-API.');
  return tags.filter(t => UUID.test(t.id) && typeof t.value === 'string' && t.value.startsWith(start) && t.value.length > start.length && !t.value.slice(start.length).includes('/'))
    .map(t => ({id:t.id, name:t.value.slice(start.length), value:t.value}))
    .sort((a,b) => compare(a.name,b.name));
}
function pageName(raw) {
  if(typeof raw!=='string') throw fail(400,'Seitennamen müssen Text sein.');
  const value=raw.trim();
  if(!value||value.length>100||value.includes('/')||/[\x00-\x1f]/.test(value)) throw fail(400,'Seitennamen dürfen nicht leer sein oder / enthalten.');
  return value;
}
function uuid(value) { if (!UUID.test(value ?? '')) throw fail(400, 'Ungültige ID.'); return value; }
function bounds(query) {
  const result = {};
  for (const [q,k] of [['after','takenAfter'],['before','takenBefore']]) {
    const value = query.get(q);
    if (value) {
      if (!/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value))) throw fail(400, 'Ungültige Datumsgrenze.');
      result[k] = new Date(value).toISOString();
    }
  }
  if (result.takenAfter && result.takenBefore && result.takenAfter > result.takenBefore) throw fail(400,'Startdatum liegt nach dem Enddatum.');
  return result;
}
function calendarDate(value){
  if(value==='')return value;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw fail(400,'Ungültiges Fotobuch-Datum.');
  return value;
}
function bookProgress(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw fail(400,'Ungültiger Arbeitsstand.');
  const from=calendarDate(value.from),to=calendarDate(value.to);
  if(from&&to&&from>to)throw fail(400,'Startdatum liegt nach dem Enddatum.');
  let anchor=null;
  if(value.anchor!=null){
    const a=value.anchor;
    if(typeof a!=='object'||!Number.isSafeInteger(a.page)||a.page<1||a.page>100000||!Number.isFinite(a.offset)||Math.abs(a.offset)>100000)throw fail(400,'Ungültige Scrollposition.');
    anchor={id:uuid(a.id),page:a.page,offset:a.offset};
    if(a.height!==undefined){
      if(!Number.isFinite(a.height)||a.height<=0||a.height>100000)throw fail(400,'Ungültige Bildhöhe.');
      anchor.height=a.height;
    }
  }
  return {from,to,anchor};
}
function orderedIds(raw,pages){
  if(raw!==null&&(!Array.isArray(raw)||raw.length>2000))throw fail(400,'Ungültige Seitenreihenfolge (max. 2000 IDs).');
  const remaining=new Set(pages.map(page=>page.id)),order=[];
  for(const id of raw||[]){uuid(id);if(remaining.delete(id))order.push(id);}
  return order.concat([...remaining]);
}
function pageNumber(raw) { const n = Number(raw || 1); if (!Number.isSafeInteger(n) || n < 1 || n > 100000) throw fail(400,'Ungültige Seitennummer der Timeline.'); return n; }
function json(res, status, value) { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}); res.end(JSON.stringify(value)); }
async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '') || req.headers['x-fotobuch-action'] !== '1') throw fail(403,'Aktionsheader und JSON erforderlich.');
  let length=0; const chunks=[];
  for await (const chunk of req) { length+=chunk.length; if(length>100000) throw fail(413,'Anfrage zu groß.'); chunks.push(chunk); }
  try { const data=JSON.parse(Buffer.concat(chunks).toString()); if (!data || Array.isArray(data) || typeof data!=='object') throw new Error(); return data; } catch { throw fail(400,'Ungültiges JSON.'); }
}
async function mapLimit(values, limit, fn) {
  const results = new Array(values.length); let cursor = 0;
  await Promise.all(Array.from({length:Math.min(limit, values.length)}, async()=>{ while(cursor<values.length){const i=cursor++; results[i]=await fn(values[i]);} }));
  return results;
}
export function createApp(env = process.env) {
  const url = (env.IMMICH_URL || 'http://immich_server:2283').replace(/\/+$/, '').replace(/\/api$/, '');
  const publicUrl = (env.IMMICH_PUBLIC_URL || url).replace(/\/+$/, '').replace(/\/api$/, '');
  for (const value of [url, publicUrl]) if (!['http:','https:'].includes(new URL(value).protocol)) throw new Error('IMMICH_URL muss HTTP(S) verwenden.');
  const key = env.IMMICH_API_KEY || '';
  const user = env.APP_USERNAME || '', password = env.APP_PASSWORD || '';
  if (!!user !== !!password) throw new Error('APP_USERNAME und APP_PASSWORD gemeinsam konfigurieren.');
  const defaultPrefix = prefixOf(env.FOTOBOOK_TAG_PREFIX || 'Fotobuch');
  const scope = createHash('sha256').update(`${url}\0${key}`).digest('hex').slice(0,20);
  const timeout = Number(env.REQUEST_TIMEOUT_MS || 30000);
  const books=createBookStore(env.FOTOBOOK_DATA_DIR?resolve(env.FOTOBOOK_DATA_DIR,'books.json'):null);
  async function immich(route, method='GET', payload) {
    if (!key) throw fail(503,'IMMICH_API_KEY ist nicht konfiguriert.');
    let r;
    try { r = await fetch(`${url}/api${route}`, {method, headers:{'x-api-key':key, ...(payload===undefined?{}:{'Content-Type':'application/json'})}, body:payload===undefined?undefined:JSON.stringify(payload), redirect:'error', signal:AbortSignal.timeout(timeout)}); }
    catch { throw fail(502,'Immich ist nicht erreichbar oder antwortet zu langsam.'); }
    if (!r.ok) throw Object.assign(fail(r.status===401||r.status===403?403:502,`Immich ${method} ${route.split('?')[0]}: HTTP ${r.status}. API-Rechte und Version prüfen.`),{upstreamStatus:r.status});
    return r;
  }
  async function api(route, method, payload) { const r=await immich(route,method,payload); return r.status===204?null:r.json(); }
  async function tags(prefix) { return pageTags(await api('/tags'),prefix); }
  async function search(filter, page, size) {
    const data=await api('/search/metadata','POST',{type:'IMAGE',visibility:'timeline',page,size,order:'asc',withExif:false,withPeople:false,withStacked:false,...filter});
    const c=data?.assets ?? data;
    if(!Array.isArray(c?.items)) throw fail(502,'Unerwartete Antwort der Immich-Suche.');
    const next=Number(c.nextPage);
    return {items:c.items,nextPage:Number.isSafeInteger(next)&&next>page?next:c.items.length===size?page+1:null};
  }
  async function tagMembers(tagId, filter) {
    const ids=new Set(); let page=1;
    while(page!==null){
      const result=await search({...filter,tagIds:[tagId]},page,TAG_SIZE);
      let added=0; for(const a of result.items) if(UUID.test(a.id)&&!ids.has(a.id)){ids.add(a.id);added++;}
      if(result.nextPage!==null&&!added) throw fail(502,'Immich liefert wiederholte Suchseiten.');
      page=result.nextPage;
    }
    return [...ids];
  }
  const files = {'/':['index.html','text/html'], '/assets/app.js':['app.js','text/javascript'], '/assets/interaction.mjs':['interaction.mjs','text/javascript'], '/assets/books.mjs':['books.mjs','text/javascript'], '/assets/styles.css':['styles.css','text/css']};
  return http.createServer(async (req,res)=>{
    try {
      const u=new URL(req.url,'http://localhost'); const method=req.method; const p=u.pathname;
      if (p==='/healthz' && method==='GET') return json(res,200,{ok:true,version:VERSION});
      if(user && !safeEqual(req.headers.authorization||'',`Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`)) {res.setHeader('WWW-Authenticate','Basic realm="Immich Fotobuch Manager"');return json(res,401,{error:'Anmeldung erforderlich.'});}
      res.setHeader('X-Content-Type-Options','nosniff'); res.setHeader('Referrer-Policy','no-referrer'); res.setHeader('X-Frame-Options','DENY');
      if (method==='GET' && p==='/api/config') return json(res,200,{version:VERSION,defaultPrefix,publicUrl,scope,configured:!!key});
      if(method==='GET'&&p==='/api/books')return json(res,200,await books.list());
      if(method==='GET'&&p==='/api/book')return json(res,200,await books.get(prefixOf(u.searchParams.get('prefix'))));
      if(method==='POST'&&p==='/api/book'){
        const b=await body(req),prefix=prefixOf(b.prefix),existing=await books.get(prefix);
        if(existing){
          // Reconcile externally added/deleted Immich tags on opening a book.
          await books.reconcile(prefix,await tags(prefix));
          return json(res,200,await books.get(prefix));
        }
        const pages=await tags(prefix);
        const initial={order:orderedIds(b.order??null,pages),progress:b.progress==null?null:bookProgress(b.progress)};
        return json(res,200,await books.ensure(prefix,initial));
      }
      if(method==='PATCH'&&p==='/api/book'){
        const b=await body(req),prefix=prefixOf(b.prefix),patch={};
        if(!(await books.get(prefix)))throw fail(404,'Fotobuch zuerst öffnen.');
        if(Object.hasOwn(b,'progress'))patch.progress=bookProgress(b.progress);
        if(Object.hasOwn(b,'order'))patch.order=orderedIds(b.order,await tags(prefix));
        if(!Object.keys(patch).length)throw fail(400,'Keine Fotobuch-Änderung angegeben.');
        return json(res,200,await books.patch(prefix,patch));
      }
      if (method==='GET' && p==='/api/book/export'){
        const prefix=prefixOf(u.searchParams.get('prefix'));
        const ordered=await books.reconcile(prefix,await tags(prefix));
        const data={version:1,prefix,pages:ordered.map((t,i)=>({position:i+1,name:t.name,tag:t.value,tagId:t.id}))};
        res.setHeader('Content-Disposition','attachment; filename="fotobuch-seiten.json"');
        return json(res,200,data);
      }
      if (method==='GET' && p==='/api/review'){
        const prefix=prefixOf(u.searchParams.get('prefix')),tagId=uuid(u.searchParams.get('tagId'));
        if(!(await tags(prefix)).some(t=>t.id===tagId))throw fail(403,'Nur Seitentags des gewählten Präfixes sind erlaubt.');
        const page=pageNumber(u.searchParams.get('page'));
        // Review is deliberately independent of the timeline's date bounds.
        const r=await search({tagIds:[tagId],visibility:undefined},page,SIZE);
        return json(res,200,{page,nextPage:r.nextPage,items:r.items.filter(a=>UUID.test(a.id)).map(a=>({
          id:a.id,name:a.originalFileName||'Foto',localDateTime:a.localDateTime||null,takenAt:a.fileCreatedAt||null
        }))});
      }
      if (method==='GET' && p==='/api/pages'){
        const prefix=prefixOf(u.searchParams.get('prefix'));return json(res,200,await books.reconcile(prefix,await tags(prefix)));
      }
      if (method==='POST' && p==='/api/pages') {
        const b=await body(req); const prefix=prefixOf(b.prefix);
        if(!Array.isArray(b.names)||!b.names.length||b.names.length>200) throw fail(400,'1 bis 200 Seitennamen angeben.');
        const names=[...new Set(b.names.map(pageName))];
        await api('/tags','PUT',{tags:names.map(n=>`${prefix}/${n}`)});
        return json(res,200,await books.reconcile(prefix,await tags(prefix),true));
      }
      const pageRoute=p.match(/^\/api\/pages\/([^/]+)$/);
      if(pageRoute && (method==='PATCH'||method==='DELETE')){
        const b=await body(req); const prefix=prefixOf(b.prefix), tagId=uuid(pageRoute[1]);
        const all=await api('/tags');
        const page=pageTags(all,prefix).find(t=>t.id===tagId);
        if(!page) throw fail(403,'Nur Seitentags des gewählten Präfixes sind erlaubt.');
        if(all.some(t=>typeof t.value==='string'&&t.value.startsWith(page.value+'/'))) throw fail(409,'Diese Seite enthält Untertags. Bitte zuerst die Untertags in Immich bearbeiten.');
        if(method==='PATCH'){
          const name=pageName(b.name), value=`${prefix}/${name}`;
          if(name!==page.name){
            if(all.some(t=>t.id!==tagId&&t.value===value)) throw fail(409,'Eine Seite mit diesem Namen existiert bereits.');
            // Native tag rename preserves the tag ID and all existing asset assignments.
            try { await api(`/tags/${tagId}`,'PATCH',{name}); }
            catch(e){ if(![404,405,501].includes(e.upstreamStatus))throw e; await api(`/tags/${tagId}`,'PUT',{name}); }
          }
          const updated=await tags(prefix);
          if(!updated.some(t=>t.id===tagId&&t.value===value)) throw fail(502,'Immich bestätigt die Umbenennung nicht. Die Immich-Version muss Tag-Umbenennung unterstützen. Bitte neu laden.');
          return json(res,200,{pages:await books.reconcile(prefix,updated,true)});
        }
        // The confirmation applies to the whole tag, not only the current date range.
        if(b.confirm!==page.value) throw fail(400,'Bitte das Löschen dieser Seite ausdrücklich bestätigen.');
        await api(`/tags/${tagId}`,'DELETE');
        const updated=await tags(prefix);
        if(updated.some(t=>t.id===tagId)) throw fail(502,'Immich bestätigt das Löschen nicht. Bitte neu laden.');
        return json(res,200,{pages:await books.reconcile(prefix,updated,true)});
      }
      if (method==='GET' && p==='/api/timeline') {
        const page=pageNumber(u.searchParams.get('page')); const r=await search(bounds(u.searchParams),page,SIZE);
        return json(res,200,{page,nextPage:r.nextPage,items:r.items.filter(a=>UUID.test(a.id)).map(a=>({id:a.id,name:a.originalFileName||'Foto',date:a.localDateTime||a.fileCreatedAt, takenAt:a.fileCreatedAt||a.localDateTime}))});
      }
      if (method==='GET' && p==='/api/memberships') {
        const pages=await tags(prefixOf(u.searchParams.get('prefix'))); const filter=bounds(u.searchParams);
        const requested=u.searchParams.getAll('tagId');
        const ids=new Set(requested.map(uuid));
        if(ids.size>200)throw fail(400,'Maximal 200 Seiten pro gezielter Abfrage.');
        if([...ids].some(id=>!pages.some(page=>page.id===id)))throw fail(403,'Nur Seitentags des gewählten Präfixes sind erlaubt.');
        const targets=ids.size?pages.filter(page=>ids.has(page.id)):pages;
        const members=await mapLimit(targets,4,async t=>({tagId:t.id,assetIds:await tagMembers(t.id,filter)}));
        return json(res,200,members);
      }
      const membership=p.match(/^\/api\/pages\/([^/]+)\/assets$/);
      if (membership && (method==='PUT'||method==='DELETE')) {
        const b=await body(req); const tagId=uuid(membership[1]);
        if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>200) throw fail(400,'1 bis 200 Foto-IDs angeben.');
        const ids=[...new Set(b.ids.map(uuid))];
        if(!(await tags(prefixOf(b.prefix))).some(t=>t.id===tagId)) throw fail(403,'Nur Seitentags des gewählten Präfixes sind erlaubt.');
        const result=await api(`/tags/${tagId}/assets`,method,{ids});
        if(!Array.isArray(result)) throw fail(502,'Unerwartete Antwort der Tag-Zuordnung. Bitte neu laden.');
        const successIds=[],failures=[];
        for(const id of ids){const row=result.find(x=>x.id===id); if(row?.success===true|| (method==='PUT'&&row?.error==='duplicate') || (method==='DELETE'&&row?.error==='not_found')) successIds.push(id); else failures.push({id,error:row?.error||'Keine Bestätigung von Immich'});}
        return json(res,200,{successIds,failures});
      }
      const thumb=p.match(/^\/api\/thumbnail\/([^/]+)$/);
      if(method==='GET'&&thumb){
        const size=u.searchParams.get('size')==='preview'?'preview':'thumbnail'; const r=await immich(`/assets/${uuid(thumb[1])}/thumbnail?size=${size}`);
        const type=r.headers.get('content-type')||''; if(!type.startsWith('image/')||type==='image/svg+xml') throw fail(502,'Immich lieferte kein Rasterbild.');
        res.writeHead(200,{'Content-Type':type,'Cache-Control':'private, max-age=300','X-Content-Type-Options':'nosniff'}); res.end(Buffer.from(await r.arrayBuffer())); return;
      }
      if(method==='GET' && files[p]){const [file,mime]=files[p]; const content=await readFile(resolve(ROOT,'public',file));res.writeHead(200,{'Content-Type':`${mime}; charset=utf-8`,'Cache-Control':'no-cache','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"});return res.end(content);}
      return json(res,404,{error:'Nicht gefunden.'});
    } catch (e) { if(res.headersSent) return res.destroy(); const status=e.status||500; if(status===500) console.error(e.message); return json(res,status,{error:e.status?e.message:'Interner Fehler. Server-Log prüfen.'}); }
  });
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT||3004);createApp({...process.env,FOTOBOOK_DATA_DIR:process.env.FOTOBOOK_DATA_DIR||resolve(ROOT,'data')}).listen(port,'0.0.0.0',()=>console.log(`Immich Fotobuch Manager ${VERSION} auf :${port}`));
}

