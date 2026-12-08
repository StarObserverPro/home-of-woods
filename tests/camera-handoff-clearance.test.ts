import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createCameraHandoff} from '../src/scene/camera-handoff.ts';
import {createCameraClearance} from '../src/scene/camera-clearance.ts';
import {positionNavigationCamera} from '../src/scene/camera-forecast.ts';
import {exteriorHeight} from '../src/world/horizon.js';
import {HOME,PATH} from '../src/content/world.ts';

test('a close-action handoff starts at the already retracted eye without contracting it twice',()=>{
  const camera=new THREE.PerspectiveCamera(40,1.6,.1,1000);
  const target=new THREE.Vector3(0,2,0);
  const handoff=createCameraHandoff();
  const clearance=createCameraClearance((_x,z)=>z>20?100:0);
  camera.position.set(0,2,110);camera.lookAt(target);
  handoff.begin('navigation',camera,target);
  clearance.update(camera,target,1/60);
  const start=camera.position.clone();
  assert.ok(start.z>19&&start.z<20,'the initial navigation boom is actually terrain-limited');
  assert.ok(clearance.stats().fraction<.2);

  // Match the gameplay owner boundary: the handoff captures the displayed eye,
  // and a new owner no longer inherits the old boom contraction fraction.
  const changed=handoff.begin('action:collect',camera,target);
  assert.equal(changed,true);
  if(changed)clearance.reset();
  const render=(dt:number)=>{
    target.set(0,2,0);
    camera.position.set(0,2,10);camera.lookAt(target);
    handoff.apply(camera,target,dt);
    clearance.update(camera,target,dt);
  };
  render(0);
  assert.ok(camera.position.distanceTo(start)<1e-9,'zero elapsed time must retain the exact displayed eye');
  render(1/60);
  assert.ok(camera.position.distanceTo(start)<.1,'the first step cannot jump from about 20 units to about 5');
  assert.ok(camera.position.z<start.z&&camera.position.z>10,'the handoff advances toward the authored close distance');
  for(let frame=0;frame<60;frame++)render(1/60);
  assert.equal(handoff.pending(),false);
  assert.ok(Math.abs(camera.position.z-10)<1e-9);
  assert.equal(clearance.stats().limited,false);
});

test('manual navigation takeover rebases a half-finished return at its displayed frame',()=>{
  const camera=new THREE.PerspectiveCamera(40,1.6,.1,1000);
  const target=new THREE.Vector3(0,4,0);
  const handoff=createCameraHandoff(),clearance=createCameraClearance(()=>0);
  camera.position.set(0,4,10);camera.lookAt(target);
  handoff.begin('action:collect',camera,target);
  if(handoff.begin('navigation',camera,target))clearance.reset();
  for(let frame=0;frame<3;frame++){
    target.set(0,4,0);camera.position.set(0,4,110);camera.lookAt(target);
    handoff.apply(camera,target,.1);clearance.update(camera,target,.1);
  }
  const displayed=camera.position.clone();
  assert.ok(displayed.z>40&&displayed.z<70,'the return is in progress, not at either endpoint');
  assert.equal(handoff.pending(),true);
  assert.equal(handoff.begin('navigation',camera,target,false,true),true);
  clearance.reset();
  const manualGoal=displayed.clone().add(new THREE.Vector3(0,0,2));
  const render=(dt:number)=>{
    target.set(0,4,0);camera.position.copy(manualGoal);camera.lookAt(target);
    handoff.apply(camera,target,dt);clearance.update(camera,target,dt);
  };
  render(0);
  assert.ok(camera.position.distanceTo(displayed)<1e-9,'the old ten-unit start must not pull the eye backwards again');
  render(1/60);
  assert.ok(camera.position.distanceTo(displayed)<.1);
  assert.ok(camera.position.z>displayed.z,'the new gesture determines the next direction');
});

test('navigation-to-action handoffs on real camp paths keep a usable radius and the requested direction',()=>{
  const overview=new THREE.Vector3(HOME.x+35,29,HOME.z+31);
  let cases=0;
  for(const point of PATH)for(const yaw of [-2.8,-1.8,-.8,.2,1.2,2.2]){
    const ground=exteriorHeight(point.x,point.z);
    // A zoom-one navigation fixture uses the actual path and the camp overview
    // composition; the close shot then centers on the actor at the same point.
    const weight=.75*.76**2*Math.max(0,Math.min(1,1-(Math.hypot(point.x-HOME.x,point.z-HOME.z)-20)/50));
    const target=new THREE.Vector3(point.x,ground+1.5,point.z).lerp(overview,weight);
    target.y=Math.max(target.y,exteriorHeight(target.x,target.z)+1.5);
    const camera=new THREE.PerspectiveCamera(40,1.6,.1,3200);
    const handoff=createCameraHandoff(),clearance=createCameraClearance(exteriorHeight);
    positionNavigationCamera(camera,{yaw,elevation:.24,zoom:1,distance:110},target,false);
    handoff.begin('navigation',camera,target);clearance.update(camera,target,1/60);
    if(handoff.begin('action:collect',camera,target))clearance.reset();
    const label=`path (${point.x}, ${point.z}), yaw ${yaw}`;
    const render=()=>{
      target.set(point.x,ground+1,point.z);
      camera.position.set(target.x+Math.sin(yaw)*Math.cos(.28)*10,
        target.y+Math.sin(.28)*10,target.z+Math.cos(yaw)*Math.cos(.28)*10);
      camera.lookAt(target);handoff.apply(camera,target,1/60);
      const bearing=camera.position.clone().sub(target).normalize();
      clearance.update(camera,target,1/60);
      const offset=camera.position.clone().sub(target);
      assert.ok(offset.length()>1,`the eye must not collapse onto its interpolated focus: ${label}`);
      assert.ok(offset.normalize().distanceTo(bearing)<1e-8,`terrain must preserve yaw/pitch: ${label}`);
      assert.ok(camera.position.y>exteriorHeight(camera.position.x,camera.position.z)+.3,
        `the resolved eye stays above terrain: ${label}`);
    };
    for(let frame=0;frame<40;frame++)render();
    assert.equal(handoff.pending(),false,label);
    for(let frame=0;frame<240&&clearance.pending();frame++)render();
    assert.equal(clearance.pending(),false,`presentation recovery must settle: ${label}`);
    cases++;
  }
  assert.equal(cases,168,'cover the current 28 authored path points in six bearings');
});
