import {readFile, writeFile, mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {mergeGeometries, mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {MERCHANT_TEAM} from '../src/content/characters.ts';

// The binary exporter uses FileReader for its final Blob even with no textures.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};

const sourceUrl = new URL('../sources/codels/wagon-v1.glb', import.meta.url);
const outputUrl = new URL('../public/assets/merchant/wagon.glb', import.meta.url);
const bytes = await readFile(sourceUrl);
const {scene} = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
const body = scene.getObjectByName('body');
const wheels = ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'].map(name => scene.getObjectByName(name));
assert.ok(body && wheels.every(Boolean));
scene.updateMatrixWorld(true);

const colors = {
  woodDark:'#604632', wood:'#946540', woodLight:'#b18a5c',
  iron:'#555952', canvas:'#d9caa4', sack:'#b5a077',
};
const materials = new Map();
const model = new THREE.Group();
model.name='merchant-wagon';
// The stock wagon is parked with its tongue on the ground. Retain the axle
// braces but replace the long pole, both crosspieces and their iron clips.
const parkedGear=new Set(['tongue','singletree','neckYoke','mesh_15_instance_0','mesh_15_instance_1']);
for(const name of parkedGear){
  const piece=body.getObjectByName(name);
  assert.ok(piece?.isMesh,name);piece.removeFromParent();
}
function beam(parent,name,points,radius,segments=1){
  const path=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
  const g=new THREE.TubeGeometry(path,segments,radius,8,false);
  const indices=Array.from(g.index.array),end=segments*9;
  for(let j=1;j<7;j++)indices.push(0,j,j+1,end,end+j+1,end+j);
  g.setIndex(indices);
  const material=new THREE.MeshStandardMaterial();material.name=name;
  parent.add(new THREE.Mesh(g,material));
}
const {hitch,pinHeight,shaftHeight,shaftStation,ringX,size}=MERCHANT_TEAM;
beam(body,'wood',[[0,.48,.95],[0,pinHeight,hitch+.03]],.073);
beam(body,'iron',[[0,pinHeight-.09,hitch],[0,pinHeight+.1,hitch]],.088);
const fork=new THREE.Group();
fork.name='draught';fork.position.z=hitch;
beam(fork,'woodDark',[[-.245,pinHeight,0],[.245,pinHeight,0]],.068);
for(const side of [-1,1]){
  const path=[[.19,pinHeight,0],[.432,.64,.38],[.46,1.03,1.12],[ringX*size,shaftHeight+.003,shaftStation+.015],[.42,1.22,1.99]];
  beam(fork,'wood',path.map(([x,y,z])=>[side*x,y,z]),.045,12);
  beam(fork,'iron',[[side*.421,1.218,1.94],[side*.42,1.221,2.004]],.052);
}
for (const part of [body, ...wheels, fork]) {
  part.updateWorldMatrix(true,true);
  const group = new THREE.Group();
  group.name = part.name;
  part.getWorldPosition(group.position);
  model.add(group);
  const inverse = part.matrixWorld.clone().invert();
  const batches = new Map();
  part.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.material.name;
    assert.ok(colors[name], `Unknown wagon material ${name}`);
    if (!materials.has(name)) {
      const material = new THREE.MeshStandardMaterial({
        color:colors[name], roughness:name==='iron'?.75:.9, metalness:0, side:mesh.material.side,
      });
      material.name=name;
      materials.set(name,material);
    }
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    for (const attribute of Object.keys(geometry.attributes)) {
      if (attribute !== 'position' && attribute !== 'normal') geometry.deleteAttribute(attribute);
    }
    geometry.applyMatrix4(inverse.clone().multiply(mesh.matrixWorld));
    if (!batches.has(name)) batches.set(name,[]);
    batches.get(name).push(geometry);
  });
  for (const [name, geometries] of batches) {
    const combined = mergeGeometries(geometries);
    assert.ok(combined);
    const mesh = new THREE.Mesh(mergeVertices(combined),materials.get(name));
    mesh.name = `${part.name}-${name}`;
    group.add(mesh);
    combined.dispose();
    geometries.forEach(geometry => geometry.dispose());
  }
}

const bounds = new THREE.Box3().setFromObject(model);
assert.ok(Math.abs(bounds.min.y) < .01, 'Tires must sit on the ground');
const shaftBounds=new THREE.Box3().setFromObject(model.getObjectByName('draught-wood'));
assert.ok(shaftBounds.min.z>1.7&&shaftBounds.max.z>3.75,'Shafts must run from hinge to girth');
model.traverse(mesh => {
  if (mesh.isMesh) assert.ok(mesh.geometry.index.count % 3 === 0);
});
const binary = await new GLTFExporter().parseAsync(model,{binary:true});
await mkdir(new URL('.',outputUrl),{recursive:true});
await writeFile(outputUrl,Buffer.from(binary));
console.log(`Exported ${binary.byteLength} bytes with four independent wheel pivots`);
