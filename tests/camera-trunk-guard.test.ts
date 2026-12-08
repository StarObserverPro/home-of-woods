import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createCameraTrunkGuard} from '../src/scene/camera-trunk-guard.ts';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {makeTrees} from '../src/world/layout.ts';

const weighted=(geometry:THREE.BufferGeometry,name='shadowSolidWeight',value=1)=>{
  geometry.setAttribute(name,new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count).fill(value),1));
  return geometry;
};
const trunk=(x=0,z=10,radius=1)=>{
  const mesh=new THREE.Mesh(weighted(new THREE.CylinderGeometry(radius,radius,12,20)),new THREE.MeshBasicMaterial());
  mesh.name='test-trunk';mesh.position.set(x,6,z);return mesh;
};

test('focus-to-eye rays find the entering bark face even when the eye is already inside a trunk',()=>{
  const root=new THREE.Group(),tree=trunk();root.add(tree);
  const target=new THREE.Vector3(0,3,0),eye=new THREE.Vector3(0,3,10.5),before=eye.clone();
  const guard=createCameraTrunkGuard(root),distance=guard.limit(target,eye);
  assert.ok(distance>8&&distance<9,'the eye stops before the entering face, not after the exit face');
  assert.equal(guard.stats().hit?.name,'test-trunk');
  assert.deepEqual(eye,before,'the guard reports a radius and cannot alter the requested bearing');
  assert.equal(tree.position.z,10);assert.equal(tree.visible,true);
  tree.geometry.dispose();(tree.material as THREE.Material).dispose();
});

test('leaf weights and ordinary trees far from the eye do not collapse a panorama',()=>{
  const root=new THREE.Group(),far=trunk(0,5),leaf=trunk(0,99);
  leaf.geometry.getAttribute('shadowSolidWeight').array.fill(0);root.add(far,leaf);
  const target=new THREE.Vector3(0,3,0),eye=new THREE.Vector3(0,3,100),guard=createCameraTrunkGuard(root);
  assert.equal(guard.limit(target,eye),100);
  leaf.geometry.getAttribute('shadowSolidWeight').array.fill(.5);
  assert.equal(guard.limit(target,eye),100,'solid weight must be greater than one half');
  leaf.geometry.setAttribute('barkWeight',new THREE.BufferAttribute(new Float32Array(leaf.geometry.getAttribute('position').count).fill(1),1));
  const distance=guard.limit(target,eye);
  assert.ok(distance>96&&distance<99,'only the trunk by the eye shortens the panorama');
  for(const mesh of [far,leaf]){mesh.geometry.dispose();(mesh.material as THREE.Material).dispose();}
});

test('parallel offset rays protect the near plane when the center ray narrowly misses bark',()=>{
  const root=new THREE.Group(),tree=trunk(.6,9,.4);root.add(tree);
  const target=new THREE.Vector3(0,3,0),eye=new THREE.Vector3(0,3,10),guard=createCameraTrunkGuard(root);
  root.updateMatrixWorld(true);
  const center=new THREE.Raycaster(target,new THREE.Vector3(0,0,1),4,10);
  assert.equal(center.intersectObject(tree,false).length,0);
  assert.ok(guard.limit(target,eye)<9,'an offset near-plane ray still sees the nearby trunk');
  tree.geometry.dispose();(tree.material as THREE.Material).dispose();
});

test('the eye keeps its half-unit clearance while approaching a trunk front face',()=>{
  const root=new THREE.Group(),tree=trunk();root.add(tree);
  const target=new THREE.Vector3(0,3,0),guard=createCameraTrunkGuard(root);
  for(const requested of [8.25,8.5,8.625,8.75,9]){
    const distance=guard.limit(target,new THREE.Vector3(0,3,requested));
    assert.ok(Math.abs(distance-Math.min(requested,8.5))<1e-6,
      `requested ${requested} retains the same safe contact point before the face`);
  }
  tree.geometry.dispose();(tree.material as THREE.Material).dispose();
});

