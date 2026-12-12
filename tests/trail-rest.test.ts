import test from 'node:test';
import assert from 'node:assert/strict';
import {CREEK_BRIDGE} from '../src/content/regions.ts';
import {TRAIL_BENDS,TRAIL_RESTS} from '../src/content/trail-rest.ts';
import {WOODCRAFT} from '../src/content/woodcraft.ts';
import {MOVEMENT,START} from '../src/content/world.ts';
import type {Point} from '../src/content/world.ts';
import {campExpeditionContext,campWithExpedition,nearExpeditionExit} from '../src/domain/camp-expedition.ts';
import {advanceExpedition,beginExpeditionGather,expeditionSnapshot,moveExpeditionPlayer,restoreForestExpedition} from '../src/domain/forest-expedition.ts';
import {forestryColliders} from '../src/domain/forestry.ts';
import {furnitureColliders,workstationColliders} from '../src/domain/furniture-placement.ts';
import {seatingColliders} from '../src/domain/housing.ts';
import {inventoryTransaction} from '../src/domain/inventory.ts';
import {canStand,canWalkSegment} from '../src/domain/navigation.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {createStarterState} from '../src/domain/state.ts';
import {openTrailRest,trailCampRoute,trailDepartureReason,trailRestAccess,trailRestColliders,trailRestRoute} from '../src/domain/trail-rest.ts';
import {prepareWorldSave,serializeWorldSave} from '../src/domain/world-save.ts';
import {prepareExpeditionLayout} from '../src/world/forest-expedition.ts';
import {makeColliders,makeTrees} from '../src/world/layout.ts';
import {travelAccess} from '../src/world/regions.ts';
import {heightAt} from '../src/world/surface.ts';

const trees=makeTrees();
function setup(){
  const state=createStarterState(trees);
  const colliders=[
    ...forestryColliders(makeColliders(trees),new Map(trees.map(t=>[t.id,t])),state.forestry,state.time),
    ...workstationColliders(),...furnitureColliders(state),...seatingColliders(),...trailRestColliders(),
    {id:WOODCRAFT.id,x:WOODCRAFT.x,z:WOODCRAFT.z,halfX:WOODCRAFT.halfX+.2,halfZ:WOODCRAFT.halfZ+.2},
  ];
  function checkRoute(route:Point[],destination:Point){
    assert.deepEqual(route.at(-1),destination);
    for(const point of route){
      assert.ok(canWalkSegment(state.player,point,colliders,travelAccess(state)));
      Object.assign(state.player,point);
    }
  }
  return {state,colliders,checkRoute};
}

test('the two logs block their seats and allow exact walks in both directions with either bridge state',()=>{
  const {state,colliders,checkRoute}=setup();
  for(const built of [false,true]){
    if(built)state.workshop.upgrades[CREEK_BRIDGE.id]={level:1,completedPaths:[],investments:[],updatedAt:0};
    const access=travelAccess(state);
    for(const {id,stand,seat,yaw} of TRAIL_RESTS){
      assert.equal(canStand(seat,colliders,MOVEMENT.radius,access),false);
      assert.ok(canStand(stand,colliders,MOVEMENT.radius,access));
      assert.ok(Math.abs(heightAt(seat.x,seat.z)-heightAt(stand.x,stand.z))<.15);
      const offset=Math.hypot(stand.x-seat.x,stand.z-seat.z);
      assert.ok(Math.hypot(stand.x-seat.x-offset*Math.sin(yaw),stand.z-seat.z-offset*Math.cos(yaw))<1e-6);
      assert.equal(trailRestAccess(state,id).available,false);
      assert.throws(()=>openTrailRest(state,id),/走到/);
      checkRoute(trailRestRoute(state,id,colliders),stand);
      assert.equal(trailRestAccess(state,id).available,true);
      checkRoute(trailCampRoute(state,id,colliders),START);
      assert.deepEqual(travelAccess(state),access);
    }
  }
});

