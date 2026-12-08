import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {cameraTreeRevealCoverage,createCameraTreeReveal} from '../src/scene/camera-tree-reveal.ts';

const cameraAt=(eye:THREE.Vector3,center:THREE.Vector3)=>{
  const camera=new THREE.PerspectiveCamera(40,390/844,.1,1000);camera.position.copy(eye);camera.lookAt(center);camera.updateMatrixWorld(true);return camera;
};
const shader=()=>({vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader,
  uniforms:{}} as Parameters<THREE.Material['onBeforeCompile']>[0]);
const renderer={} as THREE.WebGLRenderer;

test('foreground wood and crowns reveal the whole body while background and side trees remain solid',()=>{
  const center=new THREE.Vector3(0,1.2,0),eye=new THREE.Vector3(0,4,20),camera=cameraAt(eye,center);
  for(const body of [new THREE.Vector3(0,.1,0),new THREE.Vector3(0,1.2,0),new THREE.Vector3(0,2.9,0),new THREE.Vector3(.7,1.2,0)]){
    const foreground=eye.clone().lerp(body,.5);
    assert.ok(cameraTreeRevealCoverage(foreground,camera,center)<=.12,'feet, torso, head and arms remain readable through a foreground tree');
  }
  assert.equal(cameraTreeRevealCoverage(new THREE.Vector3(0,1.2,-3),camera,center),1,'trees behind the actor keep their appearance');
  assert.equal(cameraTreeRevealCoverage(new THREE.Vector3(5,1.2,10),camera,center),1,'trees outside the actor silhouette keep their appearance');
  assert.equal(cameraTreeRevealCoverage(eye.clone().lerp(center,.5),camera,center,false),1,'inspection can disable the reveal completely');
});

test('the near-eye reveal clears every direction and restores coverage smoothly by six units',()=>{
  const center=new THREE.Vector3(0,1.2,0),eye=new THREE.Vector3(0,4,20),camera=cameraAt(eye,center);
  const coverage=(radius:number)=>cameraTreeRevealCoverage(eye.clone().add(new THREE.Vector3(radius*.8,0,-radius*.6)),camera,center);
  assert.equal(coverage(.5),0);assert.ok(coverage(3)<1e-10);assert.equal(coverage(6),1);
  const values=[3,3.5,4,4.5,5,5.5,6].map(coverage);
  for(let i=1;i<values.length;i++)assert.ok(values[i]>=values[i-1]);
  assert.ok(values[3]>.4&&values[3]<.6,'the rim provides partial coverage rather than an abrupt visibility switch');
});

test('near foreground bark clears the level view beyond the small body window',()=>{
  const eye=new THREE.Vector3(0,1.65,14),center=new THREE.Vector3(0,1.2,0),camera=cameraAt(eye,new THREE.Vector3(0,1.65,0));
  // The workbench walk regression put a broad trunk roughly 2–3 units from
  // the eye. Its edge lies well outside the projected actor silhouette.
  assert.equal(cameraTreeRevealCoverage(new THREE.Vector3(1.2,1.65,11.5),camera,center),0);
  assert.ok(cameraTreeRevealCoverage(new THREE.Vector3(1.5,1.65,10.9),camera,center)<.08);
  assert.equal(cameraTreeRevealCoverage(new THREE.Vector3(4,1.65,8),camera,center),1,'side trees beyond the foreground clearance remain solid');
});

test('the reveal follows the displayed camera, including translated and rotated views',()=>{
  const center=new THREE.Vector3(0,1.2,0),eye=new THREE.Vector3(0,4,20),camera=cameraAt(eye,center);
  const world=new THREE.Vector3(.3,1.6,9),before=cameraTreeRevealCoverage(world,camera,center);
  const transform=new THREE.Matrix4().makeRotationY(1.1);transform.setPosition(-44,20,14.4);
  const movedCenter=center.clone().applyMatrix4(transform),movedEye=eye.clone().applyMatrix4(transform);
  const moved=cameraAt(movedEye,movedCenter);
  assert.ok(Math.abs(cameraTreeRevealCoverage(world.clone().applyMatrix4(transform),moved,movedCenter)-before)<1e-8);
  const turned=cameraAt(new THREE.Vector3(20,4,0),center);
  assert.equal(cameraTreeRevealCoverage(world,turned,center),1,'a tree no longer between the actual eye and actor restores immediately');
});

