import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {createNpcSession} from '../src/app/npc-session.ts';
import {HOUSING} from '../src/content/housing.ts';
import {CAMP_POST} from '../src/content/camp-post.ts';
import {CAMP_PROPS,VISUAL_DAY_SECONDS} from '../src/content/scene-props.ts';
import {WORKBENCH} from '../src/content/workshop.ts';
import {createState} from '../src/domain/state.ts';
import {beginHousingCraft,detachHousingItem,learnHousingBlueprint,mountHousingItem,postHousingNote} from '../src/domain/housing.ts';
import {beginItemOracle} from '../src/domain/item-oracle.ts';
import {advanceWorkshop} from '../src/domain/workshop.ts';
import {interactionAccess,approachInteraction} from '../src/domain/interaction-access.ts';
import {readPost,snailPost} from '../src/domain/camp-post.ts';
import {inventoryCount,inventoryTransaction} from '../src/domain/inventory.ts';
import {makeColliders,makeTrees} from '../src/world/layout.ts';
import {serializeWorldSave,prepareWorldSave} from '../src/domain/world-save.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {createHousingPresentation} from '../src/scene/housing-presentation.ts';
import {characterModels} from './glb-fixtures.ts';

const trees=makeTrees(),blockers=makeColliders(trees);
function setup(snail=false){
  const state=createState(trees),recipe='blueprint.note-box';
  state.inventory=inventoryTransaction(state.inventory,[{itemId:'branch',qualityId:'ordinary',delta:3},{itemId:'mushroom',qualityId:'ordinary',delta:1}]);
  state.selected=WORKBENCH.id;Object.assign(state.player,WORKBENCH.stand);
  learnHousingBlueprint(state,recipe);assert.match(beginHousingCraft(state,recipe,[]),/工作台/);
  advanceWorkshop(state);state.time+=3.1;assert.match(advanceWorkshop(state)??'',/做好/);
  assert.equal(inventoryCount(state.inventory,'branch'),0);
  const id=state.inventory.instances![0].instanceId,box=()=>state.inventory.instances!.find(i=>i.instanceId===id)!;
  assert.equal(box().definitionId,HOUSING.noteBox.definitionId);
  assert.equal(snailPost(box()),false);
  assert.match(mountHousingItem(state,id),/走近/);
  if(snail){
    const rarity=box().rarityId;
    state.selected=CAMP_PROPS.altar.id;
    assert.match(approachInteraction(state,state.selected,blockers),/正在走近/);
    Object.assign(state.player,state.route.at(-1)!);state.route=[];
    assert.match(beginItemOracle(state,id,'oracle.snail-post'),/神谕/);
    state.time+=3.1;advanceWorkshop(state);
    assert.equal(inventoryCount(state.inventory,'mushroom'),0);
    assert.equal(box().rarityId,rarity);assert.equal(snailPost(box()),true);
  }
  state.selected=id;
  assert.match(approachInteraction(state,id,blockers),/正在走近/);
  Object.assign(state.player,state.route.at(-1)!);state.route=[];
  assert.ok(interactionAccess(state,id)?.near);
  assert.match(mountHousingItem(state,id),/挂好/);
  const send=(action:string)=>postHousingNote(state,id,action);
  const post=()=>readPost(box())!;
  return {state,id,box,send,post};
}

test('a mounted post box exchanges one note with a real visitor when he arrives, not when he starts walking',()=>{
  const {state,id,box,send,post}=setup(),messages:string[]=[];
  const session=createNpcSession(state,()=>blockers,m=>messages.push(m));
  const before=structuredClone(state.inventory);
  send('snail:supper');send('open');send('neighbour:no-such-topic');
  assert.deepEqual(state.inventory,before);
  send('neighbour:road');send('withdraw');assert.equal(post().letter,null);
  send('neighbour:supper');
  const queued=structuredClone(box());
  send('neighbour:home');send('open');assert.deepEqual(box(),queued);
  assert.match(detachHousingItem(state,id),/拆回/);
  assert.equal(box().location.kind,'inventory');assert.deepEqual(post().letter,readPost(queued)?.letter);
  send('withdraw');assert.deepEqual(post().letter,readPost(queued)?.letter);
  mountHousingItem(state,id);
  state.time=state.npcs!['ridge-neighbour'].visit.nextVisitAt;session.tick(0);
  assert.equal(post().letter?.replyAt,null);
  for(let i=0;i<400&&post().letter?.replyAt===null;i++){state.time+=.25;session.tick(.25);}
  assert.ok(messages.some(m=>m.includes('回信在箱里')));
  assert.equal(post().letter?.replyAt,state.time);
  assert.match(send('open'),/拆开/);assert.equal(post().last?.topic,'supper');
  const opened=structuredClone(state.inventory);
  send('open');send('neighbour:road');assert.deepEqual(state.inventory,opened);
  state.time+=VISUAL_DAY_SECONDS;send('neighbour:road');assert.equal(post().letter?.topic,'road');
});

