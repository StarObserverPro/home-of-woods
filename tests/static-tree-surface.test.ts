import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {createTree} from '../src/scene/actions/tree.js';
import {makeTree} from '../src/scene/forest-shapes.js';
import {makeCampTreeShape} from '../src/scene/camp-tree-shape.ts';
import {CAMP_TREE_SPECIES} from '../src/content/camp-woodland.ts';
import type {CampTreeSpecies} from '../src/content/camp-woodland.ts';
import type {Tree} from '../src/world/layout.ts';

function visibleMeshes(root:THREE.Object3D,exteriorOnly=false) {
  const result:THREE.Mesh[]=[];
  root.traverseVisible(object=>{
    if(object instanceof THREE.Mesh&&(!exteriorOnly||!object.userData.treeActionInterior))result.push(object);
  });
  return result;
}
function disposeSource(root:THREE.Object3D) {
  const owned=new Set<THREE.BufferGeometry|THREE.Material>();
  root.traverse(object=>{if(object instanceof THREE.Mesh){owned.add(object.geometry);for(const material of Array.isArray(object.material)?object.material:[object.material])owned.add(material);}});
  owned.forEach(resource=>resource.dispose());
}
function checkSource(source:THREE.Group,kind:string,label:string) {
  const complete=createTree(source,kind),staticTree=createTree(source,kind,{staticOnly:true});
  try {
    complete.update(0,'climb',true,false);staticTree.update(0,'climb',true,false);
    const original=visibleMeshes(complete.root,true),baked=visibleMeshes(staticTree.root);
    assert.equal(baked.length,original.length,`${label}: only action interiors are omitted`);
    assert.ok(visibleMeshes(complete.root).length>baked.length);
    assert.deepEqual(staticTree.root.userData.woodSegments,complete.root.userData.woodSegments,`${label}: attachment segments stay in place`);
    assert.equal(staticTree.radius,complete.radius);assert.deepEqual(staticTree.pivot,complete.pivot);
    const fullBounds=new THREE.Box3(),bakedBounds=new THREE.Box3(),box=new THREE.Box3();
    for(let i=0;i<original.length;i++){
      const a=original[i],b=baked[i];
      assert.equal(a.name,b.name);assert.deepEqual(b.matrixWorld.elements,a.matrixWorld.elements);
      assert.deepEqual(Object.keys(b.geometry.attributes),Object.keys(a.geometry.attributes));
      for(const key of Object.keys(a.geometry.attributes))assert.deepEqual(b.geometry.attributes[key].array,a.geometry.attributes[key].array,`${label}: ${a.name} ${key}`);
      assert.deepEqual(b.geometry.index?.array,a.geometry.index?.array);
      const ma=a.material as THREE.MeshStandardMaterial,mb=b.material as THREE.MeshStandardMaterial;
      assert.deepEqual(mb.color,ma.color);assert.equal(mb.roughness,ma.roughness);assert.equal(mb.side,ma.side);
      assert.equal(mb.vertexColors,ma.vertexColors);assert.equal(mb.map,ma.map);assert.equal(mb.normalMap,ma.normalMap);
      fullBounds.union(box.setFromObject(a));bakedBounds.union(box.setFromObject(b));
    }
    assert.ok(bakedBounds.equals(fullBounds),`${label}: standing silhouette bounds are exact`);
    const full=visibleMeshes(complete.root),raycaster=new THREE.Raycaster(),origin=new THREE.Vector3(),target=new THREE.Vector3();
    // Probe the exterior collar/root, trunk and upper crown from outside the
    // ground. An accidentally exposed cut cap would alter the nearest hit.
    for(const y of [.02,.35,.8,1.05,1.5,2.7,4.2,6.5])for(let side=0;side<12;side++){
      const angle=side*Math.PI/6;origin.set(Math.cos(angle)*18,y,Math.sin(angle)*18);target.set(0,y,0);
      raycaster.set(origin,target.sub(origin).normalize());
      const before=raycaster.intersectObjects(full,false)[0],after=raycaster.intersectObjects(baked,false)[0];
      assert.equal(!!after,!!before,`${label}: external ray hit existence`);
      if(before&&after)assert.ok(Math.abs(before.distance-after.distance)<1e-8,`${label}: closest external surface ${y}/${side}`);
    }
    // Full trees still retain their cut surfaces and actual falling behavior.
    complete.update(4,'fell',false,false);assert.ok(Math.abs(complete.upper.rotation.z)>.1,`${label}: action tree still falls`);
    assert.ok(visibleMeshes(complete.root).some(mesh=>mesh.userData.treeActionInterior));
  } finally { complete.dispose();staticTree.dispose();disposeSource(source); }
}

test('static forest baking retains exact external surfaces for all legacy shapes and camp poles',()=>{
  for(const distant of [false,true]){
    for(let kind=0;kind<8;kind++)checkSource(makeTree(kind,1000+kind*31,distant?1:2),kind<3?'pine':'broadleaf',`legacy ${kind} far=${distant}`);
    for(const species of Object.keys(CAMP_TREE_SPECIES) as CampTreeSpecies[])
      checkSource(makeCampTreeShape({species,layer:'pole'},1200,distant),CAMP_TREE_SPECIES[species].kind,`${species} pole far=${distant}`);
  }
});

test('Models merges the static exterior with complete bark and solid-shadow attributes',()=>{
  const resources=new Resources(),models=new Models(resources);
  try {
    const tree:Tree={id:'static-merge-pine',individualId:'static-merge-pine:g0',generation:0,x:0,z:0,kind:'pine',scale:1,variant:0,role:'managed'};
    for(const distant of [false,true]){
      const source=models.sourceForTree(tree,distant),complete=createTree(source,tree.kind);
      complete.update(0,'climb',true,false);
      try {
        const original=visibleMeshes(complete.root),exterior=visibleMeshes(complete.root,true);
        const count=(meshes:THREE.Mesh[])=>meshes.reduce((n,mesh)=>n+(mesh.geometry.index?.count??mesh.geometry.attributes.position.count),0);
        const geometry=models.treeGeometry(tree.kind,true,tree,distant);
        assert.equal(geometry.attributes.position.count,count(exterior));
        assert.ok(count(original)>geometry.attributes.position.count,'merged static triangles do not include hidden action interiors');
        assert.equal(geometry.attributes.color.count,geometry.attributes.position.count);
        assert.equal(geometry.attributes.shadowSolidWeight.count,geometry.attributes.position.count);
        if(!distant){assert.equal(geometry.attributes.uv.count,geometry.attributes.position.count);assert.equal(geometry.attributes.barkWeight.count,geometry.attributes.position.count);}
      }finally{complete.dispose();}
    }
  }finally{models.clear();resources.dispose();}
});
