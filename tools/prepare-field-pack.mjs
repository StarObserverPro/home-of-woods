import {readFile,writeFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {mergeGeometries,mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';

globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend();}
};

const root=new URL('../',import.meta.url);
const input=new URL('sources/quaternius/rpg-backpack/backpack.glb',root);
const output=new URL('public/assets/characters/field-pack.glb',root);
const bytes=await readFile(input);
const {scene}=await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer,'');
scene.updateMatrixWorld(true);
const originalBounds=new THREE.Box3().setFromObject(scene);
const height=originalBounds.getSize(new THREE.Vector3()).y;
const center=originalBounds.getCenter(new THREE.Vector3());

// Freeze the admitted public character at the neutral authored idle. Texture
// images are irrelevant to fitting, so the reference parser removes only those
// browser-only payloads; skinning and animation remain the actual shipped data.
async function fittingReference(path){
  const source=await readFile(new URL(path,root)),length=source.readUInt32LE(12);
  const json=JSON.parse(source.subarray(20,20+length).toString());
  delete json.images;delete json.textures;delete json.materials;
  for(const mesh of json.meshes??[])for(const primitive of mesh.primitives)delete primitive.material;
  let text=Buffer.from(JSON.stringify(json));text=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)]);
  const header=Buffer.from(source.subarray(0,20)),bin=source.subarray(20+length);
  header.writeUInt32LE(20+text.length+bin.length,8);header.writeUInt32LE(text.length,12);
  const buffer=Buffer.concat([header,text,bin]);
  return new GLTFLoader().parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'');
}
const [reference,motions]=await Promise.all([
  fittingReference('public/assets/characters/player.glb'),fittingReference('public/assets/characters/motions.glb'),
]);
const mixer=new THREE.AnimationMixer(reference.scene);
const idle=motions.animations.find(clip=>clip.name==='Idle_A');
assert.ok(idle,'The admitted neutral idle is available for fitting');
mixer.clipAction(idle).play();mixer.setTime(.01);
reference.scene.updateMatrixWorld(true);
const chest=reference.scene.getObjectByName('chest'),skin=reference.scene.getObjectByName('Forest_Player');
assert.ok(chest&&skin,'The admitted public torso is available for fitting');
const chestRotation=chest.getWorldQuaternion(new THREE.Quaternion());
function frontSurface(point){
  const ray=new THREE.Raycaster(chest.localToWorld(new THREE.Vector3(point.x,point.y,1)),
    new THREE.Vector3(0,0,-1).applyQuaternion(chestRotation));
  const hit=ray.intersectObject(skin)[0];
  return hit?chest.worldToLocal(hit.point).z:null;
}

