import test from 'node:test';
import assert from 'node:assert/strict';
import {FOOD_GRAINS,FOOD_RULES,FOOD_PORRIDGE_ITEM_ID,FOOD_SOUP_ITEM_ID,FOOD_FLATBREAD_ITEM_ID,FOOD_GRILLED_MUSHROOMS_ITEM_ID,GRILLED_MUSHROOMS_RECIPE,OAT_FLATBREAD_RECIPE} from '../src/content/food.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {findUpgradeProfile} from '../src/content/upgrades.ts';
import {TENT} from '../src/content/world.ts';
import {RUNTIME_MODELS} from '../src/content/assets.ts';
import {createState} from '../src/domain/state.ts';
import {campExpeditionContext,campWithExpedition,openCampExpedition,nearExpeditionExit} from '../src/domain/camp-expedition.ts';
import {advanceExpedition,beginExpeditionGather,moveExpeditionPlayer,switchExpeditionMap} from '../src/domain/forest-expedition.ts';
import {isCarried} from '../src/domain/transport-location.ts';
import {inventoryCount,inventoryTransaction} from '../src/domain/inventory.ts';
import {startGrainPorridge,startMushroomSoup,startOatFlatbread,startGrilledMushrooms,advanceFood,consumeMeal,eatGrainPorridge,foodSnapshot,heavyLaborAllowed,validateFoodState,waitForCooking,stopWaitingForCooking} from '../src/domain/food.ts';
import {advanceToEveningStop,sleepReason,sleepUntilSunrise} from '../src/domain/day-cycle.ts';
import {createGatheringRegistry} from '../src/domain/gathering-registry.ts';
import {warehouseSnapshot} from '../src/domain/warehouse-view.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {prepareWorldSave,serializeWorldSave} from '../src/domain/world-save.ts';
import {advanceUpgrade,beginUpgrade,mountFireTop,upgradeSnapshot} from '../src/domain/upgrades.ts';

function pot(){
  const state=createState();state.time=200.375;
  state.selected=CAMP_PROPS.fire.id;state.player.x=CAMP_PROPS.fire.x;state.player.z=CAMP_PROPS.fire.z+2.8;
  for(const id of ['camp-fire:stones','camp-fire:support','camp-fire:hook','camp-fire:pot']){
    const profile=findUpgradeProfile(id)!;
    const materialIds:Record<string,string>={'wood.log':'wood','wood.branch':'branch','supply.hardware':'hardware-kit'};
    state.workshop.upgrades[id]={level:1,completedPaths:[profile.paths[0].id],
      investments:profile.paths[0].materials.map(material=>({itemId:materialIds[material.typeId],qualityId:'ordinary',quantity:material.quantity})),updatedAt:0};
    state.workshop.blueprints.push(profile.paths[0].blueprintId);
  }
  state.workshop.blueprints=[...new Set(state.workshop.blueprints)];
  state.workshop.mounted['camp-fire:top']='camp-fire:hook';
  return state;
}
const grant=(state:ReturnType<typeof pot>,id:string,quantity=1)=>{state.inventory=inventoryTransaction(state.inventory,[{itemId:id,qualityId:'ordinary',delta:quantity}]);};

test('each available grain makes one real porridge without needing or consuming mushrooms',()=>{
  for(const grain of FOOD_GRAINS){
    const state=pot();grant(state,grain);grant(state,'mushroom',2);
    assert.match(startGrainPorridge(state,grain),/粥已下锅/);
    assert.equal(inventoryCount(state.inventory,grain),0);
    assert.equal(inventoryCount(state.inventory,'mushroom'),2);
    assert.equal(state.food.cooking?.series,'grain-porridge');
    state.time+=FOOD_RULES.cookSeconds;advanceFood(state);
    assert.equal(inventoryCount(state.inventory,FOOD_PORRIDGE_ITEM_ID),1);
    assert.deepEqual(state.inventory.stacks.find(stack=>stack.itemId===FOOD_PORRIDGE_ITEM_ID)?.food,{series:'grain-porridge',grain});
    assert.equal(advanceFood(state),null);
    assert.equal(inventoryCount(state.inventory,FOOD_PORRIDGE_ITEM_ID),1);
  }
});

