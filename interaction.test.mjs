import {test} from 'node:test';
import assert from 'node:assert/strict';
import {photoImageSize,dropAssignment,pageOrderStorageKey,reconcilePageOrder,movePage,fitPageGrid,clampTrayHeight,orderedTimelineAssets,previewNeighbor,quickPageName,trayWheelDelta,trayPhotoWidth,timelineLoadCandidate,movePageMembership} from './public/interaction.mjs';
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
test('Zielseitenfoto wird auf andere Seite verschoben; Timeline und Quellseite sind keine Löschziele',()=>{
  const membership=()=>new Set(['p1','p2']);
  const drag={kind:'photo',id:'a',source:'p1'};
  assert.equal(dropAssignment(drag,{kind:'timeline'},membership),null);
  assert.deepEqual(dropAssignment(drag,{kind:'page',pageId:'p3'},membership),{id:'a',tagId:'p3',remove:false,sourceTagId:'p1'});
  assert.deepEqual(dropAssignment(drag,{kind:'page',pageId:'p2'},membership),{id:'a',tagId:'p2',remove:false,sourceTagId:'p1'});
  assert.equal(dropAssignment(drag,{kind:'page',pageId:'p1'},membership),null);
  assert.equal(dropAssignment({...drag,source:'unknown'},{kind:'page',pageId:'p3'},membership),null);
  assert.equal(dropAssignment({kind:'photo',id:'a'},{kind:'timeline'},membership),null);
});

