import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createCameraHandoff} from '../src/scene/camera-handoff.ts';
import {clearCameraDistance,createCameraClearance} from '../src/scene/camera-clearance.ts';
import {createCameraTrunkGuard} from '../src/scene/camera-trunk-guard.ts';
import {exteriorHeight} from '../src/world/horizon.js';

const close=(a:number,b:number,epsilon=1e-8)=>assert.ok(Math.abs(a-b)<=epsilon,`${a} != ${b}`);
const vectorClose=(a:THREE.Vector3,b:THREE.Vector3)=>assert.ok(a.distanceTo(b)<1e-8,`${a.toArray()} != ${b.toArray()}`);
const shift=(camera:THREE.PerspectiveCamera)=>camera.view?.enabled
  ? [camera.view.offsetX/camera.view.fullWidth,camera.view.offsetY/camera.view.fullHeight]
  : [0,0];
function pose(position:[number,number,number],target:[number,number,number],fov=40,zoom=1,offset:[number,number]=[0,0]){
  const camera=new THREE.PerspectiveCamera(fov,1.6,.1,3200),focus=new THREE.Vector3(...target);
  camera.position.set(...position);camera.lookAt(focus);camera.zoom=zoom;
  if(offset[0]||offset[1])camera.setViewOffset(1600,1000,1600*offset[0],1000*offset[1],1600,1000);
  camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
  return {camera,target:focus};
}
const initial=()=>pose([0,4,10],[0,1,0],40,.76,[.12,.18]);
const destination=()=>pose([12,5,-9],[2,1,3],52,1.3,[-.08,0]);
function cameraClose(a:THREE.PerspectiveCamera,b:THREE.PerspectiveCamera){
  vectorClose(a.position,b.position);assert.ok(a.quaternion.angleTo(b.quaternion)<1e-7);
  close(a.zoom,b.zoom);close(a.fov,b.fov);
  shift(a).forEach((value,i)=>close(value,shift(b)[i]));
  a.projectionMatrix.elements.forEach((value,i)=>close(value,b.projectionMatrix.elements[i]));
}
function onOpticalAxis(camera:THREE.PerspectiveCamera,target:THREE.Vector3){
  const forward=camera.getWorldDirection(new THREE.Vector3()),toTarget=target.clone().sub(camera.position).normalize();
  close(forward.dot(toTarget),1);
}
function transition(){
  const rig=createCameraHandoff(),from=initial();
  rig.begin('navigation',from.camera,from.target);
  assert.equal(rig.pending(),false,'the first frame is already owned');
  rig.begin('action',from.camera,from.target);
  return {rig,from};
}
function trunkFixture(z:number){
  const root=new THREE.Group(),geometry=new THREE.BoxGeometry(1,8,1),material=new THREE.MeshBasicMaterial();
  geometry.setAttribute('barkWeight',new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count).fill(1),1));
  const trunk=new THREE.Mesh(geometry,material);trunk.position.set(0,3,z);trunk.name='camera-test-trunk';root.add(trunk);
  return {guard:createCameraTrunkGuard(root),dispose(){geometry.dispose();material.dispose();}};
}

test('a camera handoff starts at the displayed pose, lens and HUD offset without advancing at zero time',()=>{
  const {rig,from}=transition();
  for(const dt of [0,-1,NaN]){
    const next=destination();rig.apply(next.camera,next.target,dt);
    cameraClose(next.camera,from.camera);vectorClose(next.target,from.target);
    close(rig.stats().progress,0);onOpticalAxis(next.camera,next.target);
  }
  assert.equal(rig.pending(),true);
});

