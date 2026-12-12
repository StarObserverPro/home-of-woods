import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CAMERA} from '../src/content/world.ts';
import {OVERLOOK} from '../src/content/camera.ts';
import {FOREST_IDLE as I,FOREST_VIEW as V} from '../src/content/forest-detail.ts';
import {createStarterState} from '../src/domain/state.ts';
import {createFrameWorkQueue} from '../src/scene/frame-work-queue.ts';
import {createForestIdlePrewarm} from '../src/scene/forest-idle-prewarm.ts';
import {createForestMatrixCache} from '../src/scene/forest-matrix-cache.ts';
import {createForestViewPlanner,type ForestViewPlan} from '../src/scene/forest-view-plan.ts';
import {createForestPasses} from '../src/scene/forest-passes.ts';
import {createStreamedForest} from '../src/scene/streamed-forest.ts';
import {updateNavigationForecast} from '../src/scene/camera-forecast.ts';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {makeTrees} from '../src/world/layout.ts';
import {heightAt} from '../src/world/surface.ts';

const sample={active:true,compact:false,elapsedMs:5,frameMs:1000/60};

test('a frame tail never queues a job, steals a busy slice or spends the same grant twice',()=>{
  const queue=createFrameWorkQueue(()=>0);
  let calls=0;
  const attempt=()=>queue.tryIdleStep(.25,()=>{calls++;});
  attempt();
  queue.run({budgetMs:0});attempt();
  queue.run({budgetMs:3,maxSteps:0});attempt();
  queue.enqueue({key:'stream',priority:20,step:()=>true});
  queue.run({budgetMs:3});attempt();
  queue.run({budgetMs:3});queue.enqueue({key:'new',priority:20,step:()=>true});attempt();
  assert.equal(calls,0);
  queue.run({budgetMs:3});queue.run({budgetMs:3});attempt();attempt();
  assert.equal(calls,1);assert.equal(queue.stats().lastSteps,1);
  assert.equal(queue.stats().pending,0);
  queue.run({budgetMs:3});queue.dispose();attempt();assert.equal(calls,1);
});

test('motion cancels the scan, an overloaded frame resets admission and a long step backs off until renewal',()=>{
  let now=0,invocations=0,cost=0;
  const queue=createFrameWorkQueue(()=>now),idle=createForestIdlePrewarm(queue);
  function* scan(){invocations++;while(true)yield 'tree';}
  function frame(input=sample){
    queue.run({budgetMs:3});idle.afterFrame(input,scan,100,()=>{now+=cost;return true;});
  }
  const wait=()=>{for(let i=1;i<I.quietFrames;i++)frame();};
  wait();frame({...sample,elapsedMs:sample.frameMs});wait();
  frame({...sample,frameMs:I.maxFrameMs+1});wait();
  assert.equal(invocations,0);
  frame();assert.equal(idle.stats().admitted,V.prefetchStep);
  frame({...sample,active:false});assert.equal(idle.stats().cancelled,1);
  wait();assert.equal(invocations,1);
  cost=I.desktop.sliceMs+1;frame();
  assert.equal(idle.stats().overruns,1);assert.equal(invocations,2);
  const steps=idle.stats().slices;
  wait();assert.equal(idle.stats().slices,steps);
  cost=0;
  for(let i=0;i<Math.ceil(I.windowMs/sample.frameMs);i++)frame();
  assert.ok(idle.stats().slices>steps);assert.equal(idle.stats().backoff,false);
  queue.dispose();
});