test('the same pot can switch from mushroom soup to porridge after the last fungus is used',()=>{
  const state=pot();grant(state,'food-oats');grant(state,'food-beans');grant(state,'mushroom');
  assert.match(startMushroomSoup(state,'food-oats'),/汤已下锅/);
  const busy=structuredClone(state.inventory);
  assert.match(startGrainPorridge(state,'food-beans'),/正在煮/);
  assert.deepEqual(state.inventory,busy);
  state.time+=FOOD_RULES.cookSeconds;advanceFood(state);
  assert.equal(inventoryCount(state.inventory,'mushroom'),0);
  assert.match(startGrainPorridge(state,'food-beans'),/粥已下锅/);
  state.time+=FOOD_RULES.cookSeconds;advanceFood(state);
  assert.equal(inventoryCount(state.inventory,FOOD_SOUP_ITEM_ID),1);
  assert.equal(inventoryCount(state.inventory,FOOD_PORRIDGE_ITEM_ID),1);
});

test('menu options and commands share real pot, distance, input and busy eligibility',()=>{
  const state=pot();grant(state,'food-rice');
  const rice=()=>foodSnapshot(state).cookingOptions.find(option=>option.series==='grain-porridge'&&option.grain==='food-rice')!;
  assert.equal(rice().canStart,true);
  assert.equal(foodSnapshot(state).cookingOptions.find(option=>option.series==='mushroom-grain-soup'&&option.grain==='food-rice')!.canStart,false);
  for(const invalidate of [
    ()=>{state.player.x+=30;},
    ()=>{delete state.workshop.upgrades['camp-fire:pot'];},
    ()=>{state.workshop.mounted['camp-fire:top']='camp-fire:grill';},
    ()=>{state.workshop.job={id:'workshop-1',kind:'craft',blueprintId:'blueprint.stump-cozy',phase:'working',startedAt:0,durationSeconds:3};},
  ]){
    const clean=structuredClone(state);invalidate();
    const before=structuredClone(state.inventory),option=rice();
    assert.equal(option.canStart,false);
    assert.equal(startGrainPorridge(state,'food-rice'),option.reason);
    assert.deepEqual(state.inventory,before);assert.equal(state.food.cooking,null);
    Object.assign(state,clean);
  }
});

test('eating porridge consumes only the actual meal and earns the same next-day work permission',()=>{
  const state=pot();grant(state,'food-rice');
  assert.match(eatGrainPorridge(state),/还没有/);
  startGrainPorridge(state,'food-rice');state.time+=FOOD_RULES.cookSeconds;advanceFood(state);
  assert.match(eatGrainPorridge(state),/吃完.*热粥/);
  assert.equal(inventoryCount(state.inventory,FOOD_PORRIDGE_ITEM_ID),0);
  assert.equal(state.food.mealsEaten,1);
  assert.equal(heavyLaborAllowed(state.food,800),true);
  assert.match(eatGrainPorridge(state),/还没有/);
  assert.equal(state.food.mealsEaten,1);
});

test('grain and fungus variants remain distinct in storage and carry readable prepared-food names',()=>{
  const state=pot();grant(state,'food-oats',2);grant(state,'food-rice');grant(state,'dried-mushroom');
  startGrainPorridge(state,'food-oats');state.time+=8;advanceFood(state);
  startGrainPorridge(state,'food-rice');state.time+=8;advanceFood(state);
  startMushroomSoup(state,'food-oats');state.time+=8;advanceFood(state);
  const registry=createGatheringRegistry({assetIds:RUNTIME_MODELS.map(asset=>asset.assetId)});
  const prepared=warehouseSnapshot(state,registry).items.filter(item=>item.quantity>0&&[FOOD_PORRIDGE_ITEM_ID,FOOD_SOUP_ITEM_ID].includes(item.itemId));
  assert.deepEqual(prepared.map(item=>item.name).sort(),['燕麦粥','米粥','菌菇燕麦汤'].sort());
  assert.equal(new Set(prepared.map(item=>item.key)).size,3);
  assert.equal(prepared.find(item=>item.itemId===FOOD_SOUP_ITEM_ID)?.specification,'干蘑菇 · 燕麦');
});

