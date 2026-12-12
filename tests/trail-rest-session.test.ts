import test from 'node:test';
import assert from 'node:assert/strict';
import {commitForestDeparture,createTrailRestSession} from '../src/app/trail-rest-session.ts';
import {TRAIL_RESTS} from '../src/content/trail-rest.ts';
import type {TrailRestId} from '../src/content/trail-rest.ts';
import {CAMP_FOREST_TRAIL} from '../src/content/forest-expedition.ts';
import {MOVEMENT,START} from '../src/content/world.ts';
import {WOODCRAFT} from '../src/content/woodcraft.ts';
import {campExpeditionContext,nearExpeditionExit,openCampExpedition} from '../src/domain/camp-expedition.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {prepareWorldSave,serializeWorldSave} from '../src/domain/world-save.ts';
import {furnitureColliders,workstationColliders} from '../src/domain/furniture-placement.ts';
import {seatingColliders} from '../src/domain/housing.ts';
import {movementOffset,routeSteering} from '../src/domain/movement.ts';
import {move} from '../src/domain/navigation.ts';
import {createStarterState} from '../src/domain/state.ts';
import {trailRestColliders} from '../src/domain/trail-rest.ts';
import type {ExpeditionTerrainPrep} from '../src/scene/forest-expedition-scene.ts';
import {cachedExpeditionLayout} from '../src/world/forest-expedition.ts';
import {makeTrees,makeColliders} from '../src/world/layout.ts';

const trees=makeTrees();
const dt=MOVEMENT.fixedStep;
function setup(load?:Parameters<typeof createTrailRestSession>[3]){
  const state=createStarterState(trees);
  const colliders=[...makeColliders(trees),...workstationColliders(),...furnitureColliders(state),
    ...seatingColliders(),...trailRestColliders(),
    {id:WOODCRAFT.id,x:WOODCRAFT.x,z:WOODCRAFT.z,halfX:WOODCRAFT.halfX+.2,halfZ:WOODCRAFT.halfZ+.2}];
  const actor={busy:false,ready:false,changes:[] as (TrailRestId|null)[],
    setTrailRest(id:TrailRestId|null){this.changes.push(id);this.busy=true;},
    resetTrailRest(){this.busy=false;this.ready=false;},
    trailRestReady(){return this.ready;},trailRestBusy(){return this.busy;}};
  const prep={built:0,steps:0,disposed:0,activated:0};
  function terrain(id:ExpeditionTerrainPrep['id']){
    prep.built++;
    return {id,step(){return ++prep.steps>=48;},activate(){prep.activated++;},
      get ready(){return prep.steps>=48;},dispose(){prep.disposed++;}} as ExpeditionTerrainPrep;
  }
  const session=createTrailRestSession(state,()=>colliders,actor,load??(async()=>terrain));
  function walk(){
    for(let i=0;state.route.length&&i<3000;i++){
      const {direction,remainingDistance}=routeSteering(state.player,state.route);
      const delta=movementOffset(direction,1,true,dt,remainingDistance);
      Object.assign(state.player,move(state.player,delta.x,delta.z,colliders));
    }
    assert.equal(state.route.length,0,'route is walkable to its exact endpoint');
  }
  async function sit(id:TrailRestId){
    assert.equal(session.request(id),'');
    assert.equal(session.snapshot()?.phase,'approach');
    session.advance(dt);
    assert.deepEqual(actor.changes,[]);
    walk();
    session.advance(dt);
    assert.equal(session.locked(),true);
    assert.deepEqual(actor.changes,[id]);
    await Promise.resolve();
    assert.equal(prep.built,0,'import resolution does not do work off the camp loop');
    session.advance(dt);
    assert.equal(session.snapshot()?.campReady,true);
  }
  return {state,actor,prep,terrain,session,walk,sit};
}

test('walk to the pass, wait for the drink, release the outbound terrain and really walk home',async()=>{
  const {state,actor,prep,session,walk,sit}=setup();
  const inventory=structuredClone(state.inventory);
  await sit('pass');
  assert.equal(session.choose('camp'),false);
  session.advance(dt);
  assert.ok(prep.steps>0&&prep.steps<48);
  for(let i=0;i<60;i++)session.advance(dt);
  assert.equal(session.snapshot()?.forestReady,true);
  assert.equal(session.snapshot()?.phase,'resting');
  assert.equal(session.choose('forest'),false);
  actor.ready=true;
  session.advance(dt);
  assert.equal(session.snapshot()?.phase,'ready');
  assert.ok(session.choose('camp'));
  assert.equal(prep.disposed,1);
  assert.equal(session.choose('forest'),false,'a second choice cannot change the pending departure');
  assert.equal(session.advance(dt),undefined,'the scene has not finished standing up');
  assert.equal(state.route.length,0);
  actor.busy=false;
  const departure=session.advance(dt);
  assert.ok(departure?.choice==='camp');
  assert.deepEqual(departure.route.at(-1),START);
  state.route=departure.route;
  walk();
  assert.ok(Math.hypot(state.player.x-START.x,state.player.z-START.z)<.001);
  assert.deepEqual(actor.changes,['pass',null]);
  assert.equal(prep.activated,0);
  assert.equal(state.expedition,undefined);
  assert.deepEqual(state.inventory,inventory);
  assert.equal(session.snapshot(),null);
});