test('handoffs have the same pose at the same elapsed time across frame rates and do not restart for one owner',()=>{
  function run(steps:number[]){
    const {rig,from}=transition();let shown=from;
    for(const dt of steps){
      rig.begin('action',shown.camera,shown.target);
      shown=destination();rig.apply(shown.camera,shown.target,dt);
    }
    return {rig,shown};
  }
  const a=run(Array(18).fill(1/60)),b=run(Array(9).fill(1/30)),c=run([.1,.1,.1]);
  for(const other of [b,c]){
    cameraClose(a.shown.camera,other.shown.camera);vectorClose(a.shown.target,other.shown.target);
    close(a.rig.stats().progress,other.rig.stats().progress);
  }
  const held=destination();a.rig.apply(held.camera,held.target,0);
  cameraClose(held.camera,a.shown.camera);vectorClose(held.target,a.shown.target);
  close(a.rig.stats().progress,.3/.65);
  const stalled=run([10]),bounded=run([.1]);
  cameraClose(stalled.shown.camera,bounded.shown.camera);
});

test('interrupting a handoff rebases on the visible intermediate frame and supports an explicit cut',()=>{
  const {rig}=transition();let shown=destination();rig.apply(shown.camera,shown.target,.1);
  shown=destination();rig.apply(shown.camera,shown.target,.1);
  const interrupted={camera:shown.camera.clone(),target:shown.target.clone()};
  rig.begin('housing',shown.camera,shown.target);
  shown=pose([-8,3,7],[-1,1,2],35,1.1,[0,.16]);rig.apply(shown.camera,shown.target,0);
  cameraClose(shown.camera,interrupted.camera);vectorClose(shown.target,interrupted.target);
  rig.begin('inspection',shown.camera,shown.target,true);
  const cut=pose([-3,2,4],[0,1,0],46,.9),expected=cut.camera.clone();
  rig.apply(cut.camera,cut.target,.1);cameraClose(cut.camera,expected);
  assert.equal(rig.pending(),false);
});

test('handoff rotation reaches the true quaternion midpoint instead of holding the starting bearing',()=>{
  const {rig,from}=transition(),goal=destination();
  let shown=destination();
  for(const dt of [.1,.1,.1,.025]){shown=destination();rig.apply(shown.camera,shown.target,dt);}
  close(rig.stats().progress,.5);
  const arc=from.camera.quaternion.angleTo(goal.camera.quaternion);
  assert.ok(arc>.5,'the fixture must require a substantial change of bearing');
  close(from.camera.quaternion.angleTo(shown.camera.quaternion),arc/2);
  close(shown.camera.quaternion.angleTo(goal.camera.quaternion),arc/2);
  const expected=new THREE.Quaternion().slerpQuaternions(from.camera.quaternion,goal.camera.quaternion,.5);
  assert.ok(shown.camera.quaternion.angleTo(expected)<1e-7,'destination must survive writing the interpolated quaternion');
});

test('lens and screen offset converge continuously while the reported target stays on the optical axis',()=>{
  const {rig,from}=transition(),goal=destination();
  let previous=from.camera,previousShift=shift(previous);
  for(let i=0;i<40;i++){
    const shown=destination();rig.apply(shown.camera,shown.target,1/60);
    const offset=shift(shown.camera);
    assert.ok(shown.camera.zoom>=previous.zoom-1e-8&&shown.camera.zoom<=goal.camera.zoom+1e-8);
    assert.ok(shown.camera.fov>=previous.fov-1e-8&&shown.camera.fov<=goal.camera.fov+1e-8);
    for(let axis=0;axis<2;axis++){
      assert.ok(offset[axis]<=previousShift[axis]+1e-8);
      assert.ok(Math.abs(offset[axis]-previousShift[axis])<.02,'HUD re-framing cannot jump at the owner boundary');
    }
    assert.ok(Math.abs(shown.camera.zoom-previous.zoom)<.05);
    onOpticalAxis(shown.camera,shown.target);previous=shown.camera;previousShift=offset;
  }
  assert.equal(rig.pending(),false);cameraClose(previous,goal.camera);
});