test('the courier survives a checkpoint, obeys the world clock and preserves the original box',async()=>{
  const {state,id,send,box}=setup(true);
  assert.match(send('snail:home'),/出发/);
  const before=structuredClone(state.inventory);
  send('open');send('withdraw');assert.deepEqual(state.inventory,before);
  state.time+=CAMP_POST.snailSeconds-.1;assert.match(send('open'),/还没有/);
  const ctx=createSaveContext(trees);
  const saved=await serializeWorldSave(state,ctx,{sequence:1,savedAt:0});
  const loaded=await prepareWorldSave(saved,ctx);
  assert.equal(loaded.decision,'restored');if(loaded.decision!=='restored')throw Error('No save');
  const restored=loaded.value;
  assert.equal(restored.selected,id);assert.deepEqual(restored.inventory.instances![0],box());
  restored.time+=.2;
  assert.match(postHousingNote(restored,id,'open'),/拆开/);
  assert.equal(readPost(restored.inventory.instances![0])?.last?.topic,'home');
  const after=structuredClone(restored.inventory);postHousingNote(restored,id,'open');
  assert.deepEqual(restored.inventory,after);
});

test('postal batches fit in front of the scaled cabin and never settle letters from a frame',async()=>{
  const {state,id,box,send}=setup(true),{resources,models}=await characterModels();
  const cabin=models.staticClone('cabin');cabin.scale.setScalar(1.6);
  const housing=createHousingPresentation(resources,cabin);
  send('snail:road');housing.update(state);
  const root=housing.object(id)!;cabin.updateMatrixWorld(true);
  const point=root.localToWorld(new THREE.Vector3(0,-.12,0));
  const hit=new THREE.Raycaster(point.add(new THREE.Vector3(0,0,5)),new THREE.Vector3(0,0,-1)).intersectObject(cabin,true)[0];
  assert.equal(housing.hits.resolve(hit.object),id);
  const snail=root.getObjectByName('post-snail')!,paper=root.getObjectByName('post-envelope')!;
  const x=snail.position.x,before=structuredClone(box()),resourcesBefore=resources.stats();
  for(let i=0;i<20;i++)housing.update(state,.1);
  assert.equal(snail.position.x,x);
  state.time+=CAMP_POST.snailSeconds*.75;housing.update(state);
  assert.ok(snail.position.x>x);
  housing.update(state,.1,true);assert.equal(snail.rotation.z,0);assert.equal(paper.visible,false);
  housing.setWhimsyMode('off');housing.update(state);assert.equal(snail.visible,false);
  state.time+=CAMP_POST.snailSeconds;housing.update(state);assert.ok(paper.visible);
  assert.deepEqual(box(),before);
  assert.ok(housing.stats().meshes<=5&&housing.stats().triangles<3000);
  assert.match(send('open'),/拆开/);housing.update(state);assert.equal(paper.visible,false);
  detachHousingItem(state,id);housing.update(state);assert.equal(housing.hits.size,0);
  mountHousingItem(state,id);housing.update(state);assert.deepEqual(resources.stats(),resourcesBefore);
  state.inventory.instances=[{...box(),traits:[]}];housing.update(state);
  assert.equal(housing.object(id)?.getObjectByName('post-snail'),undefined,'pre-oracle backup has the same ID but no courier');
  assert.equal(housing.hits.size,1);
  housing.dispose();assert.equal(housing.hits.size,0);resources.dispose();
});