test('idle cache survives a steady view, invalidates on felling or reload and ages out after movement',()=>{
  const state=createStarterState(),trees=makeTrees(state.seed).filter(t=>t.role==='managed');
  const queue=createFrameWorkQueue(()=>0),pool=createForestMatrixCache(trees,queue);
  const ids=trees.map(t=>t.id);
  const plan={currentIDs:new Set<string>(),wantedIDs:new Set<string>(),idleCandidates:function*(){yield* ids;}} as ForestViewPlan;
  const frame=(active:boolean)=>{
    queue.run({budgetMs:1.5});pool.update(plan,state,.1,true);pool.afterFrame({...sample,compact:true,active});
  };
  for(let i=0;i<80;i++)frame(true);
  const warm=pool.stats();assert.equal(warm.hot,I.compact.matrices);assert.equal(warm.idle.prepared,warm.hot);
  state.forestry.slots[ids[0]].status='falling';
  frame(false);assert.equal(pool.get(ids[0]),undefined);
  for(let i=0;i<30;i++)frame(false);
  assert.equal(pool.stats().bytes,0);
  for(let i=0;i<35;i++)frame(true);
  assert.ok(pool.stats().idle.matrices>0);assert.equal(pool.get(ids[0]),undefined);
  state.forestry.slots={...state.forestry.slots};frame(true);
  assert.equal(pool.stats().matrices,0);
  pool.dispose();queue.dispose();assert.equal(queue.stats().pending,0);
});

test('production pull-back consumes idle transforms without changing any parked pass or uploading ahead of view',t=>{
  const state=createStarterState(),trees=makeTrees(state.seed),r=new Resources(),models=new Models(r);
  const forest=models.createForest(trees,true),queue=createFrameWorkQueue(()=>0);
  const passes=createForestPasses(forest,models,r,queue),planner=createForestViewPlanner(passes.batches);
  const stream=createStreamedForest(forest,trees,queue);
  t.after(()=>{passes.dispose();stream.dispose();queue.dispose();models.clear();r.dispose();});
  const {x,z}=state.player,target={x,y:heightAt(x,z)+CAMERA.focusHeight,z};
  const sun=new THREE.OrthographicCamera(-64,64,64,-64,.1,280);
  sun.position.set(x+110,target.y+29,z+21);sun.lookAt(x,target.y,z);
  stream.update(state);
  while(queue.stats().pending)queue.run({budgetMs:3});
  for(const [width,height] of [[1100,760],[390,844]]){
    const compact=width<600,base=new THREE.PerspectiveCamera(40,width/height,.1,3200),camera=base.clone();
    passes.reset();
    const aim=(distance:number,elevation:number)=>{
      updateNavigationForecast(camera,base,{...CAMERA,distance,elevation},target,compact);
      return planner.plan({camera,state,viewport:{width,height},shadowCamera:sun});
    };
    function frame(plan:ForestViewPlan,active:boolean){
      queue.run({budgetMs:compact?1.5:3});
      const ids=passes.update(plan,state,1/60,compact);
      stream.submitColor(ids,passes.matrixFor);
      passes.afterFrame({...sample,active,compact});
      assert.equal(queue.stats().pending,0);
    }
    const ground=aim(CAMERA.distance,CAMERA.elevation);
    frame(ground,false);
    const before=passes.stats(),streamBefore=stream.stats();
    for(let i=0;i<100;i++)frame(ground,true);
    const parked=passes.stats();
    assert.equal(parked.totalMatrixWrites,before.totalMatrixWrites);
    assert.equal(parked.profileChanges,before.profileChanges);
    assert.equal(stream.stats().matrixWrites,streamBefore.matrixWrites);
    assert.ok(parked.residency.idle.matrices>0);
    assert.ok(parked.residency.idle.matrices<=(compact?I.compact:I.desktop).matrices);
    const lift=aim(OVERLOOK.distance,OVERLOOK.maxElevation);
    frame(lift,false);
    const high=passes.stats();
    assert.ok(high.residency.idle.hits>before.residency.idle.hits);
    assert.ok(stream.stats().preparedCopies>streamBefore.preparedCopies);
    assert.equal(high.full+high.profile+high.near+high.directInstances,lift.directIDs.size);
    t.diagnostic(`${width}×${height} CPU replay under granted idle time: ${parked.residency.idle.matrices} parked matrices, `+
      `${high.residency.idle.hits-before.residency.idle.hits} consumed at lift, no parked instance writes`);
    for(let i=0;i<100;i++)frame(ground,true);
    const returned=passes.stats().residency.idle;
    assert.ok(returned.retained>parked.residency.idle.retained);
    assert.equal(returned.matrices,parked.residency.idle.matrices);
  }
});
