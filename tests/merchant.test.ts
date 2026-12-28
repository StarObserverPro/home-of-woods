import test from 'node:test';
import assert from 'node:assert/strict';
import {createState} from '../src/domain/state.ts';
import {merchantVisitAt,merchantListings,MERCHANT_CAPACITY,MERCHANT_STACK_BUY_RULES,MERCHANT_VISIT} from '../src/content/merchant.ts';
import {CAMP_VISITOR} from '../src/content/characters.ts';
import {CAMP_FOREST_TRAIL} from '../src/content/forest-expedition.ts';
import {CAMP_PROPS,VISUAL_DAY_SECONDS} from '../src/content/scene-props.ts';
import {exchangeMerchant,merchantSnapshot,validateMerchant} from '../src/domain/merchant.ts';
import {campExpeditionContext,campWithExpedition,nearExpeditionExit,openCampExpedition} from '../src/domain/camp-expedition.ts';
import {advanceExpedition,beginExpeditionGather,beginExpeditionProcess,changeExpeditionCarrying,moveExpeditionPlayer,switchExpeditionMap} from '../src/domain/forest-expedition.ts';
import type {ExpeditionResult} from '../src/domain/forest-expedition.ts';
import {changeCarrying} from '../src/domain/carrying.ts';
import {blueprintCopies,createBlueprintSheet,consumeBlueprintUse,knowsBlueprint} from '../src/domain/blueprint-copies.ts';
import {inventoryTransaction,inventoryCount,isRecord,stackKey} from '../src/domain/inventory.ts';
import {ITEM_CATALOG,isStableId} from '../src/domain/item-catalog.ts';
import {beginWorkshop,advanceWorkshop,cancelWorkshop,workshopSnapshot,workshopTarget,validateWorkshop} from '../src/domain/workshop.ts';
import {serializeWorldSave,prepareWorldSave} from '../src/domain/world-save.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {saveDigest} from '../src/domain/save-digest.ts';
import {merchantOrderSummary} from '../src/ui/merchant-order.ts';
import {cachedExpeditionLayout,findExpeditionPath} from '../src/world/forest-expedition.ts';

const stock=()=>{
  const host=createState();
  host.time=25;host.selected=CAMP_VISITOR.id;
  host.player.x=CAMP_VISITOR.x;host.player.z=CAMP_VISITOR.z;
  return host;
};
const seat=(id:string,rarity='common')=>({
  instanceId:id,definitionId:'furniture.stump-seat',blueprintId:'blueprint.stump-cozy',
  createdAt:0,rarityId:rarity,traits:[{id:'comfort',value:2}],location:{kind:'inventory' as const},
});
const order=(buy:{id:string;quantity:number}[]=[],sellIds:string[]=[])=>
  ({buy,sellIds});
const addSeats=(host:ReturnType<typeof createState>,ids:string[])=>
  host.inventory.instances=ids.map(id=>seat(id));
async function mutate(raw:string,edit:(v:any)=>void){
  const saved=JSON.parse(raw);edit(saved);const {checksum,...core}=saved;return JSON.stringify({...core,checksum:await saveDigest(core)});
}

