import test from 'node:test';
import assert from 'node:assert/strict';
import {MOVEMENT,START} from '../src/content/world.ts';
import {movementFacing,movementOffset,routeSteering} from '../src/domain/movement.ts';
import {canStand,move} from '../src/domain/navigation.ts';

test('running preserves load penalties and clamps the last route step',()=>{
  const direction={x:.6,z:.8},loadSpeed=.55;
  const walk=movementOffset(direction,loadSpeed,false,MOVEMENT.fixedStep);
  const run=movementOffset(direction,loadSpeed,true,MOVEMENT.fixedStep);
  assert.ok(Math.abs(Math.hypot(run.x,run.z)/Math.hypot(walk.x,walk.z)-1.6)<1e-12);
  const closeWaypoint=.03;
  const lastStep=movementOffset(direction,loadSpeed,true,MOVEMENT.fixedStep,closeWaypoint);
  assert.ok(Math.abs(Math.hypot(lastStep.x,lastStep.z)-closeWaypoint)<1e-12);
});

test('running fixed steps keep the collision boundary while reaching it sooner',()=>{
  const blocker={id:'test-run-blocker',x:START.x+2,z:START.z,radius:.5};
  let walking={...START},running={...START};
  for(let frame=0;frame<12;frame++){
    const walkStep=movementOffset({x:1,z:0},1,false,MOVEMENT.fixedStep);
    const runStep=movementOffset({x:1,z:0},1,true,MOVEMENT.fixedStep);
    walking=move(walking,walkStep.x,walkStep.z,[blocker]);
    running=move(running,runStep.x,runStep.z,[blocker]);
    assert.equal(canStand(running,[blocker]),true);
  }
  assert.ok(running.x>=walking.x);
  assert.ok(running.x<blocker.x-MOVEMENT.radius);
  for(let frame=0;frame<90;frame++){
    const step=movementOffset({x:1,z:0},1,true,MOVEMENT.fixedStep);
    running=move(running,step.x,step.z,[blocker]);
  }
  assert.equal(canStand(running,[blocker]),true);
  assert.ok(running.x<blocker.x-MOVEMENT.radius);
});

test('reached and duplicate route nodes continue into the next leg without an idle tick',()=>{
  const position={x:START.x,z:START.z};
  const route=[{...position},{...position},{x:position.x+.03,z:position.z},{x:position.x+.09,z:position.z}];
  let steering=routeSteering(position,route);
  assert.equal(route.length,2);
  assert.ok(steering.direction.x>.99);
  const first=movementOffset(steering.direction,1,true,MOVEMENT.fixedStep,steering.remainingDistance);
  position.x+=first.x;position.z+=first.z;
  assert.ok(Math.abs(position.x-(START.x+.03))<1e-12,'a short segment does not overshoot');
  steering=routeSteering(position,route);
  assert.equal(route.length,1);
  assert.ok(steering.direction.x>.99,'the next tick is already steering along the next leg');
  const last=movementOffset(steering.direction,1,true,MOVEMENT.fixedStep,steering.remainingDistance);
  position.x+=last.x;position.z+=last.z;
  assert.ok(Math.abs(position.x-(START.x+.09))<1e-12);
  assert.deepEqual(routeSteering(position,route),{direction:{x:0,z:0},remainingDistance:0});
  assert.equal(route.length,0);
});

test('route steering reaches a sharp corner before selecting the next leg',()=>{
  const position={x:START.x,z:START.z},corner={x:START.x+.1,z:START.z};
  const route=[corner,{x:corner.x,z:corner.z+.5}];
  const before=routeSteering(position,route);
  assert.equal(route.length,2,'the old .18 arrival radius would cut this corner');
  assert.ok(Math.abs(before.direction.x-1)<1e-12);
  assert.equal(before.direction.z,0);
  const step=movementOffset(before.direction,1,true,MOVEMENT.fixedStep,before.remainingDistance);
  position.x+=step.x;position.z+=step.z;
  const after=routeSteering(position,route);
  assert.equal(route.length,1);
  assert.equal(after.direction.x,0);
  assert.equal(after.direction.z,1);
});

test('movement facing crosses the signed-pi boundary by the short arc',()=>{
  const previous=Math.PI-.02,target=-Math.PI+.02;
  const result=movementFacing(previous,{x:Math.sin(target),z:Math.cos(target)},MOVEMENT.fixedStep);
  assert.ok(Math.abs(result-previous-.04)<1e-12);
  assert.equal(movementFacing(previous,{x:0,z:0},MOVEMENT.fixedStep),previous);
});

test('an abrupt reversal has bounded turning and converges without a full spin',()=>{
  let facing=0,totalTurn=0;
  for(let frame=0;frame<60;frame++){
    const next=movementFacing(facing,{x:0,z:-.03},MOVEMENT.fixedStep);
    assert.ok(Math.abs(next-facing)<=Math.PI*5*MOVEMENT.fixedStep+1e-12);
    totalTurn+=Math.abs(next-facing);facing=next;
  }
  assert.ok(Math.abs(totalTurn-Math.PI)<1e-12);
  assert.ok(Math.abs(Math.atan2(Math.sin(facing-Math.PI),Math.cos(facing-Math.PI)))<1e-12);
});

test('collision sliding faces the displacement that actually happened',()=>{
  const position={x:START.x,z:START.z};
  const wall={id:'steering-wall',x:START.x+1,z:START.z,halfX:.5,halfZ:4};
  assert.ok(canStand(position,[wall]));
  const requested={x:.1,z:.1},next=move(position,requested.x,requested.z,[wall]);
  const actual={x:next.x-position.x,z:next.z-position.z};
  assert.equal(actual.x,0);
  assert.ok(actual.z>0);
  assert.equal(movementFacing(0,actual,MOVEMENT.fixedStep),0,'a northward wall slide does not face the blocked diagonal');
  assert.ok(movementFacing(0,requested,MOVEMENT.fixedStep)>0,'using requested input would turn into the wall');
});