test('downstream transfers only the chosen terrain after standing, without committing a trip',async()=>{
  const {state,prep,actor,session,sit}=setup();
  await sit('downstream');
  actor.ready=true;
  assert.equal(session.choose('forest'),false);
  for(let i=0;i<60;i++)session.advance(dt);
  assert.ok(session.choose('forest'));
  assert.equal(session.snapshot()?.campReady,false);
  assert.equal(session.advance(dt),undefined);
  actor.busy=false;
  const departure=session.advance(dt);
  assert.ok(departure?.choice==='forest');
  assert.equal(departure.id,'downstream');
  assert.equal(departure.terrain?.id,'lower');
  assert.equal(departure.terrain?.ready,true);
  assert.equal(session.advance(dt),undefined);
  assert.equal(session.snapshot()?.phase,'nearby');
  session.reset();
  assert.equal(prep.disposed,0,'the session no longer owns the accepted terrain');
  assert.equal(prep.activated,0);
  assert.equal(state.expedition,undefined);
  assert.deepEqual(state.route,[]);
  departure.terrain?.dispose();
  assert.equal(prep.disposed,1);
});

test('cancelled visits ignore late imports, partial work is released exactly once on reset',async()=>{
  type Factory=Awaited<ReturnType<Parameters<typeof createTrailRestSession>[3]>>;
  const pending=Promise.withResolvers<Factory>();
  let stop:AbortSignal|undefined;
  const {session,terrain,sit,prep,actor}=setup((id,signal)=>{
    assert.equal(id,'upper');stop=signal;return pending.promise;
  });
  await sit('pass');
  assert.ok(stop&&!stop.aborted);
  assert.equal(session.choose('leave'),true);
  assert.ok(stop.aborted,'abandon pending downloads even before module resolution');
  pending.resolve(terrain);
  await Promise.resolve();
  actor.busy=false;
  assert.deepEqual(session.advance(dt),{choice:'leave'});
  assert.equal(prep.built,0);
  const current=setup();
  await current.sit('downstream');
  current.session.advance(dt);
  assert.ok(current.prep.steps>0);
  current.session.reset();
  current.session.reset();
  assert.equal(current.prep.disposed,1);
  assert.equal(current.prep.activated,0);
  assert.equal(current.session.locked(),false);
  assert.equal(current.actor.busy,false);
});

test('changing direction cancels an approach and unavailable work blocks departure',()=>{
  const {session,actor,state}=setup();
  assert.equal(session.request('pass'),'');
  state.route=[{...START}];
  session.advance(dt);
  assert.equal(session.snapshot(),null);
  assert.equal(session.request('downstream'),'');
  session.cancelApproach();
  Object.assign(state.player,TRAIL_RESTS[1].stand);
  state.route=[];
  session.advance(dt);
  assert.equal(session.snapshot()?.phase,'nearby');
  assert.equal(session.locked(),false);
  assert.deepEqual(actor.changes,[]);
  state.food.cooking={method:'grill'} as NonNullable<typeof state.food.cooking>;
  assert.match(session.request('downstream'),/手头/);
  assert.equal(session.snapshot()?.phase,'nearby');
  assert.deepEqual(state.route,[]);
});

test('failed warm-up preserves the camp route and allows normal cold entry after the drink',async()=>{
  const {session,actor,sit}=setup(async()=>{throw new Error('offline');});
  await sit('pass');
  actor.ready=true;
  session.advance(dt);
  assert.equal(session.snapshot()?.campReady,true);
  assert.equal(session.snapshot()?.forestReady,false);
  assert.ok(session.choose('forest'));
  actor.busy=false;
  assert.deepEqual(session.advance(dt),{choice:'forest',id:'pass',terrain:undefined});
});


test('a failed checkpoint leaves the trip and inventory untouched and frees the private terrain',async()=>{
  const {state,session,actor,sit,prep}=setup();
  await sit('downstream');
  actor.ready=true;
  for(let i=0;i<60;i++)session.advance(dt);
  session.choose('forest');
  actor.busy=false;
  const departure=session.advance(dt);
  assert.ok(departure?.choice==='forest');
  const before=structuredClone(state);
  const result=await commitForestDeparture(state,async candidate=>{
    assert.equal(candidate.expedition?.activeMapId,'lower');
    assert.equal(candidate.expedition?.active,true);
    assert.equal(prep.activated,0);
    return false;
  },departure.id,departure.terrain);
  assert.equal(result.ok,false);
  assert.deepEqual(state,before);
  assert.equal(prep.disposed,1);
  assert.equal(prep.activated,0);
});

