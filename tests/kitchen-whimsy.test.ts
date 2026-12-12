import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {WORKBENCH} from '../src/content/workshop.ts';
import {findUpgradeProfile} from '../src/content/upgrades.ts';
import {GRILL_SPRING,POT_LID} from '../src/content/kitchen-whimsy.ts';
import {learnPotFoundation,potFoundationSnapshot} from '../src/domain/pot-foundation.ts';
import {createGeometrySpec} from '../src/domain/parametric-crafting.ts';
import {advanceUpgrade,beginUpgrade,mountFireTop} from '../src/domain/upgrades.ts';
import {createState} from '../src/domain/state.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {serializeWorldSave,prepareWorldSave} from '../src/domain/world-save.ts';
import {inventoryCount,inventoryTransaction} from '../src/domain/inventory.ts';
import {advanceFood,startGrainPorridge,startMushroomSoup,startOatFlatbread} from '../src/domain/food.ts';
import {Resources} from '../src/scene/resources.ts';
import {createCampExteriors} from '../src/scene/camp-exteriors.ts';
import {createSupportedSurfaceFactory} from '../src/scene/supported-surface-presentation.ts';

function prepare(){
  const state=createState(),r=new Resources();
  const scene=createCampExteriors(r,new THREE.Group(),new THREE.Group(),new THREE.Group());
  state.inventory=inventoryTransaction(state.inventory,[
    {itemId:'branch',qualityId:'ordinary',delta:8},
    {itemId:'wood',qualityId:'ordinary',delta:1},
    {itemId:'hardware-kit',qualityId:'ordinary',delta:2},
    {itemId:'mushroom',qualityId:'ordinary',delta:2},
    {itemId:'food-oats',qualityId:'ordinary',delta:3},
  ]);
  Object.assign(state.player,WORKBENCH.stand);
  for(const plan of potFoundationSnapshot(state).plans)learnPotFoundation(state,plan.id);
  Object.assign(state.player,findUpgradeProfile(POT_LID)!.stand);
  function build(id:string){
    assert.match(beginUpgrade(state,id),/开始/);
    state.time+=state.workshop.job!.durationSeconds;
    assert.match(advanceUpgrade(state)!,/已做好/);
  }
  assert.match(beginUpgrade(state,POT_LID),/先完成/);
  for(const id of ['camp-fire:stones','camp-fire:support','camp-fire:hook','camp-fire:pot'])build(id);
  function sample(p:number,rain=0,reduced=false,table?:THREE.Group){
    const job=state.food.cooking!;
    scene.update(state.workshop,job,job.startedAt+p*job.durationSeconds,reduced,rain,state.inventory,
      id=>id==='near'?table??null:null);
    return scene.stats().kitchenWhimsy;
  }
  function finish(){
    state.time+=state.food.cooking!.durationSeconds;
    assert.ok(advanceFood(state));assert.equal(advanceFood(state),null);
    scene.update(state.workshop);
  }
  return {state,scene,r,build,sample,finish};
}

