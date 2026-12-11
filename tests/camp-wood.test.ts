import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {campBoard,campRoundTimber} from '../src/scene/camp-timber.ts';
import {applyCampWoodAsset} from '../src/scene/camp-wood-assets.ts';
import {woodFinishNames,woodMaterial} from '../src/scene/wood-grain.ts';
import {WOOD_FINISHES} from '../src/content/wood-grain.ts';
import {auditCampWood} from '../src/scene/camp-wood-audit.ts';
import {Resources} from '../src/scene/resources.ts';
import {scrapGeometry} from '../src/scene/scrap-geometry.ts';
import {buildBridgeDeck} from '../src/scene/creek-bridge.ts';
import {createCampProps} from '../src/scene/camp-props.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {createInventory,inventoryTransaction} from '../src/domain/inventory.ts';
import {sceneAppearanceAt} from '../src/domain/scene-props.ts';
import {bridgeHeightAt} from '../src/world/traversal.ts';
import {heightAt} from '../src/world/surface.ts';

const cut=woodFinishNames.indexOf('cut');

test('a raw timber bows between the original flat ends and keeps its seam closed',()=>{
  const a=campRoundTimber(.15,.18,2.4,'branch',{kind:'branch'});
  const b=campRoundTimber(.15,.18,2.4,'branch',{kind:'branch'});
  const {sides,rows}=a.userData.campRoundTimber;
  const positions=a.getAttribute('position'),normal=a.getAttribute('normal'),finish=a.getAttribute('woodFinish');
  assert.deepEqual(positions.array,b.getAttribute('position').array);
  const cylinder=new THREE.CylinderGeometry(.15,.18,2.4,sides,rows),compare=cylinder.getAttribute('position');
  const v=new THREE.Vector3(),center=new THREE.Vector3();
  for(let j=0;j<=rows;j++){
    const first=j*(sides+1),last=first+sides;
    assert.ok(v.fromBufferAttribute(positions,first).distanceTo(new THREE.Vector3().fromBufferAttribute(positions,last))<1e-7);
    assert.ok(v.fromBufferAttribute(normal,first).distanceTo(new THREE.Vector3().fromBufferAttribute(normal,last))<1e-7);
    if(j===Math.floor(rows/2))for(let i=0;i<sides;i++)center.add(v.fromBufferAttribute(positions,first+i));
  }
  assert.ok(Math.hypot(center.x,center.z)/sides>.035,'the bent silhouette is present in geometry');
  for(let i=(sides+1)*(rows+1);i<positions.count;i++){
    assert.equal(finish.getX(i),cut);
    assert.ok(v.fromBufferAttribute(positions,i).equals(new THREE.Vector3().fromBufferAttribute(compare,i)));
    assert.ok(Math.abs(normal.getY(i))>.99999);
  }
  a.dispose();b.dispose();cylinder.dispose();
});

test('fitted boards and bridge tread preserve the datum, splintered faces receive relief',()=>{
  const material=new THREE.MeshBasicMaterial();
  const board=campBoard([2.4,.20,.8],'tabletop',{fitted:true});
  const mesh=new THREE.Mesh(board,material);
  for(const x of [-.8,0,.8])for(const z of [-.25,0,.25]){
    const [hit]=new THREE.Raycaster(new THREE.Vector3(x,2,z),new THREE.Vector3(0,-1,0)).intersectObject(mesh);
    assert.ok(hit&&Math.abs(hit.point.y-.10)<1e-6);
  }
  const bridge=buildBridgeDeck(),p=bridge.getAttribute('position'),finish=bridge.getAttribute('woodFinish');
  let tread=0;
  for(let i=0;i<p.count;i++)if(woodFinishNames[finish.getX(i)]==='tread'){
    assert.ok(Math.abs(p.getY(i)-bridgeHeightAt(p.getX(i),p.getZ(i)))<1e-4);
    tread++;
  }
  assert.ok(tread>0);
  const scrap=scrapGeometry(),attr=scrap.getAttribute('woodFinish');
  const scrapFinishes=new Set(Array.from({length:attr.count},(_,i)=>woodFinishNames[attr.getX(i)]));
  assert.deepEqual(scrapFinishes,new Set(['split','bark']));
  assert.equal(WOOD_FINISHES.cut.relief,0);
  assert.ok(WOOD_FINISHES.bark.relief>WOOD_FINISHES.sawn.relief);
  assert.ok(WOOD_FINISHES.split.roughness>WOOD_FINISHES.worked.roughness);
  for(const geometry of [board,bridge,scrap])geometry.dispose();
  material.dispose();
});

