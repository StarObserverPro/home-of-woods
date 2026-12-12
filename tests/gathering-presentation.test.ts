import {chunkKey} from '../src/world/regions.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createGatheringRegistry } from '../src/domain/gathering-registry.ts';
import { createGathering } from '../src/domain/gathering.ts';
import { createGatheringPresentation } from '../src/scene/gathering-presentation.ts';
import { Resources } from '../src/scene/resources.ts';
import { Models } from '../src/scene/models.ts';
import { RUNTIME_MODELS } from '../src/content/assets.ts';
import {heightAt} from '../src/world/surface.ts';

async function fixture(){
  const r=new Resources(),models=new Models(r),registry=createGatheringRegistry({assetIds:RUNTIME_MODELS.map(a=>a.assetId)});
  const watched=new Map<THREE.BufferGeometry|THREE.Material,number>();
  for(const spec of RUNTIME_MODELS.filter(a=>a.url.includes('gathering'))){
    const bytes=await readFile(new URL(`../public${spec.url}`,import.meta.url));
    const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer,'');
    gltf.scene.traverse(o=>{if(o instanceof THREE.Mesh)for(const v of [o.geometry,...(Array.isArray(o.material)?o.material:[o.material])]){
      if(watched.has(v))continue;watched.set(v,0);v.addEventListener('dispose',()=>watched.set(v,watched.get(v)!+1));r.own(v);
    }});
    models.templates.set(spec.name,gltf.scene);
  }
  return {r,models,registry,watched};
}

test('actual admitted GLBs share resources, keep source identities through depletion and release hit mappings on unload',async()=>{
  const {r,models,registry,watched}=await fixture();
  const p=createGatheringPresentation(r,models,registry),state=createGathering(registry);
  const serialized=JSON.stringify(state);p.update(state);assert.equal(JSON.stringify(state),serialized);
  const sources=[...registry.sources.values()];
  assert.equal(p.hits.size,sources.length);p.group.updateMatrixWorld(true);
  for(const source of sources)for(const patch of source.patches??[source.targetAnchor]){
    const root=p.hits.objects().find(o=>p.hits.resolve(o)===source.sourceId)!;
    const center=source.placement==='trunk'?new THREE.Vector3(.22,-.05,0).applyMatrix4(root.children[0].matrixWorld):new THREE.Vector3(patch.x,patch.y,patch.z);
    const ray=new THREE.Raycaster(center.clone().add(new THREE.Vector3(0,4,0)),new THREE.Vector3(0,-1,0));
    const hit=ray.intersectObjects(p.hits.objects(),true)[0];assert.ok(hit);
    assert.equal(p.hits.resolve(hit.object),source.sourceId,'all circle patches share the source while adjacent trees keep their own IDs');
  }
  const batches=p.group.children.filter((o):o is THREE.InstancedMesh=>o instanceof THREE.InstancedMesh);
  const caps=batches.filter(mesh=>mesh.geometry.userData.caps);
  assert.equal(batches.length-caps.length,2,'one batch for branches, one for scraps');
  assert.ok(caps.length<=4,'two local mushroom species with at most two resolutions');
  assert.equal(caps.filter(mesh=>mesh.visible).length,2,'only detailed caps are submitted without a camera');
  assert.ok(caps.every(mesh=>mesh.geometry.getAttribute('color')&&mesh.geometry.index));
  const firstBranch=batches[0],matrix=new THREE.Matrix4();
  const branchProxy=p.hits.objects().find(o=>p.hits.resolve(o)===sources[0].sourceId)!.children[0] as THREE.Mesh;
  assert.equal(branchProxy.geometry,firstBranch.geometry,'the visible twig is also its pick surface');
  assert.equal((firstBranch.material as THREE.MeshStandardMaterial).map,models.barkSurface.map,'attached twigs borrow the same bark texture as their hosts');
  firstBranch.getMatrixAt(0,matrix);assert.ok(Math.abs(matrix.determinant())>0);
  const beforeCount=firstBranch.count,adjacent=new THREE.Matrix4();firstBranch.getMatrixAt(1,adjacent);
  state.sources[sources[0].sourceId].remaining=0;p.update(state);
  assert.equal(firstBranch.count,beforeCount-1,'empty source is removed from GPU submissions');
  firstBranch.getMatrixAt(0,matrix);assert.deepEqual(matrix,adjacent,'adjacent source remains drawn in the compacted slot');
  assert.equal(p.hits.size,sources.length,'depleted source remains inspectable');
  assert.ok([...watched.values()].every(n=>n===0),'individual changes never dispose shared models');
  p.dispose();p.dispose();assert.equal(p.hits.size,0);assert.equal(p.group.children.length,0);
  assert.ok([...watched.values()].every(n=>n===0),'presentation unregisters while the cache retains ownership');
  r.dispose();r.dispose();assert.ok([...watched.values()].every(n=>n===1));
});

