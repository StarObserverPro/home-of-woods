import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {boughAnchors,createBoughProjection,type BoughSource,type BoughFrame} from '../src/scene/bough-projection.ts';
import {mergeTreeGeometry} from '../src/scene/tree-shadow-range.ts';
import {createForestViewPlanner} from '../src/scene/forest-view-plan.ts';
import {heightAt} from '../src/world/surface.ts';

function triangle(x:number,wood:boolean){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute([x,0,0,x-.1,.1,0,x-.1,.1,.1],3));
  g.setAttribute('shadowSolidWeight',new THREE.Float32BufferAttribute(Array(3).fill(+wood),1));
  return g;
}
const geometry=mergeTreeGeometry([triangle(1,false),triangle(100,true)]);
function source(x=0,y=0,z=-2,id='one'):BoughSource{
  return {tree:{id,individualId:id,generation:0,kind:'pine',role:'managed',variant:.13,scale:1,x:x-1,z},
    matrix:new THREE.Matrix4().makeTranslation(x-1,y,z),geometry};
}
function frame():BoughFrame{
  const camera=new THREE.PerspectiveCamera(65,1.6,.1,300);
  camera.updateMatrixWorld();
  return {camera,subject:new THREE.Vector3(0,0,-14),sun:new THREE.Vector3(0,0,-1),
    time:0,dt:.05,wind:.25,night:0,cloud:0,compact:false,reducedMotion:false};
}
test('anchors come from real crown vertices only, cached by the shared packed template',()=>{
  const a=boughAnchors(geometry);
  assert.equal(a.length,1);assert.deepEqual(a[0].root.toArray(),[1,0,0]);
  assert.equal(boughAnchors(geometry),a);
  assert.deepEqual(boughAnchors(mergeTreeGeometry([triangle(2,true)])),[]);
  assert.deepEqual(boughAnchors(new THREE.BoxGeometry()),[]);
});
test('the eye, depth, frustum and subject gate the effect; no current tree means no afterimage',()=>{
  const f=frame(),p=createBoughProjection();
  assert.equal(p.project([source()],f).length,1);
  for(const s of [source(0,0,2),source(0,0,-.1),source(9,0,-2),source(0,0,-6.1)])
    assert.equal(p.project([s],f).length,0);
  f.subject.z=-1.8;assert.equal(p.project([source()],f).length,0);
  f.subject.z=-70;assert.equal(p.project([source()],f).length,0);
  f.subject.z=-14;assert.equal(p.project([source()],f).length,1);
  assert.equal(p.project([],f).length,0);
});
test('a side step, stop and reversal preserve the projected branch and its variant',()=>{
  const f=frame(),p=createBoughProjection(),s=source();
  const first=p.project([s],f)[0];
  f.camera.position.x=.4;f.camera.updateMatrixWorld();
  const step=p.project([s],f)[0];
  assert.ok(step.x<first.x);assert.ok(p.activity()>.5);
  for(let i=0;i<15;i++)p.project([s],f);
  assert.ok(p.activity()<.01);
  f.camera.position.x=0;f.camera.updateMatrixWorld();
  const back=p.project([s],f)[0];
  for(const k of ['x','y','key','column','dx','dy','z'] as const)assert.equal(back[k],first[k]);
  f.reducedMotion=true;const still=p.project([s],f)[0];
  f.time=11;assert.equal(still.dy,p.project([s],f)[0].dy);assert.equal(p.activity(),0);
  f.camera.position.x=10;f.camera.updateMatrixWorld();
  assert.equal(p.project([source(10)],f).length,1);assert.equal(p.activity(),0);
});
test('daylight smoothly selects the three lighting rows, close defocus increases and broadleaf columns differ',()=>{
  const p=createBoughProjection(),f=frame(),s=source();
  const back=p.project([s],f)[0];assert.equal(back.light,2);assert.ok(back.column<6);
  f.sun.set(1,0,0);assert.equal(p.project([s],f)[0].light,1);
  f.sun.set(0,0,1);assert.equal(p.project([s],f)[0].light,0);
  f.sun.set(0,0,-1);f.cloud=1;assert.ok(p.project([s],f)[0].light<1);
  f.night=1;assert.equal(p.project([s],f)[0].light,0);
  const distant=source(0,0,-4);distant.tree.kind='broadleaf';
  const far=p.project([distant],f)[0];
  assert.ok(far.blur<back.blur&&far.opacity<back.opacity&&far.column>=6);
});
test('limit projected coverage on desktop and narrow screens without stacking identical leaves',()=>{
  const p=createBoughProjection(),f=frame();
  const trees=[source(-1.6,-1,-2,'a'),source(1.2,-1,-2,'b'),source(-1.6,1,-2,'c'),source(1.2,1,-2,'d')];
  assert.equal(p.project(trees,f).length,3);f.compact=true;
  assert.equal(p.project(trees,f).length,2);
  assert.equal(p.project([source(),source(0,0,-2,'copy')],f).length,1);
});
test('only the current colour view admits nearby sources, never forecast-only, occluded, or distant trees',()=>{
  const {camera}=frame(),y=heightAt(0,-2);
  camera.position.y=y;camera.updateMatrixWorld();
  const future=camera.clone();future.rotation.y=Math.PI;future.updateMatrixWorld();
  const trees=[source(0,0,-2,'near'),source(0,0,-40,'far'),source(0,0,5,'behind')].map(s=>s.tree);
  const mesh=new THREE.InstancedMesh(triangle(1,false),new THREE.MeshBasicMaterial(),3);
  const planner=createForestViewPlanner([{mesh,members:trees}]);
  const plan=planner.plan({camera,forecastCameras:[future],guard:0});
  assert.ok(plan.wantedIDs.has('behind'));assert.deepEqual([...plan.boughIDs],['near']);
  assert.equal(planner.plan({camera,guard:0,terrainOccluded:()=>true}).boughIDs.size,0);
});
