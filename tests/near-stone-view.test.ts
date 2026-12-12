import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {NEAR_DETAIL} from '../src/content/forest-detail.ts';
import {createTerrainRockBatches} from '../src/scene/terrain-rocks.ts';
import {createGorgeDebris} from '../src/scene/gorge-debris.ts';
import {embedRockContact} from '../src/scene/ground-rocks.ts';
import {Resources} from '../src/scene/resources.ts';
import type {RockPlacement} from '../src/world/rock-layout.ts';

const row=(m:THREE.InstancedMesh,i:number)=>[
  ...m.instanceMatrix.array.slice(i*16,i*16+16),...m.instanceColor!.array.slice(i*3,i*3+3),
  ...(m.userData.nearStone?[m.userData.nearExposure[i]]:[]),
  ...['rockContactBounds','rockContactTile','rockContactTint'].flatMap(key=>
    Array.from(m.geometry.getAttribute(key).array.slice(i*4,i*4+4))),
];
const versions=(m:THREE.InstancedMesh)=>[m.instanceMatrix,m.instanceColor!,
  ...['rockContactBounds','rockContactTile','rockContactTint'].map(key=>m.geometry.getAttribute(key) as THREE.InstancedBufferAttribute),
].map(a=>a.version);

test('one support pass reports height after seating, including the exposed downhill side',()=>{
  const rock=new THREE.Object3D(),points=[new THREE.Vector3(-1,.5,0),new THREE.Vector3(1,.3,0)];
  const slope=(x:number)=>x*.1;
  let calls=0;
  const rise=embedRockContact(rock,points,x=>{calls++;return slope(x);},.08,x=>x>0);
  assert.equal(calls,points.length);
  const sample=points.map(p=>p.clone().applyMatrix4(rock.matrix)).map(p=>p.y-slope(p.x));
  assert.ok(Math.abs(sample[1]-.08)<1e-8);
  assert.ok(Math.abs(rise-Math.max(...sample))<1e-8&&rise>.08);
});