test('the visible shader composes material hooks and resolves each instance in world space without touching draw or shadow ownership',()=>{
  const material=new THREE.MeshStandardMaterial(),depth=new THREE.MeshDepthMaterial(),geometry=new THREE.BoxGeometry(1,8,1);
  const trees=new THREE.InstancedMesh(geometry,material,2),root=new THREE.Group();root.add(trees);trees.customDepthMaterial=depth;
  trees.setMatrixAt(0,new THREE.Matrix4().makeTranslation(-44,20,14));trees.setMatrixAt(1,new THREE.Matrix4().makeTranslation(100,20,14));
  const originalMatrices=Array.from(trees.instanceMatrix.array),originalDepth=depth.onBeforeCompile;
  let previousCalls=0,laterCalls=0;
  material.onBeforeCompile=function(program){previousCalls++;program.uniforms.previous={value:7};};
  material.customProgramCacheKey=()=>':prior-weather';
  const reveal=createCameraTreeReveal();reveal.bind(root);reveal.bind(root);reveal.update({x:-44,y:21.2,z:14});
  const installed=material.onBeforeCompile;
  material.onBeforeCompile=function(program,render){installed.call(this,program,render);laterCalls++;program.uniforms.later={value:8};};
  const compiled=shader();material.onBeforeCompile(compiled,renderer);
  assert.equal(previousCalls,1);assert.equal(laterCalls,1);assert.equal(compiled.uniforms.previous.value,7);assert.equal(compiled.uniforms.later.value,8);
  assert.match(compiled.vertexShader,/#ifdef USE_INSTANCING\s+howTreeRevealWorld=instanceMatrix\*howTreeRevealWorld;/);
  assert.match(compiled.vertexShader,/vHowTreeRevealWorld=\(modelMatrix\*howTreeRevealWorld\).xyz/);
  assert.match(compiled.fragmentShader,/distance\(vHowTreeRevealWorld,cameraPosition\)/);
  assert.match(compiled.fragmentShader,/howTreeRevealDither\(gl_FragCoord.xy\)/);
  assert.equal(material.transparent,false);assert.equal(material.alphaHash,false);assert.equal(material.depthWrite,true);
  assert.equal(trees.customDepthMaterial,depth);assert.equal(depth.onBeforeCompile,originalDepth);
  assert.deepEqual(Array.from(trees.instanceMatrix.array),originalMatrices);assert.equal(trees.count,2);
  assert.deepEqual(reveal.stats(),{enabled:true,boundMaterials:1,compiledMaterials:1,center:[-44,21.2,14]});
  reveal.update({x:-41,y:22,z:16},false);
  assert.deepEqual(compiled.uniforms.howTreeRevealCenter.value.toArray(),[-41,22,16]);assert.equal(compiled.uniforms.howTreeRevealEnabled.value,0);
  const later=material.onBeforeCompile;reveal.dispose();assert.equal(material.onBeforeCompile,later,'disposing never removes a later lighting wrapper');
  assert.equal(compiled.uniforms.howTreeRevealEnabled.value,0);
  material.dispose();depth.dispose();geometry.dispose();trees.dispose();
});

test('new shared-material meshes inherit the reveal and released materials restore their original hook',()=>{
  const material=new THREE.MeshStandardMaterial(),original=material.onBeforeCompile,originalKey=material.customProgramCacheKey;
  const reveal=createCameraTreeReveal();reveal.bindMaterial(material);reveal.update({x:0,y:1.2,z:0});
  const originalVersion=material.version,newTree=new THREE.Mesh(new THREE.BoxGeometry(),material);reveal.bind(newTree);
  assert.equal(material.version,originalVersion,'streamed copies do not recompile or duplicate the hook');
  const compiled=shader();material.onBeforeCompile(compiled,renderer);assert.equal(reveal.stats().compiledMaterials,1);
  reveal.dispose();assert.equal(material.onBeforeCompile,original);assert.equal(material.customProgramCacheKey,originalKey);
  assert.equal(compiled.uniforms.howTreeRevealEnabled.value,0);assert.equal(reveal.stats().boundMaterials,0);
  newTree.geometry.dispose();material.dispose();
});

test('eye-level building reveal preserves physical cloth and wood materials instead of replacing the entire building',()=>{
  const cloth=new THREE.MeshPhysicalMaterial({roughness:.94,sheen:.4,side:THREE.DoubleSide}),wood=new THREE.MeshStandardMaterial();
  const map=new THREE.Texture();cloth.map=map;
  const geometry=new THREE.BoxGeometry(8,5,.2),wall=new THREE.Mesh(geometry,cloth),post=new THREE.Mesh(geometry,wood);
  const building=new THREE.Group();building.add(wall,post);wall.castShadow=true;
  const reveal=createCameraTreeReveal();reveal.bind(building);reveal.update({x:0,y:1.2,z:0});
  const compiled={vertexShader:THREE.ShaderLib.physical.vertexShader,fragmentShader:THREE.ShaderLib.physical.fragmentShader,uniforms:{}} as Parameters<THREE.Material['onBeforeCompile']>[0];
  cloth.onBeforeCompile(compiled,renderer);
  assert.equal(wall.material,cloth);assert.equal(cloth.map,map);assert.equal(cloth.sheen,.4);assert.equal(cloth.side,THREE.DoubleSide);
  assert.equal(cloth.transparent,false);assert.equal(cloth.depthWrite,true);assert.equal(wall.castShadow,true);
  assert.match(compiled.fragmentShader,/howTreeRevealCoverage\(\)<howTreeRevealDither/);
  const eye=new THREE.Vector3(0,1.65,14),center=new THREE.Vector3(0,1.2,0),camera=cameraAt(eye,new THREE.Vector3(0,1.65,0));
  assert.ok(cameraTreeRevealCoverage(new THREE.Vector3(0,1.4,7),camera,center)<.12,'the wall between eye and torso reveals the actor');
  assert.equal(cameraTreeRevealCoverage(new THREE.Vector3(4,1.4,7),camera,center),1,'unrelated wall surface remains opaque');
  assert.equal(cameraTreeRevealCoverage(new THREE.Vector3(0,1.4,-7),camera,center),1,'a building behind the player is not faded');
  reveal.dispose();geometry.dispose();cloth.dispose();wood.dispose();map.dispose();
});
