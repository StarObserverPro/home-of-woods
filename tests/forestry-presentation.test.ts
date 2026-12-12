import { inventoryCount } from '../src/domain/inventory.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {createForestryPresentation} from '../src/scene/forestry-presentation.ts';
import {createState} from '../src/domain/state.ts';
import {startChop,advanceForestry,chopRange} from '../src/domain/forestry.ts';
import {FORESTRY,FORESTRY_TIMING as timing} from '../src/content/forestry.ts';
import {createHaulPresentation} from '../src/scene/haul-presentation.ts';
import {CHARACTER} from '../src/content/characters.ts';
import {trimBeat,crosscutBeat,workTargets} from '../src/scene/forestry-trim.ts';
import type {Tree} from '../src/world/layout.ts';
import {makeColliders,makeTrees} from '../src/world/layout.ts';
import {heightAt} from '../src/world/surface.ts';
import {fellingOptions,fellingStandCandidates,fellingSpaceIsClear} from '../src/world/tree-felling-space.ts';
import {canStand} from '../src/domain/navigation.ts';
import {CLOSED_ACCESS} from '../src/world/regions.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {serializeWorldSave,prepareWorldSave} from '../src/domain/world-save.ts';
import {synchronizeGatheringHosts} from '../src/domain/gathering.ts';
import {localCharacterModels} from './local-character-fixture.ts';

