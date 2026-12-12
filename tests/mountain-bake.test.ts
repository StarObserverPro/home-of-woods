import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import * as THREE from 'three';
import {MOUNTAINS} from '../src/content/environment.ts';
import {createEnvironment} from '../src/scene/environment.ts';
import {packMountains,unpackMountains} from '../src/scene/mountain-bake.ts';
import {buildMountainGeometry} from '../src/scene/mountain-geometry.js';
import {Resources} from '../src/scene/resources.ts';
import {preloadMountains} from '../src/scene/stand-preload.ts';

test('compact mountains round-trip every attribute and bound without sharing mutable buffers',()=>{
  const bytes=packMountains();
  assert.deepEqual(bytes,packMountains());
  const meshes=unpackMountains(bytes);
  assert.ok(meshes);
  assert.equal(meshes.length,MOUNTAINS.length);
  new Uint8Array(bytes).fill(0);
  let expanded=0;
  for(const [i,g] of meshes.entries()){
    const spec=MOUNTAINS[i],direct=buildMountainGeometry(spec);
    try{
      assert.equal(g.index,null);
      for(const name of ['position','normal','color','surfaceType']){
        const a=g.getAttribute(name),b=direct.getAttribute(name);
        assert.equal(a.itemSize,b.itemSize);
        assert.deepEqual(a.array,b.array,spec.id+' '+name);
        expanded+=a.array.byteLength;
      }
      assert.deepEqual(g.boundingBox,direct.boundingBox);
      assert.deepEqual(g.boundingSphere,direct.boundingSphere);
      const top=6*spec.segments[0]*spec.segments[1],n=g.getAttribute('normal');
      for(let k=0;k<n.count;k+=3)assert.ok(k<top?n.getY(k)>0:n.getY(k)<0,spec.id+' winding');
    }finally{direct.dispose();g.dispose();}
  }
  assert.ok(bytes.byteLength<expanded/10,'shared grid and one color per triangle');
});

test('stale, partial or corrupt mountain data never yields a partial batch',()=>{
  const bytes=packMountains();
  for(const short of [bytes.slice(0,0),bytes.slice(0,-1),bytes.slice(0,-4)])
    assert.equal(unpackMountains(short),undefined);
  for(const index of [0,1,2,12,bytes.byteLength/4-1]){
    const stale=bytes.slice(0);
    new Uint32Array(stale)[index]^=1;
    assert.equal(unpackMountains(stale),undefined);
  }
  // Simulate a malformed asset with an otherwise valid payload checksum.
  for(const [at,bits] of [[3,0x7fc00000],[4,0x7f800000],[5,0],[bytes.byteLength/4-1,0xff000000]]){
    const broken=bytes.slice(0),words=new Uint32Array(broken);
    words[at]=bits;
    words[2]=words.subarray(3).reduce((h,v)=>Math.imul(h^v,16777619),2166136261);
    assert.equal(unpackMountains(broken),undefined);
  }
});

test('high crown retains exposed cliffs and ice channels extend below the nominal snowline',()=>{
  const spec=MOUNTAINS.find(m=>m.id==='crown')!;
  const g=buildMountainGeometry(spec);
  try{
    const p=g.getAttribute('position'),t=g.getAttribute('surfaceType');
    let snow=0,cliff=0,ice=0;
    for(let i=0;i<p.count;i+=3){
      const h=((p.getY(i)+p.getY(i+1)+p.getY(i+2))/3-spec.baseY)/spec.height;
      if(h>spec.snowLine+.08){
        if(t.getX(i)===1)snow++;
        if(t.getX(i)===0)cliff++;
      }
      if(h<spec.snowLine-.05&&t.getX(i)===2)ice++;
    }
    assert.ok(snow>cliff&&cliff>20&&ice>20);
  }finally{g.dispose();}
});

test('preloaded ridges transfer once to the scene and the resource owner releases each exactly once',async()=>{
  const url='data:application/octet-stream;base64,'+gzipSync(new Uint8Array(packMountains())).toString('base64');
  const preload=preloadMountains(undefined,url);
  await preload.settled;
  const ridges=preload.take();
  assert.ok(ridges);
  assert.equal(preload.take(),undefined);
  const released=ridges.map(()=>0);
  ridges.forEach((g,i)=>g.addEventListener('dispose',()=>released[i]++));
  const resources=new Resources(),scene=createEnvironment(resources,{ridges});
  try{
    assert.equal(scene.stats().mountainSource,'prebaked');
    for(const [i,spec] of MOUNTAINS.entries()){
      const mesh=scene.group.getObjectByName(spec.id);
      assert.ok(mesh instanceof THREE.Mesh);
      assert.equal(mesh.geometry,ridges[i]);
    }
    preload.cancel();
    assert.ok(released.every(n=>n===0));
  }finally{scene.dispose();resources.dispose();}
  assert.ok(released.every(n=>n===1));

  const cancelled=preloadMountains(undefined,url);
  await cancelled.settled;
  cancelled.cancel();
  assert.equal(cancelled.take(),undefined);
  const late=preloadMountains(undefined,url);
  assert.equal(late.take(),undefined);
  await late.settled;
  assert.equal(late.take(),undefined);
  const invalid=preloadMountains(undefined,'data:application/octet-stream,invalid');
  await invalid.settled;
  assert.equal(invalid.take(),undefined);
});
