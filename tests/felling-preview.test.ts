import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {createFellingPreview} from '../src/scene/felling-preview.ts';
import {Resources} from '../src/scene/resources.ts';
import {makeTrees} from '../src/world/layout.ts';
import {heightAt} from '../src/world/surface.ts';
import type {FellingPreview} from '../src/domain/forestry.ts';

test('fall arrow and two retreat prints follow the selected world points without owning selection or time',()=>{
  const tree=makeTrees().find(t=>t.id==='camp-regeneration:camp-edge:8')!;
  const r=new Resources(),view=createFellingPreview(r);
  const marks=view.group.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>;
  const position=marks.geometry.getAttribute('position') as THREE.BufferAttribute;
  const initial=r.stats();
  assert.equal(view.group.visible,false);
  assert.equal(marks.material.depthTest,true);
  assert.equal(marks.material.depthWrite,false);
  const original={
    direction:{x:0,z:1},reach:8,stand:{x:tree.x,z:tree.z-1.3},index:0,count:2,atStand:true,
    retreat:{x:tree.x-2.35,z:tree.z-2.35},
  };
  function check(plan:FellingPreview){
    view.update(tree,plan);
    assert.ok(view.group.visible);
    const version=position.version;
    view.update(tree,{...plan,atStand:false});
    assert.equal(position.version,version,'walking up to a stable plan does not upload its buffers again');
    const end={x:tree.x+plan.direction.x*plan.reach,z:tree.z+plan.direction.z*plan.reach};
    let tip=false,boot=false;
    for(let i=0;i<marks.geometry.drawRange.count;i++){
      const point=new THREE.Vector3().fromBufferAttribute(position,i);
      const {x,y,z}=point;
      const lift=y-heightAt(x,z);
      assert.ok(lift>0&&lift<.1,'ink hugs terrain');
      assert.ok(marks.geometry.boundingSphere!.distanceToPoint(point)<1e-6);
      if(Math.hypot(x-end.x,z-end.z)<1e-4)tip=true;
      if(Math.hypot(x-plan.retreat.x,z-plan.retreat.z)<.42)boot=true;
    }
    assert.ok(tip&&boot);
    const fromAbove=new THREE.Vector3();
    for(let i=0;i<3;i++)fromAbove.addScaledVector(new THREE.Vector3().fromBufferAttribute(position,i),1/3);
    fromAbove.y+=10;
    const pointer=new THREE.Raycaster(fromAbove,new THREE.Vector3(0,-1,0));
    assert.deepEqual(pointer.intersectObject(view.group),[],'a tap through the arrow still reaches the terrain');
  }
  check(original);
  check({...original,direction:{x:1,z:0},reach:6.35,index:1,retreat:{x:tree.x-2.35,z:tree.z+2.35}});
  check({...original,direction:{x:-.6,z:-.8},reach:14.25});
  view.update(tree,null);assert.equal(view.group.visible,false);
  view.update(null,original);assert.equal(view.group.visible,false);
  assert.deepEqual(r.stats(),initial);
  let disposed=0;
  for(const asset of [marks.geometry,marks.material])asset.addEventListener('dispose',()=>disposed++);
  r.dispose();assert.equal(disposed,2);
});
