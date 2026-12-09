import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MOVEMENT,PATH,START,WORLD} from '../src/content/world.ts';
import {CARRY_RULES} from '../src/content/carrying.ts';
import {LOCAL_PLAYER} from '../src/content/characters.ts';
import {WOODCRAFT} from '../src/content/woodcraft.ts';
import {CREEK_BRIDGE} from '../src/content/regions.ts';
import {canStand,canWalkSegment,findPath,move,navigationGridPoint,planNavigation} from '../src/domain/navigation.ts';
import {movementOffset,routeSteering} from '../src/domain/movement.ts';
import {createRouteProgressTracker} from '../src/domain/route-progress.ts';
import {forestryColliders} from '../src/domain/forestry.ts';
import {workstationColliders,furnitureColliders} from '../src/domain/furniture-placement.ts';
import {seatingColliders} from '../src/domain/housing.ts';
import {makeTrees,makeColliders} from '../src/world/layout.ts';
import type {Collider} from '../src/world/layout.ts';
import type {Point} from '../src/content/world.ts';
import {heightAt,riverX,slopeAt} from '../src/world/surface.ts';
import {createLowerTrailGrader} from '../src/world/trail-grading.ts';
import {buildClosedTerrain} from '../src/world/closed-terrain.ts';
import {createTerrainSampler} from '../src/world/terrain-sampler.js';
import {onBridge,canTraverse,canTraverseSegment} from '../src/world/traversal.ts';
import {travelAccess} from '../src/world/regions.ts';
import type {TravelAccess} from '../src/world/regions.ts';
import {createState,createStarterState} from '../src/domain/state.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {prepareWorldSave,serializeWorldSave,validateWorldState} from '../src/domain/world-save.ts';

const trees=makeTrees(),blockers=makeColliders(trees);
function verifyEdges(from:Point,route:Point[],colliders:Collider[],access:TravelAccess={openLinks:[]}){
  let cursor=from;
  for(const point of route){
    assert.equal(canWalkSegment(cursor,point,colliders,access),true,JSON.stringify({cursor,point}));
    const steps=Math.max(1,Math.ceil(Math.hypot(point.x-cursor.x,point.z-cursor.z)/.06));
    for(let i=0;i<=steps;i++){
      const t=i/steps,sample={x:cursor.x+(point.x-cursor.x)*t,z:cursor.z+(point.z-cursor.z)*t};
      assert.equal(canStand(sample,colliders,undefined,access),true,JSON.stringify({cursor,point,sample}));
    }
    cursor=point;
  }
}

test('the real lower red trail has a continuous standing surface and a 2.5-unit walking core',()=>{
  let checked=0,maxSlope=0;
  for(let i=0;i<PATH.length-1;i++){
    const a=PATH[i],b=PATH[i+1],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz),steps=Math.ceil(length/.3);
    for(let j=0;j<=steps;j++){
      const t=j/steps;if(a.z+dz*t<35)continue;
      for(const lateral of [-1.25,0,1.25]){
        const point={x:a.x+dx*t-dz/length*lateral,z:a.z+dz*t+dx/length*lateral};
        assert.equal(canStand(point,[]),true,JSON.stringify(point));
        if(lateral===0)assert.equal(canStand(point,blockers),true,JSON.stringify(point));
        assert.ok(heightAt(point.x,point.z)>WORLD.waterY+.15);
        maxSlope=Math.max(maxSlope,slopeAt(point.x,point.z));checked++;
      }
    }
    if(a.z>=35)assert.equal(canWalkSegment(a,b,blockers),true,`trail segment ${i}`);
  }
  assert.equal(checked,588);assert.ok(maxSlope<.61);
  const plan=planNavigation(START,{x:-14,z:55},blockers);
  assert.equal(plan.status,'reachable');verifyEdges(START,plan.route,blockers);
});