test('production tree GLBs tip after commit, preserve a pickable stump and never settle state',async()=>{
  const resources=new Resources(),models=new Models(resources),loader=new GLTFLoader();
  for(const name of ['pine','broadleaf']){
    const bytes=await readFile(new URL(`../public/assets/m0/${name}.glb`,import.meta.url));
    const gltf=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer,'');
    gltf.scene.traverse(o=>{if(o instanceof THREE.Mesh){resources.own(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])resources.own(m);}});
    models.templates.set(name,gltf.scene);
  }
  const trees:Tree[]=[{id:'test-pine',individualId:'test-pine:g0',generation:0,x:-35,z:15,kind:'pine',scale:1.1,variant:.2,role:'managed'},
    {id:'test-leaf',individualId:'test-leaf:g0',generation:0,x:-49,z:15,kind:'broadleaf',scale:1.1,variant:.2,role:'managed'}];
  const forest=models.createForest(trees);
  const presenter=createForestryPresentation({models,resources,forestGroup:forest.group,trees,selections:forest.selections});
  const state=createState(trees),byId=new Map(trees.map(t=>[t.id,t])),tree=trees[0],root=forest.selections.get(tree.id)!;
  state.player.x=tree.x+chopRange(tree)-.1;state.player.z=tree.z;state.selected=tree.id;
  presenter.update(state);const original=root.quaternion.clone(),allocations=resources.stats();
  assert.equal(startChop(state,tree).ok,true);state.time=1.4;advanceForestry(state,byId);
  // Axe visibility, real shoulder deformation, contact limits and cancellation are in character-contact.test.ts.
  presenter.update(state);
  const parts=root.userData.actionTree;
  const fixedStump=parts.root.position.clone();
  const unchanged=JSON.stringify(state);
  for(let i=0;i<100;i++)presenter.update(state);
  assert.equal(JSON.stringify(state),unchanged,'animation does not mutate state or create rewards');assert.deepEqual(resources.stats(),allocations,'fixed shared allocations');
  const collar=parts.root.getObjectByName('cut-collar');
  const ring=parts.root.getObjectByName('upper-cut-ring').geometry.getAttribute('position') as THREE.BufferAttribute;
  const gap=(side:number)=>{
    let opening=0;
    for(let i=0;i<ring.count;i++)if(side*ring.getX(i)>0&&ring.getY(i)<1.1)opening=Math.max(opening,ring.getY(i)-.88);
    return opening;
  };
  const check=(time:number)=>{
    state.time=time;advanceForestry(state,byId);presenter.update(state);
    assert.ok(Number.isFinite(parts.upper.quaternion.w));
  };
  const period=timing.notch.seconds/timing.notch.count;
  const firstHit=timing.notch.start+period*CHARACTER.strikePhase;
  check(firstHit-.01);assert.ok(collar.visible&&gap(1)<.001&&gap(-1)<.001);
  let last=0;
  for(let i=0;i<timing.notch.count;i++){
    check(firstHit+period*i+.12);
    assert.ok(!collar.visible&&gap(1)>last&&gap(-1)<.001,'each axe contact widens the face alone');
    last=gap(1);
    check(firstHit+period*i+.4);assert.equal(gap(1),last,'the notch holds while the axe is raised');
  }
  check(timing.saw.start);assert.equal(gap(1),last);assert.ok(gap(-1)<.001);
  check(timing.saw.start+timing.saw.seconds*.51);
  assert.ok(gap(-1)>.035&&gap(1)===last,'the back cut advances independently from the other side');
  state.time=FORESTRY.chopSeconds+.7;advanceForestry(state,byId);presenter.update(state);
  assert.ok(parts.upper.quaternion.angleTo(original)>.1,'upper tree rotates about cut hinge');assert.equal(root.visible,false);assert.deepEqual(parts.root.position,fixedStump,'root stump remains fixed');
  assert.ok(!presenter.getPickTargets().includes(root));
  const wood=inventoryCount(state.inventory,'wood');for(let i=0;i<50;i++)presenter.update(state);assert.equal(inventoryCount(state.inventory,'wood'),wood);
  const haul=createHaulPresentation(resources,models);
  const landed=FORESTRY.chopSeconds+FORESTRY.impactSeconds;
  function sample(progress:number,reduced=false){
    state.time=landed+FORESTRY.sortSeconds*progress;advanceForestry(state,byId);
    const before=JSON.stringify(state);
    presenter.update(state,reduced);haul.update(state.inventory,undefined,undefined,state.forestry.active?.id);
    assert.equal(JSON.stringify(state),before,'the world and all inventory revisions are read-only during presentation');
  }
  sample(0);
  assert.equal(state.forestry.slots[tree.id].status,'stump');assert.equal(state.forestry.active?.phase,'sorting');
  assert.equal(parts.upper.visible,true,'committed stump retains the landed upper tree briefly');
  assert.ok(parts.upper.quaternion.angleTo(new THREE.Quaternion())>1,'resting upper tree keeps its final fallen pose');
  assert.ok(!presenter.getPickTargets().includes(root),'visible fallen tree is never pickable');
  assert.ok(presenter.getPickTargets().some(o=>o.name===tree.id&&o.userData.forestryRole==='stump'));
  const chips=forest.group.getObjectByName('forestry-hit-chips') as THREE.InstancedMesh;
  assert.equal(chips.visible,true,'landing reuses the existing chip pool');
  const landedState=JSON.stringify(state),landedPose=parts.upper.quaternion.clone(),landedResources=resources.stats();
  for(let i=0;i<100;i++)presenter.update(state);
  assert.equal(JSON.stringify(state),landedState,'landing rest and scatter never mutate gameplay state');
  assert.deepEqual(resources.stats(),landedResources,'a paused landing allocates no more resources');
  presenter.update(state,true);assert.equal(chips.visible,false,'reduced motion omits landing scatter');assert.equal(parts.upper.visible,true);
  sample(trimBeat-.025);assert.equal(parts.upper.visible,true);
  assert.ok(parts.upper.quaternion.angleTo(landedPose)<1e-7,'the landed tree holds until the first strike');
  assert.equal(chips.visible,false);assert.equal(haul.stats().hits,0,'no pickup while the raw tree is visible');
  const sprays=parts.crown.children as THREE.Mesh[];
  const shape=()=>sprays.map(mesh=>Array.from(mesh.geometry.getAttribute('position').array));
  const intact=shape();
  sample(trimBeat+.21/FORESTRY.sortSeconds);
  assert.equal(chips.visible,true);
  const first=shape();
  assert.ok(first.some((vertices,i)=>vertices.some((x,j)=>Math.abs(x-intact[i][j])>.02)),'the first strike peels part of the canopy');
  assert.ok(parts.crown.scale.equals(new THREE.Vector3(1,1,1))&&sprays.some(mesh=>mesh.visible),'remaining pads retain their own size');
  const brush=forest.group.getObjectByName('forestry-brush')!;assert.ok(brush);
  const sorting=forest.group.getObjectByName('forestry-sorting')!;
  const logs=sorting.getObjectByName('sorting-wood')!,poles=sorting.getObjectByName('sorting-branch')!;
  const scrap=sorting.getObjectByName('sorting-scrap-fuel')!;
  assert.equal(logs.children.length,wood);assert.equal(logs.children[0].visible,false);
  assert.equal(poles.children[0].visible,true);assert.equal(scrap.children[0].visible,false);
  const brushStems=brush.children[0] as THREE.InstancedMesh;
  const fallenBrush=brushStems.count;
  sample(trimBeat+1.45/FORESTRY.sortSeconds);
  assert.ok(brushStems.count>fallenBrush&&parts.upper.visible,'the second hit releases more brush while the top remains');
  const kerf=sorting.getObjectByName('buck-kerf') as THREE.InstancedMesh;
  sample(crosscutBeat-timing.buck.seconds*.48/FORESTRY.sortSeconds);
  const halfCut=kerf.count;assert.ok(kerf.visible&&halfCut>0&&chips.visible);
  const station=workTargets(tree,state.forestry.slots[tree.id].fallDirection).buck;
  assert.ok(kerf.position.distanceTo(new THREE.Vector3(station.x,station.y-station.radius,station.z))<1e-7);
  sample(crosscutBeat-.015);
  assert.ok(kerf.visible&&kerf.count>halfCut,'the kerf extends down the log with the saw');
  assert.equal(parts.upper.visible,false,'the bare logs replace the original uncut bole');
  assert.equal(logs.children[0].visible,true);assert.equal(scrap.children[0].visible,false);
  sample(crosscutBeat+.03);assert.equal(scrap.children[0].visible,true);assert.equal(kerf.visible,false);assert.equal(chips.visible,false);
  assert.equal(haul.stats().batches,0,'a single presenter owns the lot');
  sample(.99);assert.equal(chips.visible,false);
  const positions=(parent:THREE.Group)=>{
    parent.updateMatrixWorld(true);const result:number[][]=[];
    parent.traverseVisible(o=>{
      if(o instanceof THREE.Mesh&&(Array.isArray(o.material)?o.material.some(m=>m.visible):o.material.visible))
        result.push(o.matrixWorld.toArray());
    });
    return result;
  };
  const expected=positions(sorting as THREE.Group),settled=resources.stats();
  for(let i=0;i<8;i++)sample(.99);
  assert.deepEqual(settled,resources.stats());assert.deepEqual(positions(sorting as THREE.Group),expected);
  sample(.99,true);assert.equal(chips.visible,false);assert.deepEqual(positions(sorting as THREE.Group),expected);
  sample(1.01);assert.equal(state.forestry.active,null);assert.equal(haul.stats().hits,3);
  assert.equal(forest.group.getObjectByName('forestry-sorting'),undefined,'the admitted piles take over without a ghost duplicate');
  assert.deepEqual(positions(haul.group),expected,'every settled piece and lashing occupies the exact pickup transform');
  assert.equal(forest.group.getObjectByName('forestry-brush'),brush,'leaves remain as scenery');
  assert.equal(inventoryCount(state.inventory,'wood'),wood);haul.dispose();
  assert.ok(!presenter.getPickTargets().includes(root));
  assert.ok(presenter.getPickTargets().some(o=>o.name===tree.id&&o.userData.forestryRole==='stump'));
  state.time=state.forestry.slots[tree.id].regrowAt!+.01;advanceForestry(state,byId);presenter.update(state);
  assert.equal(forest.group.getObjectByName('forestry-brush'),undefined);
  assert.equal(root.visible,true);assert.ok(root.scale.x<tree.scale*.3);assert.ok(presenter.getPickTargets().includes(root));
  const shared=new Set<THREE.BufferGeometry|THREE.Material>();
  forest.group.traverse(o=>{if(o instanceof THREE.Mesh){shared.add(o.geometry);for(const material of Array.isArray(o.material)?o.material:[o.material])shared.add(material);}});
  const releases=new Map([...shared].map(resource=>[resource,0]));
  for(const resource of shared)resource.addEventListener('dispose',()=>releases.set(resource,releases.get(resource)!+1));
  let poolReleases=0;chips.addEventListener('dispose',()=>poolReleases++);
  presenter.dispose();presenter.dispose();assert.equal(forest.group.getObjectByName('forestry-hit-chips'),undefined);
  assert.equal(poolReleases,1);assert.ok([...releases.values()].every(count=>count===0),'adapter does not release shared geometry or materials');
  resources.dispose();resources.dispose();assert.ok([...releases.values()].every(count=>count===1),'shared owner releases each observed resource exactly once');
  assert.deepEqual(resources.stats(),{geometries:0,materials:0,extras:0,disposed:true});
});