test('trunk protection follows visible ancestors, materials and the live instanced draw count',()=>{
  const scene=new THREE.Group(),root=new THREE.Group();scene.add(root);
  const geometry=weighted(new THREE.CylinderGeometry(1,1,12,12)),material=new THREE.MeshBasicMaterial();
  const trees=new THREE.InstancedMesh(geometry,material,2);trees.name='instanced-trunks';root.add(trees);
  trees.setMatrixAt(0,new THREE.Matrix4().makeTranslation(0,6,2));
  trees.setMatrixAt(1,new THREE.Matrix4().makeTranslation(0,6,10));trees.computeBoundingSphere();
  const target=new THREE.Vector3(0,3,0),eye=new THREE.Vector3(0,3,10.5),guard=createCameraTrunkGuard(root);
  trees.count=1;assert.equal(guard.limit(target,eye),10.5,'unused capacity is not visible geometry');
  trees.count=2;assert.ok(guard.limit(target,eye)<9);assert.equal(guard.stats().hit?.instanceId,1);
  scene.visible=false;assert.equal(guard.limit(target,eye),10.5);scene.visible=true;
  root.visible=false;assert.equal(guard.limit(target,eye),10.5);root.visible=true;
  material.visible=false;assert.equal(guard.limit(target,eye),10.5);material.visible=true;
  trees.visible=false;assert.equal(guard.limit(target,eye),10.5);trees.visible=true;
  trees.count=0;assert.equal(guard.limit(target,eye),10.5);
  geometry.dispose();material.dispose();trees.dispose();
});

test('wood broadphase includes mixed-weight triangle edges and refreshes changed geometry attributes',()=>{
  const root=new THREE.Group();root.position.set(7,2,-4);root.rotation.y=.7;root.scale.setScalar(1.3);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([-2,0,9,0,4,9,2,0,9],3));
  const weight=new THREE.Float32BufferAttribute([0,0,0],1);geometry.setAttribute('shadowSolidWeight',weight);
  const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial());root.add(mesh);root.updateMatrixWorld(true);
  const target=new THREE.Vector3(-1,.5,6).applyMatrix4(root.matrixWorld);
  const eye=new THREE.Vector3(-1,.5,10).applyMatrix4(root.matrixWorld),wanted=eye.distanceTo(target);
  const guard=createCameraTrunkGuard(root);
  assert.ok(Math.abs(guard.limit(target,eye)-wanted)<1e-8);
  weight.setX(0,1);weight.needsUpdate=true;
  assert.ok(guard.limit(target,eye)<wanted-.5,
    'interpolated wood extends away from the one positive vertex and survives parent transforms');
  assert.equal(guard.stats().candidates,1);
  geometry.dispose();(mesh.material as THREE.Material).dispose();
});

test('the wood broadphase excludes nearby crowns whose actual wood lies outside the eye segment',()=>{
  const root=new THREE.Group(),tree=trunk(5,9,.4);
  // A wide, non-solid triangle makes the whole mesh bound intersect the ray.
  const old=tree.geometry.toNonIndexed(),positions=Array.from(old.getAttribute('position').array);
  const count=old.getAttribute('position').count;positions.push(-8,0,-3,8,0,-3,0,16,-3);
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  const weights=new Float32Array(count+3);weights.fill(1,0,count);
  geometry.setAttribute('shadowSolidWeight',new THREE.BufferAttribute(weights,1));
  tree.geometry.dispose();old.dispose();tree.geometry=geometry;root.add(tree);
  const target=new THREE.Vector3(0,3,0),eye=new THREE.Vector3(0,3,10),guard=createCameraTrunkGuard(root);
  let casts=0;const original=tree.raycast.bind(tree);tree.raycast=(ray,hits)=>{casts++;original(ray,hits);};
  assert.equal(guard.limit(target,eye),10);
  assert.equal(casts,0,'a nearby canopy cannot force five full triangle casts when its wood is outside the eye corridor');
  assert.equal(guard.stats().sceneMeshes,1);assert.equal(guard.stats().candidates,0);
  geometry.dispose();(tree.material as THREE.Material).dispose();
});

test('the actual tree-slot-16-8 mesh protects the reported mobile close-view eye',()=>{
  const resources=new Resources(),models=new Models(resources);
  try{
    const tree=makeTrees().find(value=>value.id==='tree-slot-16-8');assert.ok(tree);
    const source=JSON.stringify(tree),forest=models.createForest([tree]);
    const target=new THREE.Vector3(-44,22.5753,14.4),eye=new THREE.Vector3(-53.4194,27.5671,32.493);
    const guard=createCameraTrunkGuard(forest.group),wanted=eye.distanceTo(target),safe=guard.limit(target,eye);
    assert.ok(safe<wanted-.5,'the exact failed close view must retract from actual production bark');
    assert.ok(safe>wanted-7,'the fix stays local to the eye');
    assert.equal(guard.stats().hit?.name,tree.id);
    assert.equal(JSON.stringify(tree),source,'tree positions, identities and gameplay data remain untouched');
  }finally{resources.dispose();}
});
