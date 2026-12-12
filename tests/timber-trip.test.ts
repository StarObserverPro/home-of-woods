import assert from 'node:assert/strict';
import test from 'node:test';
import {FORESTRY} from '../src/content/forestry.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {CARRY_RULES} from '../src/content/carrying.ts';
import {WOODCRAFT} from '../src/content/woodcraft.ts';
import {advanceForestry,startChop} from '../src/domain/forestry.ts';
import {synchronizeGatheringHosts} from '../src/domain/gathering.ts';
import {carriedStacks,carryingSnapshot,currentLoad,draggingLog,awardCarried} from '../src/domain/carrying.ts';
import {harvestBatchId,pendingHarvest} from '../src/domain/harvest.ts';
import {workstationColliders} from '../src/domain/furniture-placement.ts';
import {seatingColliders} from '../src/domain/housing.ts';
import {trailRestColliders} from '../src/domain/trail-rest.ts';
import {canStand,canWalkSegment} from '../src/domain/navigation.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {createState} from '../src/domain/state.ts';
import type {GameState} from '../src/domain/state.ts';
import {advanceTimberTrip,beginTimberTrip} from '../src/domain/timber-trip.ts';
import type {TimberTrip} from '../src/domain/timber-trip.ts';
import {isAvailableMaterial,isStored} from '../src/domain/transport-location.ts';
import {placeableWood} from '../src/domain/woodcraft.ts';
import {millStoredLog,woodMillingSnapshot} from '../src/domain/wood-milling.ts';
import {prepareWorldSave,serializeWorldSave} from '../src/domain/world-save.ts';
import {makeTrees,makeColliders} from '../src/world/layout.ts';
import {fellingStandCandidates,fellingSpaceIsClear} from '../src/world/tree-felling-space.ts';

const trees=makeTrees(),context=createSaveContext(trees);
const blockers=[...makeColliders(trees),...workstationColliders(),...seatingColliders(),...trailRestColliders(),
  {id:WOODCRAFT.id,x:WOODCRAFT.x,z:WOODCRAFT.z,halfX:WOODCRAFT.halfX+.2,halfZ:WOODCRAFT.halfZ+.2}];
function fell(id:string){
  const s=createState(trees),tree=context.trees.get(id)!;
  const stand=fellingStandCandidates(tree,2.45).find(p=>canStand(p,blockers)&&fellingSpaceIsClear(tree,p,blockers,{openLinks:[]}));
  assert.ok(stand);Object.assign(s.player,stand);s.selected=id;
  assert.equal(startChop(s,tree,blockers).ok,true);
  const batch=s.forestry.active!.id;
  s.time+=FORESTRY.chopSeconds+FORESTRY.fallSeconds+.01;advanceForestry(s,context.trees);
  synchronizeGatheringHosts(s,context.registry);
  return {s,batch};
}
function follow(s:GameState,trip:TimberTrip,onTransfer:(type:string)=>void){
  for(const point of s.route){
    assert.ok(canWalkSegment(s.player,point,blockers));
    Object.assign(s.player,point);
  }
  s.route=[];
  return advanceTimberTrip(s,trip,.5,()=>blockers,(_before,_after,intent)=>onTransfer(intent.kind));
}

test('a large tree takes two separate skid trips and one tied load; only deposited wood is usable',()=>{
  const {s,batch}=fell('tree-slot-r3-hero-0'),trip=beginTimberTrip(s,batch)!;
  const loads:string[][]=[];
  let done:string|null=null;
  for(let i=0;i<80&&!done;i++){
    const before=carriedStacks(s.inventory);
    assert.equal(currentLoad(s.inventory).reason,'');
    assert.ok(before.every(stack=>!isAvailableMaterial(stack)&&!placeableWood(s.inventory).includes(stack)));
    done=follow(s,trip,type=>{
      if(type==='store')loads.push(before.map(item=>item.itemId).sort());
      if(type==='take'&&draggingLog(s.inventory)){
        const speed=currentLoad(s.inventory).speed;
        assert.ok(speed<1&&speed>currentLoad(s.inventory,.25).speed);
        assert.ok(currentLoad(s.inventory,-.25).speed<speed);
        assert.ok(currentLoad(s.inventory,1).speed>=CARRY_RULES.minSpeed);
      }
    });
  }
  assert.equal(s.selected,CAMP_PROPS.logs.id,done??'did not finish');
  assert.deepEqual(loads,[['wood'],['wood'],['branch','scrap-fuel']]);
  const totals=carryingSnapshot(s).stock;
  assert.deepEqual(totals,{wood:2,branch:2,scrap:3});
  assert.ok(s.inventory.stacks.every(item=>isStored(item)&&!harvestBatchId(item)));
  assert.equal(pendingHarvest(s.inventory,'home-woodland'),0);
  assert.equal(carryingSnapshot(s).method,'hands');
  assert.equal(beginTimberTrip(s,batch),null);
  const {choices,revision}=woodMillingSnapshot(s.inventory);
  assert.ok(choices.length);
  millStoredLog(s,choices[0].key,revision,blockers);
  assert.deepEqual(carryingSnapshot(s).stock,{wood:1,branch:6,scrap:5});
  assert.equal(s.forestry.ledger.used,2);
});

test('starting with full hands, reloading mid-tow and resuming keeps the original batch and no free delivery',async()=>{
  const {s,batch}=fell('camp-regeneration:camp-edge:8');
  s.inventory=awardCarried(s.inventory,{itemId:'mushroom',qualityId:'ordinary'},2);
  const trip=beginTimberTrip(s,batch)!;
  for(let i=0;i<30&&!draggingLog(s.inventory);i++)assert.equal(follow(s,trip,()=>{}),null);
  assert.ok(draggingLog(s.inventory));
  assert.ok(s.inventory.stacks.some(item=>isStored(item)&&item.itemId==='mushroom'&&item.quantity===2));
  const restored=await prepareWorldSave(await serializeWorldSave(s,context,{sequence:1,savedAt:s.time}),context);
  assert.equal(restored.decision,'restored');
  const reloaded=restored.value;
  const view=carryingSnapshot(reloaded);assert.equal(view.haul,null);assert.equal(view.lots[0].wood,1);assert.equal(view.stock.wood,0);
  const resumed=beginTimberTrip(reloaded,batch)!;
  let deposits=0;
  for(let i=0;i<60;i++)if(follow(reloaded,resumed,type=>{if(type==='store')deposits++;}))break;
  assert.equal(deposits,2);
  assert.equal(carryingSnapshot(reloaded).lots.length,0);
  assert.deepEqual(carryingSnapshot(reloaded).stock,{wood:1,branch:1,scrap:2});
});

test('an obstructed rack stops the trip with the log still hitched and the delivery outstanding',()=>{
  const {s,batch}=fell('camp-regeneration:camp-edge:8'),trip=beginTimberTrip(s,batch)!;
  for(let i=0;i<20&&!draggingLog(s.inventory);i++)follow(s,trip,()=>{});
  assert.ok(draggingLog(s.inventory));
  const before=structuredClone(s.inventory);
  const blocked=[...blockers,{...CAMP_PROPS.logs,id:'obstacle',radius:4.3}];
  trip.handling=0;
  assert.match(advanceTimberTrip(s,trip,.05,()=>blocked,()=>assert.fail())??'',/通路/);
  assert.deepEqual(s.inventory,before);assert.equal(pendingHarvest(s.inventory,'home-woodland'),1);
});
