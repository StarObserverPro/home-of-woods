import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {createTree} from '../src/scene/actions/tree.js';
import {CUT} from '../src/scene/actions/motion.js';
import {makeTrees} from '../src/world/layout.ts';
import {treeSolidShadowVertexCount} from '../src/scene/tree-shadow-range.ts';

function fixture(){
  const resources=new Resources(),models=new Models(resources);
  const tree=makeTrees().find(t=>t.woodland?.species==='hemlock'&&t.woodland.layer==='pole')!;
  assert.ok(tree,'exercise an actual harvestable camp tree');
  const source=models.sourceForTree(tree);
  return {resources,models,tree,source};
}
function crowns(root:THREE.Object3D){
  const result:THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>[]=[];
  root.traverseVisible(o=>{if(o instanceof THREE.Mesh)result.push(o);});return result;
}
const copy=(attribute:THREE.BufferAttribute|THREE.InterleavedBufferAttribute)=>Float32Array.from(attribute.array);

test('real Models static baking preserves the authored smooth crown normals and solid-shadow boundary',t=>{
  const {resources,models,tree,source}=fixture();t.after(()=>{models.clear();resources.dispose();});
  const original=createTree(source,tree.kind,{staticOnly:true});t.after(()=>original.dispose());
  original.root.updateMatrixWorld(true);
  const crownMeshes=crowns(original.crown),expected:number[]=[];
  let differsFromFlat=false;
  for(const mesh of crownMeshes){
    const flattened=mesh.geometry.clone();flattened.computeVertexNormals();
    const authored=mesh.geometry.getAttribute('normal');
    differsFromFlat ||= authored.array.some((n,i)=>Math.abs(n-flattened.getAttribute('normal').array[i])>.01);
    flattened.dispose();
    const transformed=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    expected.push(...transformed.getAttribute('normal').array);transformed.dispose();
  }
  assert.ok(differsFromFlat,'the fixture contains authored smooth normals that a flat recomputation would erase');
  const versions=crownMeshes.map(mesh=>[mesh.geometry.getAttribute('position').version,mesh.geometry.getAttribute('normal').version]);
  original.update(0,'climb',true,false);
  assert.deepEqual(crownMeshes.map(mesh=>[mesh.geometry.getAttribute('position').version,mesh.geometry.getAttribute('normal').version]),versions,'static-only baking does not scan/upload rigid crown attributes');
  const baked=models.treeGeometry(tree.kind,true,tree),solid=treeSolidShadowVertexCount(baked)!;
  assert.ok(Number.isInteger(solid)&&solid>0);
  assert.deepEqual(baked.getAttribute('normal').array.slice(solid*3),Float32Array.from(expected),'the actual merged crown retains source normals after its action-tree adapter');
  const weight=baked.getAttribute('shadowSolidWeight');
  assert.ok(weight.array.slice(0,solid).every(value=>value===1));
  assert.ok(weight.array.slice(solid).every(value=>value===0),'the fix does not change the wood-only shadow prefix');
});

test('action crown updates only at real ground deformation and restores source normals on scrub or reset',t=>{
  const {resources,models,tree,source}=fixture();t.after(()=>{models.clear();resources.dispose();});
  const baked=models.treeGeometry(tree.kind,true,tree),bakedPosition=copy(baked.getAttribute('position')),bakedNormal=copy(baked.getAttribute('normal'));
  const sourceCrown=source.getObjectByName('crown') as THREE.Mesh;
  const sourcePosition=copy(sourceCrown.geometry.getAttribute('position')),sourceNormal=copy(sourceCrown.geometry.getAttribute('normal'));
  const action=createTree(source,tree.kind);t.after(()=>action.dispose());
  const meshes=crowns(action.crown),initial=meshes.map(mesh=>({position:copy(mesh.geometry.getAttribute('position')),normal:copy(mesh.geometry.getAttribute('normal'))}));
  const versions=()=>meshes.map(mesh=>[mesh.geometry.getAttribute('position').version,mesh.geometry.getAttribute('normal').version]);
  const expectOriginal=()=>meshes.forEach((mesh,i)=>{
    assert.deepEqual(mesh.geometry.getAttribute('position').array,initial[i].position);
    assert.deepEqual(mesh.geometry.getAttribute('normal').array,initial[i].normal);
  });
  const untouched=versions();
  action.root.position.set(7,4,-9);action.root.rotation.set(.1,.8,-.05);action.root.scale.set(.83,1.17,.96);
  for(const [time,mode,reduced] of [[0,'climb',true],[3.3,'climb',false],[CUT.fallStart+.01,'fell',true]] as const){
    action.update(time,mode,reduced,false);expectOriginal();assert.deepEqual(versions(),untouched);
  }
  action.setGround((x,z)=>.08*x-.03*z);
  action.update(CUT.impact,'fell',true,false);
  assert.ok(meshes.some((mesh,i)=>mesh.geometry.getAttribute('position').array.some((value,j)=>value!==initial[i].position[j])),'actual landing compresses some leaves against the shared ground');
  assert.ok(meshes.some((mesh,i)=>mesh.geometry.getAttribute('normal').array.some((value,j)=>value!==initial[i].normal[j])),'deformed leaves acquire normals for their actual surface');
  const point=new THREE.Vector3(),local=new THREE.Matrix4(),rootInverse=action.root.matrixWorld.clone().invert();
  for(const mesh of meshes){
    local.multiplyMatrices(rootInverse,mesh.matrixWorld);const position=mesh.geometry.getAttribute('position');
    for(let i=0;i<position.count;i++){
      point.fromBufferAttribute(position,i).applyMatrix4(local);
      assert.ok(point.y>=.08*point.x-.03*point.z+.025-2e-6,'clamped leaves respect the slope under a rotated, nonuniformly scaled root');
    }
    assert.ok(mesh.geometry.getAttribute('normal').array.every(Number.isFinite));
  }
  const fallen=meshes.map(mesh=>({position:copy(mesh.geometry.getAttribute('position')),normal:copy(mesh.geometry.getAttribute('normal'))}));
  const landedVersions=versions();
  action.update(CUT.impact,'fell',true,false);
  assert.deepEqual(versions(),landedVersions,'holding an identical landing pose does not upload or recompute normals');
  assert.deepEqual(sourceCrown.geometry.getAttribute('position').array,sourcePosition);
  assert.deepEqual(sourceCrown.geometry.getAttribute('normal').array,sourceNormal);
  assert.deepEqual(baked.getAttribute('position').array,bakedPosition);assert.deepEqual(baked.getAttribute('normal').array,bakedNormal,'the cached standing tree never borrows the mutable crown buffer');

  // Backward scrubbing can remove contact while the felling action remains active.
  action.update(CUT.fallStart+.01,'fell',true,false);expectOriginal();
  const scrubbed=versions();action.update(CUT.fallStart+.01,'fell',true,false);assert.deepEqual(versions(),scrubbed);
  action.update(CUT.impact,'fell',true,false);
  meshes.forEach((mesh,i)=>{assert.deepEqual(mesh.geometry.getAttribute('position').array,fallen[i].position);assert.deepEqual(mesh.geometry.getAttribute('normal').array,fallen[i].normal);});
  action.update(0,'climb',true,false);expectOriginal();
  const restored=versions();action.update(3.3,'climb',false,false);expectOriginal();assert.deepEqual(versions(),restored,'returning to rigid branch sway keeps the restored normals and uploads nothing');
});
