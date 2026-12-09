import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {MOUNTAINS,ENVIRONMENT_LIMITS} from '../src/content/environment.ts';
import {Resources} from '../src/scene/resources.ts';
import {buildMountainGeometry,createEnvironment} from '../src/scene/environment.ts';
import {createCreek} from '../src/scene/creek.ts';
import {createTerrain} from '../src/scene/terrain.ts';
import {WATER_BUDGET} from '../src/content/scene-props.ts';

test('valley environment instantiates bounded, distinct massifs with snowfields, exposed rock and ice gullies',()=>{
  const resources=new Resources(),environment=createEnvironment(resources),stats=environment.stats();
  assert.ok(stats.geometryTriangles<=ENVIRONMENT_LIMITS.triangles);
  assert.ok(stats.meshes<=ENVIRONMENT_LIMITS.meshes);
  assert.ok(stats.materials<=ENVIRONMENT_LIMITS.materialVariants);
  assert.equal(stats.meshes,MOUNTAINS.length+1);
  const shapes=new Set<string>();
  let snow=0,rock=0,ice=0;
  for(const spec of MOUNTAINS){
    const mesh=environment.group.getObjectByName(spec.id) as THREE.Mesh;
    assert.ok(mesh instanceof THREE.Mesh);
    const positions=mesh.geometry.getAttribute('position'),surfaces=mesh.geometry.getAttribute('surfaceType');
    for(let i=0;i<positions.count;i++){
      assert.ok(Number.isFinite(positions.getX(i))&&Number.isFinite(positions.getY(i))&&Number.isFinite(positions.getZ(i)));
      if(surfaces.getX(i)===0)rock++;else snow++;
      if(surfaces.getX(i)===2)ice++;
    }
    mesh.geometry.computeBoundingBox();const box=mesh.geometry.boundingBox!;
    shapes.add([box.min.x,box.min.z,box.max.y,positions.count].join(':'));
    if(spec.id==='crown'){
      assert.ok(box.max.y>130,'dominant glaciated summit');
      assert.ok(box.max.y-box.min.y>260,'massive summit relief');
      assert.ok(box.max.x-box.min.x>450,'broad mountain apron');
    }
  }
  assert.equal(shapes.size,MOUNTAINS.length);
  assert.ok(snow>2000 && rock>2000,'snowline has both snowfields and exposed lower mountain');
  assert.ok(ice>60,'glacier channels are visible generated surface faces');
  environment.dispose();resources.dispose();
});

test('environment generation is deterministic and all geometry/material allocations have one releasing owner',()=>{
  const a=buildMountainGeometry(MOUNTAINS[0]),b=buildMountainGeometry(MOUNTAINS[0]);
  assert.deepEqual(a.getAttribute('position').array,b.getAttribute('position').array);
  assert.deepEqual(a.getAttribute('color').array,b.getAttribute('color').array);a.dispose();b.dispose();
  for(let cycle=0;cycle<3;cycle++){
    const resources=new Resources(),environment=createEnvironment(resources),allocated=new Set<THREE.BufferGeometry|THREE.Material>();
    environment.group.traverse(o=>{if(o instanceof THREE.Mesh){allocated.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])allocated.add(m);}});
    const releases=new Map([...allocated].map(a=>[a,0]));
    for(const a of allocated)a.addEventListener('dispose',()=>releases.set(a,releases.get(a)!+1));
    const sky=environment.group.getObjectByName('sky-porch-daylight') as THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
    const fixedMountain=environment.group.getObjectByName('crown')!;
    const mountainPosition=fixedMountain.position.clone();
    environment.update(12,1/60,new THREE.Vector3(10,50,30));
    assert.deepEqual(sky.position.toArray(),[10,50,30]);
    assert.equal(sky.material.uniforms.time.value,12);
    environment.update(90,1/60,new THREE.Vector3(12,52,31),true);
    assert.equal(sky.material.uniforms.time.value,12,'reduced motion freezes cloud phase');
    assert.deepEqual(fixedMountain.position,mountainPosition,'only sky follows the camera');
    environment.dispose();environment.dispose();resources.dispose();resources.dispose();
    assert.ok([...releases.values()].every(count=>count===1));
    assert.deepEqual(resources.stats(),{geometries:0,materials:0,extras:0,disposed:true});
    assert.equal(environment.group.children.length,0);
  }
});

test('reflective creek keeps the authoritative river geometry and height, bounds its target, and releases its owned material',()=>{
  const resources=new Resources(),{water}=createTerrain(resources),geometry=water.geometry,oldMaterial=water.material;
  const positions=Array.from(geometry.getAttribute('position').array),height=water.position.y,oldGeometries=resources.stats().geometries;
  const river=createCreek(resources,water),reflector=river.group.getObjectByName('bounded-planar-river-reflection') as THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>,material=reflector.material;
  let releases=0;(material as THREE.Material).addEventListener('dispose',()=>releases++);
  assert.equal(water.geometry,geometry);assert.equal(water.position.y,height);
  assert.ok(resources.stats().geometries<=oldGeometries+3);
  const spray=river.group.getObjectByName('rock-shoulder-spray') as THREE.InstancedMesh;
  assert.equal(river.stats().renderTargets,1);
  assert.equal(river.stats().rapids.sprayCapacity,WATER_BUDGET.splashCount);
  assert.equal(river.stats().spray,spray.count);
  assert.equal(spray.count,river.stats().rapids.emitters);
  assert.ok(spray.count>0&&spray.count<=WATER_BUDGET.splashCount,'only admitted wet emitters occupy the bounded droplet pool');
  const allocations=resources.stats();
  river.update(8,1,false,true,false);assert.equal(material.uniforms.time.value,8);assert.equal(river.stats().reflectionSize,512);
  river.update(90,1,true,true,true);assert.equal(material.uniforms.time.value,8);assert.equal(river.stats().reflectionSize,256);
  assert.deepEqual(resources.stats(),allocations,'updating or resizing the mirror does not allocate a new resource graph');
  assert.deepEqual(Array.from(geometry.getAttribute('position').array),positions);
  river.dispose();river.dispose();assert.equal(water.material,oldMaterial);assert.equal(water.visible,true);assert.equal(releases,0);
  resources.dispose();assert.equal(releases,1);
});
