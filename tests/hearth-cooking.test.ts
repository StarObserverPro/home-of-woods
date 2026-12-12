import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {kitchenFrame} from '../src/scene/camera-framing.ts';
import {heightAt} from '../src/world/surface.ts';
import {HEARTH_RECIPES} from '../src/content/hearth-recipes.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {FIRE_TOP_SLOT,findUpgradeProfile} from '../src/content/upgrades.ts';
import {createState} from '../src/domain/state.ts';
import {createKitchenApproach,kitchenStand} from '../src/domain/kitchen-approach.ts';
import {advanceFood,consumeMeal,foodSnapshot,startHearthRecipe,validateFoodState,waitForCooking,stopWaitingForCooking} from '../src/domain/food.ts';
import type {CookingJob} from '../src/domain/food.ts';
import {advanceToEveningStop} from '../src/domain/day-cycle.ts';
import {inventoryCount,inventoryTransaction} from '../src/domain/inventory.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {prepareWorldSave,serializeWorldSave} from '../src/domain/world-save.ts';
import {mountFireTop} from '../src/domain/upgrades.ts';
import {makeColliders} from '../src/world/layout.ts';
import {createCampExteriors} from '../src/scene/camp-exteriors.ts';
import {kitchenBeat} from '../src/scene/hearth-action.ts';
import {createHearthSmoke} from '../src/scene/hearth-flow.ts';
import {Resources} from '../src/scene/resources.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {localCharacterModels} from './local-character-fixture.ts';

function camp(){
  const state=createState();state.time=400;state.clock.speed=0;
  state.selected=CAMP_PROPS.fire.id;
  state.player={...kitchenStand(false,1),moving:false,facing:Math.PI};
  const materials:Record<string,string>={'wood.log':'wood','wood.branch':'branch','supply.hardware':'hardware-kit'};
  for(const part of ['stones','support','hook','pot','grill','smoker']){
    const id='camp-fire:'+part,path=findUpgradeProfile(id)!.paths[0];
    state.workshop.upgrades[id]={level:1,completedPaths:[path.id],updatedAt:0,
      investments:path.materials.map(m=>({itemId:materials[m.typeId],qualityId:'ordinary',quantity:m.quantity}))};
    if(!state.workshop.blueprints.includes(path.blueprintId))state.workshop.blueprints.push(path.blueprintId);
  }
  state.workshop.mounted[FIRE_TOP_SLOT]='camp-fire:hook';
  return state;
}

test('every hearth batch pays once, respects the socket and stopped clock, reloads and has an edible destination',async()=>{
  const context=createSaveContext();
  for(const recipe of HEARTH_RECIPES){
    const state=camp();
    const option=()=>foodSnapshot(state).hearthOptions.find(o=>o.recipe.id===recipe.id)!;
    assert.ok(option().reason);
    state.inventory=inventoryTransaction(state.inventory,recipe.inputs.map(([itemId,,delta])=>({itemId,qualityId:'ordinary',delta})));
    const before=structuredClone(state.inventory);
    state.workshop.mounted[FIRE_TOP_SLOT]='camp-fire:grill';
    assert.equal(startHearthRecipe(state,recipe.id),option().reason);
    assert.deepEqual(state.inventory,before);
    state.workshop.mounted[FIRE_TOP_SLOT]=recipe.method==='smoker'?'camp-fire:smoker':'camp-fire:hook';
    assert.equal(option().reason,'');
    startHearthRecipe(state,recipe.id);
    assert.equal(state.food.cooking?.series,recipe.id);
    for(const [id] of recipe.inputs)assert.equal(inventoryCount(state.inventory,id),0);
    assert.match(mountFireTop(state,null),/还没做好/);
    advanceToEveningStop(state,2.25);
    stopWaitingForCooking(state);advanceToEveningStop(state,50);
    assert.equal(state.time,402.25);
    const loaded=await prepareWorldSave(await serializeWorldSave(state,context,{sequence:1,savedAt:1}),context);
    assert.equal(loaded.decision,'restored');
    if(!('value'in loaded))throw Error(recipe.id);
    const saved=loaded.value;
    assert.equal(waitForCooking(saved),true);
    advanceToEveningStop(saved,60);
    assert.equal(saved.time,400+recipe.seconds);
    assert.ok(advanceFood(saved)?.includes(recipe.name));
    assert.equal(advanceFood(saved),null);
    assert.equal(inventoryCount(saved.inventory,recipe.id),1);
    const meal=consumeMeal(saved,recipe.id);
    assert.equal(meal.committed?.itemId,recipe.id);
    assert.equal(saved.food.mealsEaten,recipe.form==='drink'?0:1);
    assert.equal(saved.food.lastMealDay===null,recipe.form==='drink');
    assert.equal(consumeMeal(saved,recipe.id).ok,false);
    assert.equal(inventoryCount(saved.inventory,recipe.id),0);
  }
});

