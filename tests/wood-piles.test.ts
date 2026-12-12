import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createInventory,inventoryTransaction,stackKey,woodBatch} from '../src/domain/inventory.ts';
import {groundId} from '../src/domain/carrying.ts';
import {sceneAppearanceAt} from '../src/domain/scene-props.ts';
import {createHaulPresentation} from '../src/scene/haul-presentation.ts';
import {createCampProps} from '../src/scene/camp-props.ts';
import {Resources} from '../src/scene/resources.ts';
import {Models} from '../src/scene/models.ts';
import {auditCampWood} from '../src/scene/camp-wood-audit.ts';
import {heightAt} from '../src/world/surface.ts';
import {CLOSED_ACCESS} from '../src/world/regions.ts';

const stack=(itemId:string,delta:number)=>({itemId,qualityId:'ordinary',delta});
const point=(x:number,z:number)=>({kind:'ground',x,z});
const batchId='chop-7-test';

test('sorting hands off one pickable pile per stack, with exact terrain support and single-log masking',()=>{
  const r=new Resources(),haul=createHaulPresentation(r,new Models(r));
  const inventory=inventoryTransaction(createInventory(),[
    {...stack('wood',2),transport:point(-22.9,41),harvest:{batchId,regionId:'home-woodland',treeId:'test'}},
    {...stack('branch',2),transport:point(-19.9,41),cutBatch:batchId},
    {...stack('scrap-fuel',3),transport:point(-17.9,41),cutBatch:batchId},
    {...stack('wood',1),transport:point(-14.9,41),expeditionOrigin:{sourceId:'distant'}},
  ]);
  const before=JSON.stringify(inventory);
  haul.update(inventory,undefined,CLOSED_ACCESS,batchId);
  assert.deepEqual(haul.stats(),{batches:1,hits:1},'unrelated drops remain available');
  const outside=inventory.stacks.find(s=>s.expeditionOrigin)!;
  assert.ok(haul.logPlacement(groundId(outside)));
  haul.update(inventory);
  assert.deepEqual(haul.stats(),{batches:4,hits:4});
  haul.group.updateMatrixWorld(true);
  for(const stack of inventory.stacks){
    const id=groundId(stack),root=haul.group.getObjectByName(id)!;
    const center=root.position;
    assert.deepEqual(haul.point(id),{x:center.x,z:center.z});
    const ray=new THREE.Raycaster(center.clone().add(new THREE.Vector3(0,4,0)),new THREE.Vector3(0,-1,0));
    const hits=ray.intersectObjects(haul.hits.objects(),true);
    assert.ok(hits.some(hit=>haul.hits.resolve(hit.object)===id),id);
    const v=new THREE.Vector3();let pieces=0,lowest=Infinity;
    for(const mesh of root.children){
      if(!(mesh instanceof THREE.Mesh)||mesh.name==='pile-pick')continue;
      if(mesh.name!=='pole-lashing')pieces++;
      const position=mesh.geometry.getAttribute('position');
      for(let i=0;i<position.count;i++){
        v.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
        lowest=Math.min(lowest,v.y-heightAt(v.x,v.z));
      }
    }
    assert.equal(pieces,stack.quantity);
    assert.ok(lowest>0&&lowest<.02,'all vertices clear the ground and at least one touches');
  }
  const log=inventory.stacks.find(s=>s.harvest)!,id=groundId(log);
  const visible=()=>haul.group.getObjectByName(id)!.children.filter(o=>o.visible&&o.name==='camp-haul-log');
  const source=haul.logPlacement(id)!;
  haul.maskLog(id);assert.equal(visible().length,1);
  assert.ok(!visible()[0].matrixWorld.equals(source));
  haul.maskLog(null);assert.equal(visible().length,2);
  const less=inventoryTransaction(inventory,[{...log,delta:-1}]);
  haul.update(less);assert.equal(visible().length,1,'a partial pickup changes the same pile');
  assert.equal(before,JSON.stringify(inventory));
  haul.update(less,{x:125,z:-62});assert.equal(haul.hits.size,0);
  haul.update(less);assert.equal(haul.hits.size,4);
  haul.dispose();r.dispose();assert.equal(haul.group.children.length,0);assert.equal(haul.hits.size,0);
});

test('the three covered bays follow stored stock only, with separate bounds and no ghost pieces after use',()=>{
  const r=new Resources(),camp=createCampProps(r),appearance=sceneAppearanceAt(0);
  const item={...stack('wood',6),wood:woodBatch({lengthMm:3000,thicknessMm:260,straightness:'straight'})};
  const inventory=inventoryTransaction(createInventory(),[
    item,stack('branch',7),stack('scrap-fuel',11),
    {...stack('branch',1),transport:{kind:'carried'}},{...stack('scrap-fuel',3),transport:point(-19,12)},
  ]);
  const before=JSON.stringify(inventory);
  camp.update(0,appearance,inventory,0,false);
  assert.ok(camp.logPlacement(stackKey(item)));
  const bays=['stored-split-fuel','stored-logs','stored-trimmed-poles'].map(name=>camp.group.getObjectByName(name) as THREE.InstancedMesh);
  assert.deepEqual(bays.map(b=>b.count),[11,6,7]);
  const bounds=bays.map(b=>{b.computeBoundingBox();return b.boundingBox!;});
  assert.ok(bounds[0].max.x<bounds[1].min.x&&bounds[1].max.x<bounds[2].min.x);
  assert.deepEqual(auditCampWood([camp.group]).problems,[]);
  assert.equal(before,JSON.stringify(inventory));
  const lashing=camp.group.getObjectByName('stock-pole-lashing') as THREE.Mesh;
  let releases=0;lashing.geometry.addEventListener('dispose',()=>releases++);
  const reduced=inventoryTransaction(inventory,[{...item,delta:-6},stack('branch',-6),stack('scrap-fuel',-11)]);
  camp.update(1,appearance,reduced,0,false);
  assert.deepEqual(bays.map(b=>b.count),[0,0,1]);
  assert.equal(camp.logPlacement(stackKey(item)),null);
  assert.equal(camp.group.getObjectByName('stock-pole-lashing'),undefined,'no empty binding over a single pole');
  assert.equal(releases,1);
  camp.update(2,appearance,createInventory(),0,false);
  assert.deepEqual(bays.map(b=>b.count),[0,0,0]);
  camp.dispose();r.dispose();
});

test('a newly delivered log still has a real landing slot when the shelf was already full',()=>{
  const r=new Resources(),camp=createCampProps(r),appearance=sceneAppearanceAt(0);
  const delivered={...stack('wood',1),wood:woodBatch({lengthMm:2750,thicknessMm:210,straightness:'straight'})};
  const inventory=inventoryTransaction(createInventory(),[
    {...stack('wood',24),qualityId:'fine'},delivered,
  ]);
  const key=stackKey(delivered);
  camp.update(0,appearance,inventory,0,false,false,false,key);
  assert.ok(camp.logPlacement(key),'the target for the arriving log exists during the unload stroke');
  const {stock,logs}=camp.stats();
  assert.ok(stock>logs);
  camp.update(1,appearance,inventory,0,false);
  assert.equal(camp.stats().stock,stock);
  assert.equal(camp.stats().logs,logs);
  camp.dispose();r.dispose();
});
