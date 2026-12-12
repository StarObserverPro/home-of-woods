import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {MOUNTAINS} from '../src/content/environment.ts';
import {bakeStandSky} from '../src/scene/stand-light.ts';
import {createStandField} from '../src/scene/outer-stand-field.ts';
import {canopyDefocus} from '../src/scene/overlook-optics-rules.ts';
import {createOverlookOptics} from '../src/scene/overlook-optics.ts';
import {expeditionMountainRange} from '../src/scene/mountain-range.ts';
import {Resources} from '../src/scene/resources.ts';

test('neighbour shade crosses spatial cells and is independent of build order',()=>{
  const site=createStandField(()=>0,[]).point(14,5);
  const p={...site,x:21,z:0,y:0,treeHeight:8,treeWidth:3};
  const q={...p,x:24,treeHeight:19},far={...p,x:2000};
  bakeStandSky({groups:[],leaders:[q,far],fringe:[p]});
  assert.equal(far.sky,1);assert.equal(q.sky,1);assert.ok(p.sky<q.sky);
  const sky=p.sky;
  bakeStandSky({groups:[],leaders:[p,q,far],fringe:[]});
  assert.equal(p.sky,sky);
  bakeStandSky({groups:[],leaders:[p],fringe:[]});
  assert.equal(p.sky,1);
});

test('flight keeps the actor and camp sharp, softens opposite forest, then restores ridge contrast',()=>{
  assert.equal(canopyDefocus(230,14),0);
  assert.equal(canopyDefocus(44,220),0);
  assert.ok(canopyDefocus(260,220,.55)<canopyDefocus(260,220,1.8));
  assert.ok(canopyDefocus(260,220)>canopyDefocus(700,220)*4);
  assert.equal(canopyDefocus(NaN,220),0);
  let previous=0;
  for(let i=0;i<260;i++){
    const strength=canopyDefocus(260,i);
    assert.ok(strength>=previous&&strength-previous<.03);
    previous=strength;
  }
  assert.ok(previous>.75);
});

test('a forest trip drops both valley render targets and the next frame rebuilds them',()=>{
  const camera=new THREE.PerspectiveCamera(48,1,.1,2500),scene=new THREE.Scene();
  const frame={amount:1,actorDistance:180,focusDistance:180,subject:{x:-35,z:2}};
  let width=450,released=0;
  const renderer={extensions:{has:()=>true},getPixelRatio:()=>1,
    getDrawingBufferSize:(v:THREE.Vector2)=>v.set(width,450),
    getRenderTarget:()=>null,getScissorTest:()=>false,getViewport:()=>{},getScissor:()=>{},
    setRenderTarget:(target:THREE.WebGLRenderTarget|null)=>target?.addEventListener('dispose',()=>released++),
    setScissorTest:()=>{},setViewport:()=>{},setScissor:()=>{},render:()=>{},
  } as unknown as THREE.WebGLRenderer;
  const optics=createOverlookOptics(renderer);
  optics.render(scene,camera,frame);
  assert.equal(optics.stats().targets,2);
  assert.ok(optics.stats().canopyRadiusPx>0);
  optics.releaseTargets();optics.releaseTargets();
  assert.equal(optics.stats().targets,0);assert.equal(released,2);
  width=811;optics.render(scene,camera,frame);
  assert.deepEqual(optics.stats().sceneResolution,[811,450]);
  assert.equal(optics.stats().motionExposureScale,0);
  optics.dispose();assert.equal(released,4);
});

test('the three excursion scenes use the same world-north landmarks and never register them as targets',()=>{
  const r=new Resources(),landmarks=expeditionMountainRange(r);
  assert.deepEqual(landmarks.group.children.map(x=>x.name),MOUNTAINS.map(x=>x.id));
  for(const mountain of landmarks.group.children){
    assert.ok(!mountain.castShadow&&!mountain.userData.expeditionPick);
    assert.equal(mountain.rotation.y,0);
  }
  r.dispose();
});
