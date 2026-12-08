import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Resources} from '../src/scene/resources.ts';
import {createExpeditionVegetation} from '../src/scene/expedition-vegetation.ts';
import type {ExpeditionVegetationFeature} from '../src/scene/expedition-vegetation.ts';

test('single and batched forest-floor features use the same slope and complete footprint support',t=>{
  const owner=new Resources(),heightAt=(x:number,z:number)=>7+x*.55-z*.25+.03*Math.sin(x*5)*Math.cos(z*3);
  const vegetation=createExpeditionVegetation(owner,{heightAt});t.after(()=>{vegetation.dispose();owner.dispose();});
  const point=new THREE.Vector3(),matrix=new THREE.Matrix4();
  for(const [i,kind] of (['fern','shrub','moss-rock'] as const).entries()){
    const x=2+i,z=-3-i,spec:ExpeditionVegetationFeature={id:`ground-${kind}`,kind,x,y:heightAt(x,z),z,
      rotation:.71,height:.85,radius:.65,variant:i};
    const single=vegetation.createFeature(spec,'mid'),batch=vegetation.batchFeatures([spec],'mid');
    let clearance=Infinity;
    for(const child of batch.children){
      const mesh=child as THREE.InstancedMesh,original=single.getObjectByName(mesh.name) as THREE.Mesh;
      mesh.getMatrixAt(0,matrix);
      for(let k=0;k<16;k++)assert.ok(Math.abs(matrix.elements[k]-original.matrixWorld.elements[k])<1e-6);
      const vertices=mesh.geometry.getAttribute('position');
      for(let k=0;k<vertices.count;k++){
        point.fromBufferAttribute(vertices,k).applyMatrix4(matrix);
        clearance=Math.min(clearance,point.y-heightAt(point.x,point.z));
      }
    }
    assert.ok(Math.abs(clearance-(kind==='moss-rock'?-.03:.002))<2e-6,`${kind}: ${clearance}`);
    assert.ok(new THREE.Vector3(0,1,0).applyQuaternion(single.quaternion).y<.97,'ground decorations follow the actual slope');
    const geometryCount=vegetation.stats().geometryCount;
    vegetation.releaseGroup(single);vegetation.releaseGroup(batch);
    assert.equal(vegetation.stats().geometryCount,geometryCount,'placement does not allocate unique geometry per plant');
  }
});

test('locally attached props and raised foliage retain their authored transform',t=>{
  const owner=new Resources(),vegetation=createExpeditionVegetation(owner,{heightAt:(x,z)=>10+x*.5-z*.3});
  t.after(()=>{vegetation.dispose();owner.dispose();});
  for(const kind of ['fallen-log','root-plate','moss-curtain','fern'] as const){
    const spec:ExpeditionVegetationFeature={id:kind,kind,x:1,y:2,z:3,rotation:.4};
    const group=vegetation.createFeature(spec);
    assert.deepEqual(group.position.toArray(),[1,2,3]);
    const expected=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),.4);
    assert.ok(group.quaternion.angleTo(expected)<1e-7);
  }
});