test('Verschieben bestätigt zuerst das Ziel, entfernt nur die Quelle und erhält weitere Tags',async()=>{
  for(const preexisting of [false,true]){
    const set=new Set(['p1','p3',...(preexisting?['p2']:[])]),calls=[];
    const result=await movePageMembership(set,'p1','p2',async(id,remove)=>{calls.push([id,remove]);if(remove)assert(set.has('p2'));});
    assert.equal(result.status,'moved');
    assert.deepEqual(calls,[['p2',false],['p1',true]]);
    assert.deepEqual([...set].sort(),['p2','p3']);
  }
});
test('Verschieben bei Fehlern: keine Quellentfernung nach fehlgeschlagenem Hinzufügen',async()=>{
  const set=new Set(['p1','p3']),calls=[];
  const result=await movePageMembership(set,'p1','p2',async(id,remove)=>{calls.push([id,remove]);throw Error('offline');});
  assert.equal(result.status,'target-failed');
  assert.deepEqual(calls,[['p2',false]]);
  assert.deepEqual([...set],['p1','p3']);
});
test('Teilweise bestätigtes Verschieben behält das neue Ziel und meldet unsichere Quellentfernung',async()=>{
  const set=new Set(['p1','p3']);
  const result=await movePageMembership(set,'p1','p2',async(id,remove)=>{if(remove)throw Error('offline');});
  assert.equal(result.status,'source-failed');
  assert.deepEqual([...set].sort(),['p1','p2','p3']);
  assert.equal((await movePageMembership(set,'p1','p1',async()=>assert.fail())).status,'unchanged');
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

test('Seitenlayout füllt die Bildschirmhöhe und öffnet weitere Spalten',()=>{
  const one=fitPageGrid(6,700,1400);assert.equal(one.cols,1);assert.equal(one.rows,6);assert.equal(one.overflow,false);
  const many=fitPageGrid(65,700,1400);assert(many.cols>1);assert(many.rows*many.cols>=65);assert.equal(many.overflow,false);
  const compact=fitPageGrid(95,550,1100);assert(compact.rows*compact.cols>=95);assert(compact.sidebarWidth<=1100-300);
  const mobile=fitPageGrid(24,250,650,true);assert(mobile.cols>1);assert(mobile.rows*mobile.cols>=24);assert.equal(mobile.overflow,false);
  const tooMany=fitPageGrid(200,100,400,true);assert.equal(tooMany.overflow,true);assert(tooMany.rows*tooMany.cols>=200);
});
test('Zielseitenhöhe begrenzt sich an die verfügbare Arbeitsfläche',()=>{
  assert.equal(clampTrayHeight(200,800),200);assert.equal(clampTrayHeight(900,600),480);
  assert.equal(clampTrayHeight(-10,600),86);assert.equal(clampTrayHeight(200,170),86);
  assert.equal(clampTrayHeight('invalid',800),160);
});
test('Fotovorschau blättert in Timeline-Reihenfolge auch nach vorangestellten Suchseiten',()=>{
  const a={id:'a'},b={id:'b'},c={id:'c'},d={id:'d'};
  const loaded=new Map([[2,{items:[b,c]}],[3,{items:[c,d]}],[1,{items:[a,b]}]]);
  const items=orderedTimelineAssets(loaded);
  assert.deepEqual(items,[a,b,c,d]);
  assert.strictEqual(previewNeighbor(items,'b',-1),a);
  assert.strictEqual(previewNeighbor(items,'b',1),c);
  assert.strictEqual(previewNeighbor(items,'d',1),null);
  assert.strictEqual(previewNeighbor(items,'a',-1),null);
  assert.strictEqual(previewNeighbor(items,'missing',1),null);
});

test('Schnellanlegen validiert Seitennamen und hängt neue Seiten hinten an',()=>{
  assert.equal(quickPageName('  Anreise  '),'Anreise');
  for(const invalid of ['','   ','A/B','A\nB','x'.repeat(101),null])assert.equal(quickPageName(invalid),null);
  const old=[{id:'b',name:'Zug'},{id:'a',name:'Hotel'}];
  const incoming=[{id:'c',name:'Anreise'},old[1],old[0]];
  assert.deepEqual(reconcilePageOrder(incoming,old.map(p=>p.id)).map(p=>p.id),['b','a','c']);
  const fit=fitPageGrid(old.length+1,700,1400);
  assert(fit.rows*fit.cols>=old.length+1);
});

test('Zielseiten-Mausrad scrollt horizontal und berücksichtigt die Scroll-Einheit',()=>{
  assert.equal(trayWheelDelta(0,120),120);
  assert.equal(trayWheelDelta(0,-120),-120);
  assert.equal(trayWheelDelta(100,15),100);
  assert.equal(trayWheelDelta(-100,15),-100);
  assert.equal(trayWheelDelta(4,20),20);
  assert.equal(trayWheelDelta(0,3,1),48);
  assert.equal(trayWheelDelta(0,-1,2,640),-640);
  assert.equal(trayWheelDelta(0,0),0);
});
test('Zielseitenfotos haben feste, von der Leistenhöhe abgeleitete Breiten',()=>{
  assert.equal(trayPhotoWidth(64),80);
  assert.equal(trayPhotoWidth(244),320);
  assert.equal(trayPhotoWidth(0),30);
  assert(trayPhotoWidth(244)*10>1200);
});

test('Timeline lädt an beiden Scrollgrenzen und respektiert die Suchseiten-Grenzen',()=>{
  const base={firstPage:3,nextPage:5,scrollTop:0,scrollHeight:6000,clientHeight:800};
  assert.deepEqual(timelineLoadCandidate(base),{page:2,prepend:true});
  assert.deepEqual(timelineLoadCandidate({...base,scrollTop:5100}),{page:5,prepend:false});
  assert.equal(timelineLoadCandidate({...base,scrollTop:2400}),null);
  assert.equal(timelineLoadCandidate({...base,firstPage:1}),null);
  assert.equal(timelineLoadCandidate({...base,scrollTop:5200,nextPage:null}),null);
  assert.equal(timelineLoadCandidate({...base,clientHeight:0}),null);
  const short={...base,scrollHeight:500,scrollTop:0};
  assert.deepEqual(timelineLoadCandidate({...short,direction:-1}),{page:2,prepend:true});
  assert.deepEqual(timelineLoadCandidate({...short,direction:1}),{page:5,prepend:false});
});
