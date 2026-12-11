import test from 'node:test';
import assert from 'node:assert/strict';
import {CAMERA} from '../src/content/world.ts';
import {OVERLOOK} from '../src/content/camera.ts';
import {createAnchoredOverlook} from '../src/scene/anchored-overlook.ts';
import {updateNavigationForecast} from '../src/scene/camera-forecast.ts';
import {navigationOpticsProjection} from '../src/scene/overlook-optics-rules.ts';
import * as THREE from 'three';

const home={x:-12,y:18,z:7};
const close=(a:number,b:number,epsilon=1e-8)=>assert.ok(Math.abs(a-b)<=epsilon,`${a} != ${b}`);
const settle=(rig:ReturnType<typeof createAnchoredOverlook>,target=home)=>{
  for(let frame=0;rig.pending()&&frame<600;frame++)rig.update(1/60,target);
  assert.equal(rig.pending(),false);
};

test('default view is level and close; only deliberate panorama zoom captures a fixed observation center',()=>{
  const rig=createAnchoredOverlook();
  rig.update(1/60,home);
  assert.deepEqual(rig.plan().current,{yaw:CAMERA.yaw,elevation:0,zoom:CAMERA.zoom,distance:14});
  assert.equal(rig.plan().anchor,null);
  rig.elevate(.7,home);
  assert.equal(rig.groundReady(),true,'ordinary pitch changes leave walking available');
  const movedPlayerTarget={x:home.x+90,y:home.y+10,z:home.z-40};
  settle(rig,movedPlayerTarget);
  assert.equal(rig.plan().anchor,null);
  close(rig.plan().current.distance,14);
  rig.zoomBy(.01,movedPlayerTarget);
  assert.equal(rig.groundReady(),false,'an explicit panorama still waits for a controlled return');
  settle(rig,movedPlayerTarget);rig.rotate(1);settle(rig,home);
  assert.deepEqual(rig.plan().anchor,movedPlayerTarget,'orbit never acquires another aerial center');
  close(rig.plan().current.zoom,CAMERA.minZoom);
  assert.equal(rig.plan().mode,'overlook');
});

test('input floods and long frames cannot outrun the authored angular and logarithmic rates',()=>{
  const rig=createAnchoredOverlook();
  for(let i=0;i<1000;i++){rig.rotate(2);rig.elevate(1,home);rig.zoomBy(.5,home);}
  const before=rig.plan().current;
  rig.update(5,home);
  const after=rig.plan().current;
  close(after.yaw-before.yaw,OVERLOOK.yawRate*OVERLOOK.maxDelta);
  close(after.elevation-before.elevation,OVERLOOK.elevationRate*OVERLOOK.revealRateScale*OVERLOOK.maxDelta);
  close(Math.log(before.zoom/after.zoom),OVERLOOK.logZoomRate*OVERLOOK.revealRateScale*OVERLOOK.maxDelta);
  assert.ok(Math.abs(rig.plan().desired.yaw-before.yaw)<=OVERLOOK.maxQueuedYaw+1e-8);
  const a=createAnchoredOverlook(),b=createAnchoredOverlook();
  for(const r of [a,b]){r.rotate(.5);r.elevate(.8,home);r.zoomBy(.65,home);}
  for(let i=0;i<60;i++)a.update(1/60,home);
  for(let i=0;i<30;i++)b.update(1/30,home);
  for(const key of ['yaw','elevation','zoom'] as const)close(a.plan().current[key],b.plan().current[key]);
});

test('readiness gates expansion while contraction and reset remain available',()=>{
  const rig=createAnchoredOverlook();
  rig.elevate(.8,home);rig.zoomBy(.01,home);
  rig.setAdvanceScale(0);rig.update(.1,home);
  close(rig.plan().current.elevation,CAMERA.elevation);
  close(rig.plan().current.zoom,CAMERA.zoom);
  rig.setAdvanceScale(.25);rig.update(.1,home);
  close(rig.plan().current.elevation,CAMERA.elevation+OVERLOOK.elevationRate*OVERLOOK.revealRateScale*.1*.25);
  rig.setAdvanceScale(1);settle(rig);
  rig.setAdvanceScale(0);rig.reset();settle(rig);
  assert.equal(rig.groundReady(),true);
  close(rig.plan().current.elevation,CAMERA.elevation);
  close(rig.plan().current.zoom,CAMERA.zoom);
});

test('aerial turns wait for prepared views while ground turns and return remain available',()=>{
  const rig=createAnchoredOverlook();
  rig.zoomBy(.01,home);rig.elevate(.8,home);rig.rotate(.5);rig.setAdvanceScale(0);
  const before=rig.plan().current;
  rig.update(.1,home);
  assert.deepEqual(rig.plan().current,before,'first high-view frame cannot outrun preparation');
  const future=rig.forecast(.1,home,()=>home);
  assert.ok(future.pose.yaw>before.yaw,'forecast advances even while actual camera waits');
  rig.setAdvanceScale(1);rig.update(.1,home);
  close(rig.plan().current.yaw,before.yaw+OVERLOOK.yawRate*.1);
  rig.setAdvanceScale(0);rig.requestFollow();settle(rig);
  assert.equal(rig.groundReady(),true,'return cannot deadlock on preparation');
  const groundYaw=rig.plan().current.yaw;rig.rotate(.2);rig.update(.1,home);
  close(rig.plan().current.yaw,groundYaw+OVERLOOK.yawRate*.1);
});