test('terrain probes retract before an intervening ridge even when the requested eye is above clear ground',()=>{
  const target=new THREE.Vector3(0,2,0),wanted=new THREE.Vector3(0,6,24);
  const ground=(_x:number,z:number)=>z>=8&&z<=13?12:0;
  const full=wanted.distanceTo(target),safe=clearCameraDistance(target,wanted,ground);
  close(clearCameraDistance(target,wanted,()=>0),full);
  assert.ok(safe>1&&safe<8.2,'the first ridge blocks the line before its far side');
  const direction=wanted.clone().sub(target).normalize();
  for(let at=.05;at<=safe;at+=.05){
    const p=target.clone().addScaledVector(direction,at);
    assert.ok(p.y>=ground(p.x,p.z)+Math.min(3,.35+at*.06)-1e-8);
  }
  const camera=new THREE.PerspectiveCamera();camera.position.copy(wanted);camera.lookAt(target);
  const orientation=camera.quaternion.clone(),lens=camera.projectionMatrix.clone();
  const clearance=createCameraClearance(ground);clearance.update(camera,target,0);
  close(camera.position.distanceTo(target),safe);
  vectorClose(camera.position.clone().sub(target).normalize(),direction);
  assert.ok(camera.quaternion.angleTo(orientation)<1e-7,'terrain cannot select a new yaw or pitch');
  assert.deepEqual(camera.projectionMatrix.elements,lens.elements);
  assert.equal(clearance.stats().limited,true);
});

test('clearance contracts immediately but recovers gradually without moving at zero delta',()=>{
  let blocked=true;
  const clearance=createCameraClearance((_x,z)=>blocked&&z>=8?12:0);
  const target=new THREE.Vector3(0,2,0),wanted=new THREE.Vector3(0,6,24);
  const full=wanted.distanceTo(target),camera=new THREE.PerspectiveCamera();
  const update=(dt:number,cut=false)=>{camera.position.copy(wanted);camera.lookAt(target);clearance.update(camera,target,dt,cut);return camera.position.distanceTo(target);};
  const short=update(1/60);assert.ok(short<full/2);
  blocked=false;close(update(0),short);assert.equal(clearance.pending(),true);
  let previous=short;
  for(let frame=0;frame<240&&clearance.pending();frame++){
    const next=update(1/60);
    assert.ok(next>=previous-1e-8&&next<=full+1e-8);
    assert.ok(next-previous<(full-short)*.1,'recovery cannot jump by a large fraction of the released distance');
    assert.ok(next-previous<=30/60+1e-8,'outward recovery stays below the six-unit trunk probe window');
    previous=next;
  }
  close(previous,full);assert.equal(clearance.pending(),false);
  blocked=true;close(update(0),short);
  blocked=false;close(update(0,true),full);
  clearance.reset();close(update(0),full);
});

test('clearance recovery is time-based and does not add a second smoother to unobstructed camera motion',()=>{
  function recover(steps:number[]){
    let blocked=true;
    const clearance=createCameraClearance((_x,z)=>blocked&&z>=8?12:0);
    const shot=pose([0,6,24],[0,2,0]);clearance.update(shot.camera,shot.target,0);
    blocked=false;
    for(const dt of steps){shot.camera.position.set(0,6,24);clearance.update(shot.camera,shot.target,dt);}
    return shot.camera.position;
  }
  vectorClose(recover(Array(36).fill(1/60)),recover(Array(18).fill(1/30)));
  const clear=createCameraClearance(()=>0),target=new THREE.Vector3(0,2,0),camera=new THREE.PerspectiveCamera();
  for(const radius of [10,20,35,18]){
    const wanted=new THREE.Vector3(0,2+radius*.3,radius);
    camera.position.copy(wanted);clear.update(camera,target,1/60);
    vectorClose(camera.position,wanted);assert.equal(clear.pending(),false);
  }
});