test('a fractional-time porridge job and its completed meal survive the one world save',async()=>{
  const state=pot(),context=createSaveContext();grant(state,'food-beans');
  startGrainPorridge(state,'food-beans');state.time+=2.25;
  const record=await serializeWorldSave(state,context,{sequence:1,savedAt:1});
  const loaded=await prepareWorldSave(record,context);
  assert.equal(loaded.decision,'restored');if(!('value' in loaded))throw new Error('save did not restore');
  assert.equal(loaded.value.food.cooking?.startedAt,200.375);
  loaded.value.time=208.375;advanceFood(loaded.value);
  const complete=await prepareWorldSave(await serializeWorldSave(loaded.value,context,{sequence:2,savedAt:2}),context);
  assert.equal(complete.decision,'restored');if(!('value' in complete))throw new Error('meal did not restore');
  assert.equal(inventoryCount(complete.value.inventory,FOOD_PORRIDGE_ITEM_ID),1);
  assert.equal(advanceFood(complete.value),null);
  eatGrainPorridge(complete.value);assert.equal(complete.value.food.mealsEaten,1);
});

test('a running soup or porridge keeps its real pot mounted and never consumes a second portion',()=>{
  for(const series of ['soup','porridge']){
    const state=pot();grant(state,'food-rice');grant(state,'mushroom');
    const grill=findUpgradeProfile('camp-fire:grill')!;
    state.workshop.upgrades[grill.id]={level:1,completedPaths:[grill.paths[0].id],investments:[{itemId:'hardware-kit',qualityId:'ordinary',quantity:1}],updatedAt:0};
    if(series==='soup')startMushroomSoup(state,'food-rice');else startGrainPorridge(state,'food-rice');
    const inventory=structuredClone(state.inventory),job=structuredClone(state.food.cooking);
    for(const part of [null,'camp-fire:grill','camp-fire:smoker']){
      assert.match(mountFireTop(state,part),/还在煮饭/);
      assert.equal(state.workshop.mounted['camp-fire:top'],'camp-fire:hook');
      assert.deepEqual(state.inventory,inventory);assert.deepEqual(state.food.cooking,job);
    }
    state.time+=FOOD_RULES.cookSeconds;advanceFood(state);
    assert.equal(inventoryCount(state.inventory,series==='soup'?FOOD_SOUP_ITEM_ID:FOOD_PORRIDGE_ITEM_ID),1);
    assert.match(mountFireTop(state,'camp-fire:grill'),/已装上/);
    assert.equal(state.workshop.mounted['camp-fire:top'],'camp-fire:grill');
    assert.equal(advanceFood(state),null);
  }
});

