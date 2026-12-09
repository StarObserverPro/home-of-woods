import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CAMERA} from '../src/content/world.ts';
import {OVERLOOK} from '../src/content/camera.ts';
import {createAnchoredOverlook} from '../src/scene/anchored-overlook.ts';
import type {CameraPoint,OrbitPose} from '../src/scene/anchored-overlook.ts';
import {outdoorCameraTarget} from '../src/scene/camera-framing.ts';
import {positionNavigationCamera} from '../src/scene/camera-forecast.ts';
import {createCameraClearance} from '../src/scene/camera-clearance.ts';

const focus={x:0,y:CAMERA.focusHeight,z:0};
const optical=(point:CameraPoint,pose:OrbitPose)=>outdoorCameraTarget(new THREE.Vector3(),point,pose.elevation,pose.distance);
const close=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`);
const pointClose=(actual:CameraPoint,expected:CameraPoint)=>{
  close(actual.x,expected.x);close(actual.y,expected.y);close(actual.z,expected.z);
};
function settle(rig:ReturnType<typeof createAnchoredOverlook>,point=focus){
  for(let i=0;i<1200&&rig.pending();i++)rig.update(1/60,optical(point,rig.plan().current));
  assert.equal(rig.pending(),false,'the bounded orbit and its focus finish returning');
}

test('an upward near view anchors its subject height and can zoom all the way out above flat ground',()=>{
  const rig=createAnchoredOverlook();
  const pose={...rig.plan().current,elevation:CAMERA.minElevation};
  rig.takeControl(pose,optical(focus,pose));
  rig.zoomBy(.001,optical(focus,pose));
  pointClose(rig.plan().anchor!,focus);
  const camera=new THREE.PerspectiveCamera(),clearance=createCameraClearance(()=>0);
  for(let i=0;i<1200&&rig.pending();i++){
    rig.update(1/60,optical(focus,rig.plan().current));
    const plan=rig.plan(),target=optical(plan.anchor!,plan.current);
    positionNavigationCamera(camera,plan.current,target,false);
    clearance.update(camera,target,1/60);
    close(camera.position.y,focus.y);
    close(camera.position.distanceTo(target),plan.current.distance);
    pointClose(plan.anchor!,focus);
  }
  assert.equal(rig.pending(),false);
  assert.ok(rig.plan().current.distance>=OVERLOOK.distance*1.9,'the physical eye reaches the requested far view');
  assert.equal(clearance.stats().limited,false,'upward viewing must not invent a ground collision');
});

test('looking up after anchoring changes the optical target and forecasts the same displayed eye',()=>{
  const rig=createAnchoredOverlook();
  rig.zoomBy(.001,optical(focus,rig.plan().current));settle(rig);
  rig.elevate(CAMERA.minElevation,optical(focus,rig.plan().current));
  const before=rig.plan(),sample=rig.forecast(.5,optical(focus,before.current),pose=>optical(focus,pose));
  assert.deepEqual(rig.plan(),before,'forecast does not consume the player input or move the anchor');
  for(let i=0;i<30;i++)rig.update(1/60,optical(focus,rig.plan().current));
  const plan=rig.plan(),target=optical(plan.anchor!,plan.current);
  for(const key of ['yaw','elevation','zoom','distance'] as const)close(sample.pose[key],plan.current[key]);
  pointClose(sample.target,target);pointClose(plan.anchor!,focus);
  assert.ok(target.y>focus.y+20,'the optical target rises while the subject stays anchored');
  const camera=new THREE.PerspectiveCamera();positionNavigationCamera(camera,plan.current,target,false);
  close(camera.position.y,focus.y);
  rig.elevate(OVERLOOK.maxElevation-CAMERA.minElevation,target);settle(rig);
  pointClose(rig.plan().anchor!,focus);
  rig.elevate(CAMERA.minElevation-OVERLOOK.maxElevation,optical(focus,rig.plan().current));settle(rig);
  pointClose(rig.plan().anchor!,focus);
});

test('upward panorama return removes optical lift once, then reset and reversible zoom retain the level default',()=>{
  const rig=createAnchoredOverlook();
  rig.elevate(CAMERA.minElevation,optical(focus,rig.plan().current));settle(rig);
  rig.zoomBy(.001,optical(focus,rig.plan().current));settle(rig);
  const destination={x:23,y:focus.y+4,z:11};
  assert.equal(rig.requestFollow(),false);
  let frames=0;
  while(!rig.groundReady()&&frames++<1200){
    const before=rig.plan();
    rig.update(1/60,optical(destination,before.current));
    const after=rig.plan();
    if(after.anchor){
      pointClose(after.destination!,destination);
      if(after.current.distance>CAMERA.distance+1e-8)pointClose(after.anchor,focus);
      const camera=new THREE.PerspectiveCamera();
      positionNavigationCamera(camera,after.current,optical(after.anchor,after.current),false);
      close(camera.position.y,after.anchor.y);
    }
  }
  assert.equal(rig.groundReady(),true);assert.equal(rig.plan().anchor,null);
  close(rig.plan().current.distance,CAMERA.distance);close(rig.plan().current.elevation,CAMERA.minElevation);
  rig.reset();settle(rig,destination);
  assert.deepEqual(rig.plan().current,{yaw:CAMERA.yaw,elevation:0,zoom:CAMERA.zoom,distance:CAMERA.distance});
  rig.zoomBy(.1,optical(destination,rig.plan().current));settle(rig,destination);
  assert.equal(rig.plan().mode,'overlook');
  rig.zoomBy(10,optical(destination,rig.plan().current));settle(rig,destination);
  assert.equal(rig.plan().mode,'follow');
  close(rig.plan().current.distance,CAMERA.distance);close(rig.plan().current.zoom,CAMERA.zoom);close(rig.plan().current.elevation,0);
});
