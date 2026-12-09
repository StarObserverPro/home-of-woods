import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Resources} from '../src/scene/resources.ts';
import {repairJ01Skin} from '../src/scene/j01-skin-repair.ts';
import {applyCharacterSurfaces} from '../src/scene/character-surfaces.ts';
import {createJ01Player} from '../src/scene/j01-player.ts';
import {createActor} from '../src/scene/actions/actor.js';
import {hasLocalCharacter,localCharacterGLTF,localCharacterModels} from './local-character-fixture.ts';

const localOnly={skip:!hasLocalCharacter&&'Requires the fitted local character via J01_MODEL_PATH'};
const key=(point:THREE.Vector3)=>point.toArray().map(value=>Math.round(value*1e5)).join(',');
function skin(root:THREE.Object3D,name:string){
  const mesh=root.getObjectByName(name);assert.ok(mesh instanceof THREE.SkinnedMesh,name);return mesh;
}
function lowEdges(meshes:THREE.SkinnedMesh[]){
  const welded=new Map<string,number>(),points:THREE.Vector3[]=[];
  const edges=new Map<string,{count:number;balance:number;a:number;b:number}>(),point=new THREE.Vector3();
  for(const mesh of meshes){
    const positions=mesh.geometry.getAttribute('position'),index=mesh.geometry.getIndex()!,vertices:number[]=[];
    for(let vertex=0;vertex<positions.count;vertex++){
      point.fromBufferAttribute(positions,vertex);const at=key(point);
      if(!welded.has(at)){welded.set(at,points.length);points.push(point.clone());}
      vertices.push(welded.get(at)!);
    }
    for(let offset=0;offset<index.count;offset+=3){
      const face=[0,1,2].map(channel=>vertices[index.getX(offset+channel)]);
      for(let edge=0;edge<3;edge++){
        const a=face[edge],b=face[(edge+1)%3];if(a===b)continue;
        const id=Math.min(a,b)+':'+Math.max(a,b),value=edges.get(id)??{count:0,balance:0,a,b};
        value.count++;value.balance+=a<b?1:-1;edges.set(id,value);
      }
    }
  }
  return [...edges.values()].filter(edge=>points[edge.a].y<.035&&points[edge.b].y<.035);
}
function seamProbe(face:THREE.SkinnedMesh,sole:THREE.SkinnedMesh){
  const source=face.geometry.getAttribute('position'),replacement=sole.geometry.getAttribute('position');
  const point=new THREE.Vector3(),other=point.clone();
  const sourceGroups=new Map<string,number[]>(),replacementGroups=new Map<string,number[]>();
  for(let vertex=0;vertex<source.count;vertex++){
    const at=key(point.fromBufferAttribute(source,vertex)),group=sourceGroups.get(at)??[];
    group.push(vertex);sourceGroups.set(at,group);
  }
  const pairs:Array<[number,number]>=[];
  for(let vertex=0;vertex<replacement.count;vertex++){
    const at=key(point.fromBufferAttribute(replacement,vertex)),group=replacementGroups.get(at)??[];
    group.push(vertex);replacementGroups.set(at,group);
    if(point.y<.001)continue;
    const candidates=sourceGroups.get(at)??[];assert.ok(candidates.length,'each upper sole vertex comes from the actual boot rim');
    for(const original of candidates)pairs.push([vertex,original]);
  }
  assert.ok(pairs.length>=60,'check every UV/hard-edge duplicate at the upper seam');
  return (label:string)=>{
    for(const [vertex,original] of pairs){
      sole.getVertexPosition(vertex,point).applyMatrix4(sole.matrixWorld);
      face.getVertexPosition(original,other).applyMatrix4(face.matrixWorld);
      assert.ok(point.distanceTo(other)<2e-6,label+': the boot rim and new side wall must share the complete skin deformation');
    }
    for(const group of replacementGroups.values()){
      sole.getVertexPosition(group[0],point).applyMatrix4(sole.matrixWorld);
      for(const vertex of group.slice(1)){
        sole.getVertexPosition(vertex,other).applyMatrix4(sole.matrixWorld);
        assert.ok(point.distanceTo(other)<2e-6,label+': toe articulation cannot separate duplicate sole vertices');
      }
    }
  };
}

