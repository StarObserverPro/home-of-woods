import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {makeTrees} from '../src/world/layout.ts';
import {treeVisual} from '../src/world/tree-appearance.ts';
import type {Tree} from '../src/world/layout.ts';
import {createState} from '../src/domain/state.ts';
import {createForestViewPlanner,projectedTreeDiameter} from '../src/scene/forest-view-plan.ts';
import type {ForestViewPlan} from '../src/scene/forest-view-plan.ts';
import {createForestCrownLod} from '../src/scene/forest-crown-lod.ts';
import {treeSolidShadowVertexCount,bindTreeSolidShadowRange} from '../src/scene/tree-shadow-range.ts';
import {createFrameWorkQueue} from '../src/scene/frame-work-queue.ts';
import {createStreamedForest} from '../src/scene/streamed-forest.ts';
import {updateNavigationForecast} from '../src/scene/camera-forecast.ts';
import {outdoorCameraTarget} from '../src/scene/camera-framing.ts';
import {heightAt} from '../src/world/surface.ts';
import {CAMERA} from '../src/content/world.ts';
import {OVERLOOK} from '../src/content/camera.ts';
import {createSkySample,sampleSkyLight} from '../src/scene/lighting/sky-light.ts';
import {snappedShadowPose} from '../src/world/shadow-field.ts';
import {SHADOW_PROFILES} from '../src/content/shadows.ts';

function production() {
  const resources=new Resources(),models=new Models(resources),trees=makeTrees(),forest=models.createForest(trees,true);
  return {resources,models,trees,forest,dispose(){forest.group.clear();models.clear();resources.dispose();}};
}
function demand(mesh:THREE.InstancedMesh,maxProjectedPixels:number):ForestViewPlan {
  return {currentIDs:new Set(),wantedIDs:new Set(),crownDemand:new Map([[mesh,{maxProjectedPixels,visibleTrees:1}]]),
    stats:{sourceCount:1,current:1,wanted:1,forecastOnly:0,direct:1,reflection:0,shadow:0,guard:0}};
}

test('real coarse scenic templates keep exact near wood, all shader attributes and the distant crown colours',t=>{
  const f=production();t.after(()=>f.dispose());
  const local=f.forest.sceneryBatches.filter(batch=>batch.crownLod);
  assert.equal(local.length,9,'the finite current local-scenery roster, not all forest trees');
  const point=new THREE.Vector3(),matrix=new THREE.Matrix4();
  for(const batch of local){
    assert.ok(batch.members.every(tree=>tree.role==='scenery'&&tree.woodland&&!tree.regeneration));
    const lod=batch.crownLod!,far=f.models.treeGeometry(batch.members[0].kind,true,batch.members[0],true);
    const wood=treeSolidShadowVertexCount(lod.near)!,farWood=treeSolidShadowVertexCount(far)!;
    assert.equal(treeSolidShadowVertexCount(lod.coarse),wood);
    assert.ok(lod.coarse.getAttribute('position').count<lod.near.getAttribute('position').count);
    assert.deepEqual(Object.keys(lod.coarse.attributes),Object.keys(lod.near.attributes));
    for(const [name,attribute] of Object.entries(lod.near.attributes)){
      const near=attribute as THREE.BufferAttribute,coarse=lod.coarse.getAttribute(name) as THREE.BufferAttribute;
      assert.equal(coarse.itemSize,near.itemSize);
      assert.deepEqual(coarse.array.subarray(0,wood*near.itemSize),near.array.subarray(0,wood*near.itemSize),`${batch.mesh.name}/${name} wood`);
      assert.ok(coarse.array.every(Number.isFinite));
    }
    for(const name of ['position','normal','color','shadowSolidWeight']){
      const coarse=lod.coarse.getAttribute(name) as THREE.BufferAttribute,distant=far.getAttribute(name) as THREE.BufferAttribute;
      assert.deepEqual(coarse.array.subarray(wood*coarse.itemSize),distant.array.subarray(farWood*distant.itemSize),`${name} far crown`);
    }
    assert.ok((lod.coarse.getAttribute('barkWeight') as THREE.BufferAttribute).array.subarray(wood).every(value=>value===0));
    for(const geometry of [lod.near,lod.coarse]){
      const positions=geometry.getAttribute('position');
      for(let i=0;i<positions.count;i++)assert.ok(lod.bounds.containsPoint(point.fromBufferAttribute(positions,i)),'tier union encloses every local vertex');
      for(let instance=0;instance<batch.members.length;instance++){
        batch.mesh.getMatrixAt(instance,matrix);
        const worldSphere=lod.bounds.clone().applyMatrix4(matrix);
        assert.ok(worldSphere.center.distanceTo(batch.mesh.boundingSphere!.center)+worldSphere.radius<=batch.mesh.boundingSphere!.radius+1e-4);
      }
    }
    const release=bindTreeSolidShadowRange(batch.mesh),range={...batch.mesh.geometry.drawRange};
    const args=[null,null,null,null,batch.mesh.geometry,null,null] as unknown as Parameters<THREE.Mesh['onBeforeShadow']>;
    batch.mesh.onBeforeShadow(...args);assert.equal(batch.mesh.geometry.drawRange.count,wood);batch.mesh.onAfterShadow(...args);
    assert.deepEqual(batch.mesh.geometry.drawRange,range);release();
    batch.mesh.geometry=lod.coarse;const releaseCoarse=bindTreeSolidShadowRange(batch.mesh);
    args[4]=lod.coarse;batch.mesh.onBeforeShadow(...args);assert.equal(lod.coarse.drawRange.count,wood);
    batch.mesh.onAfterShadow(...args);assert.equal(lod.coarse.drawRange.count,Infinity);releaseCoarse();
  }
});

