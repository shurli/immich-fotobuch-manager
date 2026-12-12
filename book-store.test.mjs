import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBookStore} from './book-store.mjs';
import {sharedProgress,localBookPrefixes,scaledAnchorOffset,SharedBooks} from './public/books.mjs';

test('Fotobuchdatei bleibt über Server-Neustart erhalten, Änderungen werden serialisiert',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'fotobuch-test-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'books.json'),a=createBookStore(path);
  const progress={from:'2026-01-01',to:'2026-12-31',anchor:{id:'photo',page:2,offset:-10,height:100}};
  await a.ensure('Fotobuch/A',{order:['p2','p1'],progress});
  await a.ensure('Fotobuch/B',{order:['p3']});
  await Promise.all([a.patch('Fotobuch/A',{order:['p1','p2']}),a.patch('Fotobuch/A',{progress:{...progress,anchor:{...progress.anchor,page:3}}})]);
  const b=createBookStore(path),record=await b.get('Fotobuch/A');
  assert.deepEqual(record.order,['p1','p2']);assert.equal(record.progress.anchor.page,3);
  assert.deepEqual(await b.list(),[{prefix:'Fotobuch/A'},{prefix:'Fotobuch/B'}]);
  assert.deepEqual((await b.ensure('Fotobuch/A',{order:[],progress:null})),record);
  assert.deepEqual((await b.reconcile('Fotobuch/A',[{id:'p2'},{id:'p3'}])).map(p=>p.id),['p2','p3']);
  assert.deepEqual((await b.get('Fotobuch/A')).progress,record.progress);
  assert.deepEqual((await b.get('Fotobuch/B')).order,['p3']);
  assert.equal(JSON.parse(await readFile(path,'utf8')).version,1);
});
test('Geräteunabhängiger Fotoanker und Migration alter Browser-Präfixe',()=>{
  const keys=['immich-fotobuch:scope:Fotobuch/A','immich-fotobuch:scope:last-prefix','immich-fotobuch:other:Fotobuch/X','immich-fotobuch-page-order:'+JSON.stringify(['scope','Fotobuch/B'])];
  assert.deepEqual(localBookPrefixes({length:keys.length,key:i=>keys[i]},'scope'),['Fotobuch/A','Fotobuch/B']);
  const progress=sharedProgress({from:'2026-01-01',to:'',anchor:{id:'photo',page:3,offset:-30}},150);
  assert.equal(scaledAnchorOffset(progress.anchor,450),-90);
  assert.equal(scaledAnchorOffset({...progress.anchor,offset:10},450),10);
});
test('Server-Sync puffert Scrollposition, schreibt Reihenfolge separat und überschreibt beim Öffnen nicht blind',async()=>{
  const calls=[],records=new Map();
  const client=new SharedBooks(async(path,method,body)=>{
    calls.push({path,method,body});
    if(path==='/api/books')return [...records.keys()].map(prefix=>({prefix}));
    if(method==='POST'){
      if(!records.has(body.prefix))records.set(body.prefix,{prefix:body.prefix,order:body.order??[],progress:body.progress??null});
      return records.get(body.prefix);
    }
    const next={...records.get(body.prefix),...body};records.set(body.prefix,next);return next;
  },message=>assert.fail(message));
  await client.open('A',{order:['one']});
  const first={from:'',to:'',anchor:{id:'a',page:1,offset:0}},latest={...first,anchor:{id:'b',page:1,offset:-12}};
  client.progress('A',first);client.progress('A',latest);await client.order('A',['two','one']);await client.flush();
  assert.equal(calls.filter(c=>c.method==='PATCH'&&c.body.progress).length,1);
  assert.deepEqual(records.get('A').progress,latest);
  assert.deepEqual(records.get('A').order,['two','one']);
  const again=await client.open('A',{progress:first,order:['one']});assert.deepEqual(again.progress,latest);
  await client.open('B',{progress:first});assert.deepEqual(await client.list(),['A','B']);
});