test('walking waits for both orbit recovery and a bounded return to its follow target',()=>{
  const rig=createAnchoredOverlook();
  rig.zoomBy(.01,home);rig.elevate(.8,home);settle(rig);
  const destination={x:home.x+45,y:home.y,z:home.z+15};
  assert.equal(rig.requestFollow(),false);
  const highAnchor=rig.plan().anchor;
  rig.setAdvanceScale(0);rig.update(.1,destination);
  assert.deepEqual(rig.plan().anchor,highAnchor,'no aerial panning during descent');
  let movedAnchor=false;
  // The panorama can be 220 units away; returning to 14 at 30 units/s is
  // longer than the former 110-unit return, before the anchor also follows.
  for(let frame=0;frame<720&&!rig.groundReady();frame++){
    const before=rig.plan();rig.requestFollow();rig.update(1/60,destination);
    const after=rig.plan();
    if(before.anchor&&after.anchor){
      const distance=Math.hypot(after.anchor.x-before.anchor.x,after.anchor.y-before.anchor.y,after.anchor.z-before.anchor.z);
      assert.ok(distance<=OVERLOOK.returnTargetSpeed/60+1e-8);
      if(distance>0){movedAnchor=true;assert.ok(after.current.elevation<=CAMERA.elevation+1e-8);}
    }
  }
  assert.ok(movedAnchor);
  assert.equal(rig.requestFollow(),true);
  assert.equal(rig.plan().anchor,null);
});

test('authored scene, character and cabin owners preserve the suspended outdoor rig',()=>{
  for(const owner of ['scene','character','cabin'] as const){
    const rig=createAnchoredOverlook();rig.zoomBy(.01,home);rig.elevate(.6,home);rig.update(.1,home);
    const before=rig.plan();rig.setBorrower(owner);
    rig.rotate(1);rig.elevate(1,{x:90,y:90,z:90});rig.zoomBy(.5,home);rig.update(.1,home);
    assert.equal(rig.pending(),false,'a borrowed view cannot keep paused navigation frames alive');
    assert.deepEqual(rig.plan().current,before.current);
    assert.deepEqual(rig.plan().desired,before.desired);
    assert.deepEqual(rig.plan().anchor,before.anchor);
    rig.setBorrower(null);settle(rig);
    assert.equal(rig.plan().mode,'overlook');
    close(rig.plan().current.elevation,before.desired.elevation);
  }
});

test('pitching a furniture close view never starts an automatic pullback or stops walking',()=>{
  const rig=createAnchoredOverlook();
  rig.takeControl({yaw:CAMERA.yaw,elevation:CAMERA.elevation,zoom:1,distance:21},home);
  rig.elevate(.16,home);rig.update(.1,home);
  close(rig.plan().current.distance,21);
  assert.equal(rig.groundReady(),true);
  assert.equal(rig.requestFollow(),true);
  settle(rig);
  close(rig.plan().current.distance,21);
  close(rig.plan().current.elevation,.16);
});

test('taking manual control preserves a close shot and allows walking without pulling back first',()=>{
  const rig=createAnchoredOverlook();
  const closePose={yaw:2.7,elevation:.28,zoom:1,distance:10};
  rig.rotate(1.4);rig.elevate(.8,home);
  rig.takeControl(closePose,home);
  assert.deepEqual(rig.plan().current,closePose);
  assert.deepEqual(rig.plan().desired,closePose,'old navigation input cannot resume behind a close shot');
  assert.equal(rig.plan().anchor,null);
  assert.equal(rig.plan().manualFollow,true);
  assert.equal(rig.requestFollow(),true);
  rig.update(1/60,{x:home.x+3,y:home.y,z:home.z});
  assert.deepEqual(rig.plan().current,closePose,'walking does not impose a 110-unit camera radius');
  rig.rotate(.2);rig.elevate(0,home);
  assert.equal(rig.groundReady(),true,'a horizontal gesture does not become an aerial return');
  settle(rig);
  close(rig.plan().current.yaw,closePose.yaw+.2);
  close(rig.plan().current.distance,10);
});

