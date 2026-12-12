import assert from 'node:assert/strict';
import test from 'node:test';
import { FORESTRY } from '../src/content/forestry.ts';
import { CREEK_BRIDGE } from '../src/content/regions.ts';
import { CAMP_PROPS } from '../src/content/scene-props.ts';
import { WEATHER_RULES } from '../src/content/weather.ts';
import { awardCarried, carryingSnapshot, changeCarrying } from '../src/domain/carrying.ts';
import { pilesReachable } from '../src/domain/felling-products.ts';
import { advanceForestry, canFellTree, forestrySnapshot, startChop, volumePoints } from '../src/domain/forestry.ts';
import { beginGather, synchronizeGatheringHosts } from '../src/domain/gathering.ts';
import { harvestBatchId, harvestTreeId, pendingHarvest } from '../src/domain/harvest.ts';
import { inventoryCount, stackKey } from '../src/domain/inventory.ts';
import { canStand, findPath } from '../src/domain/navigation.ts';
import { createSaveContext } from '../src/domain/save-context.ts';
import { validateSavedForestry } from '../src/domain/save-forestry.ts';
import { createState } from '../src/domain/state.ts';
import type { GameState } from '../src/domain/state.ts';
import { isAvailableMaterial, transportLocation } from '../src/domain/transport-location.ts';
import { serializeWorldSave, prepareWorldSave } from '../src/domain/world-save.ts';
import { makeTrees, makeColliders } from '../src/world/layout.ts';
import { fellingSpaceIsClear, fellingStandCandidates } from '../src/world/tree-felling-space.ts';

const trees=makeTrees(), blockers=makeColliders(trees), context=createSaveContext(trees);
const tree=trees.find(t=>canFellTree(t)&&t.regionId!=='east-woodland'&&volumePoints(t)>1)!;
function atTree(){
  const state=createState(trees);
  const stand=fellingStandCandidates(tree,0).find(p=>canStand(p,blockers)&&fellingSpaceIsClear(tree,p,blockers,{openLinks:[]}));
  assert.ok(stand);
  Object.assign(state.player,stand);
  state.selected=tree.id;
  return state;
}
function advance(state:GameState,time:number){
  state.time=time;
  advanceForestry(state,context.trees);
  synchronizeGatheringHosts(state,context.registry);
}
async function resume(state:GameState) {
  const raw=await serializeWorldSave(state,context,{sequence:1,savedAt:state.time});
  const loaded=await prepareWorldSave(raw,context);
  assert.equal(loaded.decision,'restored');
  return loaded.value;
}

test('each approved tree has an accessible fall corridor and distinct pile sites on both banks',()=>{
  for(const t of trees.filter(canFellTree)){
    const access={openLinks:t.regionId==='east-woodland'?[CREEK_BRIDGE.id]:[]};
    const stands=fellingStandCandidates(t,0).filter(p=>canStand(p,blockers,undefined,access)&&fellingSpaceIsClear(t,p,blockers,access));
    assert.ok(stands.length,t.id);
    for(const stand of stands){
      const dx=t.x-stand.x,dz=t.z-stand.z,distance=Math.hypot(dx,dz);
      assert.ok(pilesReachable(t,stand,{x:dx/distance,z:dz/distance},blockers,access),t.id);
    }
  }
});