test('projection responds to actual viewport and lens and conservatively handles off-axis and near-plane spheres',()=>{
  const camera=new THREE.PerspectiveCamera(60,2,.1,1000);camera.updateMatrixWorld();
  const sphere=new THREE.Sphere(new THREE.Vector3(0,0,-50),2),viewport={width:1000,height:500};
  const base=projectedTreeDiameter(sphere,camera,viewport);
  assert.equal(projectedTreeDiameter(sphere,camera,{width:2000,height:1000}),base*2);
  camera.zoom=2;camera.updateProjectionMatrix();assert.ok(Math.abs(projectedTreeDiameter(sphere,camera,viewport)-base*2)<1e-9);
  sphere.center.x=45;assert.ok(projectedTreeDiameter(sphere,camera,viewport)>base*2,'off-axis perspective expands the conservative extent');
  sphere.center.set(0,0,-1);assert.equal(projectedTreeDiameter(sphere,camera,viewport),Infinity);
  const orthographic=new THREE.OrthographicCamera(-10,10,5,-5,.1,1000);orthographic.updateMatrixWorld();sphere.center.z=-50;
  assert.equal(projectedTreeDiameter(sphere,orthographic,viewport),200);
});

test('whole-batch hysteresis preserves exact instances, does not churn on idle frames and disposes safely',t=>{
  const f=production();t.after(()=>f.dispose());
  const batch=f.forest.sceneryBatches.find(b=>b.crownLod)!,lod=batch.crownLod!,controller=createForestCrownLod([batch]);
  const material=batch.mesh.material,matrix=batch.mesh.instanceMatrix,version=matrix.version,bytes=Float32Array.from(matrix.array),allocation=f.resources.stats();
  assert.equal(controller.update(demand(batch.mesh,95)),true);assert.equal(batch.mesh.geometry,lod.coarse);
  for(const value of [96,108,127,105,97])assert.equal(controller.update(demand(batch.mesh,value)),false);
  assert.equal(controller.update(demand(batch.mesh,128)),true);assert.equal(batch.mesh.geometry,lod.near);
  for(let i=0;i<40;i++)assert.equal(controller.update(demand(batch.mesh,100)),false);
  assert.equal(controller.stats().switches,2);assert.equal(matrix.version,version);assert.deepEqual(Float32Array.from(matrix.array),bytes);
  assert.equal(batch.mesh.material,material);assert.deepEqual(f.resources.stats(),allocation);
  const disabled=createForestCrownLod([batch],false);assert.equal(disabled.update(demand(batch.mesh,0)),false);assert.equal(batch.mesh.geometry,lod.near);
  disabled.dispose();controller.dispose();f.models.clear();f.resources.dispose();
  assert.equal(controller.stats().batches,0);assert.equal(controller.stats().geometryCapacityTriangles,0);assert.equal(controller.update(demand(batch.mesh,0)),false);
});