test('checkpoint, reload and consume a real privately prepared plot at the selected path',async()=>{
  const {createExpeditionTerrainPrep}=await import('../src/scene/forest-expedition-scene.ts');
  const {state,session,sit,actor}=setup(async()=>createExpeditionTerrainPrep);
  await sit('pass');
  actor.ready=true;
  for(let i=0;i<1000&&!session.snapshot()?.forestReady;i++)session.advance(dt);
  assert.ok(session.snapshot()?.forestReady);
  assert.ok(session.choose('forest'));
  actor.busy=false;
  const departure=session.advance(dt);
  assert.ok(departure?.choice==='forest');
  const saveContext=createSaveContext(trees);
  let raw='';
  const result=await commitForestDeparture(state,async candidate=>{
    raw=await serializeWorldSave(candidate,saveContext,{sequence:1,savedAt:0});
    assert.equal(state.expedition,undefined);
    return true;
  },departure.id,departure.terrain);
  assert.ok(result.ok&&result.terrain);
  const loaded=await prepareWorldSave(raw,saveContext);
  assert.equal(loaded.decision,'restored');
  if(loaded.decision!=='restored')throw Error('Could not restore trail save');
  const context=campExpeditionContext(loaded.value.inventory);
  const journey=openCampExpedition(loaded.value,context);
  assert.equal(journey.activeMapId,'upper');
  assert.ok(nearExpeditionExit(journey,context));
  assert.equal(loaded.value.player.x,TRAIL_RESTS[0].stand.x);
  const current=cachedExpeditionLayout(journey.activeMapId);
  assert.equal(context.maps[journey.activeMapId],current);
  const geometry=result.terrain.take(current);
  assert.ok(geometry?.attributes.position.count);
  assert.equal(result.terrain.take(current),null,'the live scene owns the only copy');
  geometry.dispose();
});

test('the old trail still opens once reached and refuses remote entry',async()=>{
  const state=createStarterState(trees);
  let saves=0;
  Object.assign(state.player,TRAIL_RESTS[1].stand);
  async function save(){saves++;return true;}
  assert.equal((await commitForestDeparture(state,save)).ok,false);
  assert.equal(saves,0);
  Object.assign(state.player,CAMP_FOREST_TRAIL.point);
  assert.ok((await commitForestDeparture(state,save)).ok);
  assert.equal(state.expedition?.active,true);
  assert.equal(saves,1);
});

test('the drink unlocks the home path even when the forest is still being prepared',async()=>{
  const {session,actor,sit,prep}=setup();
  await sit('pass');
  actor.ready=true;
  session.advance(dt);
  assert.equal(session.snapshot()?.phase,'ready');
  assert.equal(session.snapshot()?.forestReady,false);
  assert.ok(session.choose('camp'));
  const stopped=prep.steps;
  assert.ok(stopped>0&&stopped<48);
  actor.busy=false;
  assert.equal(session.advance(dt)?.choice,'camp');
  assert.equal(prep.steps,stopped);
  assert.equal(prep.disposed,1);
});

test('a slow turn into the forest uses the standing-up frames, waits and hands off once ready',async()=>{
  const {state,session,actor,sit,prep}=setup();
  await sit('downstream');
  actor.ready=true;
  session.advance(dt);
  const before=prep.steps;
  assert.ok(session.choose('forest'));
  assert.equal(session.advance(dt),undefined);
  assert.equal(session.phase(),'rising');
  assert.ok(prep.steps>before);
  actor.busy=false;
  assert.equal(session.advance(dt),undefined);
  assert.equal(session.phase(),'preparing');
  assert.equal(state.expedition,undefined);
  assert.equal(prep.activated,0);
  assert.equal(session.snapshot()?.campReady,false);
  let departure;
  for(let i=0;i<60&&!departure;i++)departure=session.advance(dt);
  assert.ok(departure?.choice==='forest'&&departure.terrain?.ready);
  assert.equal(session.advance(dt),undefined);
  const result=await commitForestDeparture(state,async()=>true,departure.id,departure.terrain);
  assert.ok(result.ok&&result.terrain?.ready);
  assert.equal(prep.activated,1);
  result.terrain.dispose();
});

test('a late module can start after standing and its in-flight plot can still be cancelled',async()=>{
  type Factory=Awaited<ReturnType<Parameters<typeof createTrailRestSession>[3]>>;
  const pending=Promise.withResolvers<Factory>();
  const {state,session,actor,terrain,sit,prep}=setup(()=>pending.promise);
  await sit('pass');
  actor.ready=true;
  session.advance(dt);
  assert.ok(session.choose('forest'));
  actor.busy=false;
  session.advance(dt);
  assert.equal(session.phase(),'preparing');
  pending.resolve(terrain);
  await Promise.resolve();
  assert.equal(prep.steps,0);
  session.advance(dt);
  assert.ok(prep.steps>0);
  assert.equal(session.choose('camp'),false);
  assert.ok(session.choose('leave'));
  assert.deepEqual(session.advance(dt),{choice:'leave'});
  assert.equal(prep.disposed,1);
  assert.equal(prep.activated,0);
  assert.deepEqual(actor.changes,['pass',null]);
  assert.equal(state.expedition,undefined);
});
