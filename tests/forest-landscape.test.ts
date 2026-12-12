import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createAnchoredOverlook} from '../src/scene/anchored-overlook.ts';
import {createForestViewPlanner} from '../src/scene/forest-view-plan.ts';
import {createForestPasses} from '../src/scene/forest-passes.ts';
import {createForestMatrixCache} from '../src/scene/forest-matrix-cache.ts';
import {createFrameWorkQueue} from '../src/scene/frame-work-queue.ts';
import {createStreamedForest} from '../src/scene/streamed-forest.ts';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {makeTrees} from '../src/world/layout.ts';
import {createState} from '../src/domain/state.ts';
import {OVERLOOK} from '../src/content/camera.ts';
import {createForestLayers,createTerrainFootprint} from '../src/scene/forest-depth-layers.ts';

const viewport={width:1100,height:760};
const home={x:-35,y:23.15,z:2};
test('ground footprint uses the actual lens, reuses steady hits and leaves sky rays open',()=>{
  const camera=new THREE.PerspectiveCamera(60,1.45,.1,240);
  camera.position.set(0,3,12);
  const target=new THREE.Vector3(0,3,0),subject=new THREE.Object3D();
  subject.position.set(0,3,3);
  let probes=0;
  const field=createTerrainFootprint(()=>{probes++;return 0;});
  const focus=field.update(camera,target,subject,.1),first=field.stats();
  assert.ok(first.depths.every(d=>d!==null&&d>0));
  assert.ok(Math.abs(first.depths[1]!-3/(Math.tan(Math.PI/6)*.78))<.04);
  assert.ok(focus>=.84*12&&focus<=1.12*12);
  const count=probes;field.update(camera,target,subject,.1);assert.equal(probes,count);
  camera.lookAt(0,17,0);field.update(camera,target,subject,.1);
  assert.ok(field.stats().depths.every(d=>d===null));
});
test('ordinary pitch, orbit and return keep their rate while deliberate reveal and forecast use one cap',()=>{
  const timelines=[1,OVERLOOK.revealRateScale].map(rate=>{
    const rig=createAnchoredOverlook(rate);rig.elevate(.5,home);rig.update(.1,home);
    const pitch=rig.plan().current.elevation;
    rig.zoomBy(.01,home);rig.elevate(1,home);rig.rotate(.5);
    const prediction=rig.forecast(.5,home,()=>home);
    let frames=0;
    while(rig.pending()&&frames<600){
      rig.update(1/60,home);frames++;
      if(frames===30)assert.deepEqual(rig.plan().current,prediction.pose);
    }
    assert.equal(rig.plan().current.distance,220);assert.equal(rig.plan().current.elevation,OVERLOOK.maxElevation);
    rig.requestFollow();let down=0;while(!rig.groundReady()&&down<600){rig.update(1/60,home);down++;}
    return {frames,pitch,down,yaw:prediction.pose.yaw};
  });
  assert.equal(timelines[0].pitch,timelines[1].pitch);assert.equal(timelines[0].yaw,timelines[1].yaw);
  assert.equal(timelines[0].down,timelines[1].down);
  assert.ok(Math.abs(timelines[1].frames/timelines[0].frames-1/OVERLOOK.revealRateScale)<.005);
});

test('two visible depth layers are chosen per horizontal sector, a third aligned tree stays outside',()=>{
  const camera=new THREE.PerspectiveCamera(60,1,.1,200);camera.updateMatrixWorld();
  const layers=createForestLayers(camera);
  for(const [id,x,z] of [['back',0,-30],['edge',-10,-20],['front',0,-7],['second',0,-16],['pair',.1,-8]] as const){
    const root=new THREE.Vector3(x,0,z);layers.add(id,new THREE.Sphere(root,2),root,1);
  }
  const {first,second}=layers.resolve();
  assert.deepEqual(first,new Set(['front','pair','edge']));assert.deepEqual(second,new Set(['second']));
});

test('a predicted turn only prepares CPU matrices, a return reuses them, changed and expired trees are retired',()=>{
  const trees=makeTrees().filter(t=>t.role==='managed').slice(0,5),state=createState(trees);
  const queue=createFrameWorkQueue(()=>0),pool=createForestMatrixCache(trees,queue);
  const ids=trees.map(t=>t.id),empty=new Set<string>();
  const plan=(currentIDs:Set<string>,wantedIDs=currentIDs)=>({currentIDs,wantedIDs} as ReturnType<ReturnType<typeof createForestViewPlanner>['plan']>);
  pool.update(plan(empty,new Set(ids)),state,0,false);assert.equal(pool.stats().matrices,0);
  queue.run({budgetMs:3});assert.equal(pool.stats().prepared,ids.length);
  const old=pool.get(ids[0]);assert.ok(old);pool.update(plan(new Set(ids)),state,.1,false);
  assert.equal(pool.get(ids[0]),old);assert.equal(pool.stats().hotHits,ids.length);
  state.forestry.slots[ids[0]].status='falling';pool.update(plan(empty),state,.1,false);
  assert.equal(pool.get(ids[0]),undefined);assert.equal(pool.stats().hot,ids.length-1);
  for(let i=0;i<20;i++)pool.update(plan(empty),state,.1,false);
  assert.equal(pool.stats().bytes,0);
  pool.update(plan(empty,new Set(ids.slice(1))),state,.1,false);pool.reset();
  assert.equal(queue.stats().pending,0);pool.dispose();queue.dispose();
});

