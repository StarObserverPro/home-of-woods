import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {FORESTRY_TIMING as timing} from '../src/content/forestry.ts';
import {canFellTree,cancelChop,startChop} from '../src/domain/forestry.ts';
import {createState} from '../src/domain/state.ts';
import {makeTrees,type Tree} from '../src/world/layout.ts';
import {CUT} from '../src/scene/actions/motion.js';
import {createTree} from '../src/scene/actions/tree.js';
import {createFellingDetail} from '../src/scene/felling-detail.ts';
import {createForestryPresentation} from '../src/scene/forestry-presentation.ts';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';

const sites=makeTrees().filter(canFellTree);
const empty={draws:0,triangles:0,bytes:0};
function assemble(models:Models,tree:Tree,yaw:number){
  const source=models.sourceForTree(tree).clone(true);
  source.rotation.y=tree.variant*Math.PI*2-yaw;
  const parts=createTree(source,tree.kind);
  parts.root.position.set(tree.x,2,tree.z);
  parts.root.rotation.y=yaw;
  parts.root.scale.setScalar(tree.scale);
  parts.beginCut();
  parts.root.updateMatrixWorld(true);
  return parts;
}
function details(root:THREE.Object3D){
  const layers:THREE.Mesh[]=[];
  root.traverse(o=>{
    if(o instanceof THREE.Mesh&&o.name.startsWith('felling-detail-'))layers.push(o);
  });
  return layers;
}

test('all 22 sites layer opaque close-up geometry by height and release it before the fall',()=>{
  assert.equal(sites.length,22);
  const r=new Resources(),models=new Models(r);
  for(const [index,tree] of sites.entries()){
    const parts=assemble(models,tree,index*.73);
    const before=r.stats(),bytes=r.geometryBufferBytes();
    const detail=createFellingDetail(tree,parts,r);
    assert.deepEqual(detail.stats(),empty);
    assert.deepEqual(r.stats(),before);
    assert.equal(details(parts.root).length,0);
    const crown=parts.crown.children[0] as THREE.Mesh;
    const p=crown.geometry.getAttribute('position');
    let radius=0,top=0;
    for(let i=0;i<p.count;i++){
      radius=Math.max(radius,Math.hypot(p.getX(i)*crown.scale.x,p.getZ(i)*crown.scale.z));
      top=Math.max(top,p.getY(i)*crown.scale.y);
    }
    for(const [count,progress] of [0,.03,.11,.21,.54].entries()){
      detail.update(progress*timing.survey.seconds,false);
      assert.equal(detail.stats().draws,count);
      assert.equal(r.stats().extras-before.extras,count);
    }
    const stats=detail.stats(),meshes=details(parts.root);
    assert.equal(meshes.length,4);
    assert.equal(stats.triangles,meshes.reduce((n,m)=>n+m.geometry.index!.count/3,0));
    assert.ok(stats.triangles<4000&&stats.bytes<=200000,tree.id);
    assert.ok(r.geometryBufferBytes()-bytes<=stats.bytes);
    let releases=0;
    const versions=meshes.map(m=>m.geometry.getAttribute('position').version);
    for(const mesh of meshes){
      assert.equal(mesh.material,crown.material);
      assert.equal(mesh.castShadow,false);
      const band=mesh.geometry.getAttribute('position');
      const n=mesh.geometry.getAttribute('normal');
      const sprays=/forks|tips/.test(mesh.name);
      assert.equal(mesh.parent,mesh.name.endsWith('butt')?parts.root:parts.upper);
      for(let i=0;i<band.count;i++){
        const x=band.getX(i),y=band.getY(i),z=band.getZ(i);
        assert.ok(Math.abs(y-CUT.height)>.19,tree.id);
        assert.ok(Math.hypot(x,z)<radius+.0001&&y<top,tree.id);
        assert.ok(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))>.99);
        if(sprays)assert.ok(y*tree.scale>2,tree.id);
        else assert.ok(x*n.getX(i)+z*n.getZ(i)>0,'bark normals face away from the stem');
      }
      mesh.geometry.addEventListener('dispose',()=>releases++);
    }
    detail.update(timing.notch.start,false);
    detail.update(timing.saw.start,false);
    assert.deepEqual(versions,meshes.map(m=>m.geometry.getAttribute('position').version),'no repeated uploads between cues');
    detail.update(timing.retreat.start+timing.retreat.seconds*.62,false);
    assert.equal(detail.stats().draws,2);
    assert.ok(meshes[0].geometry.getAttribute('position').version>versions[0]);
    detail.update(timing.fall.start-.01,false);
    assert.deepEqual(detail.stats(),empty);
    detail.dispose();detail.dispose();
    assert.equal(releases,4);
    assert.equal(details(parts.root).length,0);
    assert.deepEqual(r.stats(),before);
    assert.equal(r.geometryBufferBytes(),bytes);
    parts.dispose();
  }
  r.dispose();
});

test('restoring midway reproduces the same fork geometry without changing the shared crown',()=>{
  const r=new Resources(),models=new Models(r),tree=sites[0];
  const parts=assemble(models,tree,1.35);
  const crown=parts.crown.children[0] as THREE.Mesh;
  const original=crown.geometry.getAttribute('position').array.slice();
  let materialReleases=0;
  crown.material.addEventListener('dispose',()=>materialReleases++);
  function sample(reduced:boolean){
    const detail=createFellingDetail(tree,parts,r);
    if(!reduced)for(let i=0;i<60;i++)detail.update(i/20,false);
    detail.update(timing.saw.start,reduced);
    const arrays=details(parts.root).map(m=>m.geometry.getAttribute('position').array.slice());
    detail.update(timing.fall.start,reduced);
    assert.deepEqual(detail.stats(),empty);
    return arrays;
  }
  assert.deepEqual(sample(false),sample(true));
  assert.deepEqual(crown.geometry.getAttribute('position').array,original);
  assert.equal(materialReleases,0);
  parts.dispose();r.dispose();
  assert.equal(materialReleases,1);
});

test('standing forest has no close-up allocations and cancelling restores the original resources',()=>{
  const resources=new Resources(),models=new Models(resources),forest=models.createForest(sites);
  const presenter=createForestryPresentation({models,resources,forestGroup:forest.group,trees:sites,selections:forest.selections});
  const state=createState(sites);
  presenter.update(state);
  const before=resources.stats(),bytes=resources.geometryBufferBytes();
  assert.equal(details(forest.group).length,0);
  for(const tree of sites.filter(t=>t.regionId!=='east-woodland').slice(0,2)){
    state.selected=tree.id;
    Object.assign(state.player,{x:tree.x+1.1,z:tree.z});
    assert.ok(startChop(state,tree).ok);
    state.time+=timing.notch.start;
    presenter.update(state);
    assert.equal(presenter.detailStats().draws,4);
    assert.equal(details(forest.group).length,4);
    assert.equal(details(forest.selections.get(tree.id)!.userData.actionTree.root).length,4);
    assert.ok(cancelChop(state).ok);
    presenter.update(state);
    assert.equal(details(forest.group).length,0);
    assert.deepEqual(resources.stats(),before);
    assert.equal(resources.geometryBufferBytes(),bytes);
  }
  presenter.dispose();resources.dispose();
});
