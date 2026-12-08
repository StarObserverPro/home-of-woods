import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {parseGeometryFile} from './glb-fixtures.ts';
import {Resources} from '../src/scene/resources.ts';
import {createFieldPack,setFieldPackLayer} from '../src/scene/character-equipment.ts';

test('a narrow local torso fits the admitted straps without changing pack geometry, anchors or section thickness',async()=>{
  const resources=new Resources(),asset=await parseGeometryFile('public/assets/characters/field-pack.glb');
  asset.scene.traverse(object=>{
    if(!(object instanceof THREE.Mesh))return;
    resources.own(object.geometry);
    for(const material of Array.isArray(object.material)?object.material:[object.material])resources.own(material);
  });
  const models={clone:()=>asset.scene.clone(true)},actor=new THREE.Group(),chest=new THREE.Bone();
  actor.userData.j01WalkDuration=1;chest.name='spine_02';actor.add(chest);
  const body=resources.own(new THREE.CylinderGeometry(1,1,1,48,12).scale(.22,.8,.18).translate(0,-.25,.02));
  const count=body.getAttribute('position').count,weights=new Float32Array(count*4);
  for(let i=0;i<count;i++)weights[i*4]=1;
  body.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(new Uint16Array(count*4),4));
  body.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  const skeleton=resources.own(new THREE.Skeleton([chest]));
  for(const part of ['shirt-canvas','shirt-indigo']){
    const shirt=new THREE.SkinnedMesh(body,resources.own(new THREE.MeshStandardMaterial()));
    shirt.userData.j01Part=part;actor.add(shirt);shirt.bind(skeleton);
  }
  const source=asset.scene.getObjectByName('field-pack-shoulder-straps') as THREE.Mesh;
  const original=Array.from(source.geometry.getAttribute('position').array);
  const readOriginalOrder=(mesh:THREE.Mesh)=>{
    const result=new Map<number,THREE.Vector3>(),index=mesh.geometry.index!,p=mesh.geometry.getAttribute('position');
    for(let i=0;i<source.geometry.index!.count;i++){
      result.set(source.geometry.index!.getX(i),new THREE.Vector3().fromBufferAttribute(p,index.getX(i)));
    }
    return result;
  };
  for(const variant of ['starter','travel'] as const){
    const mount=new THREE.Group();if(variant==='travel')mount.rotation.y=Math.PI;chest.add(mount);
    const pack=createFieldPack(resources,models,{variant,localMount:true});mount.add(pack);
    const mesh=pack.getObjectByName('field-pack-shoulder-straps') as THREE.Mesh;
    const canvas=pack.getObjectByName('field-pack-canvas') as THREE.Mesh,canvasBefore=canvas.geometry;
    setFieldPackLayer(resources,pack,'field-shirt');
    const first=mesh.geometry,points=readOriginalOrder(mesh),p=source.geometry.getAttribute('position');
    let moved=0;
    for(let i=0;i<p.count;i+=4){
      const shifts=[0,1,2,3].map(j=>points.get(i+j)!.clone().sub(new THREE.Vector3().fromBufferAttribute(p,i+j)));
      if(shifts[0].length()>.00001)moved++;
      for(const shift of shifts)assert.ok(shift.distanceTo(shifts[0])<1e-6,'all four corners keep the same section translation');
      if([0,1,2,3].every(j=>p.getZ(i+j)<.20))assert.ok(shifts[0].length()<1e-6,'rear bag anchors remain authored');
      const physical=shifts[0].clone().multiply(mesh.scale).multiplyScalar(variant==='starter'?.47:.55);
      assert.ok(physical.length()<=.162,'the local fit is bounded in the attachment frame');
    }
    assert.ok(moved>8,'the real strap sweep receives a torso fit');
    assert.equal(canvas.geometry,canvasBefore,'fitting never replaces the pack body');
    assert.equal(mesh.geometry.index!.count,source.geometry.index!.count,'fitting preserves closed strip topology');
    setFieldPackLayer(resources,pack,'original');setFieldPackLayer(resources,pack,'field-shirt');
    assert.equal(mesh.geometry,first,'returning to a shirt reuses the same immutable fitted geometry');

    // First fitting during a different live pose must still use the same bind
    // envelope. Otherwise selecting an outfit while reaching deforms its pack.
    chest.rotation.x=.37;actor.position.set(4,2,-3);actor.updateMatrixWorld(true);
    const other=createFieldPack(resources,models,{variant,localMount:true});mount.add(other);
    setFieldPackLayer(resources,other,'field-shirt');
    const posed=readOriginalOrder(other.getObjectByName('field-pack-shoulder-straps') as THREE.Mesh);
    for(const [id,point]of points)assert.ok(point.distanceTo(posed.get(id)!)<1e-6,'live bone pose cannot change the rest fit');
    chest.rotation.x=0;actor.position.set(0,0,0);actor.updateMatrixWorld(true);
  }
  assert.deepEqual(Array.from(source.geometry.getAttribute('position').array),original,'the admitted GLB template is never mutated');
  resources.dispose();
});
