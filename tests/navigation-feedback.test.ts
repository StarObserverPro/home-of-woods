import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Resources} from '../src/scene/resources.ts';
import {createNavigationFeedback} from '../src/scene/navigation-feedback.ts';

test('route and destination vertices follow the supplied slope with depth-tested world cues',()=>{
  const resources=new Resources(),feedback=createNavigationFeedback(resources);
  const heightAt=(x:number,z:number)=>3+.4*x+.25*z;
  feedback.update({player:{x:0,z:0},route:[{x:0,z:6},{x:5,z:6}],heightAt});
  assert.ok(feedback.stats().activeMarks>5);assert.equal(feedback.stats().markers.active,'reachable');
  feedback.group.traverse(object=>{
    if(!(object instanceof THREE.Mesh)||!object.visible)return;
    const material=object.material as THREE.MeshBasicMaterial;
    assert.equal(material.depthTest,true);assert.equal(material.depthWrite,false);
    const positions=object.geometry.attributes.position;
    const {start,count}=object.geometry.drawRange;
    for(let i=start;i<start+count;i++) {
      const lift=positions.getY(i)-heightAt(positions.getX(i),positions.getZ(i));
      assert.ok(lift>.032&&lift<.049,`${object.name} lift ${lift}`);
    }
  });resources.dispose();
});

test('forward progress and waypoint removal clip existing marks without resampling the route',()=>{
  const resources=new Resources(),feedback=createNavigationFeedback(resources);let samples=0;
  const heightAt=()=>{samples++;return 0;};
  const route=[{x:0,z:5},{x:5,z:5}];
  feedback.update({player:{x:0,z:0},route,heightAt});
  const initialSamples=samples,initialMarks=feedback.stats().activeMarks;
  for(let z=.1;z<5;z+=.1)feedback.update({player:{x:0,z},route,heightAt});
  feedback.update({player:{x:0,z:5},route:[route[1]],heightAt});
  for(let x=.1;x<4;x+=.1)feedback.update({player:{x,z:5},route:[route[1]],heightAt});
  assert.equal(samples,initialSamples);assert.equal(feedback.stats().rebuilds.active,1);
  assert.ok(feedback.stats().activeMarks<initialMarks);assert.equal(feedback.stats().routeSegmentCount,1);
  feedback.update({player:{x:3.9,z:5},route:[],heightAt});
  assert.equal(feedback.stats().activeMarks,0);assert.equal(feedback.stats().markers.active,null);resources.dispose();
});

test('replans and collision deviations rebuild the path, while unchanged hover feedback stays cached',()=>{
  const resources=new Resources(),feedback=createNavigationFeedback(resources),heightAt=()=>0;
  const route=[{x:0,z:5}],hover={status:'reachable' as const,requested:{x:4,z:1},route:[{x:4,z:1}]};
  feedback.update({player:{x:0,z:0},route,preview:hover,heightAt});
  const original=feedback.stats(),owned=resources.stats();
  for(let i=0;i<100;i++)feedback.update({player:{x:0,z:.1},route,preview:hover,heightAt});
  assert.deepEqual(feedback.stats().rebuilds,original.rebuilds);assert.deepEqual(resources.stats(),owned);
  feedback.update({player:{x:.5,z:.1},route,preview:hover,heightAt});
  assert.equal(feedback.stats().rebuilds.active,2);assert.equal(feedback.stats().rebuilds.preview,2);
  feedback.update({player:{x:.5,z:.1},route:[{x:2,z:2}],heightAt});
  assert.equal(feedback.stats().rebuilds.active,3);assert.equal(feedback.stats().markers.preview,null);
  assert.deepEqual(feedback.stats().destination,{x:2,z:2});resources.dispose();
});

test('blocked, reachable and arrived feedback use distinct shapes without an invented blocked route',()=>{
  const resources=new Resources(),feedback=createNavigationFeedback(resources),heightAt=()=>0;
  feedback.update({player:{x:0,z:0},route:[{x:4,z:0}],preview:{status:'blocked',requested:{x:0,z:2}},heightAt});
  assert.equal(feedback.stats().previewMarks,0);assert.equal(feedback.stats().markers.preview,'blocked');
  assert.ok(feedback.stats().activeMarks>0);
  const blocked=feedback.group.getObjectByName('navigation-preview-destination') as THREE.Mesh;
  assert.equal(blocked.geometry.drawRange.count,24);
  feedback.update({player:{x:4,z:0},route:[],notice:{status:'arrived',requested:{x:4,z:0}},heightAt});
  assert.equal(feedback.stats().markers.notice,'arrived');
  const arrived=feedback.group.getObjectByName('navigation-command-result') as THREE.Mesh;
  assert.ok(arrived.geometry.drawRange.count>blocked.geometry.drawRange.count);
  feedback.clear();assert.equal(feedback.group.children.some(c=>c.visible),false);resources.dispose();
});

