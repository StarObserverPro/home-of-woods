import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {CREEK_BRIDGE} from '../src/content/regions.ts';
import {TERRAIN_RELIEF} from '../src/content/terrain-relief.ts';
import {MOVEMENT,WORLD} from '../src/content/world.ts';
import {canStand,findPath,move} from '../src/domain/navigation.ts';
import {sampleGorgeLandform} from '../src/world/gorge-landform.ts';
import {makeColliders,makeTrees} from '../src/world/layout.ts';
import {CLOSED_ACCESS,regionAt,regionOpen} from '../src/world/regions.ts';
import {riverX} from '../src/world/river.ts';
import {heightAt,slopeAt} from '../src/world/surface.ts';
import {canTraverse} from '../src/world/traversal.ts';

const trees=makeTrees(),colliders=makeColliders(trees),access={openLinks:[CREEK_BRIDGE.id]};
const bar=TERRAIN_RELIEF.gorge.gravelBar;
const target={x:riverX(bar.z)+bar.side*bar.distance,z:bar.z};

test('a connected exposed gravel bar belongs to its bank and can be entered from the same shore',()=>{
  assert.ok(bar.distance<4.6,'The test exercises the former fixed river exclusion');
  assert.equal(regionAt(target.x,target.z),'east-woodland');
  assert.ok(sampleGorgeLandform(target.x,target.z).bar>.25);
  assert.ok(heightAt(target.x,target.z)>WORLD.waterY+.15);
  assert.ok(slopeAt(target.x,target.z)<=MOVEMENT.maxSlope);
  assert.equal(canStand(target,colliders,undefined,access),true);
  const approach={x:riverX(bar.z)+bar.side*(bar.distance+3),z:bar.z};
  assert.equal(canStand(approach,colliders,undefined,access),true);
  const route=findPath(approach,target,colliders,access);
  assert.ok(route.length>0,'The existing same-bank shore connects onto the dry bar');
  let position=approach;
  for(const node of route){
    assert.ok(canStand(node,colliders,undefined,access));
    position=move(position,node.x-position.x,node.z-position.z,colliders,access);
    assert.ok(Math.hypot(position.x-node.x,position.z-node.z)<.03);
  }
  assert.ok(Math.hypot(position.x-target.x,position.z-target.z)<.03);
});

test('the eastern bar keeps bridge authorization and semantic ownership does not waive water or slope checks',()=>{
  assert.equal(regionOpen('east-woodland',CLOSED_ACCESS),false);
  assert.equal(canTraverse(target.x,target.z,CLOSED_ACCESS),false);
  assert.equal(canStand(target,colliders),false);
  assert.deepEqual(findPath({x:target.x+3,z:target.z},target,colliders,CLOSED_ACCESS),[]);
  const submerged={x:riverX(bar.z)+bar.side,z:bar.z};
  assert.equal(regionAt(submerged.x,submerged.z),'east-woodland');
  assert.ok(heightAt(submerged.x,submerged.z)<=WORLD.waterY+.15);
  assert.equal(canTraverse(submerged.x,submerged.z,access),false);
  const steep={x:riverX(bar.z)+bar.side*1.5,z:bar.z};
  assert.equal(regionAt(steep.x,steep.z),'east-woodland');
  assert.ok(heightAt(steep.x,steep.z)>WORLD.waterY+.15&&slopeAt(steep.x,steep.z)>MOVEMENT.maxSlope);
  assert.equal(canTraverse(steep.x,steep.z,access),false);
});

test('the channel and ordinary river exclusion remain closed outside connected bar candidates',()=>{
  for(const z of [4,14,24,bar.z,54,64])for(const offset of [-.5,0,.5]){
    const x=riverX(z)+offset;
    assert.equal(regionAt(x,z),null,'The open water seam is not assigned to either bank');
    assert.equal(canTraverse(x,z,access),false);
  }
  let ordinary=0;
  for(const z of [-40,-20,0,20,30,60])for(const side of [-1,1])for(const distance of [1,2,3,4]){
    const x=riverX(z)+side*distance;
    if(sampleGorgeLandform(x,z).bar>.25)continue;
    ordinary++;assert.equal(regionAt(x,z),null);
  }
  assert.ok(ordinary>20,'The exception does not open the full river band');
});

test('bar region candidates preserve the complete established 658-tree roster',()=>{
  assert.equal(trees.length,658);
  // Full roster recorded from the pre-relief baseline: coordinates, role,
  // region, species/form, generation and individual identity all remain fixed.
  const hash=createHash('sha256').update(JSON.stringify(trees)).digest('hex');
  assert.equal(hash,'b85472c3039907642220ea9904ab4186e037a1dc7135b9b9914a4d2d4e304ddb');
});