test('a pot started after the evening stop uses only its remaining cooking time across a save',async()=>{
  const state=pot(),context=createSaveContext();
  state.time=199;state.clock.speed=12;
  assert.equal(advanceToEveningStop(state,1),true);
  assert.equal(state.time,200);assert.equal(state.clock.speed,0);
  grant(state,'food-beans');assert.match(startGrainPorridge(state,'food-beans'),/粥已下锅/);
  assert.equal(inventoryCount(state.inventory,'food-beans'),0);
  assert.equal(foodSnapshot(state).waitingForCooking,true);
  assert.throws(()=>validateFoodState({...state.food,cooking:{...state.food.cooking,finishWhileStopped:false}},state.time),/cooking wait/i);
  assert.equal(advanceToEveningStop(state,2.25),false);
  assert.equal(foodSnapshot(state).cookingProgress,2.25/FOOD_RULES.cookSeconds);
  assert.equal(advanceFood(state),null);

  const saved=await serializeWorldSave(state,context,{sequence:1,savedAt:1});
  const loaded=await prepareWorldSave(saved,context);
  assert.equal(loaded.decision,'restored');
  if(!('value' in loaded))throw new Error('save did not restore');
  const restored=loaded.value;
  assert.equal(foodSnapshot(restored).waitingForCooking,true);
  assert.equal(advanceToEveningStop(restored,100),false);
  assert.equal(restored.time,200+FOOD_RULES.cookSeconds);
  assert.equal(restored.clock.speed,0);
  assert.match(advanceFood(restored)!,/粥煮好了/);
  assert.equal(foodSnapshot(restored).waitingForCooking,false);
  advanceToEveningStop(restored,30);
  assert.equal(restored.time,200+FOOD_RULES.cookSeconds);
  assert.equal(advanceFood(restored),null);
  assert.equal(inventoryCount(restored.inventory,FOOD_PORRIDGE_ITEM_ID),1);
});

test('the first evening stop interrupts either clock mode and the unfinished pot can be resumed explicitly',()=>{
  for(const speed of [0,12] as const){
    const state=pot();state.time=197;state.clock.speed=speed;
    grant(state,'food-rice');grant(state,'mushroom');
    assert.match(startMushroomSoup(state,'food-rice'),/汤已下锅/);
    assert.equal(foodSnapshot(state).waitingForCooking,speed===0);
    assert.equal(advanceToEveningStop(state,20),true);
    assert.equal(state.time,200);assert.equal(state.clock.speed,0);
    assert.equal(foodSnapshot(state).waitingForCooking,false);
    assert.equal(advanceFood(state),null);
    state.player.x=TENT.x;state.player.z=TENT.z;
    assert.match(sleepReason(state),/等这锅煮好/);
    assert.equal(waitForCooking(state),true);
    advanceToEveningStop(state,1);
    stopWaitingForCooking(state);
    assert.equal(foodSnapshot(state).waitingForCooking,false);
    advanceToEveningStop(state,30);
    assert.equal(state.time,201);
    assert.equal(advanceFood(state),null);
    assert.equal(waitForCooking(state),true);
    advanceToEveningStop(state,30);
    assert.equal(state.time,197+FOOD_RULES.cookSeconds);
    assert.match(advanceFood(state)!,/汤煮好了/);
    assert.equal(inventoryCount(state.inventory,FOOD_SOUP_ITEM_ID),1);
    assert.equal(waitForCooking(state),false);
  }
});

test('building a new fire-top fitting cannot implicitly unmount a working pot',()=>{
  const state=pot(),grill=findUpgradeProfile('camp-fire:grill')!,path=grill.paths[0];
  state.player.x=grill.stand.x;state.player.z=grill.stand.z;
  state.workshop.blueprints.push(path.blueprintId);
  grant(state,'hardware-kit');grant(state,'food-rice');
  const old=structuredClone(state);
  assert.match(beginUpgrade(old,grill.id),/开始/);
  assert.match(startGrainPorridge(state,'food-rice'),/粥已下锅/);
  assert.equal(upgradeSnapshot(state,grill.id)?.canStart,false);
  assert.match(beginUpgrade(state,grill.id),/还在煮饭/);
  assert.equal(state.workshop.job,null);

  state.workshop.job=old.workshop.job;
  state.time+=path.durationSeconds;
  assert.match(advanceUpgrade(state)!,/材料未扣除/);
  assert.equal(inventoryCount(state.inventory,'hardware-kit'),1);
  assert.equal(state.workshop.mounted['camp-fire:top'],'camp-fire:hook');
  assert.equal(advanceFood(state),null);
  state.time=state.food.cooking!.startedAt+FOOD_RULES.cookSeconds;
  assert.match(advanceFood(state)!,/粥煮好了/);
  assert.match(beginUpgrade(state,grill.id),/开始/);
  state.time+=path.durationSeconds;
  assert.ok(advanceUpgrade(state));
  assert.equal(inventoryCount(state.inventory,'hardware-kit'),0);
  assert.equal(state.workshop.mounted['camp-fire:top'],grill.id);
});