test('long routes remain bounded and repeated clearing never leaks resources',()=>{
  const resources=new Resources(),feedback=createNavigationFeedback(resources),heightAt=()=>0;
  const initial=resources.stats();
  for(let i=0;i<5;i++) {
    feedback.update({player:{x:0,z:0},route:[{x:800,z:0},{x:800,z:800}],heightAt});
    assert.ok(feedback.stats().activeMarks<=feedback.stats().maxMarksPerRoute);
    feedback.clear();assert.deepEqual(resources.stats(),initial);
  }
  resources.dispose();feedback.update({player:{x:0,z:0},route:[{x:1,z:0}],heightAt});
  assert.equal(feedback.group.children.some(c=>c.visible),false);
});

test('water-surface refusal markers do not raise reachable routes or arrival markers',()=>{
  const resources=new Resources(),feedback=createNavigationFeedback(resources),heightAt=()=>-.6,blockedHeightAt=()=>1.4;
  feedback.update({player:{x:0,z:0},route:[{x:5,z:0}],preview:{status:'blocked',requested:{x:0,z:2}},heightAt,blockedHeightAt});
  const blocked=feedback.group.getObjectByName('navigation-preview-destination') as THREE.Mesh;
  const active=feedback.group.getObjectByName('navigation-active-route') as THREE.Mesh;
  assert.ok(blocked.geometry.attributes.position.getY(0)>1.4);
  assert.ok(active.geometry.attributes.position.getY(0)<0);
  feedback.update({player:{x:5,z:0},route:[],notice:{status:'arrived',requested:{x:5,z:0}},heightAt,blockedHeightAt});
  const arrived=feedback.group.getObjectByName('navigation-command-result') as THREE.Mesh;
  assert.ok(arrived.geometry.attributes.position.getY(0)<0);
  assert.deepEqual(feedback.stats().noticeTarget,{x:5,z:0});resources.dispose();
});

test('overview uses broad spaced arrows and a larger marker, rebuilding only on tier changes',()=>{
  const resources=new Resources(),feedback=createNavigationFeedback(resources);
  let samples=0;const heightAt=()=>{samples++;return 0;};
  const player={x:0,z:0},route=[{x:0,z:20}];
  const extents=(name:string,start:number,count:number,axis:'X'|'Z')=>{
    const mesh=feedback.group.getObjectByName(name) as THREE.Mesh,position=mesh.geometry.attributes.position;
    const values=Array.from({length:count},(_,i)=>axis==='X'?position.getX(start+i):position.getZ(start+i));
    return Math.max(...values)-Math.min(...values);
  };
  feedback.update({player,route,heightAt});
  const nearMarks=feedback.stats().activeMarks,nearWidth=extents('navigation-active-route',6,6,'X');
  const nearLength=extents('navigation-active-route',6,6,'Z'),nearDiameter=extents('navigation-active-destination',240,240,'X');
  feedback.update({player,route,heightAt,distanceTier:'overview'});
  assert.equal(feedback.stats().distanceTier,'overview');
  assert.ok(feedback.stats().activeMarks<nearMarks);
  assert.ok(Math.abs(extents('navigation-active-route',6,6,'X')-.494)<1e-6);
  assert.ok(Math.abs(extents('navigation-active-route',6,6,'Z')-.836)<1e-6);
  assert.ok(Math.abs(extents('navigation-active-destination',240,240,'X')-1.674)<1e-6);
  const sampled=samples,rebuilds=feedback.stats().rebuilds,owned=resources.stats();
  for(let i=1;i<=20;i++)feedback.update({player:{x:0,z:i*.1},route,heightAt,distanceTier:'overview'});
  assert.equal(samples,sampled);assert.deepEqual(feedback.stats().rebuilds,rebuilds);assert.deepEqual(resources.stats(),owned);
  feedback.update({player:{x:0,z:2},route,heightAt,distanceTier:'near'});
  assert.equal(feedback.stats().rebuilds.active,rebuilds.active+1);
  assert.ok(Math.abs(extents('navigation-active-route',6,6,'X')-nearWidth)<1e-6);
  assert.ok(Math.abs(extents('navigation-active-route',6,6,'Z')-nearLength)<1e-6);
  assert.ok(Math.abs(extents('navigation-active-destination',240,240,'X')-nearDiameter)<1e-6);
  resources.dispose();
});
