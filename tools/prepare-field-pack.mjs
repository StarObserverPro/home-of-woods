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

// The source straps are modelled as shallow empty loops. Keep their authored
// topology, but open the two loops to fit the admitted character's clothed torso.
// Connected components distinguish them from the handle, latches and side pockets.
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
    const piece=geometry.clone();piece.setIndex(part.indices);
    const p=piece.getAttribute('position');
    const affected=new Set(part.indices);
    if(strap){
      strapCount++;
      // Opening depth is measured from the source strap's attachment plane.
      // The pack shell, pockets and its top handle retain the source silhouette.
      for(const i of affected)p.setZ(i,-.057+(p.getZ(i)+.057)*4.3);
      // Recompute only this deformed component; preserve the other authored normals.
      piece.computeVertexNormals();
    }
    const name=strap?'field-pack-shoulder-straps':paint.name;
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
assert.equal(strapCount,2,'Exactly the two shoulder loops are fitted');
assert.equal(triangles,3960,'Retain the source model topology');
group.userData={source:'Quaternius Ultimate RPG Pack / Backpack',license:'CC0-1.0',front:'+Z',packFace:'-Z',height:1,strapOpening:4.3};
const binary=await new GLTFExporter().parseAsync(group,{binary:true});
await mkdir(new URL('.',output),{recursive:true});await writeFile(output,Buffer.from(binary));
console.log(JSON.stringify({file:'public/assets/characters/field-pack.glb',bytes:binary.byteLength,triangles,straps:strapCount,meshes:group.children.length}));
