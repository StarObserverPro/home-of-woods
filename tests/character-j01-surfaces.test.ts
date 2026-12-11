import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {Resources} from '../src/scene/resources.ts';
import {applyCharacterSurfaces} from '../src/scene/character-surfaces.ts';
import {splitJ01BootSurfaces,J01_BOOT_SURFACE_HEIGHT} from '../src/scene/j01-boot-surface.ts';
import {createJ01Player} from '../src/scene/j01-player.ts';
import {characterBlinkAt,characterMotionSeed} from '../src/scene/character-liveliness.ts';

function sampleFace(resources:Resources){
  const root=new THREE.Group(),bone=new THREE.Bone();root.add(bone);
  const geometry=resources.own(new THREE.BufferGeometry());
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([-.1,.8,0, 0,.1,0, .1,.8,0, .2,.1,0, 0,1,0, 0,.3,0],3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(Array(6).fill([0,0,1]).flat(),3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,0, 0,0, 1,0, 1,0, 0,1, 0,1],2));
  geometry.setAttribute('uv1',new THREE.Float32BufferAttribute(Array(12).fill(.25),2));
  geometry.setAttribute('color',new THREE.Uint8BufferAttribute(Array(6).fill([170,150,130]).flat(),3,true));
  geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(Array(24).fill(0),4));
  geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(Array(6).fill([1,0,0,0]).flat(),4));
  geometry.setIndex([1,3,5,0,2,4]);
  const morph=new Float32Array(18);morph[1]=.02;
  geometry.morphAttributes.position=[new THREE.Float32BufferAttribute(morph,3)];geometry.morphTargetsRelative=true;
  const map=resources.own(new THREE.Texture());
  const material=resources.own(new THREE.MeshStandardMaterial({map,vertexColors:true,side:THREE.DoubleSide}));
  const face=new THREE.SkinnedMesh(geometry,material);face.name='J01_face';face.userData.j01Part='face';root.add(face);
  const skeleton=resources.own(new THREE.Skeleton([bone]));root.updateMatrixWorld(true);face.bind(skeleton);
  return {root,face,geometry,map};
}

function sameAttributes(actual:THREE.BufferGeometry,source:THREE.BufferGeometry,except:string[]=[]){
  for(const [name,attribute] of Object.entries(source.attributes))if(!except.includes(name)){
    const next=actual.getAttribute(name);
    assert.equal(next.count,attribute.count,name+' vertex count');
    assert.equal(next.normalized,attribute.normalized,name+' normalization');
    assert.deepEqual([...next.array],[...attribute.array],name+' original vertex order and values');
  }
  for(const [name,targets] of Object.entries(source.morphAttributes)){
    const actualTargets=actual.morphAttributes[name as keyof typeof actual.morphAttributes]!;
    targets.forEach((attribute,i)=>assert.deepEqual([...actualTargets[i].array],[...attribute.array],name+' morph vertex order'));
  }
}

test('J01 boots split draw indices while preserving facial fit indices, skinning, atlas and one face material',()=>{
  const resources=new Resources(),{root,face,geometry,map}=sampleFace(resources);
  applyCharacterSurfaces(resources,root,'j01');
  const boots=root.getObjectByName('J01_face-boot-uppers') as THREE.SkinnedMesh;
  assert.ok(boots);assert.equal(boots.parent,face.parent);assert.equal(boots.userData.j01Part,'boots');
  assert.deepEqual([...geometry.index!.array],[1,3,5,0,2,4],'source GLB geometry is untouched');
  assert.deepEqual([...face.geometry.index!.array],[0,2,4]);
  assert.deepEqual([...boots.geometry.index!.array],[1,3,5]);
  sameAttributes(face.geometry,geometry);sameAttributes(boots.geometry,geometry,['uv1']);
  assert.equal(boots.skeleton,face.skeleton);assert.deepEqual(boots.bindMatrix.toArray(),face.bindMatrix.toArray());
  assert.equal(Array.isArray(face.material),false,'faceBlink still receives a single material');
  const skin=face.material as THREE.MeshPhysicalMaterial,leather=boots.material as THREE.MeshPhysicalMaterial;
  assert.equal(skin.userData.characterSurface,'skin');assert.equal(leather.userData.characterSurface,'leather');
  assert.equal(skin.map,map);assert.equal(leather.map,map);assert.equal(leather.vertexColors,true);
  assert.ok(leather.normalMap);assert.ok(leather.roughnessMap);assert.equal(skin.normalMap,null);
  assert.equal(boots.geometry.getAttribute('uv1').count,geometry.getAttribute('position').count);
  const before=resources.stats();applyCharacterSurfaces(resources,root,'j01');
  assert.deepEqual(resources.stats(),before,'reapplying does not duplicate boots or owned resources');
  assert.equal(root.children.filter(child=>child.userData.j01BootSurface).length,1);
  let releases=0;boots.geometry.addEventListener('dispose',()=>releases++);
  resources.dispose();resources.dispose();assert.equal(releases,1);
});