test('only the direct view controls crown detail while reflection and shadow remain independent',t=>{
  const geometry=new THREE.SphereGeometry(1,8,6),coarse=geometry.clone();coarse.translate(1,0,0);
  const material=new THREE.MeshStandardMaterial(),mesh=new THREE.InstancedMesh(geometry,material,1);
  geometry.computeBoundingSphere();coarse.computeBoundingSphere();
  const tree:Tree={id:'scenic',individualId:'scenic:g0',generation:0,x:0,z:-10,kind:'pine',role:'scenery',scale:1,variant:0};
  const batch={mesh,members:[tree],crownLod:{near:geometry,coarse,bounds:geometry.boundingSphere!.clone().union(coarse.boundingSphere!)}};
  mesh.castShadow=true;
  const planner=createForestViewPlanner([batch]),viewport={width:800,height:600},view=new THREE.PerspectiveCamera(60,4/3,.1,1000);
  const y=heightAt(tree.x,tree.z);view.position.set(0,y,50);view.lookAt(0,y,-10);view.updateMatrixWorld();
  const baseline=planner.plan({camera:view,viewport,guard:0}),future=view.clone();future.position.z=0;future.lookAt(0,y,-10);future.updateMatrixWorld();
  const forecast=planner.plan({camera:view,forecastCameras:[future],viewport,guard:0});
  assert.equal(forecast.crownDemand.get(mesh)!.maxProjectedPixels,baseline.crownDemand.get(mesh)!.maxProjectedPixels);
  assert.ok(planner.plan({camera:future,viewport,guard:0}).crownDemand.get(mesh)!.maxProjectedPixels>baseline.crownDemand.get(mesh)!.maxProjectedPixels);
  view.position.set(0,0,0);view.lookAt(0,-y,-10);view.updateMatrixWorld();
  const reflected=planner.plan({camera:view,mirrorY:0,viewport,guard:0});assert.ok(reflected.currentIDs.has(tree.id));
  assert.ok(reflected.reflectionIDs.has(tree.id));assert.ok(!reflected.directIDs.has(tree.id));
  assert.equal(reflected.crownDemand.get(mesh)!.maxProjectedPixels,0,'the mirror uses its own profile');
  const shadow=new THREE.OrthographicCamera(-5,5,5,-5,.1,100);shadow.position.set(0,y+30,-10);shadow.lookAt(0,y,-10);shadow.updateMatrixWorld();
  view.position.set(0,y,0);view.lookAt(0,y,1);view.updateMatrixWorld();
  const shadowOnly=planner.plan({camera:view,shadowCamera:shadow,viewport,guard:0});
  assert.ok(shadowOnly.currentIDs.has(tree.id));assert.equal(shadowOnly.crownDemand.get(mesh)!.maxProjectedPixels,0,'wood remains submitted; invisible crown need not lock the tier');
  t.after(()=>{mesh.dispose();geometry.dispose();coarse.dispose();material.dispose();});
});

