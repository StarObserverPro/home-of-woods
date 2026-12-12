import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {roadStoneGeometry} from '../src/scene/road-stone-geometry.ts';
import {ROAD_RELIEF} from '../src/content/road-relief.ts';
import {NEAR_DETAIL} from '../src/content/forest-detail.ts';
import {heightAt} from '../src/world/surface.ts';
import {Resources} from '../src/scene/resources.ts';
import {createRoadDebris} from '../src/scene/road-debris.ts';
import {rockContactSamples} from '../src/scene/ground-rocks.ts';

test('road gravel has grounded multi-scale tread and shoulder pieces with bounded exposure',()=>{
  const owner=new Resources(),road=createRoadDebris(owner),data=road.userData;
  const meshes=road.children as THREE.InstancedMesh[];
  const count=meshes.reduce((s,m)=>s+m.count,0);
  assert.equal(count,data.stones);
  assert.ok(data.sizeBands.length===4&&data.sizeBands.every((n:number)=>n>0));
  assert.ok(data.zones.tread>20&&data.zones.shoulder>20);
  assert.ok(data.exposure.tread.max<=.07001&&data.exposure.shoulder.max<=.16001);
  assert.ok(data.exposure.tread.p90>.02&&data.exposure.shoulder.p90>.04);
  assert.equal(data.contact.accepted,count);
  assert.ok(data.exposure.shoulder.max<.085);
  assert.ok(Object.keys(data.minerals).length>=4&&Object.values(data.minerals).every(n=>Number(n)>0));
  const colors=new Set<number>(),color=new THREE.Color();
  for(const mesh of meshes)for(let i=0;i<mesh.count;i++){
    mesh.getColorAt(i,color);colors.add(color.getHex());
  }
  assert.ok(colors.size>40);
  owner.dispose();assert.equal(owner.stats().extras,0);
});

