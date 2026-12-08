import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Resources} from '../src/scene/resources.ts';
import {groundDetailData,groundDetailTexture} from '../src/scene/ground-detail-texture.ts';
import {applyGroundSurface,createStoneSurface,groundSurfaceStats,setGroundDebugMode} from '../src/scene/ground-surface.ts';
import {createGroundMaterial} from '../src/scene/ground-material.ts';
import {paintSceneryTrails} from '../src/scene/trail-material.js';
import {createExpeditionVegetation} from '../src/scene/expedition-vegetation.ts';

test('surface fields are reproducible, varied and periodic across the texture seam',()=>{
  const size=128,data=groundDetailData(size),again=groundDetailData(size);
  assert.deepEqual(data,again);assert.notDeepEqual(data,groundDetailData(size,9817));
  for(let channel=0;channel<4;channel++){
    const values=new Set<number>();let edge=0,interior=0;
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const current=data[(y*size+x)*4+channel];values.add(current);
      const delta=Math.abs(current-data[(y*size+(x+1)%size)*4+channel]);
      if(x===size-1)edge+=delta;else interior+=delta;
    }
    assert.ok(values.size>100,'Each physical field has a useful range');
    assert.ok(edge/size<interior/(size*(size-1))*2.5+1,'Wrap seam must not become a ridge');
  }
});

test('ground and stone share one linear mipmapped tile per scene and release their live diagnostics',()=>{
  const before=groundSurfaceStats().materials,a=new Resources(),b=new Resources();
  const terrain=applyGroundSurface(a.own(new THREE.MeshStandardMaterial()),a),stone=createStoneSurface(a);
  assert.equal(applyGroundSurface(terrain,a),terrain);
  assert.equal(groundDetailTexture(a),groundDetailTexture(a));
  assert.notEqual(groundDetailTexture(a),groundDetailTexture(b));
  assert.equal(groundDetailTexture(a).colorSpace,THREE.NoColorSpace);
  assert.equal(groundDetailTexture(a).minFilter,THREE.LinearMipmapLinearFilter);
  assert.equal(groundSurfaceStats().materials,before+2);
  let released=0;groundDetailTexture(a).addEventListener('dispose',()=>released++);
  stone.dispose();assert.equal(groundSurfaceStats().materials,before+1);
  a.dispose();a.dispose();b.dispose();
  assert.equal(released,1);assert.equal(groundSurfaceStats().materials,before);
});

test('painted scenery trails feed the shared surface response and keep separate shader cache keys',()=>{
  const owner=new Resources(),ground=paintSceneryTrails(createGroundMaterial(owner)),stone=createStoneSurface(owner);
  const shader={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader,uniforms:{}};
  ground.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms,{} as THREE.WebGLRenderer);
  assert.ok(shader.fragmentShader.indexOf('float groundRoadWeight=0.')<shader.fragmentShader.indexOf('vec3 sceneryTrail('));
  assert.ok(shader.fragmentShader.indexOf('diffuseColor.rgb=sceneryTrail')<shader.fragmentShader.indexOf('float compacted=surfaceWeights.x'));
  assert.notEqual(ground.customProgramCacheKey(),stone.customProgramCacheKey());
  setGroundDebugMode('roughness');assert.equal(groundSurfaceStats().mode,'roughness');
  setGroundDebugMode('final');owner.dispose();
});

test('leaving forest features keeps a live ground tile and releases an unshared tile',()=>{
  const owner=new Resources(),terrain=createGroundMaterial(owner),texture=groundDetailTexture(owner);
  const vegetation=createExpeditionVegetation(owner);
  vegetation.createFeature({id:'stone',kind:'moss-rock',x:0,y:0,z:0});
  let released=0;texture.addEventListener('dispose',()=>released++);
  vegetation.dispose();assert.equal(released,0);assert.equal(groundDetailTexture(owner),texture);
  owner.releaseOwned(terrain);assert.equal(released,1);assert.equal(owner.stats().extras,0);owner.dispose();
  const another=new Resources(),features=createExpeditionVegetation(another);
  features.createFeature({id:'stone',kind:'moss-rock',x:0,y:0,z:0});
  features.dispose();assert.equal(another.stats().extras,0);another.dispose();
});