test('one cut creates three inaccessible ground stacks until sorting finishes, even across reloads',async()=>{
  let state=atTree();
  const selected=forestrySnapshot(state,context.trees).selectedTree!;
  const cost=volumePoints(tree),expected={wood:cost,branch:selected.branches,scrap:selected.scraps};
  assert.equal(startChop(state,tree,blockers).ok,true);
  const id=state.forestry.active!.id;
  advance(state,FORESTRY.chopSeconds);
  assert.equal(state.inventory.revision,1);
  const settled=structuredClone(state.inventory.stacks);
  assert.equal(settled.length,3);
  const sites=settled.map(item=>{
    assert.equal(harvestBatchId(item),id);
    assert.equal(harvestTreeId(item),tree.id);
    assert.equal(item.woodCondition?.moisture,WEATHER_RULES.freshMoisture);
    assert.equal(isAvailableMaterial(item),false);
    const site=transportLocation(item);
    assert.ok(site?.kind==='ground');
    assert.ok(findPath(state.player,site,blockers).length);
    return site;
  });
  assert.equal(new Set(sites.map(site=>JSON.stringify(site))).size,3);
  assert.equal(settled.find(s=>s.itemId==='wood')!.wood?.spec?.thicknessMm,FORESTRY.dressedDiameterMm);
  assert.equal(settled.find(s=>s.itemId==='branch')!.wood?.spec?.straightness,'straight');
  assert.equal(pendingHarvest(state.inventory,'home-woodland'),cost);
  assert.deepEqual(carryingSnapshot(state).ground,[]);
  state=await resume(state);
  advance(state,FORESTRY.chopSeconds+FORESTRY.impactSeconds+FORESTRY.sortSeconds/2);
  assert.equal(state.forestry.active?.phase,'sorting');
  assert.deepEqual(carryingSnapshot(state).lots,[]);
  const corrupted=structuredClone(state.forestry);
  corrupted.active!.phase='falling';
  assert.throws(()=>validateSavedForestry(corrupted,context,state.time),/阶段/);
  for(const [i,stack] of settled.entries()){
    const near={...state,player:{...state.player,x:sites[i].x,z:sites[i].z}};
    assert.match(changeCarrying(near,{kind:'take',key:stackKey(stack)},blockers),/分好堆/);
    assert.deepEqual(near.inventory.stacks,settled);
  }
  state=await resume(state);
  advance(state,FORESTRY.chopSeconds+FORESTRY.fallSeconds+.1);
  state=await resume(state);
  for(let i=0;i<5;i++)advance(state,state.time+.05);
  assert.equal(state.forestry.active,null);
  assert.deepEqual(state.forestry.completedActions,[id]);
  assert.equal(state.forestry.ledger.used,cost);
  assert.deepEqual(state.inventory.stacks,settled);
  const view=carryingSnapshot(state);
  assert.equal(view.ground.length,3);
  assert.equal(view.lots.length,1);
  assert.deepEqual(view.lots[0],{...expected,batchId:id,treeId:tree.id,distance:view.ground[0].distance});
  assert.deepEqual(view.stock,{wood:0,branch:0,scrap:0});

  // The whole light load fits a single tied bundle and never consumes or clears a log permit.
  changeCarrying(state,{kind:'method',method:'bundle'},blockers);
  for(const [i,stack] of settled.entries())if(stack.itemId!=='wood'){
    Object.assign(state.player,{x:sites[i].x,z:sites[i].z});
    changeCarrying(state,{kind:'take',key:stackKey(stack),quantity:'max'},blockers);
  }
  assert.equal(carryingSnapshot(state).items.length,2);
  Object.assign(state.player,{x:CAMP_PROPS.logs.x-3.3,z:CAMP_PROPS.logs.z+1});
  changeCarrying(state,{kind:'store'},blockers);
  assert.deepEqual(carryingSnapshot(state).stock,{...expected,wood:0});
  assert.equal(pendingHarvest(state.inventory,'home-woodland'),cost);
  assert.ok(state.inventory.stacks.filter(s=>s.itemId!=='wood').every(s=>!harvestTreeId(s)&&!harvestBatchId(s)&&isAvailableMaterial(s)));
  assert.equal(inventoryCount(state.inventory,'wood'),cost);
});

test('towing occupies the hands before an approach, without reserving quota or blocking a later light load',()=>{
  const state=atTree();
  state.inventory=awardCarried(state.inventory,{itemId:'wood',qualityId:'ordinary'},1);
  const before=structuredClone(state);
  assert.match(startChop(state,tree,blockers).message,/放下原木/);
  assert.deepEqual(state,before);
  const branch=[...context.registry.sources.values()].find(s=>context.registry.definitions.get(s.definitionId)?.motionTag==='gather.climb')!;
  state.selected=branch.sourceId;
  assert.match(beginGather(state,branch.sourceId,context.registry,blockers).message,/放下原木/);
  assert.equal(state.gathering.action,null);
  assert.deepEqual(state.route,[]);
  const light=atTree();
  light.inventory=awardCarried(light.inventory,{itemId:'branch',qualityId:'ordinary'},1);
  assert.equal(startChop(light,tree,blockers).ok,true);
});