test('turning away before arrival spends nothing, and a reload cannot reverse the working side',()=>{
  const state=camp(),walk=createKitchenApproach(),colliders=makeColliders([]);
  let starts=0;
  state.player.z=CAMP_PROPS.fire.z-3;
  const begin=()=>walk.begin(state,colliders,()=>{starts++;return 'start';});
  begin();assert.ok(state.route.length);state.route=[];walk.advance(state,true,.01);
  assert.equal(starts,0);
  begin();Object.assign(state.player,state.route.at(-1));state.route.length=0;
  assert.equal(walk.advance(state,false,.01),'start');
  walk.advance(state,false,.01);assert.equal(starts,1);
  const job={series:'bean-stew',grain:null,fungus:null,durationSeconds:11,startedAt:400,side:0};
  assert.throws(()=>validateFoodState({...state.food,cooking:job},400),/working side/);
  assert.throws(()=>validateFoodState({...state.food,cooking:{...job,side:-1,grain:'food-oats'}},400),/ingredients/);
});

test('fitted J01 palms follow the two cooking sides with real lengths; stepping away releases tools',async t=>{
  const state=camp(),{resources,models}=await localCharacterModels();
  const actor=createCharacters(resources,models,[],new Map(),()=>undefined);
  const exterior=createCampExteriors(resources,new THREE.Group(),new THREE.Group(),new THREE.Group());
  const jobs:CookingJob[]=[
    {series:'mushroom-grain-soup',grain:'food-rice',fungus:'mushroom',startedAt:400,durationSeconds:8},
    {series:'oat-flatbread',grain:'food-oats',fungus:null,startedAt:400,durationSeconds:8},
    {series:'grilled-mushrooms',grain:null,fungus:'mushroom',startedAt:400,durationSeconds:8},
    {series:'nut-bake',grain:null,fungus:null,startedAt:400,durationSeconds:10},
  ];
  let seconds=0;
  const gaps:Record<string,number>={};
  for(const side of [1,-1] as const)for(const [index,job] of jobs.entries()){
    state.player={...kitchenStand(false,side),moving:false,facing:side===1?Math.PI:0};
    state.food.cooking={...job,side};
    state.workshop.mounted[FIRE_TOP_SLOT]=['camp-fire:hook','camp-fire:grill','camp-fire:grill','camp-fire:smoker'][index];
    for(let i=0;i<61;i++){
      state.time=job.startedAt+job.durationSeconds*i/61;
      seconds+=.05;
      const beat=kitchenBeat(state,false)!;
      assert.ok(beat);
      actor.update(state,false,seconds);actor.present(seconds,false,false,true);actor.kitchen.present(beat);
      exterior.update(state.workshop,state.food.cooking,state.time,false,beat);
      const sample=actor.kitchen.stats()!;
      if(sample.weight>=.999){
        const gap=Math.max(sample.gaps.r??Infinity,sample.assist===1?sample.gaps.l??Infinity:0);
        gaps[sample.tool]=Math.max(gaps[sample.tool]??0,gap);
      }
      if(index===0)assert.equal(exterior.stats().broth.visible,true);
      if(index===3)assert.equal(exterior.stats().shelfFood,'nut-bake');
    }
    state.player.moving=true;assert.equal(kitchenBeat(state,false),null);
    actor.update(state,false,seconds);actor.present(seconds,false,false);
    assert.equal(actor.player.getObjectByName('camp-kitchen-tools')!.visible,false);
  }
  t.diagnostic(JSON.stringify(gaps));
  assert.equal(Object.keys(gaps).length,4);
  assert.ok(Object.values(gaps).every(gap=>gap<.035));
  actor.dispose();exterior.dispose();resources.dispose();
});

test('smoke has reproducible six-sided curls, no opaque reset and one stable allocation',()=>{
  const r=new Resources(),smoke=createHearthSmoke(r),g=smoke.mesh.geometry;
  const air={cover:'open',wind:.42,smoking:false} as const;
  const before=r.stats();
  smoke.update(0,air,.31);
  const pose=g.getAttribute('position').array.slice();
  smoke.update(1,air,.31);
  assert.notDeepEqual(g.getAttribute('position').array,pose);
  smoke.update(0,air,.31);
  assert.deepEqual(g.getAttribute('position').array,pose);
  smoke.update(5.6*(1-.02),air,.31);
  for(let i=0;i<24;i++)assert.ok(g.getAttribute('color').getW(i)<.001);
  assert.deepEqual(r.stats(),before);r.dispose();
});

