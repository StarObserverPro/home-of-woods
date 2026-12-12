import assert from 'node:assert/strict';
import test from 'node:test';
import {Group,Vector3} from 'three';
import {FORESTRY,FORESTRY_TIMING as timing,forestryDuration} from '../src/content/forestry.ts';
import {CREEK_BRIDGE} from '../src/content/regions.ts';
import {MOVEMENT,type Point} from '../src/content/world.ts';
import {advanceForestry,initialTreeLife,startChop} from '../src/domain/forestry.ts';
import {canWalkSegment} from '../src/domain/navigation.ts';
import {createState} from '../src/domain/state.ts';
import {woodShape} from '../src/domain/woodcraft.ts';
import {createSorting} from '../src/scene/forestry-sort.ts';
import {workPath,workPose} from '../src/scene/forestry-trim.ts';
import {Resources} from '../src/scene/resources.ts';
import {fellingFootwork} from '../src/world/felling-footwork.ts';
import {makeColliders,makeTrees} from '../src/world/layout.ts';
import {heightAt} from '../src/world/surface.ts';
import {treeFootRadius} from '../src/world/tree-dimensions.ts';
import {fellingOptions} from '../src/world/tree-felling-space.ts';

const trees=makeTrees(),blockers=makeColliders(trees),access={openLinks:[CREEK_BRIDGE.id]};
const approved=trees.filter(t=>t.role==='managed'&&!t.retained).map(tree=>({
  tree,options:fellingOptions(tree,blockers,access,trees),
}));
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
const dYaw=(a:number,b:number)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));

test('every approved fall lane has a continuous walk, planted strokes and a clear return',()=>{
  const missing:string[]=[],sides=new Set<number>();
  for(const {tree,options} of approved){
    if(!options.length)missing.push(tree.id);
    for(const {direction:dir,stand,retreat} of options){
      const life={...initialTreeLife(tree),fallDirection:dir};
      const path=workPath(tree,life,stand,blockers,access);
      assert.ok(path,tree.id);
      const {stands}=path;
      sides.add(stands.side);
      for(const points of Object.values(stands.routes)){
        for(let i=1;i<points.length;i++)assert.ok(canWalkSegment(points[i-1],points[i],blockers,access),tree.id);
      }
      const facing=Math.atan2(dir.x,dir.z),pose=(time:number)=>workPose(path,time,facing);
      for(const station of ['notch','saw','limb','buck'] as const){
        const {start,seconds,count}=timing[station];
        for(let stroke=0;stroke<count;stroke++){
          const p=pose(start+seconds*(stroke+.5)/count);
          assert.equal(p.stance,station);
          assert.equal(p.moving,false);
          assert.ok(distance(p,stands[station])<1e-7);
          assert.ok(Math.abs(p.phase-.5)<1e-7);
          assert.ok(p.blade.y>heightAt(p.x,p.z)&&p.blade.y-heightAt(p.x,p.z)<1.7,tree.id);
        }
      }
      assert.ok((stands.notch.x-tree.x)*dir.x+(stands.notch.z-tree.z)*dir.z>1);
      const back=(tree.x-retreat.x)*dir.x+(tree.z-retreat.z)*dir.z;
      const flank=(retreat.z-tree.z)*dir.x-(retreat.x-tree.x)*dir.z;
      assert.ok(back>2&&Math.abs(back-flank*stands.side)<1e-7);
      for(const t of [timing.fall.start,timing.fall.end,timing.settle.end-.001]){
        const p=pose(t);
        assert.equal(p.stance,'wait');
        assert.ok(distance(p,retreat)<1e-7);
        assert.ok(dYaw(p.facing,Math.atan2(tree.x-p.x,tree.z-p.z))<1e-7);
      }
      let prev=pose(0);
      assert.ok(distance(prev,stand)<1e-7);
      const dt=MOVEMENT.fixedStep;
      for(let frame=1;frame<=Math.ceil(forestryDuration/dt);frame++){
        const time=frame*dt,p=pose(time);
        assert.ok(distance(prev,p)<MOVEMENT.speed*dt&&p.walked+1e-7>=prev.walked,tree.id);
        assert.ok(dYaw(p.facing,prev.facing)<Math.PI*3*dt,tree.id);
        assert.ok(distance(tree,p)>treeFootRadius(tree)+MOVEMENT.radius,tree.id);
        prev=p;
      }
      assert.ok(distance(prev,stand)<1e-7&&dYaw(prev.facing,facing)<1e-7);
    }
  }
  assert.deepEqual(missing,[]);
  assert.equal(sides.size,2);
});

test('rolling logs and branch bundles clear the worker during sorting and on the way back',()=>{
  const initial=createState(trees),byId=new Map(trees.map(t=>[t.id,t]));
  initial.workshop.upgrades[CREEK_BRIDGE.id]={level:1,completedPaths:[],investments:[],updatedAt:0};
  const resources=new Resources(),root=new Group(),axis=new Vector3();
  for(const {tree,options} of approved)for(const {stand} of options){
    const state=structuredClone(initial);
    Object.assign(state.player,stand);
    assert.ok(startChop(state,tree,blockers).ok,tree.id);
    state.time=timing.gather.start;
    advanceForestry(state,byId);
    const life=state.forestry.slots[tree.id];
    const path=workPath(tree,life,stand,blockers,access,state.forestry.active!.side)!;
    const log=woodShape(state.inventory.stacks.find(s=>s.itemId==='wood')!);
    const sorting=createSorting(resources,root);
    for(let frame=0;frame<=Math.ceil((forestryDuration-state.time)/MOVEMENT.fixedStep);frame++){
      const time=state.time+frame*MOVEMENT.fixedStep;
      const p=workPose(path,time,state.player.facing);
      const progress=(time-timing.settle.start)/FORESTRY.sortSeconds;
      sorting.pieces(tree,life,progress,state.inventory);
      for(const kind of ['wood','branch']){
        const pile=root.getObjectByName('sorting-'+kind)!;
        for(const piece of pile.children){
          if(piece.name==='pole-lashing'||!piece.visible)continue;
          // Project each moving shaft onto the same X/Z plane as the worker's footprint.
          const half=(kind==='wood'?log.length:piece.scale.y)/2;
          const radius=kind==='wood'?log.radius:piece.scale.x;
          const x=p.x-pile.position.x-piece.position.x,z=p.z-pile.position.z-piece.position.z;
          axis.set(0,1,0).applyQuaternion(piece.quaternion);
          const t=Math.min(half,Math.max(-half,(x*axis.x+z*axis.z)/(axis.x**2+axis.z**2)));
          assert.ok(Math.hypot(x-t*axis.x,z-t*axis.z)>MOVEMENT.radius+radius,tree.id+' '+kind);
        }
      }
    }
    sorting.dispose();
  }
  resources.dispose();
});

test('an obstructed retreat switches flanks before work and the saved choice survives reload',()=>{
  const {tree,options}=approved.find(t=>t.tree.id==='camp-regeneration:lookout-edge:5')!;
  const {direction,stand,retreat}=options[0];
  const fixture={...retreat,id:'table',radius:.17};
  const life={...initialTreeLife(tree),fallDirection:direction};
  const path=workPath(tree,life,stand,[...blockers,fixture],access);
  assert.ok(path);
  const other=path.stands.retreat;
  assert.ok(distance(retreat,other)>4);
  assert.deepEqual(workPath(tree,life,stand,blockers,access,path.stands.side),path);
  const occupied=[...blockers,fixture,{...other,id:'stool',radius:.17}];
  assert.equal(fellingFootwork(tree,direction,stand,occupied,access),null);
});