test('ordinary soup stays ordinary, the split lid follows the fitted pot, rain and held clock',async()=>{
  const {state,scene,r,build,sample,finish}=prepare();
  startMushroomSoup(state,'food-oats');
  assert.equal(sample(.81).cloud,false);
  assert.match(beginUpgrade(state,POT_LID),/等这份饭/);
  finish();
  mountFireTop(state,null);
  assert.match(beginUpgrade(state,POT_LID),/先把吊钩/);
  mountFireTop(state,'camp-fire:hook');
  const before=inventoryCount(state.inventory,'branch');
  build(POT_LID);
  assert.equal(inventoryCount(state.inventory,'branch'),before-2);
  startMushroomSoup(state,'food-oats');
  const saved=structuredClone(state);
  assert.equal(sample(.21,0).rain,false);
  assert.equal(sample(.21,.7).rain,true);
  const cloud=sample(.81);
  assert.ok(cloud.cloud&&cloud.open>.8);
  assert.deepEqual(sample(.81),cloud);
  scene.setWhimsyMode('simple');assert.ok(sample(.81).open>0&&!sample(.81).cloud);
  scene.setWhimsyMode('off');assert.equal(sample(.81).open,0);
  scene.setWhimsyMode('full');assert.equal(sample(.21,1,true).rain,false);
  assert.deepEqual(state,saved,'rendering never writes the clock or the cooking job');
  state.time+=.81*state.food.cooking!.durationSeconds;
  const context=createSaveContext();
  const result=await prepareWorldSave(await serializeWorldSave(state,context,{sequence:1,savedAt:1}),context);
  assert.equal(result.decision,'restored');
  if(result.decision==='restored'){
    scene.update(result.value.workshop,result.value.food.cooking,result.value.time);
    assert.deepEqual(scene.stats().kitchenWhimsy,cloud);
  }
  finish();
  assert.equal(inventoryCount(state.inventory,'forest-soup'),2);
  assert.equal(scene.stats().kitchenWhimsy.cloud,false);
  mountFireTop(state,null);scene.update(state.workshop);
  assert.equal(scene.stats().kitchenWhimsy.lid,false);
  scene.dispose();r.dispose();
});

test('the attached spring flips only the original cake once with clearance and releases it on completion',()=>{
  const {state,scene,r,build,sample,finish}=prepare();
  build('camp-fire:grill');build(GRILL_SPRING);
  startOatFlatbread(state);
  const grill=scene.parts.get('camp-fire:grill')!,cake=grill.getObjectByName('grill-oat-flatbread')!;
  const rest=cake.position.clone(),baseY=new THREE.Box3().setFromObject(cake,true).min.y;
  const memory=r.geometryBufferBytes();
  for(let i=0;i<101;i++){
    sample(i/100);
    const bounds=new THREE.Box3().setFromObject(cake,true);
    assert.ok(bounds.min.y>=baseY-1e-5&&bounds.max.y<2.48,'no intersection with bars or crossbeam');
  }
  assert.ok(sample(.50).flight>.4&&cake.position.y>rest.y+.5);
  assert.equal(sample(.88).flight,1);assert.equal(Math.abs(cake.rotation.x),Math.PI);
  assert.equal(sample(.50,0,true).flight,0);assert.deepEqual(cake.position,rest);
  assert.equal(r.geometryBufferBytes(),memory);
  finish();assert.equal(inventoryCount(state.inventory,'oat-flatbread'),1);
  assert.equal(cake.visible,false);
  scene.dispose();r.dispose();
});

test('the closest placed spoon conducts porridge on its own table and always returns the borrowed pose',()=>{
  const {state,scene,r,build,sample}=prepare();build(POT_LID);
  startGrainPorridge(state,'food-oats');
  const geometry=createGeometrySpec('bench.supported');
  const table=createSupportedSurfaceFactory(r).create(geometry,'table');
  const spoon=table.getObjectByName('prep-wooden-spoon')!,rest=spoon.position.clone();
  assert.equal(sample(.25,1,false,table).conducting,false);
  (state.inventory.instances??=[]).push({instanceId:'near',definitionId:'furniture.prep-side-table',blueprintId:'blueprint.prep-side-table',createdAt:0,
    geometry,location:{kind:'world',x:CAMP_PROPS.fire.x-3,z:CAMP_PROPS.fire.z+1,rotation:0}});
  assert.equal(sample(.25,1,false,table).conducting,true);
  const dryBeat=sample(.21,0,false,table);
  assert.ok(dryBeat.open>0&&!dryBeat.rain,'a spoon can cue the lid, never fake rain');
  sample(.25,1,false,table);
  const active=spoon.position.clone();
  assert.notDeepEqual(active,rest);
  sample(.25,1,false,table);assert.deepEqual(spoon.position,active);
  sample(.25,1,true,table);assert.deepEqual(spoon.position,rest);
  sample(.25,1,false,table);scene.restoreSpoon();
  assert.deepEqual(spoon.position,rest);
  sample(.25,1,false,table);scene.dispose();assert.deepEqual(spoon.position,rest);r.dispose();
});
