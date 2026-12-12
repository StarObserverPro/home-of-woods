import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createExpeditionTerrainPrep} from '../src/scene/forest-expedition-scene.ts';
import {Resources} from '../src/scene/resources.ts';
import {cachedExpeditionLayout,createExpeditionLayout,prepareExpeditionLayout} from '../src/world/forest-expedition.ts';

test('aborted previews cannot publish a partial map or leave a new layout after failed activation',()=>{
  for(const stage of ['partial','ready','activated']){
    const prep=createExpeditionTerrainPrep('upper');
    assert.equal(prep.ready,false);
    for(let i=0;i<10;i++)assert.equal(prep.step(),false);
    if(stage!=='partial')while(!prep.step()){}
    const before=prepareExpeditionLayout('upper');
    assert.equal(before.layout,undefined);
    before.dispose();
    if(stage==='activated')assert.strictEqual(prep.activate(),cachedExpeditionLayout('upper'));
    prep.dispose();
    prep.dispose();
    assert.equal(prep.ready,false);
    assert.throws(()=>prep.activate(),/cancelled/);
    const after=prepareExpeditionLayout('upper');
    assert.equal(after.layout,undefined);
    after.dispose();
  }
});

test('a prepared entrance reuses the chosen grid, matches native normals and transfers geometry only once',()=>{
  const prep=createExpeditionTerrainPrep('lower');
  let count=0;
  while(!prep.step())assert.ok(++count<2000);
  assert.ok(prep.ready && count>1);
  const current=prep.activate();
  assert.strictEqual(current,cachedExpeditionLayout('lower'));
  assert.deepEqual(current,createExpeditionLayout('lower'));
  const geometry=prep.take(current);
  assert.ok(geometry);
  assert.strictEqual(geometry.getAttribute('position').array,current.grid.positions);
  assert.strictEqual(geometry.index?.array,current.grid.indices);
  const reference=new THREE.BufferGeometry();
  reference.setAttribute('position',geometry.getAttribute('position'));
  reference.setIndex(geometry.index);
  reference.computeVertexNormals();
  assert.deepEqual(geometry.getAttribute('normal').array,reference.getAttribute('normal').array);
  reference.dispose();
  assert.equal(geometry.getAttribute('groundLandform').count,current.grid.positions.length/3);
  assert.equal(geometry.getAttribute('color').count,current.grid.positions.length/3);
  const owner=new Resources();
  let released=0;
  geometry.addEventListener('dispose',()=>released++);
  owner.own(geometry);
  assert.equal(prep.take(current),null);
  prep.dispose();
  assert.equal(released,0);
  owner.dispose();
  owner.dispose();
  assert.equal(released,1);
  const borrowed=createExpeditionTerrainPrep('lower');
  assert.strictEqual(borrowed.activate(),current);
  borrowed.dispose();
  assert.strictEqual(cachedExpeditionLayout('lower'),current);
});

test('a partially prepared entrance can finish on demand and rejects a different grid',()=>{
  const preview=createExpeditionTerrainPrep('mixed');
  assert.equal(preview.step(),false);
  const map=preview.activate();
  const geometry=preview.take(map);
  assert.ok(geometry);
  assert.strictEqual(geometry.getAttribute('position').array,map.grid.positions);
  geometry.dispose();
  const other=createExpeditionTerrainPrep('mixed');
  while(!other.step()){}
  assert.equal(other.take(createExpeditionLayout('mixed')),null);
  assert.equal(other.ready,false);
  assert.strictEqual(cachedExpeditionLayout('mixed'),map);
});