test('caravan cadence is an isolated provisional parameter and stock stays stable on the same visit',()=>{
  assert.equal(merchantVisitAt(0).active,true);
  assert.equal(merchantVisitAt(0).parked,false);
  assert.equal(merchantVisitAt(25).parked,true);
  assert.deepEqual(merchantListings(42,0),merchantListings(42,0));
  assert.notDeepEqual(merchantListings(42,0),merchantListings(42,1));
  assert.equal(merchantVisitAt(1200*3).active,false);
});
test('walk up, claim welcome rations exactly once; no duplicate rewards or unintended payment',()=>{
  const host=stock();host.player.x=0;
  const before=structuredClone(host);
  assert.equal(exchangeMerchant(host,{...order(),welcome:true}).ok,false);
  assert.deepEqual(host,before);
  host.player.x=CAMP_VISITOR.x;
  const first=exchangeMerchant(host,{...order(),welcome:true});
  assert.equal(first.ok,true);
  assert.equal(inventoryCount(host.inventory,'trail-rations'),1);
  assert.ok(host.workshop.blueprints.includes('blueprint.stump-cozy'));
  const after=structuredClone(host);
  assert.equal(exchangeMerchant(host,{...order(),welcome:true}).ok,false);
  assert.deepEqual(host,after);
});
test('welcome plans cannot be bought in the same checkout, but paid rations stack with the gift',()=>{
  const host=stock();
  host.merchant.coins=300;
  addSeats(host,['seat-to-sell']);
  const before=structuredClone(host);
  const conflict=exchangeMerchant(host,{...order([{id:'plan.blueprint.stump-cozy',quantity:1}],['seat-to-sell']),welcome:true});
  assert.equal(conflict.ok,false);
  assert.match(conflict.message,/见面礼/);
  assert.deepEqual(host,before);

  const rations=merchantSnapshot(host).listings.find(line=>line.id==='supply.food')!;
  const accepted=exchangeMerchant(host,{...order([{id:rations.id,quantity:1}]),welcome:true});
  assert.ok(accepted.ok,accepted.message);
  assert.equal(host.merchant.coins,before.merchant.coins-rations.price);
  assert.equal(inventoryCount(host.inventory,'trail-rations'),2);
  assert.equal(host.merchant.welcomeClaimed,true);
  assert.equal(host.workshop.blueprints.filter(id=>id==='blueprint.stump-cozy').length,1);
});
test('net checkout applies copper coins, real purchased goods and repeat-visit stock limits exactly once',()=>{
  const host=stock();
  const receipt=exchangeMerchant(host,order([{id:'supply.canvas',quantity:1},{id:'supply.hardware',quantity:1}]));
  assert.equal(receipt.ok,false);
  assert.equal(host.merchant.coins,100);
  const one=exchangeMerchant(host,order([{id:'supply.canvas',quantity:1}]));
  assert.equal(one.ok,true);
  assert.equal(host.merchant.coins,10);
  assert.equal(inventoryCount(host.inventory,'canvas-roll'),1);
  const snapshot=merchantSnapshot(host);
  assert.equal(snapshot.listings.find(x=>x.id==='supply.canvas')?.remaining,1);
  assert.equal(exchangeMerchant(host,order([{id:'supply.canvas',quantity:2}])).ok,false);
  assert.equal(inventoryCount(host.inventory,'canvas-roll'),1);
  const result=exchangeMerchant(host,order([{id:'supply.canvas',quantity:1}]));
  assert.equal(result.ok,false,'cannot take another roll without sufficient coins');
});
test('food-only borrowing repays from sales; other merchandise must be paid in cash',()=>{
  const host=stock();
  assert.equal(exchangeMerchant(host,order([{id:'supply.food',quantity:1}])).ok,true);
  assert.equal(inventoryCount(host.inventory,'trail-rations'),1);
  assert.equal(host.merchant.coins,0);
  assert.equal(host.merchant.debt,100);
  addSeats(host,['chair-01']);
  assert.equal(exchangeMerchant(host,order([],['chair-01'])).ok,true);
  assert.equal(host.merchant.debt,0);
  assert.equal(host.merchant.coins,25);
  assert.equal((host.inventory.instances??[]).length,0);
  assert.equal(exchangeMerchant(host,order([{id:'supply.hardware',quantity:1}])).ok,false);
  assert.equal(host.merchant.coins,25);
});
test('finite cargo, per-kind demand and budget reject oversized/repeated transactions atomically',()=>{
  const host=stock(); addSeats(host,['one','two','three']);
  assert.equal(exchangeMerchant(host,order([],[ 'one','one' ])).ok,false);
  assert.equal(exchangeMerchant(host,order([],[ 'one','two','three' ])).ok,false);
  assert.equal(host.inventory.instances?.length,3);
  assert.equal(exchangeMerchant(host,order([],[ 'one','two' ])).ok,true);
  assert.equal(host.inventory.instances?.length,1);
  assert.equal(merchantSnapshot(host).cargoLeft,MERCHANT_CAPACITY.cargoUnits-20);
  const before=structuredClone(host);
  assert.equal(exchangeMerchant(host,order([],[ 'three' ])).ok,false);
  assert.deepEqual(host,before);
});

