import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {EXPEDITION_RESOURCES} from '../src/content/expedition-resources.ts';
import {createExpeditionGood,createExpeditionTimber,expeditionGoodVariantForSource} from '../src/scene/expedition-goods.ts';
import {placeExpeditionGroundSupport} from '../src/scene/expedition-ground-support.ts';
import {expeditionGatherVisual,populateExpeditionProduce} from '../src/scene/expedition-produce.ts';
import {createExpeditionVegetation} from '../src/scene/expedition-vegetation.ts';
import {createExpeditionWorkObject,placeExpeditionGroundObject} from '../src/scene/expedition-work-item.ts';
import {Resources} from '../src/scene/resources.ts';
import {cachedExpeditionLayout,expeditionHeightAt} from '../src/world/forest-expedition.ts';

function meshes(root:THREE.Object3D){
  const parts:THREE.Mesh[]=[];
  root.traverse(object=>{if(object instanceof THREE.Mesh)parts.push(object);});
  return parts;
}

function worldVertices(mesh:THREE.Mesh){
  const position=mesh.geometry.getAttribute('position'),index=mesh.geometry.index;
  return Array.from({length:index?.count??position.count},(_,i)=>
    new THREE.Vector3().fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld));
}

function crosses(part:THREE.Mesh,support:THREE.Mesh,material:THREE.Material){
  const ray=new THREE.Raycaster();
  function trace(from:THREE.Mesh,to:THREE.Mesh){
    const points=worldVertices(from),surface=new THREE.Mesh(to.geometry,material);
    surface.matrixWorld.copy(to.matrixWorld);
    for(let i=0;i<points.length;i+=3)for(let j=0;j<3;j++){
      const start=points[i+j],direction=points[i+(j+1)%3].clone().sub(start),length=direction.length();
      if(length<=1e-8)continue;
      ray.set(start,direction.normalize());ray.far=length+1e-8;
      if(ray.intersectObject(surface,false).length)return true;
    }
    return false;
  }
  return trace(part,support)||trace(support,part);
}

function nearest(vertices:THREE.Vector3[],point:THREE.Vector3){
  const triangle=new THREE.Triangle(),projection=new THREE.Vector3();
  let distance=Infinity;
  for(let i=0;i<vertices.length;i+=3){
    triangle.set(vertices[i],vertices[i+1],vertices[i+2]);
    distance=Math.min(distance,triangle.closestPointToPoint(point,projection).distanceTo(point));
  }
  return distance;
}

