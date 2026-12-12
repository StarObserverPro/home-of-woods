import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {createTree} from '../src/scene/actions/tree.js';
import {CUT,fallProgress} from '../src/scene/actions/motion.js';
import {makeTrees} from '../src/world/layout.ts';

function fixture(){
  const resources=new Resources(),models=new Models(resources);
  const tree=makeTrees().find(t=>t.id==='tree-slot-r3-hero-0')!;
  const source=models.sourceForTree(tree);
  const parts=createTree(source,tree.kind);
  const mesh=(name:string)=>parts.root.getObjectByName(name) as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
  return {resources,parts,source,mesh};
}
const cut={notch:1,saw:1,limbs:0,strikeAge:Infinity};
const time=(u:number)=>CUT.fallStart+(CUT.impact-CUT.fallStart)*u;

test('the pivot holds through the first lean, then the accelerating bole separates from the torn strip',t=>{
  const {resources,parts,mesh}=fixture();
  t.after(()=>{parts.dispose();resources.dispose();});
  parts.beginCut();
  let angle=0,speed=0;
  for(let i=1;i<=20;i++){
    const at=time(i/20);
    parts.update(at,'fell',false,false,cut);
    const current=-parts.upper.rotation.z;
    assert.ok(current-angle>speed,'angular speed increases until first impact');
    if(fallProgress(at)<.28){
      const hinge=parts.pivot.clone().applyMatrix4(parts.upper.matrixWorld);
      assert.ok(hinge.distanceTo(parts.pivot)<1e-6,'the pivot stays on the standing stump');
    }
    speed=current-angle;angle=current;
  }
  assert.ok(parts.pivot.clone().applyMatrix4(parts.upper.matrixWorld).distanceTo(parts.pivot)>.4);
  const bridge=mesh('breaking-fibres');
  assert.equal(bridge.visible,false);
  parts.update(time(.42),'fell',false,false,cut);
  assert.ok(bridge.visible&&bridge.geometry.getAttribute('position').array.every(Number.isFinite));
  parts.update(time(.42),'fell',true,false,cut);
  assert.equal(bridge.visible,false);
});

test('sloping ground supports the bole and boughs through flex, impact, recoil and rest',t=>{
  const {resources,parts,mesh}=fixture();
  t.after(()=>{parts.dispose();resources.dispose();});
  const ground=(x:number,z:number)=>-.23*x+.13*z;
  parts.setGround(ground);parts.beginCut();
  const point=new T.Vector3();
  function clearance(item:T.Mesh){
    const attr=item.geometry.getAttribute('position');
    let min=Infinity;
    for(let i=0;i<attr.count;i++){
      point.fromBufferAttribute(attr,i).applyMatrix4(item.matrixWorld);
      min=Math.min(min,point.y-ground(point.x,point.z));
    }
    return min;
  }
  const spray=parts.crown.children[0] as T.Mesh;
  const sample=(at:number,reduced=false)=>{
    parts.update(at,'fell',reduced,false,cut);
    return Float32Array.from(spray.geometry.getAttribute('position').array);
  };
  const rigid=sample(time(.88),true),trailing=sample(time(.88));
  assert.ok(trailing.some((v,i)=>Math.abs(v-rigid[i])>.025),'upper sprays trail the rigid tree');
  const tilt:number[]=[];
  for(const age of [0,.07,.16,.22,.30,.52,1.2]){
    sample(CUT.impact+age);
    const min=Math.min(clearance(mesh('upper-cut-ring')),clearance(mesh('exposed-bole')));
    assert.ok(min>-.001&&min<.04,'short bounce stays close to the grade');
    assert.ok(clearance(spray)>.0249&&clearance(mesh('wood-branch'))>.0249);
    tilt.push(-parts.upper.rotation.z);
  }
  assert.ok(tilt[0]-tilt[1]>.003&&tilt[0]-tilt[3]<tilt[0]-tilt[1]);
  assert.equal(tilt[5],tilt[0]);
  const settled=sample(CUT.impact+1.2);
  sample(time(.74));
  assert.deepEqual(sample(CUT.impact+1.2),settled,'resuming at rest cannot depend on frame history');
});

test('only the selected tree builds close grain, leaves chips on the soil and transfers two meshes to the stump',()=>{
  const {resources,source,parts,mesh}=fixture();
  const original=mesh('stump-end-grain').geometry;
  const bark=mesh('lower-cut-ring').material;
  const baseline=resources.stats();
  parts.update(3.7,'climb',false,false);
  assert.equal(parts.root.getObjectByName('breaking-fibres'),undefined);
  let releases=0;
  original.addEventListener('dispose',()=>releases++);
  parts.setGround((x,z)=>x*.11-z*.06);parts.beginCut();parts.beginCut();
  assert.equal(releases,1);
  const lower=mesh('stump-end-grain'),upper=mesh('butt-end-grain');
  const detail=lower.geometry,top=upper.geometry;
  assert.ok(detail.index!.count>original.index!.count*2&&top.getAttribute('color'));
  parts.update(0,'fell',false,false,{...cut,saw:0,notch:0});
  const before=detail.drawRange.count;
  parts.update(0,'fell',false,false,{...cut,saw:0,notch:.5});
  const half=detail.drawRange.count;
  parts.update(0,'fell',false,false,{...cut,saw:0});
  const flakes=detail.drawRange.count;
  parts.update(CUT.impact,'fell',false,false,cut);
  assert.ok(before<half&&half<flakes&&flakes<detail.drawRange.count);
  const positions=detail.getAttribute('position');
  for(let i=before;i<detail.index!.count;i++){
    const j=detail.index!.getX(i);
    const gap=positions.getY(j)-positions.getX(j)*.11+positions.getZ(j)*.06;
    assert.ok(gap>0&&gap<.021,'a chip follows the actual soil at each corner');
  }
  const released=[detail,top,mesh('breaking-fibres').geometry,mesh('exposed-bole').geometry];
  const counts=released.map(()=>0);
  released.forEach((g,i)=>g.addEventListener('dispose',()=>counts[i]++));
  let barkReleases=0,sourceReleases=0;
  bark.addEventListener('dispose',()=>barkReleases++);
  source.traverse(m=>{if(m instanceof T.Mesh)m.geometry.addEventListener('dispose',()=>sourceReleases++);});
  const stump=parts.leaveStump();
  assert.equal(stump.leaveStump(),stump);assert.equal(stump.root,parts.root);
  const remaining:string[]=[];
  stump.root.traverse(o=>{if(o instanceof T.Mesh)remaining.push(o.name);});
  assert.deepEqual(remaining.sort(),['lower-cut-ring','stump-end-grain']);
  assert.deepEqual(counts,[1,1,1,1]);assert.equal(barkReleases,0);
  assert.equal(stump.upper.children.length,0);assert.equal(stump.crown.children.length,0);
  assert.ok(lower.geometry.index!.count<detail.index!.count*.5);
  stump.dispose();stump.dispose();parts.dispose();
  assert.deepEqual(counts,[1,1,1,1]);assert.equal(barkReleases,1);
  assert.equal(sourceReleases,0);assert.deepEqual(resources.stats(),baseline);
  resources.dispose();
});
