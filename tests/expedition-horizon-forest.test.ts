import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CAMERA} from '../src/content/world.ts';
import {OVERLOOK} from '../src/content/camera.ts';
import {EXPEDITIONS} from '../src/content/forest-expedition.ts';
import {createExpeditionLayout,expeditionHabitatAt,expeditionPathDistance} from '../src/world/forest-expedition.ts';
import {routeFrameAt} from '../src/world/ground-cover.ts';
import {createExpeditionApron} from '../src/scene/expedition-apron.ts';
import {bakeExpeditionLight,createExpeditionHorizonForest,expeditionForestSteps,planExpeditionHorizon} from '../src/scene/expedition-horizon-forest.ts';
import {finishTerrain} from '../src/scene/expedition-terrain.ts';
import {Resources} from '../src/scene/resources.ts';

for(const {id} of EXPEDITIONS)test(id+' extends its own trees in all directions without blocking the trail or player',t=>{
  const resources=new Resources(),layout=createExpeditionLayout(id);
  t.after(()=>resources.dispose());
  const roster=structuredClone(layout.trees),apron=createExpeditionApron(resources,layout);
  const {leaders,groups}=planExpeditionHorizon(layout,apron);
  const {minX,minZ,maxX,maxZ}=layout.bounds,{trail}=apron;
  const {bankWidth}=layout.definition.stream;
  for(const entries of [leaders,groups]){
    const sectors=new Set();
    for(const p of entries){
      const {x,y,z}=p;
      sectors.add(Math.abs(x)>Math.abs(z)?x>0?'east':'west':z>0?'south':'north');
      assert.equal(y,apron.heightAt(x,z));
      assert.ok(expeditionHabitatAt(layout,x,z).trees.some(tree=>tree.kind===p.species));
      assert.ok(Math.abs(x-apron.waterAt(z).x)>bankWidth);
      assert.ok(expeditionPathDistance(layout,x,z)>Math.max(...layout.routes.map(r=>r.halfWidth)));
    }
    assert.equal(sectors.size,4);
  }
  const forest=createExpeditionHorizonForest(resources,layout,apron);
  assert.deepEqual(layout.trees,roster);
  assert.ok(forest.userData.forest.reliefGroups>0&&forest.userData.forest.reliefGroups<groups.length);
  const materials=new Set();
  for(const mesh of forest.children as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>[]){
    assert.ok(!mesh.castShadow&&mesh.material.fog&&!mesh.userData.expeditionPick);
    materials.add(mesh.material);
    const positions=mesh.geometry.getAttribute('position');
    for(let i=0;i<positions.count;i++){
      const x=positions.getX(i),z=positions.getZ(i);
      assert.ok(Number.isFinite(positions.getY(i)));
      assert.ok(x<minX||x>maxX||z<minZ||z>maxZ,'perimeter branches intrude on the plot');
      assert.ok(Math.abs(x-apron.waterAt(z).x)>bankWidth,'a grove obscures the creek');
      assert.ok(routeFrameAt(trail.points,x,z,trail.halfWidth).distance>trail.halfWidth,'a grove covers the approach');
    }
  }
  assert.equal(materials.size,1);
  const target=new THREE.Vector3(layout.spawn.x,layout.spawn.y+CAMERA.focusHeight,layout.spawn.z);
  const yaw=.18,distance=90;
  const camera=new THREE.PerspectiveCamera(43,1100/760,.15,2000);
  const ray=new THREE.Raycaster(),uv=new THREE.Vector2();
  forest.updateMatrixWorld();
  for(const pitch of [0,OVERLOOK.maxElevation/2,OVERLOOK.maxElevation]){
    camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
    camera.position.multiplyScalar(distance).add(target);
    camera.lookAt(target);camera.updateMatrixWorld();
    for(const x of [-.12,0,.12])for(const y of [-.12,0,.12]){
      ray.setFromCamera(uv.set(x,y),camera);ray.far=distance;
      assert.equal(ray.intersectObject(forest).length,0,'the default pull-back obscures the entrance');
    }
  }
});

test('an idle-built and directly entered forest have identical buffers with one map owner',t=>{
  const resources=new Resources(),layout=createExpeditionLayout('upper');
  t.after(()=>resources.dispose());
  const apron=createExpeditionApron(resources,layout);
  const abandoned=finishTerrain(expeditionForestSteps(layout,apron));
  let discarded=0;
  const count=abandoned.tiles.size;
  for(const geometry of abandoned.tiles.values())geometry.addEventListener('dispose',()=>discarded++);
  abandoned.dispose();abandoned.dispose();
  assert.ok(count>0&&discarded===count);
  const bytes=bakeExpeditionLight(layout,apron);
  const wrong=bytes.slice(0);
  new Uint32Array(wrong,0,2)[1]^=1;
  for(const rejected of [wrong,bytes.slice(0,-1)]){
    const fallback=finishTerrain(expeditionForestSteps(layout,apron,()=>rejected));
    assert.equal(fallback.lightSource,'generated');
    fallback.dispose();
  }
  const steps=expeditionForestSteps(layout,apron,()=>bytes);
  assert.equal(steps.next().done,false);
  const data=finishTerrain(steps);
  const warm=createExpeditionHorizonForest(resources,layout,apron,data);
  const direct=createExpeditionHorizonForest(resources,layout,apron);
  assert.equal(warm.userData.forest.prewarmed,true);
  assert.equal(warm.userData.forest.lightSource,'prebaked');
  assert.equal(direct.userData.forest.lightSource,'generated');
  assert.equal(data.tiles.size,0);
  assert.equal(warm.children.length,direct.children.length);
  let disposed=0;
  for(let i=0;i<warm.children.length;i++){
    const a=(warm.children[i] as THREE.Mesh).geometry,b=(direct.children[i] as THREE.Mesh).geometry;
    for(const key of ['position','normal','color','standHorizon'])assert.deepEqual(a.attributes[key].array,b.attributes[key].array);
    assert.deepEqual(a.index?.array,b.index?.array);
    a.addEventListener('dispose',()=>disposed++);
  }
  data.dispose();
  assert.equal(disposed,0);
  resources.dispose();resources.dispose();
  assert.equal(disposed,warm.children.length);
});
