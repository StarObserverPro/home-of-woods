import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeCampTreeShape} from '../src/scene/camp-tree-shape.ts';
import {dressCampCrowns} from '../src/scene/camp-crown-volume.ts';
import {makeTree} from '../src/scene/forest-shapes.js';
import {createTreeProfile} from '../src/scene/forest-profile.ts';
import {treeSolidShadowVertexCount} from '../src/scene/tree-shadow-range.ts';
import {makeTrees} from '../src/world/layout.ts';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';

function dispose(root:THREE.Group){
  const materials=new Set<THREE.Material>();
  for(const mesh of root.children)if(mesh instanceof THREE.Mesh){
    mesh.geometry.dispose();materials.add(mesh.material);
  }
  for(const m of materials)m.dispose();
}

test('a closed fir spray has substantial depth, cooler belly and warmer exposed ridge at both distances',()=>{
  for(const distant of [false,true]){
    const tones:number[]=[];
    for(const seed of [1200,1517]){
      const tree=makeCampTreeShape({species:'douglas-fir',layer:'canopy'},seed,distant);
      try{
        const g=(tree.getObjectByName('crown') as THREE.Mesh).geometry;
        const p=g.getAttribute('position'),c=g.getAttribute('color');
        // Isolate the first continuous fan by shared positions. Shoulders
        // must enclose volume even on the reduced model seen across camp.
        const key=(i:number)=>[p.getX(i),p.getY(i),p.getZ(i)].join('/');
        const seen=new Set([key(0)]),vertices=new Set<number>();
        for(let previous=0;previous!==seen.size;){
          previous=seen.size;
          for(let i=0;i<p.count;i+=3){
            if(!seen.has(key(i))&&!seen.has(key(i+1))&&!seen.has(key(i+2)))continue;
            for(let j=i;j<i+3;j++){vertices.add(j);seen.add(key(j));}
          }
        }
        const ids=[...vertices].sort((a,b)=>p.getY(a)-p.getY(b));
        const points=ids.map(i=>new THREE.Vector3().fromBufferAttribute(p,i));
        const span=new THREE.Box3().setFromPoints(points).getSize(new THREE.Vector3());
        assert.ok(span.y>.32*Math.max(span.x,span.z),'a side view retains a deep fan');
        const low=ids[0],high=ids.at(-1)!;
        assert.ok(c.getY(high)>1.5*c.getY(low),'the top and belly cannot collapse to a single green');
        assert.ok(c.getX(high)/c.getZ(high)>1.6*c.getX(low)/c.getZ(low));
        tones.push(ids.reduce((sum,i)=>sum+c.getX(i)/c.getZ(i),0)/ids.length);
        assert.ok(c.array.every(n=>Number.isFinite(n)&&n>=0&&n<1));
      }finally{dispose(tree);}
    }
    assert.ok(Math.abs(tones[0]-tones[1])>.28,'both stable template variants have distinct leaf pigment');
  }
});

test('camp spruce and fir skirts are uneven around the stem and keep their actual leader and wood',()=>{
  for(const species of [1,2]){
    const tree=makeTree(species,1000+31*species,1);
    try{
      const wood=(tree.getObjectByName('trunk') as THREE.Mesh).geometry;
      const before=wood.getAttribute('position').array.slice();
      const skirt=(tree.getObjectByName('crown') as THREE.Mesh).geometry;
      const p=skirt.getAttribute('position');skirt.computeBoundingBox();
      const {min,max}=skirt.boundingBox!.clone(),height=max.y-min.y;
      const edge=Array.from({length:p.count},(_,i)=>i).filter(i=>p.getY(i)<min.y+.01&&Math.hypot(p.getX(i),p.getZ(i))>1);
      dressCampCrowns(tree,species,1000+31*species);
      const ys=edge.map(i=>p.getY(i));
      assert.ok(Math.max(...ys)-Math.min(...ys)>.12*height);
      assert.equal(skirt.boundingBox!.max.y,max.y);
      assert.deepEqual(wood.getAttribute('position').array,before);
    }finally{dispose(tree);}
  }
});

test('middle-distance lobes retain actual crown support colours across the needle and broadleaf palettes',()=>{
  const r=new Resources(),models=new Models(r),trees=makeTrees();
  try{
    for(const species of ['douglas-fir','redcedar','hemlock','bigleaf-maple','red-alder']){
      const tree=trees.find(t=>t.woodland?.species===species)!;
      const source=models.treeGeometry(tree.kind,true,tree,true),profile=createTreeProfile(source,tree);
      try{
        const p=source.getAttribute('position'),c=source.getAttribute('color'),start=treeSolidShadowVertexCount(source)!;
        const supports=new Map<string,string>();
        const key=(a:THREE.BufferAttribute|THREE.InterleavedBufferAttribute,i:number)=>[a.getX(i),a.getY(i),a.getZ(i)].join('/');
        for(let i=start;i<p.count;i++)supports.set(key(p,i),key(c,i));
        const q=profile.getAttribute('position'),d=profile.getAttribute('color'),tones=new Set<string>();
        for(let i=0;i<q.count;i++){
          const tint=supports.get(key(q,i));
          if(!tint)continue;
          assert.equal(key(d,i),tint);tones.add(tint);
        }
        assert.ok(tones.size>10,species+' still has individually shaded crown surfaces');
        assert.ok(q.count<p.count);
      }finally{profile.dispose();}
    }
  }finally{models.clear();r.dispose();}
});
