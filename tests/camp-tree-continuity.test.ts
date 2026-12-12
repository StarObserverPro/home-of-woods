import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {dressCampCrowns} from '../src/scene/camp-crown-volume.ts';
import {createTreeProfile} from '../src/scene/forest-profile.ts';
import {makeTree} from '../src/scene/forest-shapes.js';
import {campCanopySource,treeCrownBounds} from '../src/scene/lighting/camp-shadows.ts';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {treeSolidShadowVertexCount} from '../src/scene/tree-shadow-range.ts';
import {bridgeClearance} from '../src/world/camp-woodland.ts';
import {makeTrees} from '../src/world/layout.ts';

test('spruce and fir leaders cover the cut wood without raising the authored crown',()=>{
  const ray=new THREE.Raycaster(undefined,new THREE.Vector3(0,-1,0));
  for(const species of [1,2])for(const variant of [0,1,2])for(const detail of [1,2]){
    const seed=1000+species*31+variant*117,tree=makeTree(species,seed,detail);
    const before=new THREE.Box3().setFromObject(tree);
    try{
      dressCampCrowns(tree,species,seed);
      const after=new THREE.Box3().setFromObject(tree);
      assert.equal(after.max.y,before.max.y);
      const trunk=(tree.getObjectByName('trunk') as THREE.Mesh).geometry;
      const p=trunk.getAttribute('position');
      const cap=trunk.boundingBox!.max.y;
      let rays=0;
      for(let i=0;i<p.count;i++)if(p.getY(i)>cap-.001){
        ray.ray.origin.set(p.getX(i),after.max.y+1,p.getZ(i));
        assert.equal(ray.intersectObjects(tree.children)[0]?.object.name,'crown');
        rays++;
      }
      assert.ok(rays>6,'probe the entire cut perimeter');
    }finally{
      const materials=new Set<THREE.Material>();
      for(const obj of tree.children)if(obj instanceof THREE.Mesh){obj.geometry.dispose();materials.add(obj.material);}
      for(const material of materials)material.dispose();
    }
  }
});

test('scenic dimensions stay coherent across instancing, canopy occlusion and shadow projection',t=>{
  const resources=new Resources(),models=new Models(resources);
  t.after(()=>{models.clear();resources.dispose();});
  const trees=makeTrees(),before=structuredClone(trees),byId=new Map(trees.map(tree=>[tree.id,tree]));
  const forest=models.createForest(trees,true),matrix=new THREE.Matrix4();
  let grown=0;
  for(const {mesh,members} of forest.sceneryBatches){
    const local=treeCrownBounds(mesh.geometry);
    for(const [i,tree] of members.entries()){
      const original=byId.get(tree.id)!;
      if(tree.role!=='scenery'||tree.woodland||tree.regionId||bridgeClearance(tree.x,tree.z)){
        assert.equal(tree,original);
        continue;
      }
      const crown=forest.scenicCrowns.get(tree.id)!;
      assert.equal(crown.radius,(local.max.x-local.min.x+local.max.z-local.min.z)/4);
      assert.equal(crown.height,(local.max.y+local.min.y)/2);
      if(tree.scale===original.scale)continue;
      assert.ok(tree.scale>original.scale);
      assert.ok(crown.radius*tree.scale<=5.70001);
      mesh.getMatrixAt(i,matrix);
      const world=local.clone().applyMatrix4(matrix),shadow=campCanopySource(tree,local,1);
      assert.ok(world.getCenter(new THREE.Vector3()).distanceTo(new THREE.Vector3(...shadow.center))<1e-4);
      assert.ok(world.getSize(new THREE.Vector3()).distanceTo(new THREE.Vector3(...shadow.radii).multiplyScalar(2))<1e-4);
      grown++;
    }
  }
  assert.ok(grown>0);
  assert.deepEqual(trees,before);
});

test('leaf normals and colours survive the profile reduction for broad leaves, whorls and sprays',t=>{
  const resources=new Resources(),models=new Models(resources),trees=makeTrees();
  t.after(()=>{models.clear();resources.dispose();});
  for(const tree of [
    trees.find(x=>x.woodland?.species==='bigleaf-maple')!,
    trees.find(x=>x.woodland?.species==='hemlock')!,
    trees.find(x=>x.id==='tree-slot-5-12')!,
  ]){
    const source=models.treeGeometry(tree.kind,true,tree,true),profile=createTreeProfile(source,tree);
    t.after(()=>profile.dispose());
    const key=(g:THREE.BufferGeometry,i:number)=>['position','normal','color'].map(name=>{
      const a=g.getAttribute(name);
      return [a.getX(i),a.getY(i),a.getZ(i)].join(',');
    }).join('/');
    const supports=new Set<string>();
    for(let i=treeSolidShadowVertexCount(source)!;i<source.attributes.position.count;i++)supports.add(key(source,i));
    const stem=new THREE.Color().fromBufferAttribute(source.attributes.color,0),color=new THREE.Color();
    let leaves=0;
    for(let i=0;i<profile.attributes.position.count;i++){
      if(color.fromBufferAttribute(profile.attributes.color,i).equals(stem))continue;
      assert.ok(supports.has(key(profile,i)),tree.id+' retains its source shading');
      leaves++;
    }
    assert.ok(leaves>30&&profile.attributes.position.count<source.attributes.position.count);
  }
});