test('stack buyback groups contain unique active items and valid ledger terms',()=>{
  const kinds=new Set<string>(),items=new Set<string>();
  for(const rule of MERCHANT_STACK_BUY_RULES){
    assert.ok(isStableId(rule.id)&&!kinds.has(rule.id));
    kinds.add(rule.id);
    assert.ok(rule.itemIds.length>0);
    assert.ok(Number.isSafeInteger(rule.unitPrice)&&rule.unitPrice>0&&rule.unitPrice<=MERCHANT_CAPACITY.buyBudget);
    assert.ok(Number.isSafeInteger(rule.perVisit)&&rule.perVisit>0);
    assert.ok(Number.isSafeInteger(rule.cargoUnits)&&rule.cargoUnits>0&&rule.cargoUnits<=MERCHANT_CAPACITY.cargoUnits);
    for(const itemId of rule.itemIds){
      assert.equal(ITEM_CATALOG.items.get(itemId)?.status,'active',itemId);
      assert.ok(!items.has(itemId),itemId);
      items.add(itemId);
    }
  }
});

test('fresh fungus lots share one allowance and only stored quantities can settle once per inventory revision',()=>{
  const host=stock();
  const conifer={itemId:'conifer-mushroom',qualityId:'ordinary',expeditionOrigin:{mapId:'upper',sourceId:'expedition.upper.floor-fungi',role:'soil-fungus'}};
  const wood={itemId:'wood-mushroom',qualityId:'ordinary',expeditionOrigin:{mapId:'upper',sourceId:'expedition.upper.nurse-log',role:'wood-fungus'}};
  const carried={...conifer,transport:{kind:'carried'}};
  const ground={...wood,transport:{kind:'ground',x:0,z:0}};
  host.inventory=inventoryTransaction(host.inventory,[{...conifer,delta:4},{...wood,delta:4},{...carried,delta:2},{...ground,delta:2},
    {itemId:'forest-nut',qualityId:'ordinary',delta:2}]);
  const view=merchantSnapshot(host);
  const fungus=[stackKey(conifer),stackKey(wood)];
  assert.deepEqual(new Set(view.stackSaleables.map(line=>line.key)),new Set(fungus));
  assert.ok(view.stackSaleables.every(line=>line.price===8&&line.remainingDemand===6));
  const stackOrder=(lines:{key:string;quantity:number}[])=>({...order(),sellStacks:lines,expectedInventoryRevision:view.inventoryRevision});
  const staged=stackOrder([{key:fungus[0],quantity:2},{key:fungus[1],quantity:1}]);
  const rejected=stackOrder([{key:fungus[0],quantity:4},{key:fungus[1],quantity:3}]);
  const before=structuredClone(host);
  const overDemand=merchantOrderSummary(view,{},[],{[fungus[0]]:4,[fungus[1]]:3});
  assert.match(overDemand.reason,/收购数量/);
  assert.deepEqual(exchangeMerchant(host,rejected),{ok:false,message:overDemand.reason});
  assert.equal(exchangeMerchant(host,stackOrder([{key:fungus[0],quantity:5}])).ok,false);
  assert.equal(exchangeMerchant(host,stackOrder([{key:stackKey(carried),quantity:1}])).ok,false);
  assert.equal(exchangeMerchant(host,stackOrder([{key:stackKey(ground),quantity:1}])).ok,false);
  assert.deepEqual(host,before);
  for(const [limits,reason] of [[{cargoUsed:98},/货车空间/],[{budgetSpent:777},/收购预算/]] as const){
    const scenario=structuredClone(host);
    Object.assign(scenario.merchant,{visitIndex:view.index,...limits});
    const constrained=merchantOrderSummary(merchantSnapshot(scenario),{},[],{[fungus[0]]:2,[fungus[1]]:1});
    assert.match(constrained.reason,reason);
    const original=structuredClone(scenario);
    assert.deepEqual(exchangeMerchant(scenario,staged),{ok:false,message:constrained.reason});
    assert.deepEqual(scenario,original);
  }
  const preview=merchantOrderSummary(view,{},[],{[fungus[0]]:2,[fungus[1]]:1});
  assert.equal(preview.earn,24);
  assert.equal(preview.cargo,3);
  assert.equal(exchangeMerchant(host,staged).ok,true);
  assert.equal(host.merchant.coins,preview.coinsAfter);
  assert.equal(host.merchant.sold['forest.fresh-fungi'],3);
  assert.equal(host.inventory.stacks.find(stack=>stackKey(stack)===fungus[0])?.quantity,2);
  assert.equal(host.inventory.stacks.find(stack=>stackKey(stack)===fungus[1])?.quantity,3);
  assert.ok(merchantSnapshot(host).stackSaleables.every(line=>line.remainingDemand===3));
  const after=structuredClone(host);
  assert.match(exchangeMerchant(host,staged).message,/货单已变化/);
  assert.deepEqual(host,after);
  host.time+=MERCHANT_VISIT.intervalDays*VISUAL_DAY_SECONDS;
  assert.ok(merchantSnapshot(host).stackSaleables.every(line=>line.remainingDemand===6));
});

