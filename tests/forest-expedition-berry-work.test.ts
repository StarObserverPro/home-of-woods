import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {berrySourceVisual,berryWorkItemGrip,createBerryDryingRack,createBerryWorkItem} from '../src/scene/expedition-berry-work.ts';
import {populateExpeditionProduce} from '../src/scene/expedition-produce.ts';
import {createExpeditionVegetation} from '../src/scene/expedition-vegetation.ts';
import {Resources} from '../src/scene/resources.ts';
import {cachedExpeditionLayout,expeditionCanStand,expeditionHeightAt} from '../src/world/forest-expedition.ts';

const v=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const visualMesh=(object:THREE.Object3D)=>object.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;

function vertices(mesh:THREE.Mesh){
  const attribute=mesh.geometry.getAttribute('position'), index=mesh.geometry.getIndex();
  return Array.from({length:index?.count??attribute.count},(_,i)=>
    v().fromBufferAttribute(attribute,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld));
}

function crossesSurface(mesh:THREE.Mesh,target:THREE.Mesh){
  const points=vertices(mesh);
  for(let i=0;i<points.length;i+=3)for(let j=0;j<3;j++){
    const start=points[i+j],end=points[i+(j+1)%3],direction=end.clone().sub(start),length=direction.length();
    if(length>1e-7&&new THREE.Raycaster(start,direction.normalize(),0,length+1e-7).intersectObject(target,false).length)return true;
  }
  return false;
}

function geometryNear(mesh:THREE.Mesh,point:THREE.Vector3){
  const points=vertices(mesh), triangle=new THREE.Triangle(), projection=v();
  let minimum=Infinity;
  for(let i=0;i<points.length;i+=3){
    triangle.set(points[i],points[i+1],points[i+2]);
    minimum=Math.min(minimum,triangle.closestPointToPoint(point,projection).distanceTo(point));
  }
  return minimum;
}