function buildGrill(state:ReturnType<typeof pot>){
  const grill=findUpgradeProfile('camp-fire:grill')!,path=grill.paths[0];
  state.player.x=grill.stand.x;state.player.z=grill.stand.z;
  state.workshop.blueprints.push(path.blueprintId);
  grant(state,'hardware-kit');
  assert.match(beginUpgrade(state,grill.id),/开始/);
  state.time+=path.durationSeconds;
  assert.ok(advanceUpgrade(state));
  assert.equal(state.workshop.mounted['camp-fire:top'],grill.id);
}

test('mixed forest mushrooms come home by the trail, roast directly from the bag and recover on the expedition clock',async()=>{
  const state=pot();buildGrill(state);
  const {itemId,quantity}=GRILLED_MUSHROOMS_RECIPE;
  const context=campExpeditionContext(state.inventory),map=context.maps.mixed;
  const site=map.resourceSites.find(source=>source.id==='expedition.mixed.cove-fungi')!;
  const mixed=switchExpeditionMap(openCampExpedition(state,context),'mixed',context);
  assert.equal(mixed.ok,true,mixed.message);
  const near=moveExpeditionPlayer(mixed.state,site,context);
  assert.equal(near.ok,true,near.message);
  let forest=near.state;
  for(let i=0;i<quantity;i++){
    const gather=beginExpeditionGather(forest,site.id,context);
    assert.equal(gather.ok,true,gather.message);
    forest=advanceExpedition(gather.state,gather.state.action!.finishAt,context).state;
  }
  const source=forest.sources[site.id];
  assert.equal(source.remaining,2);
  assert.equal(inventoryCount(forest.inventory,itemId),quantity);
  const atExit=moveExpeditionPlayer(forest,map.spawn,context);
  assert.equal(atExit.ok,true,atExit.message);
  assert.equal(nearExpeditionExit(atExit.state,context),true);
  const world=campWithExpedition(state,atExit.state,false);
  const saveContext=createSaveContext();
  const saved=await serializeWorldSave(world,saveContext,{sequence:1,savedAt:0});
  const loaded=await prepareWorldSave(saved,saveContext);
  assert.equal(loaded.decision,'restored');
  if(loaded.decision!=='restored')return;
  const home=loaded.value;
  assert.equal(home.inventory.stacks.find(stack=>stack.itemId===itemId&&isCarried(stack))?.quantity,quantity);
  assert.ok(FOOD_GRAINS.every(grain=>inventoryCount(home.inventory,grain)===0));
  assert.match(startGrilledMushrooms(home),/已放上烤网/);
  home.time+=FOOD_RULES.cookSeconds;
  advanceFood(home);
  assert.equal(inventoryCount(home.inventory,itemId),0);
  assert.equal(consumeMeal(home,FOOD_GRILLED_MUSHROOMS_ITEM_ID).ok,true);

  const reopened=openCampExpedition(home,context);
  assert.equal(reopened.time,forest.time);
  assert.equal(reopened.sources[site.id].remaining,2);
  assert.notEqual(source.nextReadyAt,null);
  const beforeReady=advanceExpedition(reopened,source.nextReadyAt!-1,context).state;
  assert.equal(beforeReady.sources[site.id].remaining,2);
  const recovered=advanceExpedition(beforeReady,source.nextReadyAt!,context).state;
  assert.equal(recovered.sources[site.id].remaining,4);
});