test('representative camp, slope and creek sight lines keep their sampled eye clear of the actual terrain',()=>{
  for(const [x,z] of [[-35,2],[-21,8],[-27,-60],[3,48]]){
    const target=new THREE.Vector3(x,exteriorHeight(x,z)+1.5,z);
    for(const [yaw,pitch,distance] of [[0,.12,21],[1.7,.28,110],[-1.4,.75,110]]){
      const direction=new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
      const wanted=target.clone().addScaledVector(direction,distance);
      const safe=clearCameraDistance(target,wanted,exteriorHeight),eye=target.clone().addScaledVector(direction,safe);
      assert.ok(safe>0&&safe<=distance+1e-8);
      assert.ok(eye.y>=exteriorHeight(eye.x,eye.z)+Math.min(3,.35+safe*.06)-1e-7,`eye clearance at ${x}, ${z}, yaw ${yaw}`);
      vectorClose(eye.clone().sub(target).normalize(),direction);
    }
  }
});

test('a focus below a hillside is recovered to safe ground without changing the displayed bearing or pitch',()=>{
  const ground=(_x:number,z:number)=>5+.6*(z+3);
  const {camera,target}=pose([2,5,9],[2,3,-3]);
  const initialDirection=camera.position.clone().sub(target).normalize(),orientation=camera.quaternion.clone();
  const clearance=createCameraClearance(ground);clearance.update(camera,target,1/60);
  const distance=camera.position.distanceTo(target);
  assert.ok(target.y>=ground(target.x,target.z)+.35,'the recovered focus stays on the air side of the hillside');
  assert.ok(camera.position.y>=ground(camera.position.x,camera.position.z)+Math.min(3,.35+distance*.06)-1e-8,'the recovered eye has terrain clearance');
  vectorClose(camera.position.clone().sub(target).normalize(),initialDirection);
  assert.ok(camera.quaternion.angleTo(orientation)<1e-7);
  onOpticalAxis(camera,target);
});

test('wood clearance inspects the terrain-shortened eye instead of the original distant endpoint',t=>{
  const fixture=trunkFixture(28);t.after(()=>fixture.dispose());
  const ground=(_x:number,z:number)=>z>=32?8:0;
  const {camera,target}=pose([0,3,110],[0,3,0]);
  const terrainSafe=clearCameraDistance(target,camera.position,ground),observed:number[]=[];
  const clearance=createCameraClearance(ground,(focus,eye)=>{
    observed.push(Math.hypot(eye.x-focus.x,eye.y-focus.y,eye.z-focus.z));
    return fixture.guard.limit(focus,eye);
  });
  clearance.update(camera,target,1/60);
  assert.ok(terrainSafe<40,'terrain must materially shorten the original 110-unit shot');
  close(observed[0],terrainSafe);
  close(camera.position.z,27);
  assert.equal(clearance.stats().limited,true);assert.equal(clearance.pending(),false);
});

test('the recovering intermediate eye stops at nearby rendered wood and remains settled on later frames',t=>{
  const fixture=trunkFixture(14);t.after(()=>fixture.dispose());
  for(const fps of [30,60,120]){
    let terrainBlocked=true;
    const {camera,target}=pose([0,3,110],[0,3,0]);
    const clearance=createCameraClearance((_x,z)=>terrainBlocked&&z>=8?8:0,fixture.guard.limit);
    clearance.update(camera,target,1/fps);
    assert.ok(camera.position.z<8);
    terrainBlocked=false;
    let contacted=false;
    for(let frame=0;frame<fps;frame++){
      camera.position.set(0,3,110);clearance.update(camera,target,1/fps);
      assert.ok(camera.position.z<13.5,'outward recovery must not cross the same nearby wood face');
      if(Math.abs(camera.position.z-13)<1e-8)contacted=true;
      if(contacted){close(camera.position.z,13);assert.equal(clearance.pending(),false,'a stationary wood contact must not keep paused presentation alive');}
    }
    assert.equal(contacted,true,'the released terrain distance really recovers as far as the wood');
  }
});