test('chunk trips compact gathering instances with their source tint and restore the same hit identities',async()=>{
  const {r,models,registry}=await fixture(),p=createGatheringPresentation(r,models,registry),state=createGathering(registry);
  p.update(state);
  const sources=[...registry.sources.values()],scraps=sources.filter(s=>registry.definitions.get(s.definitionId)!.itemId==='scrap-fuel');
  const mesh=p.group.children.find((o):o is THREE.InstancedMesh=>o instanceof THREE.InstancedMesh&&o.instanceColor!==null)!;
  const counts=(list:typeof scraps)=>list.reduce((total,source)=>total+p.work(source.sourceId)!.matrices.length,0);
  assert.ok(mesh);assert.equal(mesh.count,counts(scraps));
  const matrix=new THREE.Matrix4(),color=new THREE.Color(),originalTints=new Map<string,number[]>();
  const sourceAtSlot=(index:number)=>{
    mesh.getMatrixAt(index,matrix);const point=new THREE.Vector3().setFromMatrixPosition(matrix);
    const source=scraps.find(s=>p.work(s.sourceId)!.matrices.some(piece=>point.distanceTo(new THREE.Vector3().setFromMatrixPosition(piece))<1e-4));
    assert.ok(source,'every submitted scrap retains a real source transform');return source;
  };
  for(let index=0;index<mesh.count;index++){
    mesh.getColorAt(index,color);originalTints.set(sourceAtSlot(index).sourceId,color.toArray());
    const a=mesh.geometry.getAttribute('position'),v=new THREE.Vector3();let clearance=Infinity;
    for(let i=0;i<a.count;i++){
      v.fromBufferAttribute(a,i).applyMatrix4(matrix);clearance=Math.min(clearance,v.y-heightAt(v.x,v.z));
    }
    assert.ok(clearance>=.01198&&clearance<=.01202,`scrap piece ${index} sits on its own terrain at ${clearance}`);
  }
  state.sources[scraps[0].sourceId].remaining=0;
  const world=JSON.stringify(state),allocation=r.stats();
  const west=new Set(sources.filter(s=>s.region==='home-woodland').map(chunkKey)),east=new Set(sources.filter(s=>s.region==='east-woodland').map(chunkKey));
  assert.ok(west.size&&east.size);
  for(const active of [west,east,new Set<string>(),west,undefined]){
    p.update(state,active);p.group.updateMatrixWorld(true);
    const activeSources=sources.filter(s=>!active||active.has(chunkKey(s)));
    assert.equal(p.hits.size,activeSources.length,'unloaded chunks unregister proxies; active depleted pools stay inspectable');
    for(const source of activeSources)assert.ok(p.hits.objects().some(o=>p.hits.resolve(o)===source.sourceId));
    const expected=scraps.filter(s=>(!active||active.has(chunkKey(s)))&&state.sources[s.sourceId].remaining>0);
    assert.equal(mesh.count,counts(expected));assert.equal(mesh.visible,expected.length>0);
    const seen=new Set<string>();
    for(let index=0;index<mesh.count;index++){
      const source=sourceAtSlot(index);seen.add(source.sourceId);mesh.getColorAt(index,color);
      assert.deepEqual(color.toArray(),originalTints.get(source.sourceId),'compaction must not transfer another source’s wood tone');
    }
    assert.deepEqual(seen,new Set(expected.map(s=>s.sourceId)));
    const matrixVersion=mesh.instanceMatrix.version,colorVersion=mesh.instanceColor!.version;
    p.update(state,active);
    assert.equal(mesh.instanceMatrix.version,matrixVersion);assert.equal(mesh.instanceColor!.version,colorVersion,'unchanged frames do not upload colors again');
    assert.equal(JSON.stringify(state),world);assert.deepEqual(r.stats(),allocation);
  }
  p.dispose();r.dispose();
});

test('pluck hides only the touched patch until commit, restores on cancel and never draws two levels',async t=>{
  const {r,models,registry}=await fixture(),p=createGatheringPresentation(r,models,registry),state=createGathering(registry);
  t.after(()=>{p.dispose();r.dispose();});
  const source=[...registry.sources.values()].find(s=>s.placement==='mushroom-circle')!,id=source.sourceId;
  const {x,y,z}=source.patches![2],work=p.work(id,{x,z})!;
  assert.ok(work.fungus&&Math.hypot(work.grip.x-x,work.grip.z-z)<.16);
  const camera=new THREE.PerspectiveCamera(48,1,.1,500);
  const count=()=>p.group.children.filter((o):o is THREE.InstancedMesh=>o instanceof THREE.InstancedMesh&&o.geometry.userData.caps)
    .reduce((sum,b)=>sum+b.count,0);
  p.update(state);const total=count();
  assert.equal(total,[...registry.sources.values()].reduce((n,s)=>n+(s.placement==='mushroom-circle'?s.patches!.length:0),0));
  const root=p.hits.objects().find(o=>p.hits.resolve(o)===id)!;
  state.action={actionId:'test',sourceId:id,sourceVersion:1,actorId:'player',motionTag:'gather.pluck',phase:'performing',
    startedAt:0,durationSeconds:5,progress:.63,targetAnchor:{x,y,z},reward:{itemId:'mushroom',qualityId:'ordinary',quantity:2}};
  p.update(state);assert.equal(count(),total-1);assert.ok(!root.children[2].visible&&root.children[1].visible);
  state.action=null;p.update(state);assert.equal(count(),total);assert.ok(root.children[2].visible);
  camera.position.set(x,y+32,z);camera.lookAt(x,y,z);camera.updateMatrixWorld(true);
  p.update(state,undefined,camera,700);
  assert.ok(count()>0&&count()<=total);
  camera.position.y=y+300;camera.updateMatrixWorld(true);p.update(state,undefined,camera,700);
  assert.equal(count(),0);assert.ok(!root.children[2].visible);
});
