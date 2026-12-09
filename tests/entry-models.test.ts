import test from 'node:test';
import assert from 'node:assert/strict';
import { entryCharacterModels, Models } from '../src/scene/models.ts';
import { LOCAL_PLAYER, VILLAGER_MODELS } from '../src/content/characters.ts';
import { VISUAL_DAY_SECONDS } from '../src/content/scene-props.ts';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Resources } from '../src/scene/resources.ts';
import {Group} from 'three';
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js';

test('entry always waits for the local player and only the visitor due in the restored game time', () => {
  assert.deepEqual([...entryCharacterModels(0)], [LOCAL_PLAYER.model]);
  for (const [index, model] of VILLAGER_MODELS.entries()) {
    const day = 1 + index * 3;
    const time = (day - 1 + (15.5 - 14) / 24) * VISUAL_DAY_SECONDS;
    assert.deepEqual([...entryCharacterModels(time)], [LOCAL_PLAYER.model, model]);
    assert.deepEqual([...entryCharacterModels(time + VISUAL_DAY_SECONDS)], [LOCAL_PLAYER.model]);
  }
});

test('an already cancelled entry starts no model request or deferred work', async () => {
  const controller=new AbortController();controller.abort();
  const resources=new Resources(),models=new Models(resources),original=GLTFLoader.prototype.loadAsync;
  let requests=0,stages=0;
  GLTFLoader.prototype.loadAsync=async function(){requests++;throw new Error('must not fetch');};
  try{
    await assert.rejects(models.load({signal:controller.signal,stage:async()=>{stages++;},progress(){},paint:async()=>{}}),{name:'AbortError'});
    assert.equal(requests,0);assert.equal(stages,0);assert.equal(models.loadStats().pendingCharacters,0);
    models.clear();await models.loadDeferredCharacters();assert.equal(models.loadStats().pendingCharacters,0);
  }finally{GLTFLoader.prototype.loadAsync=original;models.clear();resources.dispose();}
});

test('an unavailable published worker fails entry instead of silently revealing the old character',async()=>{
  const resources=new Resources(),models=new Models(resources),original=GLTFLoader.prototype.loadAsync;
  const failure=new Error('published J01 request failed');
  GLTFLoader.prototype.loadAsync=async function(url){
    if(url===LOCAL_PLAYER.url)throw failure;
    return {scene:new Group(),animations:[]} as unknown as GLTF;
  };
  try{
    await assert.rejects(models.load(),error=>error===failure);
    assert.equal(models.templates.size,0,'the failed entry cannot leave an apparently complete fallback model set');
    assert.equal(models.animations.size,0);
  }finally{GLTFLoader.prototype.loadAsync=original;models.clear();resources.dispose();}
});