test('flatbread needs the mounted grill and shares one ingredient transaction and cooking slot',()=>{
  const state=pot(),oats=OAT_FLATBREAD_RECIPE.itemId;
  const assertBlocked=(pattern:RegExp)=>{
    const view=foodSnapshot(state).grillOption;
    const before=structuredClone({inventory:state.inventory,food:state.food});
    assert.equal(view.canStart,false);
    assert.match(view.reason,pattern);
    assert.equal(startOatFlatbread(state),view.reason);
    assert.deepEqual({inventory:state.inventory,food:state.food},before);
  };
  assertBlocked(/制作烤网/);
  buildGrill(state);
  assertBlocked(/需要 1 份燕麦/);
  grant(state,oats,2);grant(state,'food-rice');
  assert.match(mountFireTop(state,'camp-fire:hook'),/已装上/);
  assertBlocked(/装上烤网/);
  assert.match(mountFireTop(state,'camp-fire:grill'),/已装上/);
  state.player.x+=10;
  assertBlocked(/走近火塘/);
  state.player.x-=10;
  assert.equal(foodSnapshot(state).cookingOptions.length,6);
  assert.equal(foodSnapshot(state).grillOption.canStart,true);
  assert.match(startOatFlatbread(state),/已放上烤网/);
  assert.equal(inventoryCount(state.inventory,oats),1);
  assert.equal(foodSnapshot(state).cookingMethod,'grill');
  assert.equal(foodSnapshot(state).cookingName,'燕麦烤饼');
  assertBlocked(/正在烤上一张饼/);
  assert.match(startGrainPorridge(state,'food-rice'),/正在烤上一张饼/);
  assert.equal(inventoryCount(state.inventory,'food-rice'),1);
  assert.match(mountFireTop(state,'camp-fire:hook'),/烤网上还有一张饼/);
  assert.match(beginUpgrade(state,'camp-fire:smoker'),/烤网上还有一张饼/);
  assert.equal(state.workshop.mounted['camp-fire:top'],'camp-fire:grill');
});

test('a stopped grill job restores, finishes once and gives a distinct bowl-free meal for the next sunrise',async()=>{
  const state=pot(),context=createSaveContext(),oats=OAT_FLATBREAD_RECIPE.itemId;
  buildGrill(state);
  state.clock.speed=0;
  grant(state,oats);startOatFlatbread(state);
  const job=state.food.cooking!;
  assert.equal(job.durationSeconds,FOOD_RULES.cookSeconds);
  for(const invalid of [{grain:'food-rice'},{fungus:'mushroom'}]){
    assert.throws(()=>validateFoodState({...state.food,cooking:{...job,...invalid}},state.time),/cooking ingredients/i);
  }
  stopWaitingForCooking(state);
  const hearth={x:state.player.x,z:state.player.z};
  Object.assign(state.player,TENT);
  assert.match(sleepReason(state),/等烤饼做好/);
  Object.assign(state.player,hearth);
  assert.equal(waitForCooking(state),true);
  advanceToEveningStop(state,2.5);
  const raw=await serializeWorldSave(state,context,{sequence:1,savedAt:1});
  const loaded=await prepareWorldSave(raw,context);
  assert.equal(loaded.decision,'restored');
  if(!('value' in loaded))throw new Error('grill save did not restore');
  const restored=loaded.value;
  assert.equal(foodSnapshot(restored).waitingForCooking,true);
  assert.equal(foodSnapshot(restored).cookingProgress,2.5/FOOD_RULES.cookSeconds);
  advanceToEveningStop(restored,50);
  assert.equal(restored.time,job.startedAt+FOOD_RULES.cookSeconds);
  assert.equal(restored.clock.speed,0);
  assert.match(advanceFood(restored)!,/燕麦烤饼出炉/);
  assert.equal(advanceFood(restored),null);
  assert.equal(foodSnapshot(restored).counts[FOOD_FLATBREAD_ITEM_ID],1);
  assert.equal(inventoryCount(restored.inventory,oats),0);
  assert.equal(foodSnapshot(restored).cookingMethod,null);

  assert.match(mountFireTop(restored,'camp-fire:hook'),/已装上/);
  assert.equal(consumeMeal(restored,FOOD_FLATBREAD_ITEM_ID,'any-bowl').ok,false);
  assert.equal(inventoryCount(restored.inventory,FOOD_FLATBREAD_ITEM_ID),1);
  const meal=consumeMeal(restored,FOOD_FLATBREAD_ITEM_ID);
  assert.equal(meal.ok,true);
  assert.equal(meal.committed?.kind,'flatbread');
  assert.equal(meal.committed?.bowlId,null);
  assert.equal(meal.committed?.curtain,null);
  assert.equal(inventoryCount(restored.inventory,FOOD_FLATBREAD_ITEM_ID),0);
  assert.equal(consumeMeal(restored,FOOD_FLATBREAD_ITEM_ID).ok,false);
  assert.equal(restored.food.mealsEaten,1);
  restored.player.x=TENT.x;restored.player.z=TENT.z;
  assert.match(sleepUntilSunrise(restored),/清晨/);
  assert.equal(restored.time,800);
  assert.equal(heavyLaborAllowed(restored.food,restored.time),true);
});