test('a changed trail is replanned and a blocked stand cannot be entered',()=>{
  const {state,colliders,checkRoute}=setup();
  const {id,stand}=TRAIL_RESTS[0];
  colliders.push({id:'temporary-obstacle',...TRAIL_BENDS[id][0],radius:.6});
  checkRoute(trailRestRoute(state,id,colliders),stand);
  checkRoute(trailCampRoute(state,id,colliders),START);
  colliders.push({id:'blocked-rest',...stand,radius:.6});
  assert.deepEqual(trailRestRoute(state,id,colliders),[]);
});

test('busy hands and pending camp timber prevent the side entrance from bypassing departure checks',()=>{
  const {state,colliders}=setup(), {id,stand}=TRAIL_RESTS[0];
  Object.assign(state.player,stand);
  state.food.cooking={grain:'food-oats',fungus:'mushroom',durationSeconds:3,startedAt:0};
  assert.match(trailDepartureReason(state),/手头/);
  assert.deepEqual(trailRestRoute(state,id,colliders),[]);
  assert.throws(()=>openTrailRest(state,id),/手头/);
  state.food.cooking=null;
  state.inventory=inventoryTransaction(state.inventory,[{itemId:'wood',qualityId:'ordinary',delta:1,
    transport:{kind:'carried'},harvest:{treeId:trees[0].id,batchId:'chop-test',regionId:'home-woodland'}}]);
  assert.throws(()=>openTrailRest(state,id),/原木架/);
  assert.equal(state.expedition,undefined);
});

test('only the selected plot is resolved, including after a save, return and entry by the other trail',async()=>{
  let world=createStarterState(trees);
  world.inventory=inventoryTransaction(world.inventory,[{itemId:'branch',qualityId:'ordinary',delta:1,transport:{kind:'carried'}}]);
  const saveContext=createSaveContext(trees);
  const dormant=(id:'upper'|'mixed'|'lower')=>{
    const prep=prepareExpeditionLayout(id);
    assert.equal(prep.layout,undefined,`${id} resolved without entering`);
    prep.dispose();
  };
  const [pass,creek]=TRAIL_RESTS;
  Object.assign(world.player,creek.stand);
  const context=campExpeditionContext(world.inventory);
  let trip=openTrailRest(world,creek.id,context);
  assert.equal(world.expedition,undefined);
  assert.equal(trip.activeMapId,'lower');
  assert.equal(trip.inventory.stacks[0].itemId,'branch');
  for(const id of ['upper','mixed','lower'] as const)dormant(id);
  const checkpoint=campWithExpedition(world,trip,true);
  assert.throws(()=>openTrailRest(checkpoint,creek.id),/途中/);
  const loaded=await prepareWorldSave(await serializeWorldSave(checkpoint,saveContext,{sequence:1,savedAt:0}),saveContext);
  assert.ok(loaded.decision==='restored');
  assert.ok(loaded.value.expedition?.active);
  for(const id of ['upper','mixed','lower'] as const)dormant(id);
  assert.ok(nearExpeditionExit(trip,context));
  const source=expeditionSnapshot(trip,context).sources.find(site=>site.id==='expedition.lower.berries')!;
  assert.ok(source);
  trip=moveExpeditionPlayer(trip,source.point,context).state;
  trip=beginExpeditionGather(trip,source.id,context).state;
  assert.ok(trip.action);
  trip=advanceExpedition(trip,trip.action.finishAt,context).state;
  assert.equal(trip.sources[source.id].remaining,source.remaining-1);
  trip=restoreForestExpedition(trip,context);
  trip=moveExpeditionPlayer(trip,context.maps.lower.spawn,context).state;
  assert.ok(nearExpeditionExit(trip,context));
  world=campWithExpedition(loaded.value,trip,false);
  assert.equal(world.player.x,creek.stand.x);
  assert.equal(world.player.z,creek.stand.z);
  Object.assign(world.player,pass.stand);
  const next=openTrailRest(world,pass.id);
  assert.equal(next.activeMapId,'upper');
  assert.deepEqual(next.inventory.stacks,trip.inventory.stacks);
  assert.deepEqual(next.sources,trip.sources);
  assert.equal(next.time,trip.time);
  dormant('upper');
  assert.ok(nearExpeditionExit(next,context));
  dormant('mixed');
});
