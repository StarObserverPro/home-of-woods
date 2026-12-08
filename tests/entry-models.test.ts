import test from 'node:test';
import assert from 'node:assert/strict';
import { entryCharacterModels, Models } from '../src/scene/models.ts';
import { LOCAL_PLAYER, VILLAGER_MODELS } from '../src/content/characters.ts';
import { VISUAL_DAY_SECONDS } from '../src/content/scene-props.ts';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Resources } from '../src/scene/resources.ts';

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