test('a changed J01 primitive crossing the fitted height boundary is left intact',()=>{
  const resources=new Resources(),{root,face,geometry}=sampleFace(resources);
  geometry.getAttribute('position').setY(3,.6);
  const report=splitJ01BootSurfaces(resources,root);
  assert.equal(report.rejected,1);assert.equal(report.meshes,0);assert.equal(face.geometry,geometry);
  assert.equal(root.children.some(child=>child.userData.j01BootSurface),false);
  resources.dispose();
});

test('a changed J01 primitive with animated boot morphs is left intact',()=>{
  const resources=new Resources(),{root,face,geometry}=sampleFace(resources);
  geometry.morphAttributes.position![0].setX(1,.01);
  assert.equal(splitJ01BootSurfaces(resources,root).rejected,1);assert.equal(face.geometry,geometry);
  resources.dispose();
});

// The admitted online worker exercises the same original-index and atlas contracts in CI.
test('uploaded J01 preserves 1798 original face vertices and blinks independently of its 522 boot triangles',async()=>{
  const bytes=await readFile(process.env.J01_SURFACE_ASSET??new URL('../public/assets/characters/j01.glb',import.meta.url)),size=bytes.readUInt32LE(12);
  const document=JSON.parse(bytes.subarray(20,20+size).toString());
  delete document.images;delete document.textures;
  // Keep actual source material scalars, including glTF's default metalness=1
  // when the exporter omitted metallicFactor. Only browser image decoding is excluded here.
  function removeTextureInputs(value:Record<string,unknown>){
    for(const [key,input] of Object.entries(value)){
      if(key.endsWith('Texture'))delete value[key];
      else if(input&&typeof input==='object')removeTextureInputs(input as Record<string,unknown>);
    }
  }
  for(const material of document.materials)removeTextureInputs(material);
  let text=Buffer.from(JSON.stringify(document));text=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)]);
  const header=Buffer.from(bytes.subarray(0,20)),tail=bytes.subarray(20+size);
  header.writeUInt32LE(20+text.length+tail.length,8);header.writeUInt32LE(text.length,12);
  const data=Buffer.concat([header,text,tail]);
  const asset=await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
  const resources=new Resources();
  asset.scene.traverse(object=>{
    if(object instanceof THREE.SkinnedMesh)resources.own(object.skeleton);
    if(object instanceof THREE.Mesh){resources.own(object.geometry);for(const material of Array.isArray(object.material)?object.material:[object.material])resources.own(material);}
  });
  const face=asset.scene.getObjectByName('J01_face_0') as THREE.SkinnedMesh;
  const atlas=asset.scene.getObjectByName('J01_blink-atlas_0') as THREE.Mesh;
  const geometry=face.geometry,open=resources.own(new THREE.Texture()),closed=resources.own(new THREE.Texture());
  const headParts: {mesh:THREE.SkinnedMesh;part:string;source:THREE.BufferGeometry}[]=[];
  let importedMetallicDefaults=0;
  asset.scene.traverse(object=>{
    if(object instanceof THREE.Mesh)for(const material of Array.isArray(object.material)?object.material:[object.material]){
      if((material as THREE.MeshStandardMaterial).metalness===1)importedMetallicDefaults++;
    }
    if(object instanceof THREE.SkinnedMesh){
      const part=object.userData.j01Part??object.parent?.userData.j01Part;
      if(['beret','hair','hair-tucked'].includes(part))headParts.push({mesh:object,part,source:object.geometry});
    }
  });
  assert.ok(importedMetallicDefaults>0,'the fixture retains the uploaded GLB material defaults before mapping');
  face.material=resources.own((face.material as THREE.MeshStandardMaterial).clone());
  atlas.material=resources.own((atlas.material as THREE.MeshStandardMaterial).clone());
  (face.material as THREE.MeshStandardMaterial).map=open;(atlas.material as THREE.MeshStandardMaterial).map=closed;
  assert.equal(geometry.getAttribute('position').count,1798);assert.equal(geometry.index!.count,2601*3);
  applyCharacterSurfaces(resources,asset.scene,'j01');
  assert.deepEqual(new Set(headParts.map(({part})=>part)),new Set(['beret','hair','hair-tucked']));
  const felt:THREE.MeshPhysicalMaterial[]=[];
  for(const {mesh,part,source} of headParts){
    const current=mesh.geometry,position=current.getAttribute('position'),original=source.getAttribute('position');
    const material=mesh.material as THREE.MeshPhysicalMaterial;
    assert.equal(position.count,original.count,part+' vertex budget');
    assert.deepEqual(current.index!.array,source.index!.array,part+' exact triangles');
    sameAttributes(current,source,['position','normal','color','uv1']);
    assert.notDeepEqual(position.array,original.array,part+' fitted silhouette');
    const normals=current.getAttribute('normal'),normal=new THREE.Vector3();
    for(let i=0;i<normals.count;i++)
      assert.ok(Math.abs(normal.fromBufferAttribute(normals,i).length()-1)<1e-5,part+' fitted normal');
    if(part==='beret'){
      felt.push(material);
      assert.equal(current.getAttribute('uv1').count,position.count);
      assert.equal(material.normalMap?.channel,1);
    }else{
      const colors=current.getAttribute('color');
      assert.equal(colors.count,position.count);
      assert.ok(material.vertexColors&&colors.getX(0)<.5);
    }
  }
  assert.equal(felt.length,2);
  assert.ok(felt[0].normalMap);
  assert.equal(felt[0].normalMap,felt[1].normalMap,'band and crown reuse one felt normal map');
  assert.notEqual(felt[0].normalScale.x,felt[1].normalScale.x,'band and crown respond at different strengths');
  let admittedMeshes=0;
  asset.scene.traverse(object=>{
    if(!(object instanceof THREE.Mesh))return;
    admittedMeshes++;
    for(const material of Array.isArray(object.material)?object.material:[object.material]){
      assert.ok(material.userData.characterSurface,`${object.name} has an admitted surface identity`);
      assert.equal((material as THREE.MeshStandardMaterial).metalness,0,`${object.name} stays nonmetallic after the shared surface mapping`);
    }
  });
  assert.ok(admittedMeshes>=18,'the surface contract covers the full uploaded worker, including hidden wardrobe parts');
  const boots=asset.scene.getObjectByName('J01_face_0-boot-uppers') as THREE.SkinnedMesh;
  assert.ok(boots);assert.equal(boots.geometry.index!.count,522*3);assert.equal(face.geometry.index!.count,2079*3);
  sameAttributes(face.geometry,geometry);sameAttributes(boots.geometry,geometry,['uv1']);
  const bootVertices=new Set(boots.geometry.index!.array),skinVertices=new Set(face.geometry.index!.array);
  assert.equal(bootVertices.size,356);assert.equal(skinVertices.size,1442);
  assert.ok([...bootVertices].every(i=>geometry.getAttribute('position').getY(i)<=J01_BOOT_SURFACE_HEIGHT));
  assert.ok([...skinVertices].every(i=>geometry.getAttribute('position').getY(i)>J01_BOOT_SURFACE_HEIGHT));
  // Existing sample fitting records still address these exact source positions.
  for(const i of skinVertices)assert.deepEqual([
    face.geometry.getAttribute('position').getX(i),face.geometry.getAttribute('position').getY(i),face.geometry.getAttribute('position').getZ(i),
  ],[geometry.getAttribute('position').getX(i),geometry.getAttribute('position').getY(i),geometry.getAttribute('position').getZ(i)]);
  const model={templates:new Map([['j01',asset.scene]]),animations:new Map([['j01',asset.animations]]),clone:()=>{
    const next=clone(asset.scene);next.traverse(object=>{if(object instanceof THREE.SkinnedMesh)resources.own(object.skeleton);});return next;
  }};
  const player=createJ01Player(resources,model,new THREE.Group(),[]);assert.ok(player);
  const liveFace=player.root.getObjectByName('J01_face_0') as THREE.SkinnedMesh;
  const liveBoots=player.root.getObjectByName('J01_face_0-boot-uppers') as THREE.SkinnedMesh;
  const seed=characterMotionSeed('player');let blinkTime=0;
  while(blinkTime<20&&characterBlinkAt(blinkTime,seed)<.8)blinkTime+=.01;
  assert.ok(blinkTime<20);
  const driver=new THREE.Group();
  player.present(driver,null,true,blinkTime,false,false,false);
  assert.equal((liveFace.material as THREE.MeshStandardMaterial).map,closed,'the real faceBlink adapter still switches its atlas');
  assert.equal((liveBoots.material as THREE.MeshStandardMaterial).map,open,'boot leather never switches to the closed-eye atlas');
  assert.ok(liveFace.morphTargetInfluences![liveFace.morphTargetDictionary!.blink]>.8);
  player.present(driver,null,true,blinkTime+.5,false,false,false);
  assert.equal((liveFace.material as THREE.MeshStandardMaterial).map,open);
  player.dispose();resources.dispose();
});
