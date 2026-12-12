import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MOVEMENT} from '../src/content/world.ts';
import {LOCAL_PLAYER} from '../src/content/characters.ts';
import {CREEK_BRIDGE} from '../src/content/regions.ts';
import {makeTrees,makeColliders} from '../src/world/layout.ts';
import {canStand,move,planNavigation} from '../src/domain/navigation.ts';
import {movementOffset,routeSteering} from '../src/domain/movement.ts';
import {createRouteProgressTracker} from '../src/domain/route-progress.ts';
import {onBridge,travelHeightAt} from '../src/world/traversal.ts';

test('formal J01 direction and clicked route cross from the west landing to the east landing',async t=>{
  const bytes=await readFile(new URL('../public'+LOCAL_PLAYER.locomotionUrl,import.meta.url));
  const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
  const gait=gltf.scenes[gltf.scene??0].extras.j01Gait;
  const colliders=makeColliders(makeTrees()),access={openLinks:[CREEK_BRIDGE.id]};
  const from={...CREEK_BRIDGE.stand},to={...CREEK_BRIDGE.eastPortal};
  const plan=planNavigation(from,to,colliders,access);assert.equal(plan.status,'reachable');
  for(const mode of ['direction','click'] as const){
    let position={...from},previousHeight=travelHeightAt(position.x,position.z,access),maxStepHeight=0,sawBridge=false;
    const route=plan.route.map(p=>({...p})),progress=createRouteProgressTracker();
    for(let frame=0;frame<5000;frame++){
      const remaining=Math.hypot(to.x-position.x,to.z-position.z);
      if(mode==='direction'&&remaining<1e-5||mode==='click'&&!route.length)break;
      const steering=mode==='click'?routeSteering(position,route):{direction:{x:1,z:0},remainingDistance:remaining};
      if(mode==='click'&&!route.length)break;
      const offset=movementOffset(steering.direction,1,false,MOVEMENT.fixedStep,steering.remainingDistance,gait.walkSpeed,gait.runSpeed);
      const next=move(position,offset.x,offset.z,colliders,access);
      assert.ok(canStand(next,colliders,undefined,access),`${mode}: every fixed movement step remains legal`);
      if(mode==='click')assert.ok(['moving','arrived'].includes(progress.observe(position,next,route,MOVEMENT.fixedStep)),`${mode}: route does not stall`);
      else assert.ok(next.x>position.x,`${mode}: the bridge centerline remains clear`);
      const y=travelHeightAt(next.x,next.z,access);assert.ok(Number.isFinite(y));
      maxStepHeight=Math.max(maxStepHeight,Math.abs(y-previousHeight));previousHeight=y;position=next;
      sawBridge||=onBridge(position.x,position.z);
    }
    assert.ok(sawBridge,`${mode}: traversed the real bridge span`);
    assert.ok(Math.hypot(position.x-to.x,position.z-to.z)<1e-5,`${mode}: reached the east landing`);
    assert.ok(maxStepHeight<.12,`${mode}: the fixed-step foot support has no large jump (${maxStepHeight})`);
    t.diagnostic(`${mode}: maximum support height change per fixed step ${maxStepHeight.toFixed(5)} u`);
  }
});
