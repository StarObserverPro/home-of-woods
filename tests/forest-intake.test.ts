import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {makeTrees} from '../src/world/layout.ts';
import {treeVisual} from '../src/world/tree-appearance.ts';
import {createTree} from '../src/scene/actions/tree.js';
import {createUnderstory} from '../src/scene/understory.js';
import {heightAt} from '../src/world/surface.ts';
import {groundCoverAt} from '../src/world/ground-cover.ts';
import {sampleGorgeLandform} from '../src/world/gorge-landform.ts';
import {createState} from '../src/domain/state.ts';
import {usesActionTree} from '../src/world/tree-dimensions.ts';
import {START} from '../src/content/world.ts';
import {NEAR_DETAIL} from '../src/content/forest-detail.ts';

test('admitted tree shapes are finite and fellable forms match their action preparation',()=>{
 const r=new Resources(),m=new Models(r),trees=makeTrees();const seen=new Set<string>();
 for(const tree of trees.filter((t,i,a)=>a.findIndex(v=>treeVisual(v).key===treeVisual(t).key)===i)){
  seen.add(treeVisual(tree).name);const geometry=m.treeGeometry(tree.kind,true,tree);assert.ok(geometry.attributes.position.array.every(Number.isFinite));
  if(!usesActionTree(tree))continue;
  const action=createTree(m.sourceForTree(tree),tree.kind);action.update(0,'climb',true,false);
  geometry.computeBoundingBox();const box=new T.Box3().setFromObject(action.root);
  assert.ok(Math.abs(box.max.y-geometry.boundingBox!.max.y)<.01);
  action.setGround((x,z)=>.05*x+.03*z);for(const t of [0,1,2.5,4.3]){action.update(t,'fell',false,false);action.root.traverse(o=>{if(o instanceof T.Mesh)assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));});}
  action.dispose();
 }
 assert.ok(seen.size>=8);r.dispose();assert.equal(r.stats().extras,0);
});
test('production understory has all admitted families, stays bounded and follows tree removal',()=>{
 const r=new Resources(),m=new Models(r),trees=makeTrees(),forest=m.createForest(trees),before=JSON.stringify(trees);
 const under=createUnderstory(r,trees,forest.selections),state=createState(trees);
 under.update(state);const stats=under.stats();
 assert.ok(Number(stats.ferns)>20);assert.ok(Number(stats.triangles)<160000);assert.ok(Number(stats.batches)<=10);
 for(const name of ['fern','grass','shrub','stone','log','litter'])assert.ok(under.group.getObjectByName(`understory-${name}`));
 const grass=under.group.getObjectByName('understory-grass') as T.InstancedMesh,mat=new T.Matrix4(),pos=new T.Vector3();
 const vertices=grass.geometry.getAttribute('position');let near=0;const color=new T.Color(),colors=new Set<string>();
 for(let i=0;i<grass.count;i++){
  grass.getMatrixAt(i,mat);pos.setFromMatrixPosition(mat);
  assert.ok(Math.hypot(pos.x-state.player.x,pos.z-state.player.z)<=NEAR_DETAIL.draw+.00001);
  if(Math.hypot(pos.x-START.x,pos.z-START.z)<8)near++;
  grass.getColorAt(i,color);colors.add(`${color.r.toFixed(2)}:${color.g.toFixed(2)}:${color.b.toFixed(2)}`);
  const cover=groundCoverAt(pos.x,pos.z,sampleGorgeLandform(pos.x,pos.z));
  assert.ok(cover.grass>.28&&cover.roadCoverage<.61,'road-edge tufts keep the compacted road clear');
  let min=Infinity,max=-Infinity;
  for(let vertex=0;vertex<vertices.count;vertex++){
   if(vertices.getY(vertex)>.001)continue;
   pos.fromBufferAttribute(vertices,vertex).applyMatrix4(mat);
   const gap=pos.y-heightAt(pos.x,pos.z);min=Math.min(min,gap);max=Math.max(max,gap);
  }
  assert.ok(Number.isFinite(min)&&Number.isFinite(max),'the actual tuft has a rooted base');
  assert.ok(Math.abs(min+.008)<3e-5&&max-min<.06,'the full transformed root stays planted on the shared slope');
 }
 assert.ok(near>40,'the normal starting view has a substantial nearby grass population');
 assert.ok(colors.size>=3,'nearby habitat patches retain distinct warm and cool green families');
 assert.equal(grass.userData.nearGrass,true,'the shared terrain shadow collector can discover the visible grass');
 assert.ok(!grass.castShadow&&grass.receiveShadow,'blades receive outdoor shadows without a second blade-by-blade depth draw');
 const fern=under.group.getObjectByName('understory-fern') as T.InstancedMesh;fern.getMatrixAt(0,mat);assert.ok(mat.determinant()>0);
 for(const life of Object.values(state.forestry.slots))life.status='stump';under.update(state);assert.equal(fern.count,0);
 assert.equal(JSON.stringify(trees),before);r.dispose();assert.equal(r.stats().extras,0);
});