// Reprofile each source shoulder band as a thin rectangular sweep. Its old
// shallow path cannot be expanded through the chest without also expanding its
// thickness. The shell, pockets, handle and hardware remain the source geometry.
// Each loop keeps the original 192-triangle budget; the path wraps over the
// shoulder, down the shirt and around the lower side to its rear anchor.
function shoulderBand(side){
  const route=[
    [.17,.12,-.36],[.19,.23,-.18],[.20,.23,.04],[.20,.14,.24],
    [.19,.02,.28],[.21,-.12,.28],[.27,-.24,.19],[.32,-.28,.02],
    [.28,-.27,-.19],[.20,-.25,-.35],[.17,-.10,-.38],
  ].map(([x,y,z])=>new THREE.Vector3(side*x,y,z));
  const curve=new THREE.CatmullRomCurve3(route,true,'centripetal');
  const count=24,centers=Array.from({length:count},(_,i)=>curve.getPoint(i/count));
  for(const point of centers){
    if(point.z>.07&&point.y<.20&&Math.abs(point.x)<.30){
      const surface=frontSurface(point);if(surface!==null)point.z=surface+.014;
    }
  }
  const positions=[],indices=[];
  for(let i=0;i<count;i++){
    const point=centers[i],tangent=centers[(i+1)%count].clone().sub(centers[(i+count-1)%count]).normalize();
    const outward=new THREE.Vector3(point.x/.3,(point.y+.10)/.4,point.z/.3).normalize();
    const across=new THREE.Vector3().crossVectors(tangent,outward).normalize();
    const normal=new THREE.Vector3().crossVectors(across,tangent).normalize();
    for(const [w,d] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
      const v=point.clone().addScaledVector(across,w*.027).addScaledVector(normal,d*.004);
      if(point.z>.07&&point.y<.26&&Math.abs(point.x)<.30){
        const surface=frontSurface(v);if(surface!==null)v.z=surface+.012+d*.004;
      }
      // Invert the starter mount so all variants use one normalized pack asset.
      positions.push(v.x/.47,(v.y+.07)/.47,(v.z+.42)/.47);
    }
    const next=(i+1)%count;
    for(let j=0;j<4;j++){const a=i*4+j,b=i*4+(j+1)%4,c=next*4+(j+1)%4,d=next*4+j;indices.push(a,c,b,a,d,c);}
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}

// Identify only the two source shoulder bands for path replacement. Connected
// components keep their handle, latches, side pockets and shell separate.
function connectedParts(geometry){
  const position=geometry.getAttribute('position'),index=geometry.getIndex();
  const vertices=[],parents=[],at=new Map();
  const find=i=>parents[i]===i?i:(parents[i]=find(parents[i]));
  for(let i=0;i<position.count;i++){
    const key=[position.getX(i),position.getY(i),position.getZ(i)].map(v=>v.toFixed(5)).join(',');
    if(!at.has(key)){at.set(key,parents.length);parents.push(parents.length);}
    vertices[i]=at.get(key);
  }
  for(let i=0;i<index.count;i+=3){
    const a=find(vertices[index.getX(i)]);
    parents[find(vertices[index.getX(i+1)])]=a;
    parents[find(vertices[index.getX(i+2)])]=a;
  }
  const parts=new Map();
  for(let i=0;i<index.count;i+=3){
    const id=find(vertices[index.getX(i)]);
    if(!parts.has(id))parts.set(id,{indices:[],bounds:new THREE.Box3()});
    const part=parts.get(id);
    for(let j=0;j<3;j++){
      const vertex=index.getX(i+j);part.indices.push(vertex);
      part.bounds.expandByPoint(new THREE.Vector3().fromBufferAttribute(position,vertex));
    }
  }
  return [...parts.values()];
}

const palette={
  Brown:{name:'field-pack-canvas',color:'#9f8e67',roughness:.91},
  DarkBrown:{name:'field-pack-leather',color:'#66513c',roughness:.86},
  Gold:{name:'field-pack-buckles',color:'#c0a36a',roughness:.64},
};
const group=new THREE.Group();group.name='field-pack';
let strapCount=0,triangles=0;
scene.traverse(mesh=>{
  if(!(mesh instanceof THREE.Mesh))return;
  const paint=palette[mesh.material.name];assert.ok(paint,'Known source palette');
  const geometry=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  const batches=new Map();
  for(const part of connectedParts(geometry)){
    const strap=mesh.material.name==='DarkBrown'&&part.bounds.min.z<-.38&&part.indices.length/3===192;
    if(strap){strapCount++;continue;}
    const piece=geometry.clone();piece.setIndex(part.indices);
    const name=paint.name;
    const flat=piece.toNonIndexed();
    flat.translate(-center.x,-center.y,-center.z);
    flat.scale(1/height,1/height,1/height);
    flat.rotateY(Math.PI); // Character +Z is forward; the pockets face -Z.
    for(const key of Object.keys(flat.attributes))if(key!=='position'&&key!=='normal')flat.deleteAttribute(key);
    if(!batches.has(name))batches.set(name,[]);
    batches.get(name).push(flat);piece.dispose();
  }
  const material=new THREE.MeshStandardMaterial({color:paint.color,roughness:paint.roughness,metalness:0});
  material.name=paint.name;
  for(const [name,pieces] of batches){
    const combined=mergeGeometries(pieces);assert.ok(combined);
    const final=mergeVertices(combined);
    const part=new THREE.Mesh(final,material);part.name=name;group.add(part);
    triangles+=final.index.count/3;
    combined.dispose();pieces.forEach(piece=>piece.dispose());
  }
  geometry.dispose();
});
assert.equal(strapCount,2,'Exactly the two source shoulder loops are replaced');
assert.equal(triangles,3576,'All source shell, pocket, handle and hardware faces remain');
const bands=mergeGeometries([shoulderBand(-1),shoulderBand(1)]);
const bandMaterial=group.getObjectByName('field-pack-leather').material;
const bandMesh=new THREE.Mesh(bands,bandMaterial);bandMesh.name='field-pack-shoulder-straps';
group.add(bandMesh);triangles+=bands.index.count/3;
assert.equal(triangles,3960,'Retain the source model triangle budget');
group.userData={source:'Quaternius Ultimate RPG Pack / Backpack',license:'CC0-1.0',front:'+Z',packFace:'-Z',height:1,strapFit:'KayKit Idle_A 0.01; thin shoulder sweep; source shell preserved'};
const binary=await new GLTFExporter().parseAsync(group,{binary:true});
await mkdir(new URL('.',output),{recursive:true});await writeFile(output,Buffer.from(binary));
console.log(JSON.stringify({file:'public/assets/characters/field-pack.glb',bytes:binary.byteLength,triangles,straps:strapCount,meshes:group.children.length}));
