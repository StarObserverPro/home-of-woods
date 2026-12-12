import {FELLING_SITE_ADJUSTMENTS} from '../src/content/felling-sites.ts';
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
  // Compare with the original relief hash after reversing only the documented
  // felling-site moves. Species, permits, identities and every other site stay fixed.
  const before:Record<string,{x:number;z:number}>={
    'tree-slot-15-6':{x:-70.14967574784532,z:21.35400824761018},
    'tree-slot-18-19':{x:46.433715713676065,z:46.53172267926857},
    'tree-slot-19-18':{x:37.64204620849341,z:53.553254052530974},
    'tree-slot-19-20':{x:55.58026682259515,z:55.0318315802142},
    'camp-regeneration:camp-edge:21':{x:-12.62,z:6.31},
    'camp-regeneration:lower-edge:3':{x:-28.76,z:39.4},
    'camp-regeneration:lower-edge:13':{x:-18.93,z:34.35},
    'camp-regeneration:lower-edge:46':{x:-27.56,z:27.27},
    'camp-regeneration:west-terrace:1':{x:-1.73,z:30.33},
    'camp-regeneration:west-terrace:69':{x:-3.52,z:25.3},
    'camp-regeneration:west-terrace:97':{x:-9.45,z:32.93},
    'camp-regeneration:west-terrace:175':{x:-7.23,z:35.3},
    'camp-regeneration:east-terrace:11':{x:38.81,z:56.45},
    'camp-regeneration:east-terrace:21':{x:48.15,z:49.91},
  };
  assert.deepEqual(Object.keys(before).sort(),Object.keys(FELLING_SITE_ADJUSTMENTS).sort());
  const original=trees.map(t=>{
    if(!before[t.id])return t;
    assert.deepEqual({x:t.x,z:t.z},FELLING_SITE_ADJUSTMENTS[t.id]);
    return {...t,...before[t.id]};
  });
  const hash=createHash('sha256').update(JSON.stringify(original)).digest('hex');
  assert.equal(hash,'b85472c3039907642220ea9904ab4186e037a1dc7135b9b9914a4d2d4e304ddb');
});
