import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {createUnderstory} from '../src/scene/understory.js';
import {woodFinishNames} from '../src/scene/wood-grain.ts';
import {createStreamedForest} from '../src/scene/streamed-forest.ts';
import {makeTrees} from '../src/world/layout.ts';
import {chunkKey} from '../src/world/regions.ts';
import {createState} from '../src/domain/state.ts';
import {treeScaleFactor} from '../src/domain/forestry.ts';
import {FORESTRY} from '../src/content/forestry.ts';
import {heightAt,pathDistance} from '../src/world/surface.ts';
import {groundCoverAt} from '../src/world/ground-cover.ts';
import {sampleGorgeLandform} from '../src/world/gorge-landform.ts';
import {NEAR_DETAIL} from '../src/content/forest-detail.ts';

function fixture() {
  const resources=new Resources(),trees=makeTrees(),models=new Models(resources);
  const forest=models.createForest(trees),understory=createUnderstory(resources,trees,forest.selections);
  const state=createState(trees);
  understory.update(state);
  const batches=understory.group.children.map(object=>{
    const mesh=object as THREE.InstancedMesh;
    const matrices=Float32Array.from(mesh.instanceMatrix.array),colors=Float32Array.from(mesh.instanceColor!.array);
    const chunks=Array.from({length:mesh.count},(_,i)=>chunkKey({x:matrices[i*16+12],z:matrices[i*16+14]}));
    const morph=mesh.morphTexture?Float32Array.from(mesh.morphTexture.image.data as Float32Array):null;
    const contacts=Object.fromEntries(['rockContactBounds','rockContactTile','rockContactTint']
      .filter(name=>mesh.geometry.hasAttribute(name))
      .map(name=>[name,Float32Array.from(mesh.geometry.getAttribute(name).array)]));
    return {mesh,matrices,colors,chunks,count:mesh.count,morph,contacts};
  });
  return {resources,trees,forest,understory,state,batches};
}

test('camp clearings keep rooted grass when their chunk has no managed tree, including after return',t=>{
  const {resources,trees,forest,understory,state,batches}=fixture();
  const stream=createStreamedForest(forest,trees,undefined,understory.chunkKeys);
  t.after(()=>{stream.dispose();resources.dispose();});
  const grass=batches.find(b=>b.mesh.name==='understory-grass')!.mesh;
  const start={x:state.player.x,z:state.player.z},key=chunkKey(start);
  const camera=new THREE.PerspectiveCamera(51,1100/760,.1,1100);
  camera.position.set(start.x-1.8,heightAt(start.x,start.z)+1.15,start.z+13.88);
  camera.lookAt(start.x,camera.position.y,start.z);camera.updateMatrixWorld();
  const matrix=new THREE.Matrix4(),point=new THREE.Vector3();
  const visible=()=>{
    stream.update(state);
    understory.update(state,stream.activeChunks,stream.residencyRevision,{camera,viewport:{width:1100,height:760}});
    let n=0;
    for(let i=0;i<grass.count;i++){
      grass.getMatrixAt(i,matrix);point.setFromMatrixPosition(matrix);
      if(chunkKey(point)!==key||Math.hypot(point.x-start.x,point.z-start.z)>12)continue;
      point.project(camera);
      if(Math.abs(point.x)<.95&&Math.abs(point.y)<.95&&point.z<1&&point.z>0)n++;
    }
    return n;
  };
  const original=visible();assert.ok(original>0,'near grass must survive the actual forest residency filter');
  assert.ok(stream.activeChunks.has(key));
  state.player.x+=125;assert.equal(visible(),0);assert.ok(!stream.activeChunks.has(key));
  Object.assign(state.player,start);assert.equal(visible(),original);
  const version=grass.instanceMatrix.version;assert.equal(visible(),original);assert.equal(grass.instanceMatrix.version,version);
});

test('fallen logs and snags keep bark sides and split ends in the live understory batches',t=>{
  const {resources,batches}=fixture();t.after(()=>resources.dispose());
  for(const name of ['understory-log','understory-snag']){
    const batch=batches.find(({mesh})=>mesh.name===name);
    assert.ok(batch&&batch.count>0,name);
    const {geometry,material}=batch.mesh;
    assert.ok(!Array.isArray(material)&&material.userData.proceduralWood);
    const finish=geometry.getAttribute('woodFinish'),coords=geometry.getAttribute('woodCoord');
    const kinds=new Set<string>();
    assert.equal(finish.count,geometry.getAttribute('position').count);
    for(let i=0;i<finish.count;i++){
      const kind=woodFinishNames[finish.getX(i)];
      assert.equal(kind,coords.getZ(i)===2?'split':'bark');
      kinds.add(kind);
    }
    assert.deepEqual(kinds,new Set(['split','bark']));
  }
});

