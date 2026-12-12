import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {makeTrees,makeColliders} from '../src/world/layout.ts';
import {heightAt} from '../src/world/surface.ts';
import {canStand} from '../src/domain/navigation.ts';
import {treeVisual} from '../src/world/tree-appearance.ts';
import {Resources} from '../src/scene/resources.ts';
import {Models} from '../src/scene/models.ts';
import {treeSolidShadowVertexCount} from '../src/scene/tree-shadow-range.ts';
import {lowNeedleFan} from '../src/scene/low-boughs.ts';
import {V,VegetationBuilder} from '../src/scene/expedition-vegetation-geometry.ts';
import {CampCrownBuilder} from '../src/scene/camp-crown-volume.ts';

test('low fans have five closed needle tufts nearby, and three even on the resident sapling tier',()=>{
  for(const quality of ['near','far'] as const){
    const wood=new VegetationBuilder(quality),leaves=new CampCrownBuilder(quality);
    lowNeedleFan(leaves,wood,V(),V(.4,.04,0),V(.95,-.2,.06),.51,.27,'#554331',new THREE.Color('#4f714d'),.78);
    const g=leaves.finish()!,twigs=wood.finish();
    try{
      assert.equal(!!twigs,quality==='near');
      const p=g.getAttribute('position'),n=g.getAttribute('normal');
      const segments=new Map<string,number>(),vertices=new Set<string>();
      const point=(i:number)=>new THREE.Vector3().fromBufferAttribute(p,i);
      for(let i=0;i<p.count;i+=3){
        const tri=new THREE.Triangle(point(i),point(i+1),point(i+2));
        assert.ok(tri.getArea()>1e-9);
        const keys=[tri.a,tri.b,tri.c].map(v=>v.toArray().join(','));
        for(let j=0;j<3;j++){
          assert.ok(Math.abs(V().fromBufferAttribute(n,i+j).length()-1)<1e-5);
          vertices.add(keys[j]);
          const edge=[keys[j],keys[(j+1)%3]].sort().join('/');
          segments.set(edge,(segments.get(edge)??0)+1);
        }
      }
      assert.ok([...segments.values()].every(count=>count===2));
      assert.equal(vertices.size-segments.size+p.count/3,2*(quality==='near' ? 5 : 3));
    }finally{g.dispose();twigs?.dispose();}
  }
});

test('camp bend and bridge-open ridge route keep walking space through near and far crown triangles',t=>{
  const r=new Resources(),m=new Models(r),trees=makeTrees(),colliders=makeColliders(trees);
  t.after(()=>{m.clear();r.dispose();});
  const before=structuredClone(trees),forest=m.createForest(trees,true);
  const pt=V(),closest=V(),tri=new THREE.Triangle();
  const points=[
    ['camp-regeneration:camp-edge:17',-17.8,8.88],
    ['tree-slot-19-21',61.6243,56.0095],
    ['tree-slot-18-20',53.54,46.71],
  ] as const;
  for(const [id,x,z] of points){
    const tree=trees.find(item=>item.id===id)!;
    assert.ok(canStand({x,z},colliders,undefined,{openLinks:['creek-bridge']}));
    const batch=forest.sceneryBatches.find(b=>b.members.some(member=>member.id===id))!;
    const matrix=new THREE.Matrix4();
    batch.mesh.getMatrixAt(batch.members.findIndex(member=>member.id===id),matrix);
    assert.equal(batch.mesh.geometry,m.treeGeometry(tree.kind,true,tree,true));
    const base=heightAt(x,z);
    for(const distant of [false,true]){
      const g=m.treeGeometry(tree.kind,true,tree,distant),p=g.getAttribute('position');
      const wood=treeSolidShadowVertexCount(g)!;
      assert.ok(wood>0&&wood<p.count);
      let low=0;
      for(let i=wood;i<p.count;i+=3){
        tri.a.fromBufferAttribute(p,i).applyMatrix4(matrix);
        tri.b.fromBufferAttribute(p,i+1).applyMatrix4(matrix);
        tri.c.fromBufferAttribute(p,i+2).applyMatrix4(matrix);
        if(Math.min(tri.a.y,tri.b.y,tri.c.y)>base+2.65)continue;
        low++;
        // Probe the faces, including triangles with all corners outside the body.
        for(let h=.25;h<2.36;h+=.1){
          pt.set(x,base+h,z);tri.closestPointToPoint(pt,closest);
          assert.ok(closest.distanceToSquared(pt)>.32**2,id+' keeps the walking envelope clear');
        }
      }
      assert.ok(low>0,'other sides retain low growth');
    }
    const normal=trees.find(other=>treeVisual(other).key===treeVisual(tree).key&&other.id!==id);
    if(normal)assert.notEqual(m.sourceForTree(normal),m.sourceForTree(tree));
  }
  assert.deepEqual(trees,before);
});