test('every reachable Juneberry bunch remains on the real tree until that bunch transfers',()=>{
  for(const mapId of ['mixed','lower'] as const){
    const layout=cachedExpeditionLayout(mapId),site=layout.resourceSites.find(row=>row.role==='tree-fruit')!;
    const host=layout.trees.find(tree=>tree.id===site.hostTreeId)!;
    const resources=new Resources();
    const vegetation=createExpeditionVegetation(resources,{heightAt:(x,z)=>expeditionHeightAt(mapId,x,z)});
    const trees=vegetation.batchTrees([host],'mid');
    const instance=trees.children.find(mesh=>mesh.name==='trunk') as THREE.InstancedMesh;
    const bark=resources.own(new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    const trunk=new THREE.Mesh(instance.geometry,bark);
    instance.getMatrixAt(0,trunk.matrixWorld);
    const base=new THREE.Group(),harvest=new THREE.Group();
    base.add(harvest);
    assert.equal(populateExpeditionProduce(site,mapId,base,harvest,host,vegetation,resources),true);
    assert.equal(expeditionCanStand(layout,site.x,site.z),true);
    base.updateMatrixWorld(true);
    const visual=berrySourceVisual(harvest)!;
    const branch=base.getObjectByName('reachable-serviceberry-shoot') as THREE.Mesh;
    const probe=new THREE.Mesh(branch.geometry,bark);
    probe.matrixWorld.copy(branch.matrixWorld);
    assert.ok(crossesSurface(branch,trunk),`${site.id} shoots emerge from actual host wood`);
    const handGeometry=visualMesh(createBerryWorkItem(resources,'serviceberry','hand')).geometry;
    for(let remaining=4;remaining>0;remaining--){
      const bunch=harvest.children[4-remaining],fruit=visualMesh(bunch);
      const point=visual.target(remaining,v())!;
      const reach=Math.hypot(point.x-site.x,point.z-site.z);
      assert.ok(reach>.46&&reach<.65,'hanging fruit clears the torso and stays within the common standing reach');
      const brace=visual.support(remaining);
      assert.ok(geometryNear(branch,brace)<.03,'left hand bears on a real fork');
      assert.ok(brace.distanceTo(point)>.17,'hands remain separate');
      assert.ok(point.y-site.y > 1.33 && point.y-site.y < 1.53);
      assert.ok(geometryNear(fruit,point)<.017,'the grasp is on the visible berry stem');
      assert.ok(crossesSurface(fruit,probe),`${site.id} bunch ${remaining} joins its pedicel`);
      assert.equal(fruit.geometry,handGeometry);
      const orientation=visual.orientation(remaining,new THREE.Quaternion())!;
      assert.ok(orientation.angleTo(bunch.getWorldQuaternion(new THREE.Quaternion()))<1e-6);
      visual.update(remaining);
      assert.equal(harvest.children.filter(cluster=>cluster.visible).length,remaining);
      visual.update(remaining,true);
      assert.equal(harvest.children.filter(cluster=>cluster.visible).length,remaining-1);
      assert.deepEqual(visual.target(remaining,v()),point,'the handoff keeps its original target');
      assert.deepEqual(visual.orientation(remaining,new THREE.Quaternion()),orientation);
      visual.update(remaining-1);
      assert.equal(harvest.children.filter(cluster=>cluster.visible).length,remaining-1);
    }
    const rest=visual.target(3,v())!;
    visual.flex(.56);assert.ok(visual.target(3,v())!.y<rest.y-.02);
    visual.flex(.69);assert.ok(visual.target(3,v())!.y>rest.y,'the remaining bunch follows the spring-back');
    visual.flex(0);assert.ok(visual.target(3,v())!.distanceTo(rest)<1e-7);
    assert.equal(visual.target(0,v()),null);
    assert.ok(branch.visible);
    vegetation.dispose();resources.dispose();
  }
});

test('the sieve rests on the tabletop, supports real berries and exposes the front pickup edge',()=>{
  const resources=new Resources(),rack=createBerryDryingRack(resources);
  const sieve=visualMesh(rack.root);
  const boxes=(object:THREE.Object3D)=>new THREE.Box3().setFromObject(object,true);
  const dimensions=boxes(sieve);
  assert.ok(Math.abs(dimensions.min.y)<1e-6);
  assert.ok(dimensions.max.x-dimensions.min.x<1.04);
  assert.ok(dimensions.max.z-dimensions.min.z<.66);
  assert.equal(new THREE.Raycaster(v(.034,.10,.032),v(0,-1,0)).intersectObject(sieve,false).length,0,'the woven slots remain open');
  rack.root.position.set(3,1.26,8);rack.root.rotation.y=.74;rack.root.updateMatrixWorld(true);
  const items=rack.root.children.slice(1),fresh=items.slice(0,3),dried=items.slice(3);
  for(const item of items){
    const points=vertices(visualMesh(item)),lower=boxes(item).min.y;
    const supported=points.filter(point=>point.y<=lower+.003).some(point=>{
      const hit=new THREE.Raycaster(point.clone().add(v(0,.004,0)),v(0,-1,0),0,.006).intersectObject(sieve,false)[0];
      return hit&&Math.abs(point.y-hit.point.y)<.004;
    });
    assert.ok(supported,`${item.name} has a real floor contact`);
  }
  for(let count=0;count<3;count++){
    rack.update(count,0,null);
    const target=rack.target('input',v());
    assert.ok(rack.root.worldToLocal(target.clone()).z>.16);
    assert.ok(geometryNear(visualMesh(fresh[count]),target)<.017);
  }
  rack.update(0,2,null);
  const output=rack.target('output',v());
  assert.ok(rack.root.worldToLocal(output.clone()).z>.16);
  assert.ok(geometryNear(visualMesh(dried[1]),output)<.018,'the output uses the visible grab edge');
  rack.update(0,2,null,true);
  assert.equal(dried[1].visible,false);
  assert.equal(dried[0].visible,true);
  assert.deepEqual(rack.target('output',v()),output);
  assert.ok(rack.orientation('output',new THREE.Quaternion()).angleTo(dried[1].getWorldQuaternion(new THREE.Quaternion()))<1e-6);
  rack.update(2,2,null,false,true);
  const occupiedSlot=rack.target('input',v(),1);
  assert.ok(fresh[1].visible&&!dried[0].visible,'fresh transfer uses the same clear sieve surface');
  rack.update(1,2,null,false,true);
  assert.equal(fresh[1].visible,false);
  assert.deepEqual(rack.target('input',v(),1),occupiedSlot,'fresh transfer keeps the actual slot while count changes');
  for(const type of ['serviceberry','dried-forest-fruit'] as const){
    const ground=createBerryWorkItem(resources,type,'ground'), hand=createBerryWorkItem(resources,type,'hand');
    assert.ok(Math.abs(boxes(ground).min.y)<1e-6,'ground model rests at its origin');
    assert.equal(visualMesh(ground).geometry,visualMesh(hand).geometry);
    hand.updateMatrixWorld(true);
    assert.ok(geometryNear(visualMesh(hand),v())<.018,'the hand model keeps the same physical gripping edge');
    const orientation=new THREE.Quaternion(), grip=berryWorkItemGrip(ground,v(),orientation);
    assert.ok(geometryNear(visualMesh(ground),grip)<.018);
    assert.ok(orientation.angleTo(visualMesh(ground).getWorldQuaternion(new THREE.Quaternion()))<1e-6);
  }
  resources.dispose();
});

test('drying compresses the actual contents and only shows packed output once committed',()=>{
  const resources=new Resources(),rack=createBerryDryingRack(resources);
  const first=rack.root.children[1],material=visualMesh(first).material;
  const geometry=visualMesh(first).geometry, allocation=resources.stats();
  let releasedGeometry=0,releasedMaterial=0;
  geometry.addEventListener('dispose',()=>releasedGeometry++);
  material.addEventListener('dispose',()=>releasedMaterial++);
  const names=()=>rack.root.children.slice(1).filter(item=>item.visible).map(item=>item.name);
  rack.update(3,0,0);
  const ripe=material.color.clone();
  assert.deepEqual(names(),Array(3).fill('serviceberry-cluster'));
  rack.update(3,0,.92);
  assert.ok(first.scale.y<.52&&material.color.g<ripe.g*.50);
  assert.deepEqual(names(),Array(3).fill('serviceberry-cluster'));
  rack.update(0,2,null);
  assert.deepEqual(names(),Array(2).fill('dried-berry-portion'));
  assert.deepEqual(resources.stats(),allocation);
  resources.dispose();resources.dispose();
  assert.equal(releasedGeometry,1);
  assert.equal(releasedMaterial,1);
});
