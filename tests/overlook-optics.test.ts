import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CAMERA} from '../src/content/world.ts';
import {OVERLOOK} from '../src/content/camera.ts';
import {navigationOpticsProjection,navigationDollyScale,navigationZoomForProjection,overlookAmount,overlookFocusBands,overlookCoC,overlookBufferSize,perspectiveViewDistance,actorLensWeights,closeLensCoC,cameraMotionLengthPx,cameraMotionExposureScale} from '../src/scene/overlook-optics-rules.ts';
import {createAnchoredOverlook} from '../src/scene/anchored-overlook.ts';
import {applyNavigationOptics} from '../src/scene/overlook-optics.ts';
import {positionNavigationCamera,updateNavigationForecast} from '../src/scene/camera-forecast.ts';
import {exteriorHeight} from '../src/world/horizon.js';

const close=(a:number,b:number,e=1e-8)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);

test('ordinary level and pitched close views retain their lens, while panoramas use a rotated full-frame gate',()=>{
  const ordinary={elevation:CAMERA.elevation,zoom:CAMERA.zoom,distance:CAMERA.distance};
  for(const aspect of [16/9,390/844]){
    for(const mobile of [false,true]){
      const lens=navigationOpticsProjection(ordinary,aspect,mobile);
      assert.equal(lens.fov,40);assert.equal(lens.zoom,CAMERA.zoom*(mobile?1.45:1));
      assert.equal(lens.amount,0);assert.equal(lens.dollyScale,1);
      for(const elevation of [-Math.PI/18,.3,Math.PI*35/180]){
        const raised=navigationOpticsProjection({...ordinary,elevation},aspect,mobile);
        close(raised.verticalFov,lens.verticalFov);
        assert.equal(raised.amount,0,'ordinary pitching cannot change the panorama projection weight');
      }
    }
  }
  const aerial={elevation:OVERLOOK.maxElevation,zoom:CAMERA.minZoom,distance:220};
  const landscape=navigationOpticsProjection(aerial,1.6,false),portrait=navigationOpticsProjection(aerial,390/844,true);
  close(landscape.horizontalFov,2*Math.atan(36/32)*180/Math.PI);
  close(portrait.verticalFov,landscape.horizontalFov);
  assert.ok(portrait.verticalFov<100,'portrait remains inside the 16 mm rotated gate');
  assert.equal(landscape.focalLengthMm,16);
  for(const aspect of [16/9,844/390]){
    const wide=navigationOpticsProjection(aerial,aspect,false);
    close(wide.verticalFov,68);
    assert.ok(wide.focalLengthMm>=12&&wide.focalLengthMm<16,'extra-wide framing has an explicit bounded focal range');
  }
  assert.ok(navigationOpticsProjection({...aerial,zoom:1.5},16/9,false).horizontalFov<landscape.horizontalFov,'zooming in still narrows aerial framing');
});

test('actual and forecast navigation have matching matrices across resize and return',()=>{
  // The focus is a point above the real surface, as it is for a standing actor.
  const target={x:-12,y:exteriorHeight(-12,7)+1.5,z:7};
  const actual=new THREE.PerspectiveCamera(40,1,.1,3200),forecast=actual.clone();
  for(const aspect of [1.6,390/844,844/390])for(const elevation of [0,.24,.380001,.55,OVERLOOK.maxElevation]){
    actual.aspect=aspect;
    const mobile=aspect<.8;
    for(const distance of [14,110,146,220]){
      const pose={yaw:.5,elevation,zoom:.61,distance};
      positionNavigationCamera(actual,pose,target);
      applyNavigationOptics(actual,pose,mobile);actual.updateProjectionMatrix();actual.updateMatrixWorld(true);
      updateNavigationForecast(forecast,actual,pose,target,mobile);
      assert.deepEqual(forecast.projectionMatrix.elements,actual.projectionMatrix.elements);
      assert.deepEqual(forecast.matrixWorldInverse.elements,actual.matrixWorldInverse.elements);
      const offset=actual.position.clone().sub(new THREE.Vector3(target.x,target.y,target.z));
      assert.ok(offset.length()<=distance+1e-8,'terrain can shorten the boom, never extend it');
      close(Math.atan2(offset.x,offset.z),pose.yaw);
      close(Math.atan2(offset.y,Math.hypot(offset.x,offset.z)),pose.elevation);
      assert.ok(actual.position.y>=exteriorHeight(actual.position.x,actual.position.z)+.3,
        'a retracted near camera retains physical clearance without an artificial vertical lift');
    }
  }
  applyNavigationOptics(actual,{elevation:CAMERA.elevation,zoom:CAMERA.zoom},true);
  close(actual.fov,40);close(actual.zoom,CAMERA.zoom*1.45);
});