test('resin and seed from real forest sources settle in separate visit quotas and survive reopening the camp save',async()=>{
  let host=stock();
  Object.assign(host.player,CAMP_FOREST_TRAIL.point);
  const context=campExpeditionContext(host.inventory);
  const accept=(result:ExpeditionResult)=>{assert.ok(result.ok,result.message);return result.state;};
  let forest=openCampExpedition(host,context);
  function walk(point:{x:number;z:number}){
    const path=findExpeditionPath(cachedExpeditionLayout(forest.activeMapId),forest.player,point);
    assert.ok(path.length,`walk to ${point.x}, ${point.z}`);
    for(const step of path)forest=accept(moveExpeditionPlayer(forest,step,context));
  }
  function take(id:string,quantity:number){
    const site=context.maps[forest.activeMapId].resourceSites.find(source=>source.id===id);
    assert.ok(site,id);
    walk(site);
    for(let i=0;i<quantity;i++){
      forest=accept(beginExpeditionGather(forest,id,context));
      forest=accept(advanceExpedition(forest,forest.action!.finishAt,context));
    }
  }
  const amber='expedition.upper.amber',ravine='expedition.upper.ravine-resin';
  const cones='expedition.upper.cones',ridge='expedition.upper.ridge-cones',maple='expedition.mixed.maple-seeds';
  take(amber,2);take(ravine,2);take(cones,2);take(ridge,2);
  walk(context.maps.upper.spawn);
  forest=accept(switchExpeditionMap(forest,'mixed',context));
  take(maple,1);
  walk(context.maps.mixed.spawn);
  assert.ok(nearExpeditionExit(forest,context));
  host=campWithExpedition(host,forest,false);
  assert.equal(inventoryCount(host.inventory,'tree-resin'),4);
  assert.equal(inventoryCount(host.inventory,'forest-seed'),5);
  assert.equal(merchantSnapshot(host).stackSaleables.length,0);
  Object.assign(host.player,{x:CAMP_PROPS.logs.x-3,z:CAMP_PROPS.logs.z});
  assert.match(changeCarrying(host,{kind:'store'},[]),/已全部存入/);
  Object.assign(host.player,{x:CAMP_VISITOR.x,z:CAMP_VISITOR.z});

  const view=merchantSnapshot(host);
  function lot(sourceId:string,kind:string,price:number,remainingDemand:number){
    const stack=host.inventory.stacks.find(row=>isRecord(row.expeditionOrigin)&&row.expeditionOrigin.sourceId===sourceId);
    assert.ok(stack,sourceId);
    const sale=view.stackSaleables.find(row=>row.key===stackKey(stack));
    assert.ok(sale,sourceId);
    assert.deepEqual([sale.demandId,sale.price,sale.remainingDemand],[kind,price,remainingDemand]);
    return sale.key;
  }
  assert.equal(view.stackSaleables.length,5);
  const resinA=lot(amber,'forest.resin',10,3),resinB=lot(ravine,'forest.resin',10,3);
  const seedA=lot(cones,'forest.seed',4,4),seedB=lot(ridge,'forest.seed',4,4),seedC=lot(maple,'forest.seed',4,4);
  const select=(entries:Record<string,number>,revision=view.inventoryRevision)=>({
    ...order(),sellStacks:Object.entries(entries).map(([key,quantity])=>({key,quantity})),expectedInventoryRevision:revision,
  });
  const original=structuredClone(host);
  for(const excess of [{[resinA]:2,[resinB]:2,[seedA]:1},{[resinA]:1,[seedA]:2,[seedB]:2,[seedC]:1}]){
    const quote=merchantOrderSummary(view,{},[],excess);
    assert.match(quote.reason,/收购数量/);
    assert.deepEqual(exchangeMerchant(host,select(excess)),{ok:false,message:quote.reason});
    assert.deepEqual(host,original);
  }
  const selections={[resinA]:2,[resinB]:1,[seedA]:2,[seedB]:1,[seedC]:1};
  const accepted=select(selections);
  const quote=merchantOrderSummary(view,{},[],selections);
  assert.deepEqual([quote.reason,quote.earn,quote.cargo],['',46,7]);
  assert.ok(exchangeMerchant(host,accepted).ok);
  assert.equal(host.merchant.coins,146);
  assert.deepEqual(host.merchant.sold,{'forest.resin':3,'forest.seed':4});
  assert.deepEqual(host.merchant.receipts.at(-1)?.soldStacks,[{itemId:'tree-resin',quantity:2},{itemId:'tree-resin',quantity:1},
    {itemId:'forest-seed',quantity:2},{itemId:'forest-seed',quantity:1},{itemId:'forest-seed',quantity:1}]);
  const remaining=merchantSnapshot(host);
  assert.deepEqual(remaining.stackSaleables.map(line=>[line.key,line.quantity,line.remainingDemand]),[[resinB,1,0],[seedB,1,0]]);
  assert.equal(remaining.cargoLeft,MERCHANT_CAPACITY.cargoUnits-7);
  assert.equal(remaining.budgetLeft,MERCHANT_CAPACITY.buyBudget-46);
  const settled=structuredClone(host);
  assert.match(exchangeMerchant(host,accepted).message,/货单已变化/);
  assert.match(exchangeMerchant(host,select({[resinA]:1},remaining.inventoryRevision)).message,/可售库存已变化/);
  assert.match(exchangeMerchant(host,select({[resinB]:1,[seedB]:1},remaining.inventoryRevision)).message,/收购数量/);
  assert.deepEqual(host,settled);

  const saveContext=createSaveContext();
  const load=await prepareWorldSave(await serializeWorldSave(host,saveContext,{sequence:1,savedAt:0}),saveContext);
  assert.equal(load.decision,'restored',load.diagnostics.join('、'));
  if(load.decision!=='restored')throw Error('World save did not restore');
  const restored=load.value;
  assert.deepEqual(restored.merchant,host.merchant);
  assert.deepEqual(merchantSnapshot(restored).stackSaleables,remaining.stackSaleables);
  assert.equal(restored.expedition?.sources[amber].remaining,0);
  assert.equal(restored.expedition?.sources[maple].remaining,1);
  assert.match(exchangeMerchant(restored,accepted).message,/货单已变化/);
  restored.time+=MERCHANT_VISIT.intervalDays*VISUAL_DAY_SECONDS;
  assert.deepEqual(merchantSnapshot(restored).stackSaleables.map(line=>[line.key,line.remainingDemand]),[[resinB,3],[seedB,4]]);
});