test('raw forest goods reuse their mesh for hand and ground, with distinct registered shapes',()=>{
  const owner=new Resources();
  const models=[
    ['forest-berry'],['red-forest-berry'],['blue-forest-berry'],['forest-nut','hazel'],['forest-nut','beech'],['tree-resin'],
    ...['spruce-cone','pine-cone','maple-samara','aspen-catkin','birch-catkin','hazel-seed'].map(kind=>['forest-seed',kind]),
    ['mushroom'],['conifer-mushroom'],['hardwood-mushroom'],['wood-mushroom'],['shelf-mushroom'],['wood-ear'],
    ['branch','straight'],['branch','curved'],['wood','spruce'],
  ];
  const silhouettes=new Set<string>();
  for(const [id,variant] of models){
    const hand=createExpeditionGood(owner,id,'hand',variant),ground=createExpeditionGood(owner,id,'ground',variant);
    assert.ok(hand&&ground,id);
    const [handMesh]=meshes(hand.root),[groundMesh]=meshes(ground.root);
    assert.equal(handMesh.geometry,groundMesh.geometry,id);
    assert.equal(meshes(hand.root).length,1,id);
    assert.ok(Math.abs(new THREE.Box3().setFromObject(ground.root,true).min.y)<1e-7,id);
    assert.ok(hand.grip.getWorldPosition(new THREE.Vector3()).length()<1e-7,id);
    const {position,color}=handMesh.geometry.attributes,shape=[position.count];
    assert.ok(position.array.every(Number.isFinite)&&color.array.every(Number.isFinite),id);
    for(let i=0;i<position.count;i+=29)shape.push(position.getX(i),position.getY(i),position.getZ(i),color.getX(i),color.getY(i),color.getZ(i));
    const signature=shape.join(',');
    assert.ok(!silhouettes.has(signature),[id,variant].join(' '));
    silhouettes.add(signature);
  }
  assert.equal(createExpeditionGood(owner,'unknown','ground'),null);
  const spec=EXPEDITION_RESOURCES['long-timber'].woodSpec!;
  const log=createExpeditionTimber(owner,'ground',spec,'spruce');
  const box=new THREE.Box3().setFromObject(log.root,true),size=box.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x-spec.lengthMm*.001)<.002);
  assert.ok(Math.abs(size.y-spec.thicknessMm*.001)<.002);
  assert.ok(log.otherGrip);
  const main=log.grip.getWorldPosition(new THREE.Vector3()),other=log.otherGrip.getWorldPosition(new THREE.Vector3());
  assert.ok(main.x<0&&other.x>0&&Math.abs(main.x+other.x)<1e-7);
  assert.ok(Math.abs(other.x-main.x-.76)<1e-7);
  const logVertices=worldVertices(meshes(log.root)[0]);
  assert.ok(nearest(logVertices,main)<.020&&nearest(logVertices,other)<.020);
  assert.ok(log.toolContact);
  const edge=log.toolContact.getWorldPosition(new THREE.Vector3());
  assert.ok(edge.y<main.y&&edge.z<0&&nearest(logVertices,edge)<.001);
  const custom=createExpeditionTimber(owner,'ground',{lengthMm:1700,thicknessMm:140});
  const customSize=new THREE.Box3().setFromObject(custom.root,true).getSize(new THREE.Vector3());
  assert.ok(Math.abs(customSize.x-1.70)<.002&&Math.abs(customSize.y-.14)<.002);
  const allocation=owner.stats(),geometry=meshes(log.root)[0].geometry;
  let disposals=0;
  geometry.addEventListener('dispose',()=>disposals++);
  createExpeditionTimber(owner,'hand',spec,'spruce');
  assert.deepEqual(owner.stats(),allocation);
  owner.dispose();owner.dispose();
  assert.equal(disposals,1);
});

test('the same rigid load keeps its world support when transferred between scene groups',()=>{
  const owner=new Resources(),point={x:4,z:-2},yaw=.67;
  const spec=EXPEDITION_RESOURCES['long-timber'].woodSpec!;
  const source=createExpeditionTimber(owner,'ground',spec),drop=createExpeditionTimber(owner,'ground',spec);
  const props=new THREE.Group();props.position.set(8,2,-3);props.rotation.y=-.6;props.add(drop.root);
  // The staged loose prop can be hidden until the transaction reaches its visual transfer frame.
  drop.root.visible=false;
  let samples=0;
  const floor=(x:number,z:number)=>.08*x+.12*z+.016*x*z;
  const heightAt=(x:number,z:number)=>{samples++;return floor(x,z);};
  placeExpeditionGroundSupport(source.root,point,yaw,heightAt);
  placeExpeditionGroundSupport(drop.root,point,yaw,heightAt);
  const sourcePosition=source.root.getWorldPosition(new THREE.Vector3());
  const sourceRotation=source.root.getWorldQuaternion(new THREE.Quaternion());
  assert.ok(sourcePosition.distanceTo(drop.root.getWorldPosition(new THREE.Vector3()))<1e-7);
  assert.ok(sourceRotation.angleTo(drop.root.getWorldQuaternion(new THREE.Quaternion()))<1e-7);
  const clearance=Math.min(...worldVertices(meshes(drop.root)[0]).map(p=>p.y-floor(p.x,p.z)));
  assert.ok(Math.abs(clearance-.002)<1e-6);

  const before=samples;
  drop.root.position.y+=.8;
  placeExpeditionGroundSupport(drop.root,point,yaw,heightAt);
  assert.equal(samples,before);
  assert.ok(sourcePosition.distanceTo(drop.root.getWorldPosition(new THREE.Vector3()))<1e-7);
  owner.dispose();
});

