import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import * as THREE from 'three';
import {planStands,packStandPlan,unpackStandPlan} from '../src/scene/stand-plan.ts';
import {preloadStandPlan} from '../src/scene/stand-preload.ts';
import {bindStandLod,createStandBands} from '../src/scene/stand-lod.ts';
import {bakeOuterLight,createOuterStands} from '../src/scene/outer-stands.ts';
import {createStandField} from '../src/scene/outer-stand-field.ts';
import {StandMeshData} from '../src/scene/outer-stand-geometry.ts';
import {Resources} from '../src/scene/resources.ts';
import {buildClosedTerrain} from '../src/world/closed-terrain.ts';
import {buildApron} from '../src/world/horizon.js';
import {createTerrainSampler} from '../src/world/terrain-sampler.js';
import {makeTrees} from '../src/world/layout.ts';

test('baked valley and procedural fallback produce the same vertices, indices and static shade',async t=>{
  const ground=buildClosedTerrain(),apron=buildApron(ground),trees=makeTrees(),r=new Resources();
  t.after(()=>{r.dispose();ground.dispose();apron.dispose();});
  const sample=createTerrainSampler([ground,apron]),plan=planStands(sample,trees);
  plan.light=bakeOuterLight(plan,sample);
  const bytes=packStandPlan(plan,trees),url='data:application/octet-stream;base64,'+gzipSync(new Uint8Array(bytes)).toString('base64');
  const bake=preloadStandPlan(trees,undefined,url);
  await bake.settled;
  const decoded=bake.take();
  assert.ok(decoded);assert.deepEqual(decoded,plan);
  assert.equal(bake.take(),undefined);
  const cached=createOuterStands(r,sample,trees,false,decoded),live=createOuterStands(r,sample,trees);
  assert.equal(cached.userData.stands.source,'prebaked');assert.equal(live.userData.stands.source,'generated');
  assert.equal(cached.userData.stands.lightSource,'prebaked');
  assert.equal(live.userData.stands.lightSource,'generated');
  assert.equal(cached.userData.stands.lightBytes,plan.light.byteLength);
  assert.deepEqual(cached.userData.canopySeeds,live.userData.canopySeeds);
  assert.equal(cached.children.length,live.children.length);
  for(const [i,object] of cached.children.entries()){
    const a=object as THREE.Mesh,b=live.children[i] as THREE.Mesh;
    assert.equal(a.name,b.name);assert.deepEqual(a.geometry.index!.array,b.geometry.index!.array);
    for(const name of ['position','color','normal','standHorizon'])assert.deepEqual(a.geometry.attributes[name].array,b.geometry.attributes[name].array);
  }
  const moved=[{...trees[0],x:trees[0].x+1},...trees.slice(1)];
  assert.equal(unpackStandPlan(bytes,moved),undefined);
  assert.equal(unpackStandPlan(bytes.slice(0,-4),trees),undefined);
  for(const offset of [0,1,3,4]){
    const stale=bytes.slice(0);new Uint32Array(stale,0,8)[offset]++;
    assert.equal(unpackStandPlan(stale,trees),undefined);
  }
  const invalid=bytes.slice(0);new Float32Array(invalid,0,11)[10]=NaN;
  assert.equal(unpackStandPlan(invalid,trees),undefined);
  const badLight=bytes.slice(0);
  new Uint16Array(badLight)[badLight.byteLength/2-1]|=0x8000;
  assert.equal(unpackStandPlan(badLight,trees),undefined);
  const late=preloadStandPlan(trees,undefined,url);
  assert.equal(late.take(),undefined);await late.settled;assert.equal(late.take(),undefined);
  const abort=new AbortController(),entry=preloadStandPlan(trees,abort.signal,url);
  abort.abort();await entry.settled;assert.equal(entry.take(),undefined);
  const broken=preloadStandPlan(trees,undefined,'data:application/octet-stream,bad');
  await broken.settled;assert.equal(broken.take(),undefined);
});

test('a zoom drops whole sprays in staggered groups and preserves the shared canopy across passes',()=>{
  const data=new StandMeshData(),field=createStandField(()=>33,[]),bands=createStandBands();
  for(let i=0;i<80;i++){
    const k=6*i;
    data.detailed.push(k,k+1,k+2,k+3,k+4,k+5);
    bands.collect(data,field.point(i-40,4));
  }
  const starts=bands.finish(data);
  assert.ok(starts.length>3);assert.equal(data.detailed.length,480);
  assert.equal(new Set(data.detailed).size,480);
  for(let i=0;i<480;i+=6){
    const k=data.detailed[i];assert.deepEqual(data.detailed.slice(i,i+6),[k,k+1,k+2,k+3,k+4,k+5]);
  }
  const geometry=new THREE.BufferGeometry().setIndex([...data.detailed,0,1,2]);
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(),1);
  const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial());
  const lod=bindStandLod(mesh,480,3,0,26,starts),main=new THREE.PerspectiveCamera(60),mirror=main.clone();
  const renderer={domElement:{clientHeight:700},getRenderTarget:()=>null} as unknown as THREE.WebGLRenderer;
  const scene=new THREE.Scene();
  function draw(cam:THREE.Camera,depth:number){
    cam.position.z=depth;cam.updateMatrixWorld();
    mesh.onBeforeRender(renderer,scene,cam,geometry,mesh.material,null!);
    const {start,count}=geometry.drawRange;
    assert.ok(starts.includes(start)&&start%6===0);assert.equal(start+count,483);
    return start;
  }
  let previous=0;
  for(let depth=100;depth<=800;depth+=2){
    const current=draw(main,depth);assert.ok(current>=previous);
    if(current!==previous){
      assert.equal(draw(mirror,60),0);assert.equal(draw(main,depth*.99),current);
    }
    previous=current;
  }
  assert.equal(previous,480);assert.equal(lod.changes,starts.length-1);
  assert.ok(lod.partialSubmissions>0);assert.equal(geometry.index!.version,0);
  mesh.material.dispose();geometry.dispose();
});