test('the loaded-scene audit finds missing finish attributes and records hidden timber',()=>{
  const r=new Resources(),root=new THREE.Group();
  const timber=new THREE.Mesh(r.own(campBoard([2,.15,.25],'rail')),woodMaterial(r,'#8c6442'));
  timber.name='side-rail';timber.visible=false;root.add(timber);
  const bad=new THREE.Mesh(r.own(new THREE.BoxGeometry()),timber.material);bad.name='missing';root.add(bad);
  const audit=auditCampWood([root]);
  assert.equal(audit.parts[0].visible,false);
  assert.ok(audit.parts[0].finishes.cut>0&&audit.parts[0].finishes.weathered>0);
  assert.ok(audit.problems.includes('missing: missing woodFinish'));
  r.dispose();
});

test('the loose dryer pole meets the terrain and short stock has two bearings',()=>{
  const r=new Resources(),camp=createCampProps(r);
  const inventory=inventoryTransaction(createInventory(),[{itemId:'wood',qualityId:'ordinary',delta:1}]);
  camp.update(0,sceneAppearanceAt(0),inventory,0,true);
  camp.group.updateMatrixWorld(true);
  const pole=camp.group.getObjectByName('dryer-loose-pole') as THREE.Mesh;
  const position=pole.geometry.getAttribute('position'),vertex=new THREE.Vector3();
  let clearance=Infinity;
  for(let i=0;i<position.count;i++){
    vertex.fromBufferAttribute(position,i).applyMatrix4(pole.matrixWorld);
    clearance=Math.min(clearance,vertex.y-heightAt(vertex.x,vertex.z));
  }
  assert.ok(clearance>0&&clearance<.02);

  const rack=camp.roots.get(CAMP_PROPS.logs.id)!;
  const logs=rack.getObjectByName('stored-logs') as THREE.InstancedMesh;
  const mat=r.own(new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
  const log=new THREE.Mesh(logs.geometry,mat),instance=new THREE.Matrix4();
  logs.getMatrixAt(0,instance);
  log.matrixWorld.multiplyMatrices(logs.matrixWorld,instance);
  const beds=rack.children.filter(object=>object.name==='stock-sleeper');
  assert.equal(beds.length,2);
  for(const bed of beds){
    const sleeper=new THREE.Box3().setFromObject(bed),point=sleeper.getCenter(vertex);
    const hits=new THREE.Raycaster(new THREE.Vector3(point.x,point.y+2,point.z),new THREE.Vector3(0,-1,0)).intersectObject(log);
    const bottom=hits.at(-1)?.point.y;
    assert.ok(bottom!==undefined&&Math.abs(bottom-sleeper.max.y)<.012,
      `log underside ${bottom} at bearing ${point.z}, timber surface ${sleeper.max.y}`);
  }
  camp.dispose();r.dispose();
});

test('the authored wagon, axe, crib and bottle assign finish only to wooden components',async()=>{
  const r=new Resources(),loader=new GLTFLoader();
  for(const [name,file,count] of [
    ['merchant-wagon','merchant/wagon.glb',11],['axe','characters/axe.glb',1],
    ['branches','gathering/branches.glb',2],['drying-vessels','camp/drying-vessels.glb',1],
  ] as const){
    const bytes=new Uint8Array(await readFile(new URL('../public/assets/'+file,import.meta.url)));
    const {scene}=await loader.parseAsync(bytes.buffer,'');
    const snapshots:Array<{mesh:THREE.Mesh;position:THREE.BufferAttribute;material:THREE.Material;wood:boolean}>=[];
    scene.traverse(object=>{
      if(!(object instanceof THREE.Mesh)||!(object.material instanceof THREE.MeshStandardMaterial))return;
      const source=object.material;
      const wood=/^wood(?:Dark|Light)?$/.test(source.name)||object.name==='woodcutting_axe_handle'||
        object.parent?.name==='amber-bottle'&&source.color.getHexString()==='a5885b';
      snapshots.push({mesh:object,position:object.geometry.getAttribute('position'),material:source,wood});
      r.own(object.geometry);r.own(source);
    });
    applyCampWoodAsset(r,name,scene);
    assert.equal(snapshots.filter(s=>s.wood).length,count);
    for(const {mesh,material,position,wood} of snapshots){
      assert.equal(mesh.geometry.getAttribute('position'),position);
      assert.equal((mesh.material as THREE.Material).userData.proceduralWood===true,wood);
      assert.equal(mesh.geometry.hasAttribute('woodFinish'),wood);
      if(!wood)assert.equal(mesh.material,material);
    }
    assert.deepEqual(auditCampWood([scene]).problems,[]);
  }
  r.dispose();
});
