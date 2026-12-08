import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteProgressTracker} from '../src/domain/route-progress.ts';

test('a stalled route requests one replan, then stops even if its replacement uses a new waypoint',()=>{
  const tracker=createRouteProgressTracker(),player={x:0,z:0},goal={x:10,z:0};
  const original=[{x:2,z:0},goal];
  for(let tick=0;tick<35;tick++)assert.equal(tracker.observe(player,player,original,1/60),'moving');
  assert.equal(tracker.observe(player,player,original,1/60),'replan');
  const replacement=[{x:0,z:2},{...goal}];
  assert.equal(tracker.observe(player,player,replacement,.3),'moving');
  assert.equal(tracker.observe(player,player,replacement,.3),'blocked');
  assert.equal(tracker.observe(player,player,replacement,1/60),'blocked','the caller cannot accidentally spend another retry');
});

test('forward progress clears the stall timer but does not replenish the recovery attempt',()=>{
  const tracker=createRouteProgressTracker(),route=[{x:10,z:0}];
  const start={x:0,z:0},advanced={x:.03,z:0};
  assert.equal(tracker.observe(start,start,route,.5),'moving');
  assert.equal(tracker.observe(start,advanced,route,1/60),'moving');
  assert.equal(tracker.observe(advanced,advanced,route,.5),'moving');
  assert.equal(tracker.observe(advanced,advanced,route,.1),'replan');
  const further={x:.06,z:0};
  assert.equal(tracker.observe(advanced,further,route,1/60),'moving');
  assert.equal(tracker.observe(further,further,route,.6),'blocked');
});

test('tangential movement around a waypoint cannot keep a trapped route alive',()=>{
  const tracker=createRouteProgressTracker(),route=[{x:0,z:0}];
  let before={x:1,z:0};
  for(let tick=1;tick<=36;tick++){
    const after={x:Math.cos(tick*.04),z:Math.sin(tick*.04)};
    assert.equal(tracker.observe(before,after,route,1/60),tick===36?'replan':'moving');
    before=after;
  }
});

test('small forward loaded steps remain progress rather than triggering a false obstruction',()=>{
  const tracker=createRouteProgressTracker(),route=[{x:1,z:0}];
  let before={x:0,z:0};
  for(let tick=0;tick<120;tick++){
    const after={x:before.x+.0002,z:0};
    assert.equal(tracker.observe(before,after,route,1/60),'moving');
    before=after;
  }
});

test('explicit new intent and changed action destination each restore one recovery attempt',()=>{
  const tracker=createRouteProgressTracker(),player={x:0,z:0},route=[{x:1,z:0}];
  assert.equal(tracker.observe(player,player,route,.6),'replan');
  assert.equal(tracker.observe(player,player,route,.6),'blocked');
  tracker.reset();
  assert.equal(tracker.observe(player,player,route,.6),'replan','same-location second click starts a new intent');
  const actionRoute=[{x:0,z:2}];
  assert.equal(tracker.observe(player,player,actionRoute,.6),'replan','a new action approach has its own destination');
});

test('arrival and cancelled routes clear stale recovery state',()=>{
  const tracker=createRouteProgressTracker(),player={x:0,z:0},goal={x:1,z:0},route=[goal];
  assert.equal(tracker.observe(player,player,route,.6),'replan');
  assert.equal(tracker.observe(player,goal,route,1/60),'arrived');
  assert.equal(tracker.observe(player,player,route,.6),'replan');
  assert.equal(tracker.observe(player,player,[],1/60),'arrived');
  assert.equal(tracker.observe(player,player,route,.6),'replan');
});
