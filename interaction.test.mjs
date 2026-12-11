import {test} from 'node:test';
import assert from 'node:assert/strict';
import {photoImageSize,dropAssignment,pageOrderStorageKey,reconcilePageOrder,movePage} from './public/interaction.mjs';
test('Zoom und Displayauflösung bestimmen die Immich-Bildgröße',()=>{
  assert.equal(photoImageSize(1200,12,1),'thumbnail');
  assert.equal(photoImageSize(1200,3,1),'preview');
  assert.equal(photoImageSize(1200,6,1),'thumbnail');
  assert.equal(photoImageSize(1200,6,2),'preview');
  assert.equal(photoImageSize(2200,6,1),'preview');
  assert.equal(photoImageSize(500,2,1),'thumbnail');
  assert.equal(photoImageSize(500,1,1),'preview');
});
test('Foto auf Seitenliste oder geöffnete Seite und Seitenlabel auf Foto',()=>{
  const membership=id=>new Set(id==='already'?['p1']:[]);
  const page={kind:'page',pageId:'p1'};
  const photo={kind:'photo',id:'a'};
  assert.deepEqual(dropAssignment(photo,page,membership),{id:'a',tagId:'p1',remove:false});
  assert.deepEqual(dropAssignment(page,photo,membership),{id:'a',tagId:'p1',remove:false});
  assert.equal(dropAssignment(page,{kind:'photo',id:'already'},membership),null);
  assert.equal(dropAssignment({kind:'photo',id:'already'},page,membership),null);
  assert.equal(dropAssignment(page,{kind:'timeline'},membership),null);
});
test('Zurück in die Timeline entfernt nur den Quelltag; andere Seite fügt hinzu',()=>{
  const membership=()=>new Set(['p1','p2']);
  const drag={kind:'photo',id:'a',source:'p1'};
  assert.deepEqual(dropAssignment(drag,{kind:'timeline'},membership),{id:'a',tagId:'p1',remove:true});
  assert.deepEqual(dropAssignment(drag,{kind:'page',pageId:'p3'},membership),{id:'a',tagId:'p3',remove:false});
  assert.equal(dropAssignment(drag,{kind:'page',pageId:'p1'},membership),null);
  assert.equal(dropAssignment({kind:'photo',id:'a'},{kind:'timeline'},membership),null);
});

test('Seitenreihenfolge: vor und nach einer Seite ablegen, unveränderte Reihenfolge erkennen',()=>{
  const pages=['a','b','c','d'].map(id=>({id,name:'Seite '+id}));
  const ids=p=>p.map(x=>x.id);
  assert.deepEqual(ids(movePage(pages,'d','b','before')),['a','d','b','c']);
  assert.deepEqual(ids(movePage(pages,'a','d','after')),['b','c','d','a']);
  assert.deepEqual(ids(movePage(pages,'b','c','after')),['a','c','b','d']);
  assert.deepEqual(ids(pages),['a','b','c','d']);
  assert.strictEqual(movePage(pages,'a','b','before'),pages);
  assert.strictEqual(movePage(pages,'d','d','after'),pages);
  assert.strictEqual(movePage(pages,'unknown','a','before'),pages);
  assert.strictEqual(movePage(pages,'b','unknown','after'),pages);
  assert.strictEqual(movePage(pages,'b','a','invalid'),pages);
});
test('Gespeicherte Reihenfolge übersteht Umbenennen, neue und gelöschte Seitentags',()=>{
  const pages=[{id:'a',name:'Umbenannt'},{id:'c',name:'Seite 03'},{id:'d',name:'Neue Seite'}];
  assert.deepEqual(reconcilePageOrder(pages,['c','b','a','a','unknown']).map(p=>p.id),['c','a','d']);
  assert.equal(reconcilePageOrder(pages,['c','a'])[1].name,'Umbenannt');
  assert.deepEqual(reconcilePageOrder(pages,null),pages);
});
test('Reihenfolge wird separat pro Fotobuch und Immich-Konfiguration gespeichert',()=>{
  const a=pageOrderStorageKey('server1','Fotobuch/Urlaub');
  const b=pageOrderStorageKey('server1','Fotobuch/Familie');
  const c=pageOrderStorageKey('server2','Fotobuch/Urlaub');
  assert.equal(new Set([a,b,c]).size,3);
  const store=new Map([[a,['b','a']],[b,['a','b']]]);
  const pages=['a','b'].map(id=>({id}));
  assert.deepEqual(reconcilePageOrder(pages,store.get(a)).map(p=>p.id),['b','a']);
  assert.deepEqual(reconcilePageOrder(pages,store.get(b)).map(p=>p.id),['a','b']);
  assert.deepEqual(reconcilePageOrder(pages,store.get(c)).map(p=>p.id),['a','b']);
  assert.deepEqual(reconcilePageOrder(pages,store.get(a)).map(p=>p.id),['b','a']);
});