test('actual local boot soles close the four shell openings with consistently oriented faces and scoped resource ownership',localOnly,async()=>{
  const gltf=await localCharacterGLTF(),resources=new Resources();
  const face=skin(gltf.scene,'J01_face_0'),sole=skin(gltf.scene,'J01_boots_0');
  const original=sole.geometry,material=sole.material,skeleton=sole.skeleton;
  const bodyPositions=Array.from(face.geometry.getAttribute('position').array);
  const inverses=skeleton.boneInverses.map(matrix=>matrix.toArray());
  assert.equal(lowEdges([face]).filter(edge=>edge.count===1).length,30,'the admitted source contains open heel and forefoot rims');
  const repair=repairJ01Skin(resources,gltf.scene),stats=repair.stats();
  assert.equal(stats.repaired,true);assert.equal(stats.openings,4);assert.equal(stats.stitchedEdges,30);
  assert.ok(stats.maximumOriginalGap>.019&&stats.maximumOriginalGap<.020);
  assert.equal(stats.removedTriangles,14);assert.equal(stats.addedTriangles,82);
  for(const edge of lowEdges([face,sole])){
    assert.equal(edge.count,2,'the repaired boot has no boundary or nonmanifold edges at the sole');
    assert.equal(edge.balance,0,'adjacent sole faces must have opposite directed edges');
  }
  const position=sole.geometry.getAttribute('position'),index=sole.geometry.getIndex()!;
  const a=new THREE.Vector3(),b=a.clone(),c=a.clone();let bottoms=0;
  for(let offset=0;offset<index.count;offset+=3){
    a.fromBufferAttribute(position,index.getX(offset));b.fromBufferAttribute(position,index.getX(offset+1));c.fromBufferAttribute(position,index.getX(offset+2));
    if([a,b,c].every(vertex=>Math.abs(vertex.y-stats.groundY)<1e-8)){
      bottoms++;assert.ok(b.sub(a).cross(c.sub(a)).y<0,'the contact surface normal points out of the boot, toward the ground');
    }
  }
  assert.equal(bottoms,22);assert.equal(sole.skeleton,skeleton);
  assert.deepEqual(skeleton.boneInverses.map(matrix=>matrix.toArray()),inverses);
  assert.deepEqual(Array.from(face.geometry.getAttribute('position').array),bodyPositions,'the admitted upper and silhouette are untouched');
  const generated=sole.geometry;let generatedDisposals=0,sourceDisposals=0;
  generated.addEventListener('dispose',()=>generatedDisposals++);original.addEventListener('dispose',()=>sourceDisposals++);
  repair.dispose();repair.dispose();resources.dispose();
  assert.equal(sole.geometry,original);assert.equal(sole.material,material);
  assert.equal(generatedDisposals,1);assert.equal(sourceDisposals,0,'the GLB owner retains its shared source geometry');
});

test('actual local boot seam stays welded through signed walk/run clips, toe bends and the live pickup retarget',localOnly,async()=>{
  const {resources,models}=await localCharacterModels(),player=new THREE.Group();player.scale.setScalar(1.5);
  const source=models.clone('ranger'),driver=createActor(models.templates.get('ranger')!,models.animations.get('motions')!);
  driver.root.scale.setScalar(1);player.add(source,driver.root);
  const native=createJ01Player(resources,models,player,[source,driver.body])!;
  const face=skin(native.root,'J01_face_0'),sole=skin(native.root,'J01_boots_0'),check=seamProbe(face,sole);
  try{
    assert.equal(native.stats().skinRepair.repaired,true,'the production player calls the repair before contact sampling');
    for(const mode of ['walk','run'] as const){
      native.resetMotion();const speed=mode==='walk'?native.walkSpeed!:native.runSpeed!;
      for(let frame=0;frame<120;frame++){
        native.present(source,null,false,frame/60,false,false,false,true,
          {mode,distance:speed/60,seconds:1/60,groundAt:()=>0,reset:frame===0});
        player.updateMatrixWorld(true);check(mode+' '+frame);
      }
    }
    native.resetMotion();
    for(let frame=0;frame<=60;frame++){
      const time=frame/20;driver.update('pickup',time);
      native.present(driver.body,null,false,time,false,false,true,true,undefined,
        {kind:'crouch',groundAt:()=>0,lift:0,inspection:true});
      player.updateMatrixWorld(true);check('pickup '+frame);
    }
    const balls=['ball_l','ball_r'].map(name=>native.root.getObjectByName(name) as THREE.Bone);
    const saved=balls.map(bone=>bone.quaternion.clone());
    for(const angle of [-.45,.45,.9]){
      balls.forEach((bone,i)=>bone.quaternion.copy(saved[i]).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),angle)));
      player.updateMatrixWorld(true);check('toe bend '+angle);
    }
  }finally{native.dispose();driver.dispose();resources.dispose();}
});

// The current main loader prepares clothing surfaces before cloning the actor.
test('prepared boot-upper split still closes the same sole seams and retains the leather UV contract',localOnly,async()=>{
  const gltf=await localCharacterGLTF(),resources=new Resources();
  try{
    applyCharacterSurfaces(resources,gltf.scene,'j01');
    const upper=skin(gltf.scene,'J01_face_0-boot-uppers'),sole=skin(gltf.scene,'J01_boots_0');
    const original=sole.geometry,material=sole.material,originalCull=sole.frustumCulled;
    assert.equal(upper.userData.j01BootSurface,true);
    const repair=repairJ01Skin(resources,gltf.scene);
    assert.equal(repair.stats().repaired,true);assert.equal(repair.stats().stitchedEdges,30);
    assert.equal(repair.stats().addedTriangles,82);
    for(const edge of lowEdges([upper,sole])){assert.equal(edge.count,2);assert.equal(edge.balance,0);}
    const uv=sole.geometry.getAttribute('uv1');assert.equal(uv.count,sole.geometry.getAttribute('position').count);
    assert.ok(Array.from(uv.array).every(Number.isFinite));
    repair.dispose();assert.equal(sole.geometry,original);assert.equal(sole.material,material);assert.equal(sole.frustumCulled,originalCull);
  }finally{resources.dispose();}
});