test('a one-log pole rests on the slope and keeps the small end attached until bucking completes',()=>{
  const trees=makeTrees(),blockers=makeColliders(trees);
  const tree=trees.find(t=>t.id==='camp-regeneration:camp-edge:8')!;
  const option=fellingOptions(tree,blockers,CLOSED_ACCESS,trees)[0];assert.ok(option);
  const resources=new Resources(),models=new Models(resources),forest=models.createForest([tree]);
  const presenter=createForestryPresentation({models,resources,forestGroup:forest.group,trees:[tree],selections:forest.selections});
  const state=createState([tree]),byId=new Map([[tree.id,tree]]);
  state.selected=tree.id;Object.assign(state.player,option.stand);
  assert.ok(startChop(state,tree,blockers).ok);
  const sample=(time:number)=>{
    state.time=time;advanceForestry(state,byId);presenter.update(state);
    forest.group.updateMatrixWorld(true);
  };
  sample(timing.limb.start);
  assert.equal(inventoryCount(state.inventory,'wood'),1);
  const parts=forest.selections.get(tree.id)!.userData.actionTree;
  const bole=parts.upper.getObjectByName('exposed-bole') as THREE.Mesh;
  const p=workTargets(tree,option.direction).limb;
  const ray=new THREE.Raycaster(new THREE.Vector3(p.x,p.y+1,p.z),new THREE.Vector3(0,-1,0));
  const contact=ray.intersectObject(bole,false)[0].point;
  assert.ok(Math.abs(parts.limbY-contact.y)<1e-5,'the cutting height comes from the actual tapered stem');
  const positions=bole.geometry.getAttribute('position'),point=new THREE.Vector3();
  let clearance=Infinity;
  for(let i=0;i<positions.count;i++){
    point.fromBufferAttribute(positions,i).applyMatrix4(bole.matrixWorld);
    clearance=Math.min(clearance,point.y-heightAt(point.x,point.z));
  }
  assert.ok(clearance>0&&clearance<.035,'the bole rests just clear of the ground');
  sample(timing.buck.start+timing.buck.seconds*.7);
  const kerf=forest.group.getObjectByName('buck-kerf') as THREE.InstancedMesh;
  const log=forest.group.getObjectByName('camp-haul-log')!;
  const pole=forest.group.getObjectByName('ground-trimmed-pole')!;
  for(const segment of [log,pole]){
    assert.ok(segment.visible);
    const gap=(y:number)=>new THREE.Vector3(0,y,0).applyMatrix4(segment.matrixWorld).distanceTo(kerf.position);
    assert.ok(Math.min(gap(.5),gap(-.5))<1e-5,'both cross sections meet at the blade centre');
  }
  let disposed=0;kerf.addEventListener('dispose',()=>disposed++);
  sample(timing.gather.end+.01);
  assert.equal(kerf.visible,false);assert.ok(pole.scale.y<log.scale.y);
  sample(timing.return.end+.01);presenter.dispose();
  assert.equal(disposed,1,'the temporary kerf releases exactly one instance buffer');
  resources.dispose();
});