test('understory preserves matrix, color, posture and stone contact identity through compaction and restoration',t=>{
  const {resources,understory,state,batches}=fixture();t.after(()=>resources.dispose());
  const allChunks=[...new Set(batches.flatMap(batch=>batch.chunks))];assert.ok(allChunks.length>2);
  const active=new Set([allChunks[allChunks.length-1]]);
  understory.update(state,active,1);
  const matrix=new THREE.Matrix4(),expectedBox=new THREE.Box3(),itemBox=new THREE.Box3(),sphere=new THREE.Sphere();
  let submitted=0,triangles=0;
  for(const batch of batches){
    const {mesh}=batch,expected=batch.chunks.flatMap((key,i)=>active.has(key)?[i]:[]);
    assert.equal(mesh.count,expected.length,mesh.name);submitted+=mesh.count;
    triangles+=(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3*mesh.count;
    expectedBox.makeEmpty();
    for(let index=0;index<expected.length;index++){
      const source=expected[index];
      assert.deepEqual(Array.from(mesh.instanceMatrix.array.slice(index*16,index*16+16)),Array.from(batch.matrices.slice(source*16,source*16+16)));
      assert.deepEqual(Array.from(mesh.instanceColor!.array.slice(index*3,index*3+3)),Array.from(batch.colors.slice(source*3,source*3+3)));
      if(batch.morph)assert.deepEqual(Array.from((mesh.morphTexture!.image.data as Float32Array).slice(index*3,index*3+3)),
        Array.from(batch.morph.slice(source*3,source*3+3)),'posture stays paired with its exact source placement');
      for(const [name,values] of Object.entries(batch.contacts))
        assert.deepEqual(Array.from(mesh.geometry.getAttribute(name).array.slice(index*4,index*4+4)),
          Array.from(values.slice(source*4,source*4+4)),`${name} stays paired with its terrain support and tint`);
      matrix.fromArray(batch.matrices,source*16);assert.ok(matrix.determinant()>0,'no hidden zero-scale slots are submitted');
      expectedBox.union(itemBox.copy(mesh.geometry.boundingBox!).applyMatrix4(matrix));
      sphere.copy(mesh.geometry.boundingSphere!).applyMatrix4(matrix);
      assert.ok(mesh.boundingSphere!.center.distanceTo(sphere.center)+sphere.radius<=mesh.boundingSphere!.radius+1e-5);
    }
    assert.ok(mesh.boundingBox!.equals(expectedBox),'culling bounds follow only the submitted prefix');
    if(!expected.length)assert.ok(mesh.boundingSphere!.isEmpty());
  }
  assert.equal(understory.stats().instances,submitted);assert.equal(understory.stats().triangles,triangles);
  assert.ok(submitted>0&&submitted<Number(understory.stats().capacityInstances));
  assert.ok(triangles<Number(understory.stats().capacityTriangles));

  active.clear();understory.update(state,active,2);
  for(const {mesh} of batches){assert.equal(mesh.count,0);assert.ok(mesh.boundingBox!.isEmpty());assert.ok(mesh.boundingSphere!.isEmpty());}
  assert.equal(understory.stats().triangles,0);
  understory.update(state,undefined,3);
  for(const batch of batches){
    assert.equal(batch.mesh.count,batch.count);
    assert.deepEqual(Float32Array.from(batch.mesh.instanceMatrix.array),batch.matrices);
    assert.deepEqual(Float32Array.from(batch.mesh.instanceColor!.array),batch.colors);
    if(batch.morph)assert.deepEqual(Float32Array.from(batch.mesh.morphTexture!.image.data as Float32Array),batch.morph);
    for(const [name,values] of Object.entries(batch.contacts))
      assert.deepEqual(Float32Array.from(batch.mesh.geometry.getAttribute(name).array),values,`${name} restores the original terrain identity`);
  }
  const restored=batches.reduce((total,b)=>total+b.count*(b.mesh.geometry.index?.count??b.mesh.geometry.attributes.position.count)/3,0);
  assert.equal(understory.stats().triangles,restored,'restore every loaded plant without filling unused grass slots');

  // Callers without a revision may retain and mutate the same Set.
  active.add(allChunks[0]);understory.update(state,active);
  const firstCounts=batches.map(({mesh})=>mesh.count);active.clear();understory.update(state,active);
  assert.ok(firstCounts.some(count=>count>0));assert.ok(batches.every(({mesh})=>mesh.count===0));
});

test('idle understory does not upload and lifecycle changes take effect with an unchanged chunk revision',t=>{
  const {resources,trees,understory,state,batches}=fixture();t.after(()=>resources.dispose());
  class ChunkSet extends Set<string> {
    lookups=0;
    override has(key:string){this.lookups++;return super.has(key);}
  }
  const active=new ChunkSet(batches.flatMap(batch=>batch.chunks));
  understory.update(state,active,7);assert.ok(active.lookups>0);
  const lookups=active.lookups,versions=()=>batches.map(({mesh,contacts})=>[mesh.instanceMatrix.version,mesh.instanceColor!.version,mesh.morphTexture?.version,
    ...Object.keys(contacts).map(name=>(mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute).version)]);
  const initialVersions=versions();
  for(let frame=0;frame<20;frame++){state.time+=.016;understory.update(state,active,7);}
  assert.equal(active.lookups,lookups,'unchanged chunk revisions skip membership scanning');
  assert.deepEqual(versions(),initialVersions,'an idle frame does not dirty matrix or color attributes');
  const hosted=batches.filter(({mesh})=>['understory-fern','understory-stem','understory-litter'].includes(mesh.name));
  const unhosted=batches.filter(batch=>!hosted.includes(batch));
  assert.ok(hosted.every(({mesh})=>mesh.count>0));
  for(const life of Object.values(state.forestry.slots))life.status='falling';
  understory.update(state,active,7);
  assert.ok(hosted.every(({mesh})=>mesh.count===0),'falling hides hosted cover in the same update');
  assert.ok(unhosted.every(({mesh,count})=>mesh.count===count),'unhosted cover stays in place');
  for(const life of Object.values(state.forestry.slots)){life.status='sapling';life.bornAt=0;}
  state.time=(.75-.22)/.78*FORESTRY.saplingSeconds;
  assert.equal(treeScaleFactor(Object.values(state.forestry.slots)[0],state.time),.75);
  understory.update(state,active,7);assert.ok(hosted.every(({mesh})=>mesh.count===0));
  state.time+=.1;understory.update(state,active,7);
  assert.ok(hosted.every(({mesh,count})=>mesh.count===count),'the exact growth predicate is not hidden by a rounded signature');
  for(const life of Object.values(state.forestry.slots))life.status='stump';
  understory.update(state,active,7);assert.ok(hosted.every(({mesh})=>mesh.count===0));
  understory.update(createState(trees),active,7);
  assert.ok(batches.every(({mesh,count})=>mesh.count===count),'replacing the world at the same revision restores living hosts');
  const stable=versions();understory.update(createState(trees),active,7);assert.deepEqual(versions(),stable);
});

test('shrub morph targets and instance weights retain the scene resource owner and bounded capacity',()=>{
  const {resources,understory,batches}=fixture();
  const {mesh}=batches.find(batch=>batch.mesh.name==='understory-shrub')!;
  const texture=mesh.morphTexture!;let textureReleased=0,geometryReleased=0;
  texture.addEventListener('dispose',()=>textureReleased++);mesh.geometry.addEventListener('dispose',()=>geometryReleased++);
  const postures=understory.stats().shrubPostures as Record<string,number>;
  assert.ok(['compact','upright','spreading'].every(name=>postures[name]>0),'all authored shrub silhouettes remain represented');
  assert.equal(Object.values(postures).reduce((a,b)=>a+b,0),mesh.count,'every submitted shrub has one posture');
  assert.ok(Number(understory.stats().capacityTriangles)<160000);assert.equal(understory.stats().batches,10);
  assert.ok(Number(understory.stats().capacityInstances)<3000);
  assert.deepEqual(understory.stats().morph,{targetBytes:8064,textureBytes:11232,textures:2});
  resources.dispose();resources.dispose();
  assert.equal(textureReleased,1,'InstancedMesh releases its owned weight texture exactly once');
  assert.equal(geometryReleased,1,'the scene owner releases the shared target-bearing geometry exactly once');
  assert.equal(mesh.morphTexture,null);
});

test('low cover follows the shared slope with planted roots and bounded road-edge clumps',t=>{
  const {resources,understory,batches}=fixture();t.after(()=>resources.dispose());
  const matrix=new THREE.Matrix4(),point=new THREE.Vector3(),roots:{x:number;z:number}[]=[];let roadEdgeTufts=0,rootSpread=0;
  for(const {mesh} of batches){
    if(!['understory-grass','understory-litter','understory-stone'].includes(mesh.name))continue;
    const grass=mesh.name==='understory-grass',stone=mesh.name==='understory-stone';
    const vertices=mesh.geometry.getAttribute('position');
    mesh.geometry.computeBoundingBox();const bounds=mesh.geometry.boundingBox!;
    const lowerHull=bounds.min.y+(bounds.max.y-bounds.min.y)*.34;
    if(grass){assert.ok(mesh.count<=1280);assert.ok(vertices.count/3<=80);assert.ok(mesh.geometry.hasAttribute('color'));}
    for(let instance=0;instance<mesh.count;instance++){
      mesh.getMatrixAt(instance,matrix);let min=Infinity,max=-Infinity;
      if(grass){
        const x=matrix.elements[12],z=matrix.elements[14];roots.push({x,z});
        const cover=groundCoverAt(x,z,sampleGorgeLandform(x,z));
        assert.ok(cover.grass>.28&&cover.roadCoverage<.61,'Visible tufts follow the same material cover and keep the compacted center clear');
      }
      if(grass&&pathDistance(matrix.elements[12],matrix.elements[14])<2.8)roadEdgeTufts++;
      for(let i=0;i<vertices.count;i++){
        if(grass&&vertices.getY(i)>.001)continue;
        point.fromBufferAttribute(vertices,i).applyMatrix4(matrix);
        const gap=point.y-heightAt(point.x,point.z);min=Math.min(min,gap);max=Math.max(max,gap);
        if(stone&&vertices.getY(i)<=lowerHull)assert.ok(gap<=-.017+3e-5,'the complete lower stone hull is embedded, not balanced on one lowest point');
      }
      if(stone){
        // The shared rock seating contract buries the lower hull and caps its
        // whole exposed surface; it no longer pins one bottom point to -.035u.
        const index=mesh.geometry.index,count=index?.count??vertices.count;
        const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
        for(let face=0;face<count;face+=3){
          a.fromBufferAttribute(vertices,index?index.getX(face):face).applyMatrix4(matrix);
          b.fromBufferAttribute(vertices,index?index.getX(face+1):face+1).applyMatrix4(matrix);
          c.fromBufferAttribute(vertices,index?index.getX(face+2):face+2).applyMatrix4(matrix);
          for(let u=0;u<=4;u++)for(let v=0;v<=4-u;v++){
            point.copy(a).multiplyScalar(1-(u+v)/4).addScaledVector(b,u/4).addScaledVector(c,v/4);
            assert.ok(point.y-heightAt(point.x,point.z)<=.13+3e-5,'understory stones stay below their explicit .13u exposure cap across faces');
          }
        }
      }else assert.ok(Math.abs(min-(grass?-.008:.004))<3e-5,`${mesh.name} contact ${min}`);
      if(grass)rootSpread=Math.max(rootSpread,max-min);
    }
  }
  assert.ok(rootSpread<.06,'the complete tuft root stays near the terrain, not only its center');
  // Move the player to the verge. A camera pointed at the road alone must not plant grass there.
  const next=createState(makeTrees());
  const tuft=batches.find(b=>b.mesh.name==='understory-grass')!.mesh;
  for(const point of [{x:-35,z:39},{x:-21,z:8},{x:-14,z:-27},{x:-29,z:53}]){
    Object.assign(next.player,point);understory.update(next);
    for(let i=0;i<tuft.count;i++){
      tuft.getMatrixAt(i,matrix);
      assert.ok(Math.hypot(matrix.elements[12]-point.x,matrix.elements[14]-point.z)<=NEAR_DETAIL.draw+.001);
      if(pathDistance(matrix.elements[12],matrix.elements[14])<2.8)roadEdgeTufts++;
    }
  }
  assert.ok(roadEdgeTufts>0,'the road shoulder is planted when the player reaches it');
  assert.ok(Number(understory.stats().grassTufts)<=1280);
  const grouped=roots.filter((p,i)=>roots.some((q,j)=>i!==j&&Math.hypot(p.x-q.x,p.z-q.z)<.55));
  assert.ok(grouped.length>roots.length*.8,'The fixed instance budget forms volumes rather than scattered single tufts');
});

test('near views submit complete plants without losing in-frame parts, and rotating restores exact placements',t=>{
  const {resources,understory,state,batches}=fixture();t.after(()=>resources.dispose());
  const fern=batches.find(({mesh})=>mesh.name==='understory-fern')!,stems=batches.find(({mesh})=>mesh.name==='understory-stem')!;
  const target=new THREE.Vector3(fern.matrices[12],fern.matrices[13],fern.matrices[14]);
  const camera=new THREE.PerspectiveCamera(42,1.6,.1,80);
  camera.position.copy(target).add(new THREE.Vector3(6,2,4));camera.lookAt(target);camera.updateMatrixWorld();
  const sourceKeys=new Map(batches.map(batch=>[batch.mesh,Array.from({length:batch.count},(_,i)=>
    Array.from(batch.matrices.slice(i*16,i*16+16)).join(',')+'|'+Array.from(batch.colors.slice(i*3,i*3+3)).join(','))]));
  const matrix=new THREE.Matrix4(),bounds=new THREE.Sphere();
  const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  understory.update(state,undefined,1,{camera,guard:2});
  assert.ok(Number(understory.stats().instances)>0&&Number(understory.stats().instances)<Number(understory.stats().capacityInstances));
  assert.equal(fern.mesh.count%7,0,'seven complete fronds are retained by each whole-plant bound');
  assert.equal(stems.mesh.count%7,0);assert.equal(fern.mesh.count,stems.mesh.count,'retained fern fronds and their rachises belong to the same number of complete plants');
  assert.deepEqual(fern.mesh.instanceMatrix.array.slice(0,fern.mesh.count*16),stems.mesh.instanceMatrix.array.slice(0,stems.mesh.count*16),'curved stems and their attached leaf meshes share the exact grounded transform');
  for(const batch of batches){
    const actual=new Set(Array.from({length:batch.mesh.count},(_,i)=>Array.from(batch.mesh.instanceMatrix.array.slice(i*16,i*16+16)).join(',')+'|'+Array.from(batch.mesh.instanceColor!.array.slice(i*3,i*3+3)).join(',')));
    for(const key of actual)assert.ok(sourceKeys.get(batch.mesh)!.includes(key),'view compaction preserves authored geometry transforms and tint pairs');
    batch.mesh.geometry.computeBoundingSphere();
    for(let i=0;i<batch.count;i++){
      matrix.fromArray(batch.matrices,i*16);bounds.copy(batch.mesh.geometry.boundingSphere!).applyMatrix4(matrix);
      if(batch.mesh.userData.nearStone&&Math.hypot(matrix.elements[12]-state.player.x,matrix.elements[14]-state.player.z)>NEAR_DETAIL.draw){
        assert.ok(!actual.has(sourceKeys.get(batch.mesh)![i]),'a visible but distant chip stays out of the draw');
        continue;
      }
      if(frustum.intersectsSphere(bounds))assert.ok(actual.has(sourceKeys.get(batch.mesh)![i]),`${batch.mesh.name} keeps every possibly visible part`);
    }
  }
  const counts=batches.map(({mesh})=>mesh.count),versions=batches.map(({mesh})=>[mesh.instanceMatrix.version,mesh.instanceColor!.version,mesh.morphTexture?.version]);
  for(let frame=0;frame<20;frame++)understory.update(state,undefined,1,{camera,guard:2});
  assert.deepEqual(batches.map(({mesh})=>[mesh.instanceMatrix.version,mesh.instanceColor!.version,mesh.morphTexture?.version]),versions,'unchanged visibility does not upload instance attributes or posture weights');
  const previous=camera.clone();camera.lookAt(camera.position.clone().multiplyScalar(2).sub(target));camera.updateMatrixWorld();
  understory.update(state,undefined,1,{camera,guard:2});assert.notDeepEqual(batches.map(({mesh})=>mesh.count),counts);
  const currentCounts=batches.map(({mesh})=>mesh.count);
  understory.update(state,undefined,1,{camera,forecastCameras:[previous],guard:2});
  assert.deepEqual(batches.map(({mesh})=>mesh.count),currentCounts,'forecast-only plants are prepared by residency without entering the current draw');
  understory.update(state,undefined,1,{camera:previous,guard:2});
  assert.deepEqual(batches.map(({mesh})=>mesh.count),counts,'the real turn restores all current-view plants');
  const grassBatch=batches.find(({mesh})=>mesh.name==='understory-grass')!,grass=grassBatch.mesh;
  const grassTarget=new THREE.Vector3(grassBatch.matrices[12],grassBatch.matrices[13],grassBatch.matrices[14]);
  const grassCamera=new THREE.PerspectiveCamera(42,1.6,.1,80);grassCamera.position.copy(grassTarget).add(new THREE.Vector3(6,2,4));grassCamera.lookAt(grassTarget);grassCamera.updateMatrixWorld();
  understory.update(state,undefined,1,{camera:grassCamera,guard:0,viewport:{width:1100,height:760}});const detailed=grass.count;
  understory.update(state,undefined,1,{camera:grassCamera,guard:0,viewport:{width:12,height:8}});
  assert.ok(grass.count<detailed,'grass below the pixel-footprint threshold retires from distant views');
  understory.group.position.x=1000;understory.update(state,undefined,1,{camera:previous,guard:0});
  assert.equal(understory.stats().instances,0,'parent transforms participate in the view bound');
  understory.group.position.x=0;understory.update(state,undefined,1);
  for(const batch of batches){
    assert.equal(batch.mesh.count,batch.count);
    assert.deepEqual(Float32Array.from(batch.mesh.instanceMatrix.array),batch.matrices);
    assert.deepEqual(Float32Array.from(batch.mesh.instanceColor!.array),batch.colors);
    if(batch.morph)assert.deepEqual(Float32Array.from(batch.mesh.morphTexture!.image.data as Float32Array),batch.morph,'turning back restores the exact original postures');
  }
});

test('understory view keeps reflected plants and offscreen casters while honoring lifecycle and residency',t=>{
  const {resources,understory,state,batches}=fixture();t.after(()=>resources.dispose());
  const fern=batches.find(({mesh})=>mesh.name==='understory-fern')!,stems=batches.find(({mesh})=>mesh.name==='understory-stem')!;
  const target=new THREE.Vector3(fern.matrices[12],fern.matrices[13],fern.matrices[14]);
  const camera=new THREE.PerspectiveCamera(30,1,.1,250);
  camera.position.set(target.x+3,0,target.z+3);camera.lookAt(target.x,-target.y,target.z);camera.updateMatrixWorld();
  understory.update(state,undefined,1,{camera,guard:0});
  const direct=fern.mesh.count;understory.update(state,undefined,1,{camera,mirrorY:0,guard:0});
  assert.ok(fern.mesh.count>direct,'the below-water view retains the reflected source plants');
  assert.equal(fern.mesh.count%7,0);assert.equal(fern.mesh.count,stems.mesh.count);
  const shadowCamera=new THREE.OrthographicCamera(-2,2,2,-2,.1,100);
  shadowCamera.position.copy(target).add(new THREE.Vector3(0,30,0));shadowCamera.lookAt(target);shadowCamera.updateMatrixWorld();
  fern.mesh.castShadow=stems.mesh.castShadow=true;
  understory.update(state,undefined,1,{camera,shadowCamera,guard:0});
  assert.ok(fern.mesh.count>direct,'solid shadow casters survive a color-frustum rejection');
  const withShadow=fern.mesh.count;
  fern.mesh.castShadow=stems.mesh.castShadow=false;understory.update(state,undefined,1,{camera,shadowCamera,guard:0});
  assert.ok(fern.mesh.count<withShadow,'non-casters do not occupy the shadow-only submission');
  understory.update(state,new Set(),2,{camera,mirrorY:0,guard:0});
  assert.equal(understory.stats().instances,0,'view visibility does not resurrect unloaded chunks');
  for(const life of Object.values(state.forestry.slots))life.status='falling';
  understory.update(state,undefined,3,{camera,mirrorY:0,guard:0});
  assert.equal(fern.mesh.count,0);assert.equal(stems.mesh.count,0,'view visibility cannot restore an inactive host');
});
