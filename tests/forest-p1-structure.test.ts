import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {makeCampTreeShape} from '../src/scene/camp-tree-shape.ts';
import {CAMP_TREE_SPECIES} from '../src/content/camp-woodland.ts';
import type {CampTreeLayer,CampTreeSpecies} from '../src/content/camp-woodland.ts';
import {makeTrees} from '../src/world/layout.ts';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {createTree} from '../src/scene/actions/tree.js';

const addGeometry=(hash:ReturnType<typeof createHash>,geometry:THREE.BufferGeometry)=>{
  for(const name of Object.keys(geometry.attributes).sort()){
    const attribute=geometry.getAttribute(name) as THREE.BufferAttribute;
    hash.update(name);hash.update(Buffer.from(attribute.array.buffer));
  }
  if(geometry.index)hash.update(Buffer.from(geometry.index.array.buffer));
};

test('root shoulder work preserves the baseline distant forms, pole cut surface and wood-segment inputs',()=>{
  const hashes={far:createHash('sha256'),poleTrunk:createHash('sha256'),segments:createHash('sha256')};
  const layers:CampTreeLayer[]=['old-growth','canopy','midstory','pole','young','elder'];
  for(const species of Object.keys(CAMP_TREE_SPECIES) as CampTreeSpecies[])for(const layer of layers)
    for(const seed of [71,1200,9182])for(const distant of [false,true]){
      const shape=makeCampTreeShape({species,layer},seed,distant),materials=new Set<THREE.Material>();
      if(!distant)hashes.segments.update(JSON.stringify(shape.userData.woodSegments));
      for(const child of shape.children){
        const mesh=child as THREE.Mesh;
        if(distant)addGeometry(hashes.far,mesh.geometry);
        if(!distant&&layer==='pole'&&mesh.name==='trunk')addGeometry(hashes.poleTrunk,mesh.geometry);
        mesh.geometry.dispose();for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material])materials.add(material);
      }
      materials.forEach(material=>material.dispose());
    }
  // Captured from 09564530 before this module: all attributes and indices over
  // five species, six life stages and three seeds, rather than new-code output.
  assert.equal(hashes.far.digest('hex'),'14eacc65a13110426e9cfc1b0eb195a9d6ad269f1114623fbf9b482b23c8dd0e');
  assert.equal(hashes.poleTrunk.digest('hex'),'4403cc22e5420656367eea0047318f66ad44571b9bdd2dac3f2c1f3677beb88d');
  assert.equal(hashes.segments.digest('hex'),'0eda537fbcd5b693ef1126f49dd863c09ada4a8792e69bc5f250dcfaaf9fef37');
});

test('the real roster retains its merged distant geometry, forty harvestable poles and action wood segments',t=>{
  const resources=new Resources(),models=new Models(resources);
  t.after(()=>{models.clear();resources.dispose();});
  const hashes={far:createHash('sha256'),pole:createHash('sha256'),segments:createHash('sha256')};
  const addMerged=(hash:ReturnType<typeof createHash>,geometry:THREE.BufferGeometry)=>{
    addGeometry(hash,geometry);hash.update(String(geometry.userData.treeSolidShadowVertexCount));
  };
  let poles=0;
  for(const tree of makeTrees()){
    hashes.far.update(tree.id);addMerged(hashes.far,models.treeGeometry(tree.kind,true,tree,true));
    if(tree.woodland?.layer!=='pole')continue;
    hashes.pole.update(tree.id);addMerged(hashes.pole,models.treeGeometry(tree.kind,true,tree));
    const action=createTree(models.sourceForTree(tree),tree.kind);
    hashes.segments.update(tree.id);hashes.segments.update(JSON.stringify(action.root.userData.woodSegments));
    action.dispose();poles++;
  }
  assert.equal(poles,40);
  // Independent 09564530 checkout, through the production Models/action path.
  assert.equal(hashes.far.digest('hex'),'7ebf6c3298b94219d3181e3744a263b56a545796a67fb6fb5c178ba7f4ee46a2');
  assert.equal(hashes.pole.digest('hex'),'95b846f036589527b565009f4e45814660a4772d2b243ec23071f4679fba520e');
  assert.equal(hashes.segments.digest('hex'),'4f47089e87415b2cdb50da9fb69111441a239c47dac7cced4c6b7384ad9be81c');
});