test('manual close zoom crosses the navigation radius continuously and reverses back into the close shot',()=>{
  const rig=createAnchoredOverlook();
  rig.takeControl({yaw:.4,elevation:.28,zoom:1,distance:22},home);
  rig.zoomBy(.2,home);settle(rig);
  close(rig.plan().current.distance,110);close(rig.plan().current.zoom,1);
  assert.equal(rig.groundReady(),true);
  rig.zoomBy(.9,home);settle(rig);
  close(rig.plan().current.distance,110);close(rig.plan().current.zoom,.9);
  assert.equal(rig.groundReady(),true,'ordinary zoom-out does not freeze walking');
  rig.zoomBy(1/.9,home);settle(rig);
  close(rig.plan().current.distance,110);close(rig.plan().current.zoom,1);
  rig.zoomBy(5,home);settle(rig);
  close(rig.plan().current.distance,22);close(rig.plan().current.zoom,1);
  rig.zoomBy(100,home);settle(rig);
  close(rig.plan().current.distance,OVERLOOK.minManualDistance);
  rig.zoomBy(.001,home);settle(rig);
  close(rig.plan().current.zoom,CAMERA.minZoom);
  assert.ok(rig.plan().current.distance>=OVERLOOK.distance);
  assert.equal(rig.plan().mode,'overlook','deliberately reaching the panorama still anchors its center');
});

test('pitch limits remain walkable and never turn an inherited close shot into a panorama',()=>{
  const rig=createAnchoredOverlook();
  rig.takeControl({yaw:.2,elevation:.6,zoom:1,distance:12},home);
  rig.rotate(.1);rig.elevate(0,home);rig.zoomBy(1.1,home);settle(rig);
  assert.equal(rig.groundReady(),true);
  rig.elevate(-.03,home);settle(rig);
  assert.equal(rig.groundReady(),true,'lowering an inherited pitch cannot demand aerial recovery');
  rig.elevate(.2,home);
  assert.equal(rig.groundReady(),true);
  settle(rig);
  close(rig.plan().current.elevation,Math.PI*35/180);
  rig.elevate(-5,home);settle(rig);
  close(rig.plan().current.elevation,-Math.PI/18);
  assert.equal(rig.groundReady(),true);
  close(rig.plan().current.distance,12/1.1);
  rig.zoomBy(.001,home);
  assert.equal(rig.groundReady(),false,'zooming all the way out is still an explicit panorama request');
});

test('a small diagonal drag after craft or sweeping preserves the inherited near view',()=>{
  for(const elevation of [.40,.44]){
    const rig=createAnchoredOverlook();
    rig.takeControl({yaw:-.13,elevation,zoom:1,distance:11.5},home);
    rig.rotate(-.03);rig.elevate(.003,home);settle(rig);
    assert.equal(rig.plan().mode,'follow');
    assert.equal(rig.plan().manualFollow,true);
    assert.equal(rig.requestFollow(),true);
    close(rig.plan().current.distance,11.5);
    close(rig.plan().current.elevation,elevation+.003);
    rig.elevate(OVERLOOK.elevationStep,home);
    assert.equal(rig.plan().mode,'follow','looking down is an ordinary close-view adjustment');
    assert.equal(rig.groundReady(),true);
    settle(rig);close(rig.plan().current.distance,11.5);
  }
});

test('reset restores the ordinary radius from manual close follow without locking walking',()=>{
  const rig=createAnchoredOverlook();
  rig.takeControl({yaw:1.5,elevation:.28,zoom:1,distance:10},home);
  rig.reset();
  assert.equal(rig.requestFollow(),true);
  rig.update(1/60,home);
  close(rig.plan().current.distance,10+OVERLOOK.distanceRate/60);
  settle(rig);
  assert.deepEqual(rig.plan().current,{yaw:CAMERA.yaw,elevation:0,zoom:CAMERA.zoom,distance:14});
});

test('short forecast follows the same constrained orbit without consuming readiness or moving the rig',()=>{
  const rig=createAnchoredOverlook();rig.elevate(.8,home);rig.rotate(1);rig.zoomBy(.01,home);
  rig.setAdvanceScale(0);
  const before=rig.plan(),sample=rig.forecast(.5,home,()=>home);
  assert.deepEqual(rig.plan(),before);
  rig.setAdvanceScale(1);for(let i=0;i<30;i++)rig.update(1/60,home);
  for(const key of ['yaw','elevation','zoom','distance'] as const)close(sample.pose[key],rig.plan().current[key]);
  assert.deepEqual(sample.target,rig.plan().anchor);
});

test('forecast projection uses the actual aspect/clip planes and shared navigation lens',()=>{
  const actual=new THREE.PerspectiveCamera(40,390/844,.1,3200);
  actual.setViewOffset(390,844,0,140,390,844);
  const forecast=new THREE.PerspectiveCamera();
  const pose={yaw:.5,elevation:.8,zoom:.5,distance:110};
  updateNavigationForecast(forecast,actual,pose,home,true);
  close(forecast.aspect,actual.aspect);close(forecast.zoom,navigationOpticsProjection(pose,actual.aspect,true).zoom);
  assert.equal(forecast.near,actual.near);assert.equal(forecast.far,actual.far);
  assert.equal(forecast.view?.enabled,false,'authored view offsets do not leak into navigation');
  const center=new THREE.Vector3(home.x,home.y,home.z).project(forecast);
  close(center.x,0);close(center.y,0);
  actual.aspect=16/9;actual.updateProjectionMatrix();
  updateNavigationForecast(forecast,actual,pose,home,false);
  close(forecast.aspect,16/9);close(forecast.zoom,navigationOpticsProjection(pose,16/9,false).zoom);
});