test('triangle and slope-probe crossings reject the narrow bank that coarse route samples skip in both directions',()=>{
  // These are the real terrain triangles, where each of slopeAt's four probe
  // heights is affine between triangle crossings. The gradient norm is convex
  // on each such interval; its endpoints, not fixed-distance samples, bound it.
  const from={x:-31.5,z:43.5},to={x:-28.5,z:49.5};
  const steps=Math.ceil(Math.hypot(to.x-from.x,to.z-from.z)/.12);
  for(let i=0;i<=steps;i++){
    const t=i/steps;
    assert.equal(canTraverse(from.x+(to.x-from.x)*t,from.z+(to.z-from.z)*t),true,'the previous coarse samples miss this real band');
  }
  assert.ok(slopeAt(-29.394256505614237,47.711486988771526)>MOVEMENT.maxSlope);
  for(const [a,b] of [[from,to],[to,from]]){
    assert.equal(canStand(a,blockers),true);assert.equal(canStand(b,blockers),true);
    assert.equal(canWalkSegment(a,b,blockers),false,'a reachable endpoint does not permit crossing the narrow steep terrain');
  }
  assert.equal(MOVEMENT.maxSlope,.9);
});

test('terrain endpoint checks remain finite and exact on grid edges, corners and coincident triangle diagonals',()=>{
  const segments:[Point,Point][]=[
    [{x:-36,z:2},{x:-32,z:2}], [{x:-34,z:0},{x:-34,z:4}],
    [{x:-36,z:0},{x:-32,z:4}], [{x:-36,z:4},{x:-32,z:0}],
    // One translated slopeAt probe lies exactly on a cell edge.
    [{x:-34.3,z:0},{x:-34.3,z:4}], [{x:-34,z:2},{x:-34,z:2}],
  ];
  for(const [from,to] of segments)for(const [a,b] of [[from,to],[to,from]])assert.equal(canTraverseSegment(a,b),true);
  const water={x:riverX(38),z:38};
  assert.equal(canTraverseSegment(START,water),false);assert.equal(canTraverseSegment(water,START),false);
  assert.equal(canTraverseSegment(START,{x:NaN,z:2}),false);
  assert.equal(canTraverseSegment(START,{x:Number.MAX_VALUE,z:2}),false);
  assert.equal(canTraverseSegment({x:-Number.MAX_VALUE,z:0},{x:Number.MAX_VALUE,z:0}),false);
});

test('published J01 and fallback walk/run speeds, including maximum load, reach the real clicked destination and recover from the former stall',async()=>{
  const bytes=await readFile(new URL('../public'+LOCAL_PLAYER.locomotionUrl,import.meta.url));
  const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
  const gait=gltf.scenes[gltf.scene??0].extras.j01Gait;
  const profiles=[{name:'published J01',walk:gait.walkSpeed,run:gait.runSpeed},
    {name:'public fallback',walk:MOVEMENT.speed,run:MOVEMENT.speed*MOVEMENT.runMultiplier}];
  const state=createStarterState(trees),byId=new Map(trees.map(tree=>[tree.id,tree])),access=travelAccess(state);
  const active=[{id:WOODCRAFT.id,x:WOODCRAFT.x,z:WOODCRAFT.z,halfX:WOODCRAFT.halfX+.2,halfZ:WOODCRAFT.halfZ+.2},
    ...forestryColliders(blockers,byId,state.forestry,state.time),...workstationColliders(),...furnitureColliders(state),...seatingColliders()];
  const clicked={x:-14.000003519487905,z:54.999993292513466},stalled={x:-29.408019534989307,z:47.683960930021385};
  const before=JSON.stringify(state);
  for(const [from,to] of [[START,clicked],[clicked,START],[stalled,clicked]]){
    const plan=planNavigation(from,to,active,access);assert.equal(plan.status,'reachable');
    for(const profile of profiles)for(const running of [false,true])for(const load of [1,CARRY_RULES.minSpeed]){
      const label=JSON.stringify({profile:profile.name,running,load,from,to});
      let player:Point={x:from.x,z:from.z};const route=plan.route.map(point=>({...point})),progress=createRouteProgressTracker();
      const speed=(running?profile.run:profile.walk)*load;
      const limit=Math.ceil(plan.distance/speed/MOVEMENT.fixedStep)+plan.route.length+5;
      for(let frame=0;frame<limit&&route.length;frame++){
        const steering=routeSteering(player,route);
        const offset=movementOffset(steering.direction,load,running,MOVEMENT.fixedStep,steering.remainingDistance,profile.walk,profile.run);
        const next=move(player,offset.x,offset.z,active,access);
        assert.equal(canStand(next,active,undefined,access),true,label+': each real movement step remains legal');
        const outcome=progress.observe(player,next,route,MOVEMENT.fixedStep);
        assert.ok(outcome==='moving'||outcome==='arrived',label+': the validated static route does not stall or consume its retry');
        player=next;
      }
      assert.equal(route.length,0,label+': complete within the route length and actual speed');
      assert.ok(Math.hypot(player.x-to.x,player.z-to.z)<1e-8,label+': reach the exact click without injecting an endpoint');
    }
  }
  assert.equal(JSON.stringify(state),before,'route checks do not alter inventory, clock, player state or terrain');
});