test('small stones require both the walking radius and the current view, without detaching their terrain samples',t=>{
  const resources=new Resources();t.after(()=>resources.dispose());
  const part=(id:string,z:number,radius:number,props:Partial<RockPlacement>={}):RockPlacement=>({
    id,x:0,z,radius,height:radius*.84,aspect:.82,yaw:z,kind:'field',variant:0,tint:.9+z*.005,role:'chip',...props,
  });
  const farZ=-(NEAR_DETAIL.draw+2);
  const stones=[
    part('south',3,.2),part('north',-3,.2),part('beyond',farZ,.2),
    part('blocking',40,.2,{role:'boulder',colliderRadius:.2}),
    part('woodland',-4,.38,{role:'boulder'}),part('large',-40,1,{role:'boulder'}),
    part('bank',40,.65,{role:'bank'}),part('small-only',-2,.19,{variant:1}),
  ];
  const rocks=createTerrainRockBatches(resources,stones,(x,z)=>.06*z+.02*x,{
    contactCover:(_,z)=>({grass:z<0?.8:0,litter:z>0?.75:0,scree:0}),
  });
  const meshes=rocks.group.children as THREE.InstancedMesh[],source=new Map<string,number[]>();
  for(const m of meshes){
    for(let i=0;i<m.count;i++)source.set(m.userData.rockIds[i],row(m,i));
    assert.equal(m.castShadow,!m.userData.nearStone);
    if(m.userData.nearStone)for(let i=0;i<m.count;i++){
      const seated=rocks.grounding.find(s=>s.id===m.userData.rockIds[i])!;
      assert.equal(m.userData.nearExposure[i],Math.fround(Math.max(0,seated.maxExposure)));
    }
  }
  assert.equal(source.size,stones.length);
  assert.ok(meshes.some(m=>m.userData.nearStone));
  const packed=(id:string)=>source.get(id)!.at(-1)!;
  for(const id of ['bank','blocking','large'])assert.ok(packed(id)<1,id+' stays seated');
  for(const id of ['south','north','beyond','woodland','small-only']){
    const height=rocks.grounding.find(stone=>stone.id===id)!.maxExposure;
    const depth=Math.floor(packed(id))/1024;
    assert.ok(depth>height&&depth-height<.022,id+' is buried at the draw limit');
    assert.ok(packed(id)%1>=.034&&packed(id)%1<.211,id+' keeps its contact band');
  }
  const mixed=meshes.find(m=>m.castShadow&&m.customDepthMaterial);
  assert.ok(mixed,'a mixed batch applies the same displacement to its existing depth draw');
  const depthShader={
    uniforms:{},vertexShader:THREE.ShaderLib.depth.vertexShader,fragmentShader:THREE.ShaderLib.depth.fragmentShader,
  } as THREE.WebGLProgramParametersWithUniforms;
  mixed.customDepthMaterial!.onBeforeCompile(depthShader,{} as THREE.WebGLRenderer);
  assert.match(depthShader.vertexShader,/^#include <common>$/m);
  assert.match(depthShader.vertexShader,/mvPosition -= viewMatrix\[1\] \* stoneSinkDepth/);
  const camera=new THREE.PerspectiveCamera(50,1,.1,1000),actor={x:0,z:0};
  camera.position.set(0,1,0);camera.lookAt(0,0,-3);
  const visible=()=>{
    rocks.updateView(camera,720,actor);
    const result:string[]=[];
    for(const mesh of meshes){
      assert.equal(mesh.count,mesh.userData.rockIds.length);
      assert.equal(mesh.visible,mesh.count>0);
      for(let i=0;i<mesh.count;i++){
        const id=mesh.userData.rockIds[i];result.push(id);
        assert.deepEqual(row(mesh,i),source.get(id),id+' retains its attributes');
      }
    }
    return result.sort();
  };
  const fixed=['bank','blocking','large'];
  const initial=visible();
  assert.deepEqual(initial,[...fixed,'north','small-only','woodland'].sort());
  const untouched=meshes.map(versions);
  for(let i=0;i<10;i++)assert.deepEqual(visible(),initial);
  assert.deepEqual(meshes.map(versions),untouched);
  camera.lookAt(0,0,3);assert.deepEqual(visible(),[...fixed,'south'].sort());
  camera.lookAt(0,0,-3);assert.deepEqual(visible(),initial);
  actor.z=farZ;assert.ok(visible().includes('beyond'));
  actor.z=60;assert.deepEqual(visible(),fixed);
  actor.z=0;assert.deepEqual(visible(),initial);
  camera.position.set(0,1,NEAR_DETAIL.eyeLimit+10);camera.lookAt(0,0,0);
  assert.deepEqual(visible(),fixed,'a detached view back toward the actor retires the local chips');
  camera.position.set(0,300,100);camera.lookAt(0,0,0);
  assert.deepEqual(visible(),fixed,'subpixel detail disappears on ascent');
});

test('gorge gravel drops out independently of permanent bank blocks and re-enters the same slots',t=>{
  const resources=new Resources();t.after(()=>resources.dispose());
  const gorge=createGorgeDebris(resources),meshes=gorge.children as THREE.InstancedMesh[];
  const gravel=meshes.filter(m=>m.userData.nearStone),blocks=meshes.filter(m=>!m.userData.nearStone);
  const permanent=blocks.map(m=>m.count);
  assert.ok(gravel.length&&blocks.length&&gravel.every(m=>!m.castShadow)&&blocks.every(m=>m.castShadow));
  assert.ok(gravel.every(m=>m.userData.nearExposure instanceof Float32Array&&m.userData.nearExposure.length===m.count));
  assert.equal(meshes.reduce((sum,m)=>sum+m.count,0),gorge.userData.stones);
  const m=gravel[0],i=m.count-1,matrix=new THREE.Matrix4();m.getMatrixAt(i,matrix);
  const target=new THREE.Vector3().setFromMatrixPosition(matrix),id=m.userData.rockIds[i],original=row(m,i);
  const camera=new THREE.PerspectiveCamera(48,1,.1,900);
  camera.position.copy(target).add(new THREE.Vector3(0,3,4));camera.lookAt(target);
  gorge.updateView(camera,800,{x:target.x+50,z:target.z});
  assert.ok(gravel.every(batch=>batch.count===0&&!batch.visible));
  assert.deepEqual(blocks.map(batch=>batch.count),permanent);
  gorge.updateView(camera,800,target);
  const slot=m.userData.rockIds.indexOf(id);
  assert.ok(slot>=0&&m.count<m.instanceMatrix.count);
  assert.deepEqual(row(m,slot),original);
  const before=gravel.map(versions);
  gorge.updateView(camera,800,target);
  assert.deepEqual(gravel.map(versions),before);
});