test('the cake separates from its blade, turns above it, settles and stays put without a cook',()=>{
  const state=camp(),resources=new Resources(),fire=new THREE.Group();
  const exterior=createCampExteriors(resources,new THREE.Group(),new THREE.Group(),fire);
  state.workshop.mounted[FIRE_TOP_SLOT]='camp-fire:grill';
  state.food.cooking={series:'oat-flatbread',grain:'food-oats',fungus:null,startedAt:400,durationSeconds:8,side:1};
  const cake=fire.getObjectByName('grill-oat-flatbread')!;
  for(let i=0;i<=100;i++){
    state.time=403.77+.46*i/100;
    const beat=kitchenBeat(state,false)!;
    exterior.update(state.workshop,state.food.cooking,state.time,false,beat);
    const bottom=new THREE.Box3().setFromObject(cake,true).min.y;
    const blade=beat.tip.y-heightAt(CAMP_PROPS.fire.x,CAMP_PROPS.fire.z)+.009;
    assert.ok(bottom>=blade-.002,`blade intersects cake at ${i}%`);
    if(i===50){
      assert.ok(bottom>blade+.03);
      assert.ok(Math.abs(cake.rotation.z-Math.PI/2)<1e-5);
    }
    if(i===0||i===100)assert.ok(bottom-blade<.005);
  }
  state.selected=null;
  assert.equal(kitchenBeat(state,false),null);
  exterior.update(state.workshop,state.food.cooking,state.time,false,null);
  assert.equal(cake.visible,true);
  assert.ok(new THREE.Box3().setFromObject(cake,true).min.y<1.47);
  exterior.dispose();resources.dispose();
});

test('the hook reaches the chosen dryer row for the initial gesture and lets go while drying continues',async()=>{
  const state=camp(),{resources,models}=await localCharacterModels();
  const actor=createCharacters(resources,models,[],new Map(),()=>undefined);
  state.selected=CAMP_PROPS.dryer.id;
  for(const side of [1,-1] as const){
    state.player={...kitchenStand(true,side),moving:false,facing:side===1?Math.PI:0};
    state.food.drying={startedAt:400,durationSeconds:100,side};
    state.time=401.5;
    const beat=kitchenBeat(state,false)!;
    assert.equal(beat.tool,'hook');
    assert.ok(Math.abs(beat.tip.x-CAMP_PROPS.dryer.x-.38*side)<.001);
    actor.update(state,false,1.5);actor.present(1.5,false,false,true);actor.kitchen.present(beat);
    assert.ok(actor.kitchen.stats()!.gaps.r!<.035);
    state.time=404;
    assert.equal(kitchenBeat(state,false),null);
    assert.equal(advanceFood(state),null);
  }
  actor.dispose();resources.dispose();
});

test('kitchen framing leaves room for a compact card and both sides of the rack on small screens',()=>{
  for(const [width,height] of [[390,844],[320,710],[844,390],[667,375],[568,320],[1280,768]]){
    const {offsetX,offsetY,distance}=kitchenFrame(width,height);
    const camera=new THREE.PerspectiveCamera(40,width/height,.1,100);
    camera.zoom=width/height<.8?.9:1;
    camera.setViewOffset(width,height,offsetX,offsetY,width,height);
    for(const side of [1,-1]){
      const yaw=side===1?1.08:1.08-Math.PI;
      const target=new THREE.Vector3(0,1.26,.88*side);
      camera.position.set(Math.sin(yaw)*Math.cos(.49),Math.sin(.49),Math.cos(yaw)*Math.cos(.49)).multiplyScalar(distance).add(target);
      camera.lookAt(target);camera.updateMatrixWorld();
      for(const [x,y,z] of [[0,1.28,0],[.31,1.61,1.63],[0,1.92,2.14],[0,-.22,2.14]]){
        const v=new THREE.Vector3(x*side,y,z*side).project(camera);
        const sx=(v.x+1)*width/2,sy=(1-v.y)*height/2;
        assert.ok(sx>8&&sx<width-8&&sy>8&&sy<height-8);
        if(height<=500)assert.ok(sx<width-312-18);
        if(width<540)assert.ok(sy>190&&sy<height-50);
      }
    }
  }
});