test('standing trees use one color tier, shadow and mirror lists never leak, and stationary views stop uploading',t=>{
  const trees=makeTrees(),state=createState(trees),r=new Resources(),models=new Models(r);
  const forest=models.createForest(trees,true),queue=createFrameWorkQueue(()=>0),stream=createStreamedForest(forest,trees,queue);
  const passes=createForestPasses(forest,models,r,queue),planner=createForestViewPlanner(passes.batches);
  t.after(()=>{passes.dispose();stream.dispose();queue.dispose();models.clear();r.dispose();});
  stream.update(state);while(queue.stats().pending)queue.run({budgetMs:3,maxSteps:12});
  const view=new THREE.PerspectiveCamera(70,1100/760,.1,3000),shadow=new THREE.OrthographicCamera(-65,65,65,-65,.1,200);
  shadow.position.set(-35,100,5);shadow.lookAt(-35,0,5);
  view.position.set(-58,150,181);view.lookAt(home.x,home.y,home.z);
  const plan=planner.plan({camera:view,viewport,state,mirrorY:1.35,shadowCamera:shadow});
  assert.ok(plan.shadowIDs.size>0&&plan.reflectionIDs.size>0);
  const apply=()=>{stream.update(state);const color=passes.update(plan,state,.02,false);stream.submitColor(color);};
  apply();
  const first=passes.stats(),submitted=stream.stats();
  assert.ok(first.profile>100);assert.equal(first.profile+first.near+first.full+first.directInstances,plan.directIDs.size);
  assert.equal(first.mirror,plan.reflectionIDs.size);
  assert.ok(first.profileBytes>0&&first.matrixBytes>0);
  for(let i=0;i<60;i++)apply();
  assert.equal(passes.stats().totalMatrixWrites,first.totalMatrixWrites);
  assert.equal(stream.stats().matrixWrites,submitted.matrixWrites);assert.equal(passes.stats().profileChanges,first.profileChanges);
  const saved=forest.group.children.map(c=>c.visible);
  passes.beginDraw();
  assert.ok(forest.sceneryBatches.every(b=>!b.mesh.castShadow));
  const caster=passes.batches.find(b=>b.caster.mesh.visible)!.caster;
  assert.equal(caster.mesh.count,0);Reflect.apply(caster.mesh.onBeforeShadow,caster.mesh,[]);
  assert.ok(caster.mesh.count>0);Reflect.apply(caster.mesh.onAfterShadow,caster.mesh,[]);assert.equal(caster.mesh.count,0);
  passes.reflectionHooks.before();
  assert.equal(forest.group.getObjectByName('camp-water-profiles')!.visible,true);
  assert.ok(forest.sceneryBatches.every(b=>!b.mesh.visible));passes.reflectionHooks.after();passes.endDraw();
  assert.deepEqual(forest.group.children.map(c=>c.visible),saved);
  const active=trees.find(t=>t.role==='managed'&&plan.directIDs.has(t.id))!;
  state.forestry.slots[active.id].status='stump';
  const cut=planner.plan({camera:view,state,viewport,mirrorY:1.35,shadowCamera:shadow});
  assert.ok(!cut.wantedIDs.has(active.id));
  stream.submitColor(passes.update(cut,state,.1,false));
  assert.ok(passes.stats().residency.invalidations>0);
  const life=state.forestry.slots[active.id];
  for(const offset of [0,145,0]){
    state.player.x=active.x+offset;state.player.z=active.z;
    stream.update(state);
    while(queue.stats().pending)queue.run({budgetMs:3,maxSteps:12});
    const frame=planner.plan({camera:view,state,viewport,mirrorY:1.35,shadowCamera:shadow,forecastCameras:[view]});
    stream.submitColor(passes.update(frame,state,.1,false));
    assert.equal(state.forestry.slots[active.id],life,'streaming never replaces the cut tree slot');
    assert.equal(life.status,'stump');
    assert.equal(forest.selections.has(active.id),offset===0,'the selectable tree returns with its chunk');
    for(const ids of [frame.directIDs,frame.shadowIDs,frame.reflectionIDs,frame.wantedIDs])
      assert.ok(!ids.has(active.id),'a stump must not restore a live crown in any pass');
  }
  passes.dispose();assert.equal(passes.stats().residency.bytes,0);assert.equal(passes.stats().matrixBytes,0);
});