test('road detail intersects player distance, visible volume and screen size without losing stone identity',t=>{
  const owner=new Resources(),road=createRoadDebris(owner);t.after(()=>owner.dispose());
  const meshes=road.children as THREE.InstancedMesh[];
  assert.equal(meshes.length,ROAD_RELIEF.stoneTypes.length);
  const camera=new THREE.PerspectiveCamera(52,1.4,.1,3200),player={x:-35,z:39},y=heightAt(player.x,player.z);
  const datasets=meshes.map(mesh=>{
    assert.ok(mesh.userData.nearStone&&!mesh.castShadow&&mesh.receiveShadow);
    const exposure=mesh.userData.nearExposure as Float32Array;
    assert.ok(exposure instanceof Float32Array&&exposure.length===mesh.instanceMatrix.count);
    assert.ok(!mesh.geometry.hasAttribute('nearExposure'));
    const samples=rockContactSamples(mesh.geometry),p=new THREE.Vector3();
    const attributes=[mesh.instanceMatrix,mesh.instanceColor!,...['rockContactBounds','rockContactTile','rockContactTint']
      .map(name=>mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute)];
    const values=(i:number)=>attributes.flatMap(a=>Array.from(a.array.slice(i*a.itemSize,(i+1)*a.itemSize)));
    const rows=Array.from({length:mesh.count},(_,i)=>{
      const m=new THREE.Matrix4();mesh.getMatrixAt(i,m);
      if(i%47===0){
        let above=0;
        for(const sample of samples){p.copy(sample).applyMatrix4(m);above=Math.max(above,p.y-heightAt(p.x,p.z));}
        assert.ok(Math.abs(exposure[i]-above)<1e-5,'shadow height is measured from the slope after seating');
      }
      return {x:m.elements[12],z:m.elements[14],sphere:mesh.geometry.boundingSphere!.clone().applyMatrix4(m),data:values(i),exposure:exposure[i]};
    });
    return {mesh,attributes,rows,values,exposure};
  });
  const versions=()=>datasets.flatMap(({attributes})=>attributes.map(a=>a.version));
  const verifyView=()=>{
    // At this resolution every chip in the test views clears the pixel cutoff.
    road.updateView(camera,10000,player);
    const volume=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    let count=0;
    for(const {mesh,rows,values,exposure} of datasets){
      const expected=rows.filter(r=>Math.hypot(r.x-player.x,r.z-player.z)<=NEAR_DETAIL.draw&&volume.intersectsSphere(r.sphere));
      assert.equal(mesh.count,expected.length);assert.equal(mesh.visible,expected.length>0);count+=expected.length;
      assert.strictEqual(mesh.userData.nearExposure,exposure);
      expected.forEach((row,i)=>{
        assert.deepEqual(values(i),row.data,'matrix, mineral and all three contact attributes stay together');
        assert.equal(exposure[i],row.exposure,'the CPU shadow sample follows its stone through compaction');
      });
    }
    assert.equal(road.stats().retained,count);
    assert.equal(road.stats().visibleBatches,meshes.filter(m=>m.visible).length);
    assert.ok(road.stats().tested<road.userData.stones,'reject distant reaches before testing individual stones');
    return count;
  };
  camera.position.set(-35,y+4,45);camera.lookAt(-35,y,39);
  const initial=verifyView(),first=versions();assert.ok(initial>0);
  for(let i=0;i<60;i++)road.updateView(camera,10000,player);
  assert.deepEqual(versions(),first);
  camera.lookAt(-35,y+6,65);assert.equal(verifyView(),0,'looking away rejects nearby stones');
  camera.lookAt(-35,y,39);assert.equal(verifyView(),initial);
  road.updateView(camera,10000,{x:120,z:40});
  assert.equal(road.stats().retained,0,'detached camera cannot summon distant gravel');assert.equal(road.stats().tested,0);
  assert.equal(verifyView(),initial);assert.deepEqual(versions(),first,'hiding and restoring the same prefix does not upload it again');
  camera.position.set(-35,y+1,39);camera.lookAt(-35,y-1,35);assert.ok(verifyView()>0);
  camera.lookAt(-35,y-1,45);assert.ok(verifyView()>0);assert.notDeepEqual(versions(),first);
  camera.position.set(-35,y+4,45);camera.lookAt(-35,y,39);assert.equal(verifyView(),initial);
  road.updateView(camera,760,player);const low=road.stats().retained;assert.ok(low>0);
  camera.position.set(-35,235,39);camera.lookAt(-35,y,39);road.updateView(camera,760,player);
  assert.ok(road.stats().retained<low*.2);
  road.updateView(camera,1,player);assert.equal(road.stats().retained,0);
});

test('mineral templates have different closed volumes with finite outward faces',()=>{
  const volumes=new Set<string>(),a=new THREE.Vector3(),b=a.clone(),c=a.clone(),cross=a.clone();
  for(const spec of ROAD_RELIEF.stoneTypes){
    const g=roadStoneGeometry(spec.name),p=g.getAttribute('position'),idx=g.index;
    let volume=0;
    const edges=new Map<string,number>();
    for(let i=0;i<(idx?.count??p.count);i+=3){
      [a,b,c].forEach((v,j)=>v.fromBufferAttribute(p,idx?idx.getX(i+j):i+j));
      const signed=a.dot(cross.crossVectors(b,c))/6;
      assert.ok(Number.isFinite(signed)&&signed>0,spec.name+' must face outward');
      volume+=signed;
      const corners=[a,b,c].map(v=>v.toArray().join(','));
      for(let j=0;j<3;j++){
        const key=[corners[j],corners[(j+1)%3]].sort().join('/');
        edges.set(key,(edges.get(key)??0)+1);
      }
    }
    assert.ok([...edges.values()].every(n=>n===2));
    volumes.add(volume.toFixed(3));g.dispose();
  }
  assert.equal(volumes.size,ROAD_RELIEF.stoneTypes.length);
});