test('a saved crosscut restores the same J01 stance, fallen axis and three piles before the pickup handoff',async()=>{
  const trees=makeTrees(),blockers=makeColliders(trees),ctx=createSaveContext(trees);
  const tree=trees.find(t=>t.id==='tree-slot-r3-hero-0')!;
  const stand=fellingStandCandidates(tree,.74).find(p=>canStand(p,blockers)&&fellingSpaceIsClear(tree,p,blockers,CLOSED_ACCESS));
  assert.ok(stand);
  const state=createState(trees);Object.assign(state.player,stand);state.selected=tree.id;
  assert.ok(startChop(state,tree,blockers).ok);
  const {resources,models}=await localCharacterModels();
  const landed=FORESTRY.chopSeconds+FORESTRY.impactSeconds;
  function view(){
    const forest=models.createForest([tree]);
    const presenter=createForestryPresentation({models,resources,forestGroup:forest.group,trees:[tree],selections:forest.selections});
    const actor=createCharacters(resources,models,trees,forest.selections,()=>undefined);
    return {
      pose(world:typeof state){
        const before=JSON.stringify(world);
        presenter.update(world);actor.update(world);actor.present(world.time,false,false);
        assert.equal(JSON.stringify(world),before);
        const action=forest.selections.get(tree.id)!.userData.actionTree;
        const pieces=forest.group.getObjectByName('forestry-sorting'),placements:number[][]=[];
        pieces?.updateMatrixWorld(true);
        pieces?.traverseVisible(o=>{if(o instanceof THREE.Mesh)placements.push(o.matrixWorld.toArray());});
        return {standing:actor.player.position.toArray(),facing:actor.player.rotation.y,upper:action.upper.visible,
          axis:action.upper.quaternion.toArray(),mode:actor.stats().mode,impact:actor.getImpact()?.point.toArray(),
          grip:actor.stats().forestryWork?.gripGap,placements};
      },
      dispose(){presenter.dispose();actor.dispose();},
    };
  }
  const uninterrupted=view();
  for(const progress of [0,.19,trimBeat,crosscutBeat-timing.buck.seconds*.48/FORESTRY.sortSeconds]){
    state.time=landed+FORESTRY.sortSeconds*progress;
    advanceForestry(state,ctx.trees);synchronizeGatheringHosts(state,ctx.registry);
    if(progress<=trimBeat)uninterrupted.pose(state);
  }
  const original=uninterrupted.pose(state);
  assert.equal(original.mode,'saw');assert.ok(original.impact);assert.ok((original.grip??Infinity)<.02);
  assert.equal(original.upper,false);assert.ok(original.placements.length>=3);
  const raw=await serializeWorldSave(state,ctx,{sequence:1,savedAt:state.time});
  uninterrupted.dispose();
  const loaded=await prepareWorldSave(raw,ctx);assert.equal(loaded.decision,'restored');
  const world=loaded.value;assert.equal(world.forestry.active?.phase,'sorting');
  assert.deepEqual(world.forestry.slots[tree.id].fallDirection,state.forestry.slots[tree.id].fallDirection);
  const resumed=view();
  const {impact,...pose}=resumed.pose(world),{impact:expectedImpact,...expectedPose}=original;
  assert.deepEqual(pose,expectedPose,'reload recreates the work pose without waiting for an animation event');
  assert.ok(impact&&impact.every((n,i)=>Math.abs(n-expectedImpact[i])<1e-7),'the same cut point survives matrix roundoff');
  world.time=FORESTRY.chopSeconds+FORESTRY.fallSeconds+.01;advanceForestry(world,ctx.trees);
  const done=resumed.pose(world);
  assert.equal(done.mode,'idle');assert.equal(done.placements.length,0);
  assert.deepEqual([done.standing[0],done.standing[2]],[stand.x,stand.z]);
  assert.deepEqual(world.inventory.stacks,state.inventory.stacks);
  assert.deepEqual(world.forestry.ledger,state.forestry.ledger);
  resumed.dispose();resources.dispose();
});