test('terrain retracts a low creek view along its requested bearing and leaves a clear sight line',()=>{
  const target=new THREE.Vector3(3,exteriorHeight(3,48)+1.5,48);
  const actual=new THREE.PerspectiveCamera(40,1.6,.1,3200),forecast=actual.clone();
  for(const yaw of [-2.18,.5,2.36]){
    const pose={yaw,elevation:.24,zoom:.76,distance:110};
    positionNavigationCamera(actual,pose,target);
    applyNavigationOptics(actual,pose,false);actual.updateProjectionMatrix();actual.updateMatrixWorld(true);
    updateNavigationForecast(forecast,actual,pose,target,false);
    const offset=actual.position.clone().sub(target),distance=offset.length();
    assert.ok(distance>1&&distance<pose.distance,'the fixed creek cases actually exercise retraction');
    close(Math.atan2(offset.x,offset.z),yaw);
    close(Math.atan2(offset.y,Math.hypot(offset.x,offset.z)),pose.elevation);
    assert.deepEqual(forecast.matrixWorldInverse.elements,actual.matrixWorldInverse.elements);
    const probes=Math.ceil(distance/.2);
    for(let i=0;i<=probes;i++){
      const p=target.clone().lerp(actual.position,i/probes);
      assert.ok(p.y>exteriorHeight(p.x,p.z)+.3,'the focus-to-camera segment stays above the visible ground');
    }
  }
});

test('zoom-out dolly uses the existing radius rate and returns without a second camera state',()=>{
  for(const aspect of [1.6,16/9,844/390,390/844]){
    const rig=createAnchoredOverlook(),target={x:-9.5,y:27.5,z:20.75},mobile=aspect<.8;
    const span=()=>{const p=rig.plan().current,l=navigationOpticsProjection(p,aspect,mobile);return p.distance*Math.tan(l.verticalFov*Math.PI/360);};
    const original=span();let previous=original;
    for(let i=0;i<22;i++)rig.zoomBy(1/1.18,target);
    close(rig.plan().desired.distance,220);
    for(let i=0;rig.pending()&&i<600;i++){
      const before=rig.plan().current;
      rig.update(1/60,target);
      const after=rig.plan().current,currentSpan=span();
      assert.ok(after.distance-before.distance<=OVERLOOK.distanceRate/60+1e-8);
      assert.ok(currentSpan>=previous-1e-8,'zooming out must continuously expand the target plane');
      previous=currentSpan;
    }
    assert.equal(rig.pending(),false);close(rig.plan().current.distance,220);
    assert.ok(span()>original*2.5,'the panorama is substantially wider than ordinary navigation');
    assert.deepEqual(rig.plan().anchor,target);
    rig.requestFollow();
    for(let i=0;rig.pending()&&i<600;i++){
      const before=rig.plan().current;rig.update(1/60,target);
      assert.ok(Math.abs(rig.plan().current.distance-before.distance)<=OVERLOOK.distanceRate/60+1e-8);
    }
    assert.equal(rig.groundReady(),true);close(rig.plan().current.distance,CAMERA.distance);close(span(),original);
  }
  close(navigationDollyScale(.70),1);close(navigationDollyScale(.50),2);
  assert.ok(navigationDollyScale(.699999)-1<1e-8,'dolly enters continuously');
});

