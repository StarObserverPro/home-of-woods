import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {makeCampTreeShape} from '../src/scene/camp-tree-shape.ts';
import {CAMP_TREE_SPECIES} from '../src/content/camp-woodland.ts';
import type {CampTreeLayer,CampTreeSpecies} from '../src/content/camp-woodland.ts';
import {makeTrees} from '../src/world/layout.ts';
import {treeVisual} from '../src/world/tree-appearance.ts';
import {gatheringHostTrees} from '../src/world/gathering-layout.ts';
import {bridgeClearance} from '../src/world/camp-woodland.ts';
import {canFellTree} from '../src/domain/forestry.ts';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {createTree} from '../src/scene/actions/tree.js';

const addGeometry=(hash:ReturnType<typeof createHash>,geometry:THREE.BufferGeometry,prefix?:number)=>{
  for(const name of Object.keys(geometry.attributes).sort()){
    const attribute=geometry.getAttribute(name) as THREE.BufferAttribute;
    hash.update(name);hash.update(Buffer.from(attribute.array.buffer,attribute.array.byteOffset,
      (prefix??attribute.count)*attribute.itemSize*attribute.array.BYTES_PER_ELEMENT));
  }
  if(geometry.index)hash.update(Buffer.from(geometry.index.array.buffer));
};

test('camp crown revisions preserve the baseline distant wood, pole cut surface and wood-segment inputs',()=>{
  const hashes={far:createHash('sha256'),poleTrunk:createHash('sha256'),segments:createHash('sha256')};
  const layers:CampTreeLayer[]=['old-growth','canopy','midstory','pole','young','elder'];
  for(const species of Object.keys(CAMP_TREE_SPECIES) as CampTreeSpecies[])for(const layer of layers)
    for(const seed of [71,1200,9182])for(const distant of [false,true]){
      const shape=makeCampTreeShape({species,layer},seed,distant),materials=new Set<THREE.Material>();
      if(!distant)hashes.segments.update(JSON.stringify(shape.userData.woodSegments));
      for(const child of shape.children){
        const mesh=child as THREE.Mesh;
        if(distant&&mesh.name!=='crown')addGeometry(hashes.far,mesh.geometry);
        if(!distant&&layer==='pole'&&mesh.name==='trunk')addGeometry(hashes.poleTrunk,mesh.geometry);
        mesh.geometry.dispose();for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material])materials.add(material);
      }
      materials.forEach(material=>material.dispose());
    }
  // Wood-only reference captured before the crown revision, across five
  // species, six life stages and three seeds. Crown behaviour is tested separately.
  assert.equal(hashes.far.digest('hex'),'0abdfc82ca8215f6d0a1d346681ab1dfe0e469f91215742675bfd48efd367507');
  assert.equal(hashes.poleTrunk.digest('hex'),'4403cc22e5420656367eea0047318f66ad44571b9bdd2dac3f2c1f3677beb88d');
  assert.equal(hashes.segments.digest('hex'),'0eda537fbcd5b693ef1126f49dd863c09ada4a8792e69bc5f250dcfaaf9fef37');
});

test('the roster retains the original packed wood templates, forty poles and action wood segments',t=>{
  const resources=new Resources(),models=new Models(resources);
  t.after(()=>{models.clear();resources.dispose();});
  const hashes={far:createHash('sha256'),pole:createHash('sha256'),segments:createHash('sha256')};
  const addMerged=(hash:ReturnType<typeof createHash>,geometry:THREE.BufferGeometry)=>{
    const count=geometry.userData.treeSolidShadowVertexCount;
    assert.ok(count>0&&count<geometry.getAttribute('position').count);
    addGeometry(hash,geometry,count);hash.update(String(count));
  };
  const trees=makeTrees(),hosts=new Set(gatheringHostTrees(trees).map(t=>t.id));
  let poles=0,taller=0;
  for(const tree of trees){
    const visual=treeVisual(tree);
    // Exercise every original template against the unmodified byte reference.
    // Raised reserve trees still share that prototype before the visual growth.
    const standard=visual.tall?{...tree,retained:false}:tree;
    const original=models.treeGeometry(tree.kind,true,standard,true);
    hashes.far.update(tree.id);addMerged(hashes.far,original);
    if(visual.tall){
      taller++;
      assert.ok(tree.retained&&tree.role==='managed'&&!tree.woodland&&!tree.regeneration);
      assert.ok(!hosts.has(tree.id)&&!bridgeClearance(tree.x,tree.z)&&!canFellTree(tree));
      assert.equal(treeVisual(standard).species,visual.species);
      const g=models.treeGeometry(tree.kind,true,tree,true);
      const near=models.treeGeometry(tree.kind,true,tree);
      const count=g.userData.treeSolidShadowVertexCount;
      assert.equal(count,original.userData.treeSolidShadowVertexCount);
      assert.equal(count,near.userData.treeSolidShadowVertexCount);
      const woodTop=(geo:THREE.BufferGeometry)=>{
        let top=0;
        for(let i=0;i<count;i++)top=Math.max(top,geo.attributes.position.getY(i));
        return top;
      };
      assert.ok(woodTop(g)>woodTop(original));
      assert.equal(woodTop(near),woodTop(g));
      // The collar, including its contact radius and lower support, stays fixed.
      for(let i=0;i<count;i++)if(original.attributes.position.getY(i)<1)
        for(const axis of ['getX','getY','getZ'] as const){
          const reference=original.attributes.position[axis](i);
          assert.equal(g.attributes.position[axis](i),reference);
          assert.equal(near.attributes.position[axis](i),reference);
        }
    }
    if(tree.woodland?.layer!=='pole')continue;
    hashes.pole.update(tree.id);addMerged(hashes.pole,models.treeGeometry(tree.kind,true,tree));
    const action=createTree(models.sourceForTree(tree),tree.kind);
    hashes.segments.update(tree.id);hashes.segments.update(JSON.stringify(action.root.userData.woodSegments));
    action.dispose();poles++;
  }
  assert.ok(taller>0&&taller<trees.filter(t=>t.retained).length);
  assert.equal(poles,40);
  // The original packed wood prefixes and branch graph must remain byte-identical.
  assert.equal(hashes.far.digest('hex'),'7b1ccb032800ff37e5c8cd5fc00c0eb07ad19a17f3691ac735174129ef74b72b');
  assert.equal(hashes.pole.digest('hex'),'2a8bbb941225d013475b55a47798ed04e0dda558c5ce87a4abaedf9718cb7087');
  assert.equal(hashes.segments.digest('hex'),'4f47089e87415b2cdb50da9fb69111441a239c47dac7cced4c6b7384ad9be81c');
});
