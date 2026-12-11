import {test} from 'node:test';
import assert from 'node:assert/strict';
import {photoImageSize,dropAssignment} from './public/interaction.mjs';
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