test('normal maximum overview selects real coarse crowns with conserved tree identities and bounded caches',t=>{
  const f=production(),state=createState(f.trees),queue=createFrameWorkQueue(()=>0),stream=createStreamedForest(f.forest,f.trees,queue);
  const planner=createForestViewPlanner(f.forest.sceneryBatches),controller=createForestCrownLod(f.forest.sceneryBatches);
  t.after(()=>{controller.dispose();stream.dispose();queue.dispose();f.dispose();});
  const drain=()=>{for(let i=0;queue.stats().pending&&i<1000;i++)queue.run({budgetMs:3,maxSteps:12});assert.equal(queue.stats().pending,0);};
  stream.update(state);drain();
  const light=sampleSkyLight(createSkySample(),14,0,0),profile=SHADOW_PROFILES.outdoor;
  const shadow=new THREE.OrthographicCamera(-profile.span/2,profile.span/2,profile.span/2,-profile.span/2,profile.near,profile.far);
  const focus={x:state.player.x,y:heightAt(state.player.x,state.player.z)+CAMERA.focusHeight,z:state.player.z};
  const sun=snappedShadowPose([focus.x,focus.y-CAMERA.focusHeight,focus.z],light.sunDirection.toArray());
  shadow.position.fromArray(sun.position);shadow.lookAt(...sun.target);shadow.updateMatrixWorld();
  const allocation=f.resources.stats(),resident=stream.residencyRevision,selections=[...f.forest.selections.keys()];
  for(const viewport of [{width:1100,height:760},{width:390,height:844}]){
    const camera=new THREE.PerspectiveCamera(40,viewport.width/viewport.height,.1,3200);
    const pose={yaw:CAMERA.yaw,elevation:OVERLOOK.maxElevation,zoom:CAMERA.minZoom,distance:220};
    const target=outdoorCameraTarget(new THREE.Vector3(),focus,pose.elevation,pose.distance);
    updateNavigationForecast(camera,camera,pose,target,viewport.width<600);
    const plan=planner.plan({camera,state,shadowCamera:shadow,viewport,guard:5});
    stream.requestView(plan.wantedIDs);stream.ensureCurrentView(plan.currentIDs);drain();controller.update(plan);
    assert.equal(stream.isViewReady(plan.currentIDs),true);assert.ok(controller.stats().coarseInstances>0);
    assert.ok(controller.stats().savedGeometryCapacityTriangles>20000,'real current forest yields a bounded crown reduction');
    assert.equal(stream.residencyRevision,resident);assert.deepEqual([...f.forest.selections.keys()],selections);
    for(const batch of f.forest.sceneryBatches)if(batch.crownLod&&plan.crownDemand.get(batch.mesh)!.maxProjectedPixels>=128)
      assert.equal(batch.mesh.geometry,batch.crownLod.near,'any large tree keeps the entire shared batch detailed');
    const switches=controller.stats().switches;
    for(let i=0;i<10;i++)controller.update(planner.plan({camera,state,shadowCamera:shadow,viewport,guard:5}));
    assert.equal(controller.stats().switches,switches);assert.deepEqual(f.resources.stats(),allocation);
  }
});

// Reconstruct the old eager caches using the same real roster. The drawable
// coarse templates already exist and their geometry is not altered by this comparison.
test('coarse scenic construction does not retain full distant source and merged buffers',t=>{
  const f=production();t.after(()=>f.dispose());
  const batches=f.forest.sceneryBatches.filter(batch=>batch.crownLod);
  assert.equal(batches.length,9);
  const before=f.resources.geometryBufferBytes(),counts=f.resources.stats();
  const coarse=batches.map(batch=>batch.crownLod!.coarse);
  for(const batch of batches){
    const tree=batch.members[0],key=treeVisual(tree).key+'-true';
    assert.ok(!f.models.shapeTemplates.has(key),'unconsumed distant camp source must not remain cached');
    const far=f.models.treeGeometry(tree.kind,true,tree,true);
    assert.ok(f.models.shapeTemplates.has(key));
    assert.ok(far.getAttribute('position').count>0);
  }
  const eager=f.resources.geometryBufferBytes(),eagerCounts=f.resources.stats();
  assert.equal(eagerCounts.geometries-counts.geometries,batches.length);
  assert.ok(eager-before>2*1024*1024,'removing the nine duplicate sources/merged trees saves material CPU geometry storage');
  assert.deepEqual(batches.map(batch=>batch.crownLod!.coarse),coarse,'reference construction does not replace the drawable coarse template');
  console.log('SCENIC_CROWN_CACHE',JSON.stringify({retainedBytes:before,eagerBytes:eager,savedBytes:eager-before,retainedGeometryCache:counts.geometries,eagerGeometryCache:eagerCounts.geometries}));
});
