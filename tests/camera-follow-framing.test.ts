import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CAMERA} from '../src/content/world.ts';
import {createAnchoredOverlook} from '../src/scene/anchored-overlook.ts';
import type {OrbitPose} from '../src/scene/anchored-overlook.ts';
import {followOutdoorCameraTarget,outdoorCameraTarget} from '../src/scene/camera-framing.ts';
import {positionNavigationCamera} from '../src/scene/camera-forecast.ts';
import {createCameraClearance} from '../src/scene/camera-clearance.ts';

const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const focus=new THREE.Vector3(0,CAMERA.focusHeight,0);
const optical=(pose:OrbitPose)=>outdoorCameraTarget(new THREE.Vector3(),focus,pose.elevation,pose.distance);

test('upward turns keep a level eye above flat ground at near and long following distances',()=>{
  for(const distance of [14,21,70,110])for(const fps of [30,60,120]){
    const rig=createAnchoredOverlook(),camera=new THREE.PerspectiveCamera(),clearance=createCameraClearance(()=>0);
    rig.takeControl({...rig.plan().current,distance},focus);
    const target=focus.clone(),dt=1/fps;
    rig.elevate(CAMERA.minElevation,target);
    for(let frame=0;frame<fps;frame++){
      const previous=rig.plan().current;
      rig.update(dt,optical(previous));
      const current=rig.plan().current;
      followOutdoorCameraTarget(target,optical(current),previous,current,1-Math.exp(-5*dt));
      positionNavigationCamera(camera,current,target,false);
      clearance.update(camera,target,dt);
      close(camera.position.y,focus.y);
      close(camera.position.distanceTo(target),distance);
      assert.equal(clearance.stats().limited,false,`${distance}-unit follow at ${fps} fps must not invent a collision while looking up`);
    }
  }
});

test('subject translation eases independently of simultaneous upward orbit and dolly changes',()=>{
  const target=focus.clone(),destination=new THREE.Vector3(6,4,-9),camera=new THREE.PerspectiveCamera();
  const dt=1/60,steps=60;
  let previous={yaw:.2,elevation:0,zoom:CAMERA.zoom,distance:CAMERA.distance};
  for(let frame=1;frame<=steps;frame++){
    const current={...previous,elevation:CAMERA.minElevation*frame/steps,distance:14+96*frame/steps};
    const goal=outdoorCameraTarget(new THREE.Vector3(),destination,current.elevation,current.distance);
    followOutdoorCameraTarget(target,goal,previous,current,1-Math.exp(-5*dt));
    positionNavigationCamera(camera,current,target,false);
    const easedFocus=destination.clone().addScaledVector(focus.clone().sub(destination),Math.exp(-5*frame*dt));
    close(camera.position.y,easedFocus.y);
    close(target.x,easedFocus.x);close(target.z,easedFocus.z);
    close(camera.position.distanceTo(target),current.distance);
    previous=current;
  }
});

test('follow forecasts use the same subject smoothing through an upward turn',()=>{
  const rig=createAnchoredOverlook(),target=focus.clone();
  rig.takeControl({...rig.plan().current,distance:70},target);
  rig.elevate(CAMERA.minElevation,target);
  const snapshot=rig.plan(),predicted=rig.forecast(.5,target,pose=>optical(pose));
  assert.deepEqual(rig.plan(),snapshot);
  for(let i=0;i<30;i++){
    const previous=rig.plan().current;
    rig.update(1/60,optical(previous));
    const current=rig.plan().current;
    followOutdoorCameraTarget(target,optical(current),previous,current,1-Math.exp(-5/60));
  }
  for(const key of ['yaw','elevation','zoom','distance'] as const)close(predicted.pose[key],rig.plan().current[key]);
  close(predicted.target.x,target.x);close(predicted.target.y,target.y);close(predicted.target.z,target.z);
  const camera=new THREE.PerspectiveCamera();
  positionNavigationCamera(camera,predicted.pose,predicted.target,false);
  close(camera.position.y,focus.y);
});
