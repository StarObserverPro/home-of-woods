import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {LOCAL_PLAYER} from '../src/content/characters.ts';
import {loadLocalCharacter} from '../src/scene/local-character-model.ts';
import {parseGeometryFile} from './glb-fixtures.ts';

function allocations(model:GLTF){
  const result=new Set<{dispose():void}>();
  model.scene.traverse(object=>{
    if(object instanceof THREE.SkinnedMesh)result.add(object.skeleton);
    if(!(object instanceof THREE.Mesh))return;
    result.add(object.geometry);
    for(const material of Array.isArray(object.material)?object.material:[object.material]){
      result.add(material);
      for(const value of Object.values(material))if(value instanceof THREE.Texture)result.add(value);
    }
  });
  return result;
}

test('without a development environment the player loads the published worker and matching gait',async()=>{
  const loader=new GLTFLoader(),requests:string[]=[];
  loader.loadAsync=async url=>{requests.push(url);return parseGeometryFile('public'+url);};
  const model=await loadLocalCharacter(loader,LOCAL_PLAYER.model);
  assert.ok(model);
  try{
    assert.deepEqual(requests,[LOCAL_PLAYER.url,LOCAL_PLAYER.locomotionUrl]);
    assert.equal(model.scene.userData.fitBind,'da55c83bba261923de7f3694ea4c578c01a2dbac0cc3f72917a116aa255ac9e6');
    const gait=model.scene.userData.j01Gait;
    for(const mode of ['stand','walk','run'])assert.ok(model.animations.some(clip=>clip.name===gait.clips[mode].name));
    assert.ok(gait.walkSpeed>0&&gait.runSpeed>gait.walkSpeed);
    assert.equal(await loadLocalCharacter(loader,'villager-j01'),null,'unpublished development visitors do not issue production requests');
    assert.equal(requests.length,2);
  }finally{for(const resource of allocations(model))resource.dispose();}
});

test('a mismatched published motion bundle rejects admission and releases every parsed worker allocation once',async()=>{
  const [model,motion]=await Promise.all([
    parseGeometryFile('public'+LOCAL_PLAYER.url),parseGeometryFile('public'+LOCAL_PLAYER.locomotionUrl),
  ]);
  motion.scene.userData.fitBind='different-rig';
  const mesh=model.scene.getObjectByProperty('isMesh',true) as THREE.Mesh;
  const sharedTexture=new THREE.Texture();(mesh.material as THREE.MeshStandardMaterial).map=sharedTexture;
  model.scene.add(mesh.clone());
  const counts=new Map([...allocations(model)].map(resource=>[resource,0]));
  for(const resource of counts.keys()){
    const dispose=resource.dispose.bind(resource);
    resource.dispose=()=>{counts.set(resource,counts.get(resource)!+1);dispose();};
  }
  const loader=new GLTFLoader();
  loader.loadAsync=async url=>url===LOCAL_PLAYER.url?model:motion;
  await assert.rejects(loadLocalCharacter(loader,LOCAL_PLAYER.model),/rig signatures do not match/);
  assert.ok(counts.size>20,'the real worker includes its geometry, shared materials, texture and skeleton');
  assert.ok([...counts.values()].every(count=>count===1),'shared references must not be released twice');
  assert.equal(model.scene.userData.j01Gait,undefined,'incompatible motion is never admitted');
});

test('cancellation starts no new character request and releases a worker that finishes after cancellation',async()=>{
  const controller=new AbortController(),loader=new GLTFLoader();let requests=0;
  loader.loadAsync=async()=>{requests++;throw new Error('must not request');};
  controller.abort();
  await assert.rejects(loadLocalCharacter(loader,LOCAL_PLAYER.model,controller.signal),{name:'AbortError'});
  assert.equal(requests,0);

  const model=await parseGeometryFile('public'+LOCAL_PLAYER.url),late=new AbortController();
  const resources=allocations(model);let releases=0;
  for(const resource of resources){
    const dispose=resource.dispose.bind(resource);resource.dispose=()=>{releases++;dispose();};
  }
  loader.loadAsync=async url=>{requests++;assert.equal(url,LOCAL_PLAYER.url);late.abort();return model;};
  await assert.rejects(loadLocalCharacter(loader,LOCAL_PLAYER.model,late.signal),{name:'AbortError'});
  assert.equal(requests,1,'cancelled model completion must not start its motion download');
  assert.equal(releases,resources.size);
});