test('fresh mushroom roast needs the fitted grill and two usable fresh portions, while other cookery keeps its own stock',()=>{
  const state=pot();
  const {itemId,quantity}=GRILLED_MUSHROOMS_RECIPE;
  const blocked=(pattern:RegExp)=>{
    const before=structuredClone({inventory:state.inventory,food:state.food});
    const option=foodSnapshot(state).grilledMushroomsOption;
    assert.equal(option.canStart,false);
    assert.match(option.reason,pattern);
    assert.equal(startGrilledMushrooms(state),option.reason);
    assert.deepEqual({inventory:state.inventory,food:state.food},before);
  };
  blocked(/制作烤网/);
  buildGrill(state);
  grant(state,itemId,quantity-1);
  grant(state,'dried-mushroom',3);
  blocked(/需要 2 份普通鲜蘑菇/);
  assert.equal(inventoryCount(state.inventory,'dried-mushroom'),3);
  grant(state,itemId);
  assert.match(mountFireTop(state,'camp-fire:hook'),/已装上/);
  blocked(/装上烤网/);
  assert.match(mountFireTop(state,'camp-fire:grill'),/已装上/);
  assert.equal(foodSnapshot(state).grilledMushroomsOption.canStart,true);
  assert.match(startGrilledMushrooms(state),/已放上烤网/);
  assert.equal(foodSnapshot(state).cookingSeries,FOOD_GRILLED_MUSHROOMS_ITEM_ID);
  assert.equal(foodSnapshot(state).cookingMethod,'grill');
  assert.equal(inventoryCount(state.inventory,itemId),0);
  assert.equal(inventoryCount(state.inventory,'dried-mushroom'),3);
  blocked(/还有一份鲜菌/);
  assert.match(startOatFlatbread(state),/还有一份鲜菌/);
  assert.match(startMushroomSoup(state,'food-rice'),/还有一份鲜菌/);
  assert.match(mountFireTop(state,'camp-fire:hook'),/还有一份鲜菌/);
  assert.match(beginUpgrade(state,'camp-fire:smoker'),/还有一份鲜菌/);
});