test('trail grading stays local to the lower path and preserves creek-centre vertices and water access',()=>{
  const source=()=>7.4,grade=createLowerTrailGrader(source);
  for(const point of [{x:-35,z:2},{x:-53,z:45},{x:riverX(50),z:50},{x:riverX(50)-4.5,z:50}]){
    assert.equal(grade(point.x,point.z,source()),source(),JSON.stringify(point));
  }
  assert.equal(canStand({x:riverX(50),z:50},blockers),false);
  assert.equal(canStand({x:riverX(50)-4,z:50},blockers),false);
  assert.ok(blockers.some(c=>c.id==='landmark-elder'));
  assert.equal(canStand({x:-1,z:43},blockers),false,'the old tree still blocks its actual foot');
});

test('the rendered trail triangles and navigation share the graded altitude',()=>{
  const geometry=buildClosedTerrain();
  try{
    const renderedHeight=createTerrainSampler([geometry]);
    for(const center of [{x:-32.3,z:48.4},{x:-14,z:55},{x:-5,z:52},{x:2.6,z:48.3}]){
      for(const dx of [-.6,0,.6])for(const dz of [-.4,.4]){
        const x=center.x+dx,z=center.z+dz;
        assert.ok(Math.abs(renderedHeight(x,z)-heightAt(x,z))<1e-5,JSON.stringify({x,z}));
      }
    }
  }finally{geometry.dispose();}
});

test('a nearby exact click goes directly to the requested point without overshooting its grid centre',()=>{
  const from={x:-36,z:1.5},to={x:-32.24,z:2.24},plan=planNavigation(from,to,[]);
  assert.equal(plan.status,'reachable');assert.deepEqual(plan.destination,to);
  assert.deepEqual(plan.route,[to]);assert.equal(plan.distance,Math.hypot(to.x-from.x,to.z-from.z));
  assert.deepEqual(findPath({x:-35,z:2},{x:-35.1,z:2.1},[]),[{x:-35.1,z:2.1}]);
  assert.deepEqual(findPath(from,from,[]),[from]);
});

test('real move events never leak event metadata into route coordinates or world saves',async()=>{
  const state=createState(trees),context=createSaveContext(trees);
  for(const point of [{x:-32.24,z:2.24},{x:-14,z:55},{x:state.player.x,z:state.player.z}]){
    const event={kind:'move',...point,pointerType:'touch',screenX:211};
    const plan=planNavigation(state.player,event,blockers);
    assert.equal(plan.status,'reachable');assert.deepEqual(plan.requested,point);assert.deepEqual(plan.destination,point);
    for(const node of plan.route)assert.deepEqual(Object.keys(node).sort(),['x','z']);
    assert.equal(event.kind,'move','the caller event is not mutated');
    state.route=plan.route;
    assert.doesNotThrow(()=>validateWorldState(state,context,'runtime'));
    const saved=await serializeWorldSave(state,context,{sequence:1,savedAt:123});
    assert.equal((await prepareWorldSave(saved,context)).decision,'restored');
  }
  const blocked=planNavigation(state.player,{kind:'move',x:riverX(38),z:38} as Point,blockers);
  assert.equal(blocked.status,'blocked');assert.deepEqual(Object.keys(blocked.requested).sort(),['x','z']);
});

