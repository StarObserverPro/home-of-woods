import assert from 'node:assert/strict';
import test from 'node:test';
import { CREEK_BRIDGE } from '../src/content/regions.ts';
import { canFellTree } from '../src/domain/forestry.ts';
import { Models } from '../src/scene/models.ts';
import { Resources } from '../src/scene/resources.ts';
import { onStem } from '../src/world/felling-footwork.ts';
import { fellingReach, forestSweep, treeBands } from '../src/world/felling-sweep.ts';
import { makeColliders, makeTrees } from '../src/world/layout.ts';
import { heightAt } from '../src/world/surface.ts';
import { treeVisual } from '../src/world/tree-appearance.ts';
import { fellingOptions, fellingSpaceIsClear } from '../src/world/tree-felling-space.ts';

const trees=makeTrees(), blockers=makeColliders(trees), access={openLinks:[CREEK_BRIDGE.id]};
const tree=trees.find(t=>t.id==='camp-regeneration:camp-edge:8')!;
const proposal=fellingOptions(tree,blockers,access,trees)[0];

test('standing height and widest crown are covered for every visual in the seeded forest',()=>{
  const resources=new Resources(), models=new Models(resources), seen=new Set<string>();
  try {
    for (const t of trees) {
      const {key}=treeVisual(t);
      if (seen.has(key) && !canFellTree(t)) continue;
      seen.add(key);
      const bands=treeBands(t,heightAt(t.x,t.z));
      const position=models.treeGeometry(t.kind,true,t).getAttribute('position');
      let height=0, radius=0;
      for (let i=0;i<position.count;i++) {
        height=Math.max(height,position.getY(i));
        radius=Math.max(radius,Math.hypot(position.getX(i),position.getZ(i)));
      }
      assert.ok(height*t.scale<=Math.max(...bands.map(b=>b.hi)),key);
      assert.ok(radius*t.scale<=Math.max(...bands.map(b=>b.radius)),key);
      if (canFellTree(t)) assert.ok(height*t.scale<=fellingReach(t),t.id);
    }
  } finally {resources.dispose();}
});

test('a scenic crown can snag the swing even though it has no navigation collider',()=>{
  const {direction,stand}=proposal;
  const scenery=trees.find(t=>t.role==='scenery' && !t.woodland)!;
  const crown={...scenery,...onStem(tree,direction,4.8,3.5),scale:1.15};
  assert.ok(!blockers.some(c=>c.id===crown.id));
  assert.ok(fellingSpaceIsClear(tree,stand,blockers,access));
  assert.ok(forestSweep(tree,trees,[]).clearance(direction)>0);
  assert.equal(forestSweep(tree,[crown],[]).clearance(direction),0);
  const moved=trees.map(t=>t===scenery ? crown : t);
  assert.ok(fellingOptions(tree,blockers,access,moved).every(p=>p.direction.z!==direction.z || p.direction.x!==direction.x));
});

test('both round and rectangular obstacles in the fallen crown are rejected beyond the walking strip',()=>{
  const {direction,stand}=proposal;
  const p=onStem(tree,direction,3.3,1.65);
  for (const obstacle of [{id:'post',...p,radius:.1},{id:'bench',...p,halfX:.1,halfZ:.1}]) {
    const local=[...blockers,obstacle];
    assert.ok(fellingSpaceIsClear(tree,stand,local,access));
    assert.equal(forestSweep(tree,trees,[obstacle]).clearance(direction),0);
    const alternatives=fellingOptions(tree,local,access,trees);
    assert.ok(alternatives.length);
    assert.ok(alternatives.every(o=>o.direction.x!==direction.x || o.direction.z!==direction.z));
  }
});