test('a borrowed close view hands its radius and projection back without a lens jump',()=>{
  for(const aspect of [1.6,390/844]){
    const mobile=aspect<.8,elevation=.24,zoom=navigationZoomForProjection(1,elevation,aspect,mobile);
    close(navigationOpticsProjection({elevation,zoom},aspect,mobile).zoom,1);
    const rig=createAnchoredOverlook();rig.releaseFocus({yaw:.1,elevation,zoom,distance:21},{x:0,y:20,z:0});
    close(rig.plan().current.distance,21);
    rig.update(0,{x:0,y:20,z:0});close(rig.plan().current.distance,21);
    rig.update(.1,{x:0,y:20,z:0});close(rig.plan().current.distance,24);
  }
});

test('lift enters continuously, broad midground stays sharp, and sky is excluded',()=>{
  const before=overlookAmount({elevation:.38,zoom:.76}),after=overlookAmount({elevation:.38001,zoom:.76});
  assert.equal(before,0);assert.ok(after<1e-7);
  const bands=overlookFocusBands(110);
  for(const depth of [bands.nearSharp,110,220,bands.farSharp])assert.equal(overlookCoC(depth,110),0);
  assert.equal(overlookCoC(bands.nearFull,110),-1);
  assert.equal(overlookCoC(bands.farFull,110),1);
  assert.equal(overlookCoC(3199,110,1,true),0);
  assert.equal(overlookCoC(2,110,0),0);
  assert.ok(overlookCoC(500,110)>0&&overlookCoC(500,110)<1);
});

test('depth reconstruction is perspective-correct and reduced buffers remain bounded on odd sizes',()=>{
  const near=.1,far=3200;
  for(const distance of [.1,10,110,3200]){
    const raw=(far-near*far/distance)/(far-near);
    close(perspectiveViewDistance(raw,near,far),distance,1e-5);
  }
  const s=overlookBufferSize(391,845,true);
  assert.equal(s.blurWidth,196);assert.equal(s.blurHeight,423);
  assert.equal(s.estimatedBytes,391*845*12+196*423*8);
  assert.deepEqual(overlookBufferSize(0,0,false),{width:1,height:1,blurWidth:1,blurHeight:1,estimatedBytes:20});
});

test('actual camera-to-actor range continuously exchanges close chroma for off-axis astigmatism',()=>{
  assert.deepEqual(actorLensWeights(14),{close:1,astigmatism:0,panorama:0});
  let previous=actorLensWeights(14);
  for(let d=15;d<=220;d++){
    const w=actorLensWeights(d);
    assert.ok(w.close<=previous.close&&w.astigmatism>=previous.astigmatism&&w.panorama>=previous.panorama);
    close(w.close+w.astigmatism,1);previous=w;
  }
  assert.deepEqual(previous,{close:0,astigmatism:1,panorama:1});
});
test('close focus preserves work plane, softens distant mountains with a bounded reciprocal-depth curve',()=>{
  for(const z of [10,14,20])assert.equal(closeLensCoC(z,14),0);
  assert.ok(closeLensCoC(60,14)>closeLensCoC(35,14));
  assert.equal(closeLensCoC(300,14),1);
  assert.ok(closeLensCoC(3,14)<0);assert.equal(closeLensCoC(300,14,true),0);
});
test('exposure is based on pixel speed rather than frame displacement, with deadzone and cap',()=>{
  assert.equal(cameraMotionLengthPx(36),0);assert.ok(cameraMotionLengthPx(80)<.3);
  close(cameraMotionLengthPx(240),1);close(cameraMotionLengthPx(480),2);
  close(cameraMotionLengthPx(1200),3.2);close(cameraMotionLengthPx(1200,true),2.56);
  for(const dt of [1/30,1/60,1/120])close(240*dt*cameraMotionExposureScale(dt),1);
  assert.equal(cameraMotionExposureScale(.2),0);assert.equal(cameraMotionExposureScale(0),0);
});