test('forest drying, withdrawal and camp storage lead to one saved mixed sale, repayment and new bag',async()=>{
  let host=stock();
  const food={id:'supply.food',quantity:1};
  assert.equal(exchangeMerchant(host,{...order([{id:'supply.hardware',quantity:1},food]),welcome:true}).ok,true);
  assert.equal(host.merchant.debt,185);
  const context=campExpeditionContext(host.inventory),map=context.maps.upper;
  const mushrooms=map.resourceSites.find(site=>site.id==='expedition.upper.floor-fungi')!;
  const accept=(result:ExpeditionResult)=>{assert.ok(result.ok,result.message);return result.state;};
  let forest=accept(moveExpeditionPlayer(openCampExpedition(host,context),mushrooms,context));
  for(let i=0;i<3;i++){
    forest=accept(beginExpeditionGather(forest,mushrooms.id,context));
    forest=accept(advanceExpedition(forest,forest.action!.finishAt,context));
  }
  forest=accept(moveExpeditionPlayer(forest,map.supply,context));
  forest=accept(changeExpeditionCarrying(forest,{kind:'store'},context));
  forest=accept(beginExpeditionProcess(forest,'dry-mushrooms',context));
  forest=accept(advanceExpedition(forest,forest.action!.finishAt,context));
  assert.equal(inventoryCount(forest.inventory,'conifer-mushroom'),0);
  const dry=forest.inventory.stacks.find(stack=>stack.itemId==='dried-mushroom')!;
  assert.equal(dry.quantity,2);
  assert.equal(dry.expeditionPrepared,'dry-mushrooms');
  forest=accept(changeExpeditionCarrying(forest,{kind:'withdraw',key:stackKey(dry),quantity:'max'},context));
  forest=accept(moveExpeditionPlayer(forest,map.spawn,context));
  assert.ok(nearExpeditionExit(forest,context));
  host=campWithExpedition(host,forest,false);
  assert.equal(merchantSnapshot(host).stackSaleables.length,0);
  host.player.x=CAMP_PROPS.logs.x-3;host.player.z=CAMP_PROPS.logs.z;
  assert.match(changeCarrying(host,{kind:'store'},[]),/已全部存入/);
  host.player.x=CAMP_VISITOR.x;host.player.z=CAMP_VISITOR.z;
  host.time+=MERCHANT_VISIT.intervalDays*VISUAL_DAY_SECONDS;
  addSeats(host,['test-seat-1','test-seat-2']);
  const view=merchantSnapshot(host),key=view.stackSaleables[0].key;
  const offer=merchantOrderSummary(view,{[food.id]:1},['test-seat-1','test-seat-2'],{[key]:2});
  assert.equal(offer.reason,'');
  assert.equal(offer.earn,278);
  assert.equal(offer.repayment,185);
  assert.equal(offer.credit,107);
  const result=exchangeMerchant(host,{...order([food],['test-seat-1','test-seat-2']),sellStacks:[{key,quantity:2}],expectedInventoryRevision:view.inventoryRevision});
  assert.match(result.message,/余额 0 铜币 · 已还旧账 185 · 当前欠款 107/);
  assert.ok(result.ok,result.message);
  assert.equal(inventoryCount(host.inventory,'dried-mushroom'),0);
  assert.equal(inventoryCount(host.inventory,'trail-rations'),3);
  assert.deepEqual(host.merchant.receipts.at(-1)?.soldStacks,[{itemId:'dried-mushroom',quantity:2}]);
  const saveContext=createSaveContext();
  const loaded=await prepareWorldSave(await serializeWorldSave(host,saveContext,{sequence:1,savedAt:0}),saveContext);
  assert.equal(loaded.decision,'restored',loaded.diagnostics.join('；'));
  if(loaded.decision==='restored'){
    assert.deepEqual(loaded.value.merchant,host.merchant);
    assert.equal(inventoryCount(loaded.value.inventory,'dried-mushroom'),0);
  }
});
test('planned furniture is never sold through a registered active-item alias',()=>{
  const host=stock();
  host.inventory.instances=[{...seat('table-01'),definitionId:'furniture.table'}];
  assert.equal(merchantSnapshot(host).saleables.length,0);
  assert.equal(exchangeMerchant(host,order([],['table-01'])).ok,false);
});
test('physical plans are unique inventory instances, consumed on completed crafting, never on cancellation',()=>{
  const host=createState();
  host.inventory=inventoryTransaction(host.inventory,[{itemId:'wood',qualityId:'ordinary',delta:3}]);
  host.inventory.instances=[createBlueprintSheet(host.seed,1,'blueprint.stump-sturdy',2,0)];
  assert.equal(knowsBlueprint(host.inventory,host.workshop.blueprints,'blueprint.stump-sturdy'),true);
  const copy=blueprintCopies(host.inventory,'blueprint.stump-sturdy')[0];
  assert.equal(copy.usesRemaining,2);
  Object.assign(host.player,workshopTarget('craft'));
  assert.match(beginWorkshop(host,'craft',[],'blueprint.stump-sturdy'),/走到/);
  validateWorkshop(host.workshop,host.time,host.inventory);
  advanceWorkshop(host);cancelWorkshop(host);
  assert.equal(blueprintCopies(host.inventory,'blueprint.stump-sturdy')[0].usesRemaining,2);
  for(const remaining of [1,0]){
    assert.match(beginWorkshop(host,'craft',[],'blueprint.stump-sturdy'),/走到/);
    advanceWorkshop(host);host.time+=3.05;
    assert.match(advanceWorkshop(host)??'',/做好/);
    assert.equal(blueprintCopies(host.inventory,'blueprint.stump-sturdy').length,remaining?1:0);
    if(remaining)assert.equal(blueprintCopies(host.inventory,'blueprint.stump-sturdy')[0].usesRemaining,remaining);
  }
  assert.equal(host.inventory.instances?.filter(i=>i.definitionId==='furniture.stump-seat').length,2);
  assert.match(beginWorkshop(host,'craft',[],'blueprint.stump-sturdy'),/先获得/);
  assert.equal(inventoryCount(host.inventory,'wood'),1);
});
test('workshop shows only spendable copies and groups unfamiliar blueprint names safely',()=>{
  const host=createState(),id='blueprint.stump-sturdy';
  const sheet=(serial:number)=>createBlueprintSheet(host.seed,serial,id,1,0);
  host.inventory.instances=[
    {...sheet(1),usesRemaining:2},{...sheet(2),usesRemaining:.5},
    {...sheet(3),usesTotal:null},createBlueprintSheet(host.seed,4,'constructor',2,0),
  ];
  const original=structuredClone(host.inventory);
  const snapshot=workshopSnapshot(host);
  assert.deepEqual(snapshot.copyUses,{constructor:[2]});
  assert.equal(snapshot.availableBlueprints.includes(id),false);
  assert.equal(knowsBlueprint(host.inventory,host.workshop.blueprints,id),false);
  assert.throws(()=>consumeBlueprintUse(host.inventory,host.workshop.blueprints,id),/unavailable/);
  assert.deepEqual(host.inventory,original);
  host.inventory.instances.push(sheet(5));
  assert.deepEqual(workshopSnapshot(host).copyUses[id],[1]);
  assert.deepEqual(consumeBlueprintUse(host.inventory,host.workshop.blueprints,id).instances,original.instances);
});
test('permanent learned plan does not consume a physical sheet',()=>{
  const host=createState();host.workshop.blueprints.push('blueprint.stump-sturdy');
  host.inventory.instances=[createBlueprintSheet(host.seed,3,'blueprint.stump-sturdy',2,0)];
  const next=consumeBlueprintUse(host.inventory,host.workshop.blueprints,'blueprint.stump-sturdy');
  assert.deepEqual(next,host.inventory);
});
test('version 8 world saves preserve ledger and finite copies; v7 migrates, corrupt current records protect',async()=>{
  const host=stock();
  assert.equal(exchangeMerchant(host,order([{id:'supply.food',quantity:1}])).ok,true);
  addSeats(host,['fixture-01']);
  assert.equal(exchangeMerchant(host,order([],['fixture-01'])).ok,true);
  const context=createSaveContext();
  const raw=await serializeWorldSave(host,context,{sequence:1,savedAt:100});
  const prepared=await prepareWorldSave(raw,context);
  assert.equal(prepared.decision,'restored');
  if(!('value' in prepared))throw Error(prepared.diagnostics.join(';'));
  assert.deepEqual(prepared.value.merchant,host.merchant);
  const old=await mutate(raw,v=>{v.rulesetVersion=7;delete v.world.merchant;});
  const migrated=await prepareWorldSave(old,context);
  assert.equal(migrated.decision,'migrated');
  if(!('value' in migrated))throw Error(migrated.diagnostics.join(';'));
  assert.equal(migrated.value.merchant.coins,100);
  const invalid=await mutate(raw,v=>{v.world.merchant.coins=-4;});
  assert.equal((await prepareWorldSave(invalid,context)).decision,'protected');
  const missing=await mutate(raw,v=>{delete v.world.merchant;});
  assert.equal((await prepareWorldSave(missing,context)).decision,'protected');
  assert.throws(()=>validateMerchant({...host.merchant,coins:NaN}));
});
