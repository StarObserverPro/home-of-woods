// Deterministic CPU replay of the production orbit, projection, demand and matrix
// owners. No mocked render calls or GPU/frame-rate claims come from this route.
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {createStarterState} from '../../src/domain/state.ts';
import {makeTrees} from '../../src/world/layout.ts';
import {heightAt} from '../../src/world/surface.ts';
import {CAMERA} from '../../src/content/world.ts';
import {OVERLOOK} from '../../src/content/camera.ts';
import {createAnchoredOverlook} from '../../src/scene/anchored-overlook.ts';
import {updateNavigationForecast} from '../../src/scene/camera-forecast.ts';
import {createForestViewPlanner} from '../../src/scene/forest-view-plan.ts';
import {createForestPasses} from '../../src/scene/forest-passes.ts';
import {createForestCrownLod} from '../../src/scene/forest-crown-lod.ts';
import {createFrameWorkQueue} from '../../src/scene/frame-work-queue.ts';
import {createStreamedForest} from '../../src/scene/streamed-forest.ts';
import {Models} from '../../src/scene/models.ts';
import {Resources} from '../../src/scene/resources.ts';

const state=createStarterState(),{x,z}=state.player;
const target={x,y:heightAt(x,z)+CAMERA.focusHeight,z},dt=.1;
function ascent(rate){
  const rig=createAnchoredOverlook(rate);
  rig.zoomBy(.01,target);rig.elevate(1,target);
  let frames=0;
  while(rig.pending()&&frames<600){rig.update(1/60,target);frames++;}
  assert.equal(rig.plan().current.distance,220);
  assert.equal(rig.plan().current.elevation,OVERLOOK.maxElevation);
  return frames/60;
}
const data={seed:state.seed,source:'CPU camera, geometry and matrix preparation only',step:dt,
  ascentSeconds:{original:ascent(1),current:ascent(OVERLOOK.revealRateScale)},runs:[]};
for(const [width,height] of [[1100,760],[390,844]]){
  const trees=makeTrees(state.seed),r=new Resources(),models=new Models(r),forest=models.createForest(trees,true);
  const queue=createFrameWorkQueue(),stream=createStreamedForest(forest,trees,queue);
  const passes=createForestPasses(forest,models,r,queue),planner=createForestViewPlanner(passes.batches);
  const crowns=createForestCrownLod(forest.sceneryBatches),rig=createAnchoredOverlook();
  const base=new THREE.PerspectiveCamera(40,width/height,.1,3200),view=base.clone(),future=[base.clone(),base.clone(),base.clone()];
  const sun=new THREE.OrthographicCamera(-64,64,64,-64,.1,280);
  sun.position.set(x+110,target.y+29,z+21);sun.lookAt(x,target.y,z);
  const compact=width<600,work={budgetMs:compact?1.5:3,maxSteps:12};
  const run={width,height,rounds:[],maxPending:0,maxColor:0,maxForecastOnly:0,maxQueueAge:0,
    maxWrites:0,frames:0,gaps:0,stale:0};
  const samples=[];
  function frame(){
    rig.update(dt,target);stream.update(state);queue.run(work);
    updateNavigationForecast(view,base,rig.plan().current,target,compact);
    const forecastCameras=rig.pending()?[.1,.25,.5].map((t,i)=>{
      const forecast=rig.forecast(t,target,()=>target);
      return updateNavigationForecast(future[i],base,forecast.pose,forecast.target,compact);
    }):[];
    const start=performance.now();
    const plan=planner.plan({camera:view,viewport:{width,height},shadowCamera:sun,forecastCameras,forecastGuard:5,state});
    const ids=passes.update(plan,state,dt,compact);stream.submitColor(ids);crowns.update(plan);
    const elapsed=performance.now()-start;
    if(run.frames>=15)samples.push(elapsed);
    const p=passes.stats(),s=stream.stats(),q=queue.stats();
    const visible=p.near+p.full+p.profile+s.sceneryInstances;
    if(visible<plan.directIDs.size)run.gaps++;
    if(visible>plan.directIDs.size)run.stale++;
    run.maxPending=Math.max(run.maxPending,q.pending);run.maxColor=Math.max(run.maxColor,visible);
    run.maxForecastOnly=Math.max(run.maxForecastOnly,plan.stats.forecastOnly);
    run.maxQueueAge=Math.max(run.maxQueueAge,q.oldestFrames);run.maxWrites=Math.max(run.maxWrites,p.matrixWrites+s.frameMatrixWrites);
    assert.ok(q.lastSteps<=work.maxSteps);run.frames++;
    return {instances:visible,passes:p,regularWrites:s.matrixWrites,lodSwitches:crowns.stats().switches};
  }
  function settle(){
    let n=0;while((rig.pending()||queue.stats().pending)&&n++<250)frame();
    assert.ok(!rig.pending()&&!queue.stats().pending);
    let last;for(let i=0;i<16;i++)last=frame();
    return last;
  }
  try{
    for(let i=0;i<25;i++)frame();
    const first=settle();
    for(let round=0;round<3;round++){
      rig.zoomBy(.01,target);rig.elevate(1,target);
      for(let i=0;i<24;i++)frame();
      rig.rotate(1.2);for(let i=0;i<9;i++)frame();rig.rotate(-1.45);
      const high=settle();assert.equal(rig.plan().current.distance,220);
      rig.rotate(.8);for(let i=0;i<10;i++)frame();rig.reset();
      const home=settle();assert.ok(rig.groundReady());
      assert.equal(home.instances,first.instances);assert.equal(home.passes.residency.hot,0);
      assert.equal(home.passes.residency.bytes,first.passes.residency.bytes);
      run.rounds.push({high:high.instances,returned:home.instances,residency:home.passes.residency});
    }
    const still=frame();let last=still;
    for(let i=0;i<60;i++)last=frame();
    assert.equal(last.passes.totalMatrixWrites,still.passes.totalMatrixWrites);
    assert.equal(last.regularWrites,still.regularWrites);
    assert.equal(last.passes.profileChanges,still.passes.profileChanges);
    assert.equal(last.lodSwitches,still.lodSwitches);
    assert.equal(run.gaps+run.stale,0);
    samples.sort((a,b)=>a-b);
    run.warmPlannerMs={p50:samples[Math.floor(samples.length*.5)],p95:samples[Math.floor(samples.length*.95)],max:samples.at(-1)};
    run.stableFrames=60;run.final=last.passes;run.queue=queue.stats();
  }finally{
    passes.dispose();crowns.dispose();stream.dispose();queue.dispose();models.clear();r.dispose();
    run.disposed={matrices:passes.stats().residency.bytes,instances:passes.stats().matrixBytes,pending:queue.stats().pending};
    assert.deepEqual(Object.values(run.disposed),[0,0,0]);
  }
  data.runs.push(run);
}
console.log(JSON.stringify(data,null,2));