test('registered forest portions rest on the real terrain or touch their real wooden support',()=>{
  for(const id of ['upper','mixed','lower'] as const){
    const layout=cachedExpeditionLayout(id),owner=new Resources(),ground=(x:number,z:number)=>expeditionHeightAt(id,x,z);
    const vegetation=createExpeditionVegetation(owner,{heightAt:ground});
    const twoSided=owner.own(new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    for(const site of layout.resourceSites){
      if(site.role==='tree-fruit'||site.role==='sap')continue;
      const base=new THREE.Group(),harvest=new THREE.Group();
      const x=site.x+1.6,z=site.z-.7; base.position.set(x,ground(x,z),z); base.add(harvest);
      const host=layout.trees.find(tree=>tree.id===site.hostTreeId);
      assert.ok(populateExpeditionProduce(site,id,base,harvest,host,vegetation,owner),site.id);
      base.updateMatrixWorld(true);
      const visual=expeditionGatherVisual(harvest);
      assert.ok(visual,site.id);
      assert.equal(visual.variant,expeditionGoodVariantForSource(site.id),site.id);
      const wood=base.getObjectByName(site.id+'-host')?.getObjectByName(site.substrate+'-wood')??(
        visual.support==='wood'&&host?vegetation.createTree(host,'mid').getObjectByName('trunk'):undefined);
      const stem=base.getObjectByName('harvest-woody-attachment');
      if(visual.support==='wood')assert.ok(wood instanceof THREE.Mesh,site.id);
      if(stem)assert.ok(stem instanceof THREE.Mesh&&wood instanceof THREE.Mesh&&crosses(stem,wood,twoSided),`${site.id} stem`);
      for(const [i,part] of harvest.children.entries()){
        const [mesh]=meshes(part),pos=worldVertices(mesh),p=visual.target(harvest.children.length-i,new THREE.Vector3())!;
        assert.ok(nearest(pos,p)<.020,`${site.id} portion ${i} grip touches its body`);
        if(visual.support==='wood'){
          assert.ok(crosses(mesh,(stem??wood) as THREE.Mesh,twoSided),`${site.id} portion ${i} touches a wood surface`);
        }else{
          const clearance=Math.min(...pos.map(q=>q.y-ground(q.x,q.z)));
          assert.ok(Math.abs(clearance-.002)<1e-5,`${site.id} portion ${i} ground gap ${clearance}`);
        }
      }
      if(site.role==='long-timber'){
        const edge=visual.toolTarget?.(1,new THREE.Vector3());
        assert.ok(edge&&nearest(worldVertices(meshes(harvest)[0]),edge)<.001,`${site.id} lever stops on the visible side`);
        const output=site.groundOutput;
        assert.ok(output);
        const batch={item:'wood',sourceId:site.id,wood:EXPEDITION_RESOURCES['long-timber'].woodSpec,groundYaw:output.yaw} as const;
        const looseWood=createExpeditionWorkObject(owner,batch,'ground'),original=harvest.children[0];
        base.add(looseWood.root);
        placeExpeditionGroundObject(looseWood,batch,output,ground);
        assert.ok(original.getWorldPosition(new THREE.Vector3()).distanceTo(looseWood.root.getWorldPosition(new THREE.Vector3()))<1e-7,`${site.id} stays on its original ground support`);
        assert.ok(original.getWorldQuaternion(new THREE.Quaternion()).angleTo(looseWood.root.getWorldQuaternion(new THREE.Quaternion()))<1e-7,`${site.id} keeps its original yaw and terrain tilt`);
        const plate=base.getObjectByName(site.id+'-root');
        assert.ok(plate?.children.length);
        const rootGap=Math.min(...meshes(plate).flatMap(part=>worldVertices(part)).map(q=>q.y-ground(q.x,q.z)));
        assert.ok(Math.abs(rootGap-.002)<1e-5,`${site.id} root plate gaps ${rootGap}`);
      }
    }
    vegetation.dispose();owner.dispose();
  }
});