test('a legal exact click remains reachable when its rounded target grid cell is blocked',()=>{
  const from={x:-36,z:1.5},to={x:-32.2,z:2.3},colliders:Collider[]=[{id:'tree',x:-31.5,z:3,radius:.3}];
  assert.equal(canStand(to,colliders),true);assert.equal(canStand(navigationGridPoint(to),colliders),false);
  assert.equal(canWalkSegment(from,to,colliders),true);
  const plan=planNavigation(from,to,colliders);assert.equal(plan.status,'reachable');assert.deepEqual(plan.route,[to]);
});

test('a non-grid start connects around a trunk instead of inheriting a blocked grid centre',()=>{
  const from={x:-35.2,z:2.2},to={x:-31.5,z:1.5},colliders:Collider[]=[{id:'tree',x:-34.5,z:1.5,radius:.3}];
  assert.equal(canStand(from,colliders),true);assert.equal(canStand(navigationGridPoint(from),colliders),false);
  assert.equal(canWalkSegment(from,to,colliders),false);
  const plan=planNavigation(from,to,colliders);assert.equal(plan.status,'reachable');assert.ok(plan.route.length>=2);
  assert.deepEqual(plan.route.at(-1),to);verifyEdges(from,plan.route,colliders);
});

test('line simplification cannot cut through a building corner or a tiny circular obstruction',()=>{
  const from={x:-39,z:2},to={x:-31,z:5};
  for(const colliders of [
    [{id:'building',x:-35,z:3.5,halfX:1.2,halfZ:1.2}],
    [{id:'post',x:-35,z:3.5,radius:.04}],
  ] satisfies Collider[][]){
    assert.equal(canWalkSegment(from,to,colliders),false);
    const plan=planNavigation(from,to,colliders);assert.equal(plan.status,'reachable');assert.ok(plan.route.length>1);
    assert.deepEqual(plan.route.at(-1),to);verifyEdges(from,plan.route,colliders);
  }
});

test('unreachable feedback distinguishes a steep slope, water, closed land and an occupied landing',()=>{
  const cases:[Point,RegExp][]=[
    [{x:-53.6,z:-26.25},/坡面太陡/],
    [{x:riverX(38),z:38},/溪水/],
    [{x:49,z:38},/对岸还未连通/],
    [{x:-35,z:14},/树木、岩石或设施/],
    [{x:-27,z:-76},/还没有开放/],
  ];
  for(const [to,reason] of cases){const plan=planNavigation(START,to,blockers);assert.equal(plan.status,'blocked',JSON.stringify(to));assert.match(plan.reason,reason);assert.equal(plan.destination,null);assert.deepEqual(plan.route,[]);}
  assert.equal(MOVEMENT.maxSlope,.9,'the global slope allowance did not change');
});

test('a legal landing inside a closed enclosure is reported as disconnected without changing the destination',()=>{
  const from={x:-36,z:2.2},to={x:-32.2,z:2.2};
  const walls:Collider[]=[
    {id:'west',x:to.x-.9,z:to.z,halfX:.2,halfZ:1.1},
    {id:'east',x:to.x+.9,z:to.z,halfX:.2,halfZ:1.1},
    {id:'north',x:to.x,z:to.z-.9,halfX:1.1,halfZ:.2},
    {id:'south',x:to.x,z:to.z+.9,halfX:1.1,halfZ:.2},
  ];
  assert.equal(canStand(to,walls),true);
  const plan=planNavigation(from,to,walls);assert.equal(plan.status,'blocked');
  assert.match(plan.reason,/没有连通/);assert.deepEqual(plan.requested,to);assert.equal(plan.destination,null);assert.deepEqual(plan.route,[]);
});

test('both directions across the constructed bridge retain strictly clear entrance and exit segments',()=>{
  const east={x:49,z:38},access={openLinks:[CREEK_BRIDGE.id]};
  assert.deepEqual(findPath(START,east,blockers),[]);
  for(const [from,to] of [[START,east],[east,START]]){
    const plan=planNavigation(from,to,blockers,access);assert.equal(plan.status,'reachable');
    assert.ok(plan.route.some(point=>onBridge(point.x,point.z)));
    assert.deepEqual(plan.route.at(-1),to);verifyEdges(from,plan.route,blockers,access);
  }
  const middle={x:riverX(38),z:38};
  assert.equal(canWalkSegment(middle,{x:middle.x,z:44},blockers,access),false,'the route cannot step off the railings');
});
