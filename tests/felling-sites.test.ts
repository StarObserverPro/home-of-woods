import assert from 'node:assert/strict';
import test from 'node:test';
import { FORMER_FELLING_PATCHES } from '../src/content/felling-sites.ts';
import { CREEK_BRIDGE } from '../src/content/regions.ts';
import { activeFallIsClear, availableFalls } from '../src/domain/felling-plan.ts';
import { createState } from '../src/domain/state.ts';
import { cancelChop, canFellTree, forestryColliders, startChop } from '../src/domain/forestry.ts';
import { Models } from '../src/scene/models.ts';
import { Resources } from '../src/scene/resources.ts';
import { fellingFootwork, onStem } from '../src/world/felling-footwork.ts';
import { fellingReach, forestSweep, poleCrownRadius, treeBands } from '../src/world/felling-sweep.ts';
import { makeColliders, makeTrees } from '../src/world/layout.ts';
import { planCampRocks } from '../src/world/rock-layout.ts';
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
      const geometry=models.treeGeometry(t.kind,true,t);
      const position=geometry.getAttribute('position'),solid=geometry.getAttribute('shadowSolidWeight');
      let height=0, radius=0, crownBase=Infinity;
      for (let i=0;i<position.count;i++) {
        height=Math.max(height,position.getY(i));
        if (solid.getX(i)===0) crownBase=Math.min(crownBase,position.getY(i));
        radius=Math.max(radius,Math.hypot(position.getX(i),position.getZ(i)));
      }
      assert.ok(height*t.scale<=Math.max(...bands.map(b=>b.hi)),key);
      assert.ok(radius*t.scale<=Math.max(...bands.map(b=>b.radius)),key);
      assert.ok(crownBase*t.scale>=bands[1].lo,key);
      if (canFellTree(t)) {
        assert.ok(height*t.scale<=fellingReach(t),t.id);
        assert.ok(radius*t.scale<=poleCrownRadius(t),t.id);
      }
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

test('each permitted direction passes the active check and fails when its retreat is occupied',()=>{
  const s=createState(trees);
  s.workshop.upgrades[CREEK_BRIDGE.id]={level:1,completedPaths:[],investments:[],updatedAt:0};
  for (const t of trees.filter(canFellTree)) {
    const options=availableFalls(s,t,blockers,trees);
    assert.ok(options.length,t.id);
    for (const p of options) {
      Object.assign(s.player,p.stand);
      assert.ok(startChop(s,t,blockers,true).ok,t.id);
      assert.equal(activeFallIsClear(s,t,blockers,trees),true,t.id);
      const moved={id:'seat',...p.retreat,radius:.17};
      assert.equal(activeFallIsClear(s,t,[...blockers,moved],trees),false,t.id);
      assert.ok(cancelChop(s).ok);
    }
  }
  assert.equal(s.forestry.ledger.used,0);
  assert.equal(s.forestry.ledger.reserved,0);
});

test('the saved side never switches, even when another side opens up',()=>{
  const t=trees.find(t=>t.id==='camp-regeneration:lookout-edge:5')!;
  const s=createState(trees),[p]=availableFalls(s,t,blockers,trees);
  const seat={id:'seat',...p.retreat,radius:.17};
  Object.assign(s.player,p.stand);
  const blocked=[...blockers,seat];
  const alternative=fellingFootwork(t,p.direction,p.stand,blocked,access)!;
  assert.ok(startChop(s,t,blocked,true).ok);
  assert.equal(s.forestry.active!.side,alternative.side);
  const before=structuredClone(s.forestry);
  assert.equal(activeFallIsClear(s,t,blocked,trees),true);
  assert.equal(activeFallIsClear(s,t,blockers,trees),true);
  const shifted=[...blockers,{...seat,...alternative.retreat}];
  assert.ok(fellingFootwork(t,p.direction,p.stand,shifted,access));
  assert.equal(activeFallIsClear(s,t,shifted,trees),false);
  assert.deepEqual(s.forestry,before);
});

test('a newly occupied midpoint of the retreat blocks the cut even with both endpoints clear',()=>{
  const s=createState(trees);
  const {direction,stand}=proposal;
  Object.assign(s.player,stand);
  assert.ok(startChop(s,tree,blockers,true).ok);
  const {saw,retreat}=fellingFootwork(tree,direction,stand,blockers,access)!;
  const scenery=trees.find(t=>t.role==='scenery' && !t.woodland)!;
  const branch={...scenery,x:(saw.x+retreat.x)/2,z:(saw.z+retreat.z)/2,scale:.24};
  const changed=trees.map(t=>t===scenery ? branch : t);
  const sweep=forestSweep(tree,changed,[]);
  assert.ok(sweep.headroom(saw,saw) && sweep.headroom(retreat,retreat));
  assert.equal(sweep.headroom(saw,retreat),false);
  assert.equal(activeFallIsClear(s,tree,blockers,changed),false);
});

test('a new obstacle under the swing, a moved anchor or a missing saved side cannot be accepted',()=>{
  const s=createState(trees);
  const {direction,stand}=proposal;
  Object.assign(s.player,stand);
  assert.ok(startChop(s,tree,blockers,true).ok);
  const post={...onStem(tree,direction,.75,1.55),id:'new-post',halfX:.04,halfZ:.04};
  assert.ok(fellingSpaceIsClear(tree,stand,[...blockers,post],access));
  assert.equal(forestSweep(tree,trees,[post]).clearance(direction),0);
  assert.equal(activeFallIsClear(s,tree,[...blockers,post],trees),false);
  s.player.x+=.12;
  assert.equal(activeFallIsClear(s,tree,blockers,trees),false);
  Object.assign(s.player,stand);
  delete s.forestry.active!.side;
  assert.equal(activeFallIsClear(s,tree,blockers,trees),false);
});

test('growth into the chosen corridor is detected while the saw is in use',()=>{
  const {direction,stand}=proposal;
  const young=trees.find(t=>t.id==='camp-regeneration:lookout-edge:2')!;
  const grove=trees.map(t=>t===young ? {...t,...onStem(tree,direction,4.4,3.2)} : t);
  const byId=new Map(grove.map(t=>[t.id,t]));
  const s=createState(grove), initial=makeColliders(grove);
  const now=()=>forestryColliders(initial,byId,s.forestry,s.time);
  Object.assign(s.forestry.slots[young.id],{status:'sapling',bornAt:0,maturesAt:300});
  Object.assign(s.player,stand);
  s.time=210;
  assert.ok(availableFalls(s,tree,now(),grove).some(p=>p.stand.x===stand.x && p.stand.z===stand.z));
  assert.ok(startChop(s,tree,now(),true).ok);
  assert.ok(activeFallIsClear(s,tree,now(),grove));
  s.time+=15;
  assert.equal(activeFallIsClear(s,tree,now(),grove),false);
});

test('opening the walking routes preserves every existing stone and its chosen mesh',()=>{
  const previous=trees.map(t=>FORMER_FELLING_PATCHES[t.id] ? {...t,...FORMER_FELLING_PATCHES[t.id]} : t);
  assert.deepEqual(planCampRocks(trees),planCampRocks(previous));
});