test('cooking only fresh mushrooms survives a stopped-clock save and restores heavy labour after an unfed day',async()=>{
  const state=pot(),context=createSaveContext();
  buildGrill(state);
  state.time=1400;
  state.clock.speed=0;
  state.dayCycle.lastEveningStopDay=2;
  const {itemId,quantity}=GRILLED_MUSHROOMS_RECIPE;
  grant(state,itemId,quantity);
  assert.equal(heavyLaborAllowed(state.food,state.time),false);
  assert.ok(FOOD_GRAINS.every(grain=>inventoryCount(state.inventory,grain)===0));
  assert.match(startGrilledMushrooms(state),/已放上烤网/);
  const job=state.food.cooking!;
  assert.equal(job.durationSeconds,FOOD_RULES.cookSeconds);
  for(const invalid of [{grain:'food-rice'},{fungus:'dried-mushroom'}]){
    assert.throws(()=>validateFoodState({...state.food,cooking:{...job,...invalid}},state.time),/cooking ingredients/i);
  }
  assert.equal(advanceToEveningStop(state,2.5),false);
  stopWaitingForCooking(state);
  const hearth={x:state.player.x,z:state.player.z};
  Object.assign(state.player,TENT);
  assert.match(sleepReason(state),/等这份烤好/);
  Object.assign(state.player,hearth);
  advanceToEveningStop(state,50);
  assert.equal(state.time,1402.5);
  assert.equal(waitForCooking(state),true);

  const loaded=await prepareWorldSave(await serializeWorldSave(state,context,{sequence:1,savedAt:1}),context);
  assert.equal(loaded.decision,'restored');
  if(!('value' in loaded))throw new Error('grilled mushrooms save did not restore');
  const restored=loaded.value;
  assert.equal(foodSnapshot(restored).waitingForCooking,true);
  assert.equal(foodSnapshot(restored).cookingProgress,2.5/FOOD_RULES.cookSeconds);
  assert.equal(foodSnapshot(restored).cookingSeries,FOOD_GRILLED_MUSHROOMS_ITEM_ID);
  assert.equal(advanceToEveningStop(restored,50),false);
  assert.equal(restored.time,1400+FOOD_RULES.cookSeconds);
  assert.equal(restored.clock.speed,0);
  assert.match(advanceFood(restored)!,/烤鲜菌出炉/);
  assert.equal(advanceFood(restored),null);
  assert.equal(foodSnapshot(restored).counts[FOOD_GRILLED_MUSHROOMS_ITEM_ID],1);
  assert.equal(inventoryCount(restored.inventory,itemId),0);
  assert.match(mountFireTop(restored,'camp-fire:hook'),/已装上/);
  const meal=consumeMeal(restored,FOOD_GRILLED_MUSHROOMS_ITEM_ID);
  assert.equal(meal.ok,true);
  assert.equal(meal.committed?.kind,'grilled-mushrooms');
  assert.equal(meal.committed?.bowlId,null);
  assert.equal(meal.committed?.curtain,null);
  assert.equal(consumeMeal(restored,FOOD_GRILLED_MUSHROOMS_ITEM_ID).ok,false);
  assert.equal(restored.food.mealsEaten,1);
  Object.assign(restored.player,TENT);
  assert.match(sleepUntilSunrise(restored),/清晨/);
  assert.equal(restored.time,2000);
  assert.equal(heavyLaborAllowed(restored.food,restored.time),true);
});

test('a legacy soup without a series still restores and settles as a pot meal',async()=>{
  const state=pot(),context=createSaveContext();
  grant(state,'food-oats');grant(state,'mushroom');
  assert.match(startMushroomSoup(state,'food-oats'),/汤已下锅/);
  const job=state.food.cooking;
  assert.ok(job?.series==='mushroom-grain-soup');
  delete job.series;
  const loaded=await prepareWorldSave(await serializeWorldSave(state,context,{sequence:1,savedAt:1}),context);
  assert.equal(loaded.decision,'restored');
  if(!('value' in loaded))throw new Error('legacy soup did not restore');
  assert.equal(foodSnapshot(loaded.value).cookingSeries,'mushroom-grain-soup');
  assert.equal(foodSnapshot(loaded.value).cookingMethod,'pot');
  loaded.value.time+=FOOD_RULES.cookSeconds;
  assert.match(advanceFood(loaded.value)!,/汤煮好了/);
  assert.equal(inventoryCount(loaded.value.inventory,FOOD_SOUP_ITEM_ID),1);
  assert.equal(inventoryCount(loaded.value.inventory,FOOD_GRILLED_MUSHROOMS_ITEM_ID),0);
  assert.equal(advanceFood(loaded.value),null);
});
