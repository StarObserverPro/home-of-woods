import test from 'node:test';
import assert from 'node:assert/strict';
import {startPlayerChop} from '../src/app/player-actions.ts';
import {FELLING_STEPS,FORESTRY_TIMING,forestryDuration} from '../src/content/forestry.ts';
import {CREEK_BRIDGE} from '../src/content/regions.ts';
import {WOODCRAFT} from '../src/content/woodcraft.ts';
import {advanceForestry,cancelChop,canFellTree,forestrySnapshot,volumePoints} from '../src/domain/forestry.ts';
import {createFellingPlanner} from '../src/domain/felling-plan.ts';
import {workstationColliders,furnitureColliders} from '../src/domain/furniture-placement.ts';
import {synchronizeGatheringHosts} from '../src/domain/gathering.ts';
import {seatingColliders} from '../src/domain/housing.ts';
import {canWalkSegment} from '../src/domain/navigation.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {createState} from '../src/domain/state.ts';
import {trailRestColliders} from '../src/domain/trail-rest.ts';
import {transportLocation} from '../src/domain/transport-location.ts';
import {prepareWorldSave,serializeWorldSave} from '../src/domain/world-save.ts';
import {makeTrees,makeColliders,type Collider} from '../src/world/layout.ts';
import {travelAccess} from '../src/world/regions.ts';
import {workStands} from '../src/world/felling-footwork.ts';

const trees=makeTrees(),context=createSaveContext(trees),sites=trees.filter(canFellTree);
const terrain=makeColliders(trees);
const favourite=context.trees.get('camp-regeneration:camp-edge:8')!;
function choose(tree=favourite){
  const s=createState(trees);
  s.selected=tree.id;
  Object.assign(s.player,{x:-26.15,z:.05}); // delivery point beside the log rack
  const blockers:Collider[]=[...terrain,...workstationColliders(),...furnitureColliders(s),...seatingColliders(),...trailRestColliders(),
    {id:WOODCRAFT.id,x:WOODCRAFT.x,z:WOODCRAFT.z,halfX:WOODCRAFT.halfX+.2,halfZ:WOODCRAFT.halfZ+.2}];
  const planner=createFellingPlanner(s,trees,()=>blockers);
  function walk(){
    planner.approach();
    assert.ok(s.route.length,tree.id);
    for(const p of s.route){
      assert.ok(canWalkSegment(s.player,p,blockers,travelAccess(s)),tree.id);
      Object.assign(s.player,p);
    }
    s.route=[];
    assert.ok(planner.read()?.atStand,tree.id);
  }
  return {s,planner,blockers,walk};
}

test('all 22 licensed trees can be reached from the rack, felled on their advertised line and separated into three piles',()=>{
  assert.equal(sites.length,22);
  for(const tree of sites){
    const {s,planner,blockers,walk}=choose(tree);
    if(tree.regionId==='east-woodland'){
      assert.equal(planner.read(),null);
      s.workshop.upgrades[CREEK_BRIDGE.id]={level:1,completedPaths:[],investments:[],updatedAt:0};
    }
    const proposal=planner.read();
    assert.ok(proposal,tree.id);
    assert.equal(planner.confirm(tree,blockers),null);
    walk();
    const approved=planner.confirm(tree,blockers);assert.ok(approved,tree.id);
    assert.equal(startPlayerChop(s,tree,blockers).ok,true,tree.id);
    const life=s.forestry.slots[tree.id],action=s.forestry.active!;
    assert.ok(Math.hypot(life.fallDirection.x-approved.direction.x,life.fallDirection.z-approved.direction.z)<1e-6);
    const route=workStands(tree,approved.direction,approved.stand,action.side!);
    assert.deepEqual(route.retreat,proposal.retreat,tree.id);
    for(const [stage] of FELLING_STEPS){
      const beat=FORESTRY_TIMING[stage];
      s.time=action.startedAt+beat.start+beat.seconds*.5;
      advanceForestry(s,context.trees);
      const snapshot=forestrySnapshot(s,context.trees);
      assert.equal(snapshot.active?.stage,stage);
      assert.equal(snapshot.points.used,s.time<action.startedAt+FORESTRY_TIMING.fall.start?0:volumePoints(tree));
    }
    s.time=action.startedAt+forestryDuration+.001;
    advanceForestry(s,context.trees);
    assert.equal(s.forestry.active,null);assert.equal(life.status,'stump');
    const piles=s.inventory.stacks.map(transportLocation).filter(p=>p?.kind==='ground');
    assert.equal(piles.length,3);
    for(const p of piles){
      assert.ok(p&&p.kind==='ground');
      assert.ok(Math.abs((p.x-tree.x)*approved.direction.z-(p.z-tree.z)*approved.direction.x)<1e-6);
    }
  }
});

test('direction changes require a new stance, and a newly obstructed retreat cannot consume any quota',()=>{
  const {s,planner,blockers,walk}=choose();
  walk();const a=planner.read()!;
  assert.ok(a.count>1);
  const b=planner.cycle()!;
  assert.notDeepEqual(b.stand,a.stand);assert.equal(b.atStand,false);
  walk();
  blockers.push({id:'moved-furniture',...b.retreat,radius:.65});
  assert.equal(planner.confirm(favourite,blockers),null);
  assert.equal(s.forestry.ledger.reserved,0);
  blockers.push({id:'closed-clearing',x:favourite.x,z:favourite.z,radius:12});
  assert.equal(planner.read(),null);
  const snapshot=forestrySnapshot(s,context.trees,undefined,planner.read());
  assert.equal(snapshot.selectedTree?.canChop,false);
  assert.match(snapshot.selectedTree!.reason,/退路/);
});

test('reloading a saw stroke preserves the retreat side, cancellation and exactly one later settlement',async()=>{
  const {s,planner,blockers,walk}=choose();
  walk();assert.ok(planner.confirm(favourite,blockers));
  assert.ok(startPlayerChop(s,favourite,blockers).ok);
  s.time+=FORESTRY_TIMING.saw.start+1.3;advanceForestry(s,context.trees);
  synchronizeGatheringHosts(s,context.registry);
  const restored=await prepareWorldSave(await serializeWorldSave(s,context,{sequence:1,savedAt:s.time}),context);
  assert.equal(restored.decision,'restored');
  const resumed=restored.value;
  assert.deepEqual(resumed.forestry.active,s.forestry.active);
  assert.equal(forestrySnapshot(resumed,context.trees).active?.stage,'saw');
  assert.ok(cancelChop(s).ok);assert.equal(s.forestry.ledger.reserved,0);assert.equal(s.forestry.ledger.used,0);
  resumed.time+=forestryDuration;
  advanceForestry(resumed,context.trees);advanceForestry(resumed,context.trees);
  assert.equal(resumed.forestry.completedActions.length,1);
  assert.equal(resumed.forestry.ledger.used,volumePoints(favourite));
});
