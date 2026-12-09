import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {clayTrunk, clayRoot, clayLowBranch, clayRootedTrunk} from '../src/scene/clay-tree-detail.ts';
import {makeCampTreeShape} from '../src/scene/camp-tree-shape.ts';
import {CAMP_TREE_SPECIES} from '../src/content/camp-woodland.ts';
import type {CampTreeLayer, CampTreeSpecies} from '../src/content/camp-woodland.ts';
import {createBarkSurface} from '../src/scene/bark-surface.ts';
import {Resources} from '../src/scene/resources.ts';

const V = (x:number,y:number,z:number)=>new THREE.Vector3(x,y,z);
function checkClosed(geometry:THREE.BufferGeometry) {
  const positions=geometry.getAttribute('position'),normals=geometry.getAttribute('normal'),index=geometry.index!;
  assert.ok(positions.array.every(Number.isFinite));assert.ok(normals.array.every(Number.isFinite));
  const key=(i:number)=>[positions.getX(i),positions.getY(i),positions.getZ(i)].map(n=>Math.round(n*1e6)).join(',');
  const edges=new Map<string,{count:number,direction:number}>();
  const a=V(0,0,0),b=V(0,0,0),c=V(0,0,0),cross=V(0,0,0);
  let volume=0;
  for(let i=0;i<index.count;i+=3){
    const ids=[index.getX(i),index.getX(i+1),index.getX(i+2)];
    a.fromBufferAttribute(positions,ids[0]);b.fromBufferAttribute(positions,ids[1]);c.fromBufferAttribute(positions,ids[2]);
    cross.copy(b).sub(a).cross(c.clone().sub(a));assert.ok(cross.lengthSq()>1e-15,'no collapsed triangles');
    volume+=a.dot(b.clone().cross(c))/6;
    for(let j=0;j<3;j++){
      const start=key(ids[j]),end=key(ids[(j+1)%3]);
      const forward=start<end,edge=forward?`${start}/${end}`:`${end}/${start}`;
      const state=edges.get(edge)??{count:0,direction:0};state.count++;state.direction+=forward?1:-1;edges.set(edge,state);
    }
  }
  for(const state of edges.values())assert.deepEqual(state,{count:2,direction:0},'caps and UV seam close with outward winding');
  assert.ok(volume>0,'closed surface faces outward');
  for(let i=0;i<normals.count;i++)assert.ok(Math.abs(V(normals.getX(i),normals.getY(i),normals.getZ(i)).length()-1)<1e-6);
}

test('rounded trunk, buried root and low branch are closed solids with outward caps and unit normals',()=>{
  const geometries=[
    clayTrunk([V(0,-.7,0),V(0,.07,0),V(0,2,0),V(.12,5,0),V(.2,9,.05)],[.8,.72,.6,.45,.04],71),
    clayRoot([V(.4,1,0),V(.9,.2,0),V(1.5,-.65,0),V(1.9,-1.2,0)],[.34,.24,.1,.02]),
    clayLowBranch([V(0,2,0),V(1,2.3,.05),V(2,2.1,.2)],[.18,.1,.02]),
  ];
  try{for(const geometry of geometries)checkClosed(geometry);}finally{geometries.forEach(g=>g.dispose());}
});

test('the root shoulder and trunk form one closed connected surface without overlapped root caps',()=>{
  for(const radius of [.113,.48,1.14]){
    const point=(angle:number,reach:number,y:number)=>V(Math.cos(angle)*reach,y,Math.sin(angle)*reach);
    const roots=Array.from({length:6},(_,i)=>{
      const a=(i+.15)*Math.PI/3,reach=radius*(1.9+i*.17);
      return {points:[point(a,radius*.57,radius*1.7),point(a,radius*1.22,radius*.34),
        point(a,reach*.77,-reach*.42),point(a,reach,-reach*.85)],radii:[radius*.47,radius*.31,radius*.135,radius*.025]};
    });
    const geometry=clayRootedTrunk([V(0,-Math.max(.55,radius),0),V(0,.07,0),V(0,2,0),V(.1,6,0),V(.2,10,0)],
      [radius*1.35,radius*1.22,radius,radius*.6,radius*.04],71,roots);
    try{
      checkClosed(geometry);
      const positions=geometry.getAttribute('position'),index=geometry.index!;
      const keys=Array.from({length:positions.count},(_,i)=>[positions.getX(i),positions.getY(i),positions.getZ(i)].map(n=>Math.round(n*1e6)).join(','));
      const links=new Map<string,Set<string>>();
      for(let face=0;face<index.count;face+=3)for(let edge=0;edge<3;edge++){
        const a=keys[index.getX(face+edge)],b=keys[index.getX(face+(edge+1)%3)];
        if(!links.has(a))links.set(a,new Set());if(!links.has(b))links.set(b,new Set());
        links.get(a)!.add(b);links.get(b)!.add(a);
      }
      const connected=new Set<string>(),pending=[keys[0]];
      while(pending.length){const key=pending.pop()!;if(connected.has(key))continue;connected.add(key);pending.push(...links.get(key)!);}
      assert.equal(connected.size,links.size,'roots grow out of the same skin rather than intersecting closed root tubes');
      const edges=[...links.values()].reduce((sum,neighbours)=>sum+neighbours.size,0)/2;
      assert.equal(links.size-edges+index.count/3,2,'the whole root/trunk skin has one outward closed shell');
    }finally{geometry.dispose();}
  }
});

test('five camp species keep opaque bodies, reproducible forms and bounded close geometry over three seeds',()=>{
  const layers:CampTreeLayer[]=['old-growth','canopy','midstory','pole','young','elder'];
  const dispose=(root:THREE.Object3D)=>{const materials=new Set<THREE.Material>();root.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);}});materials.forEach(m=>m.dispose());};
  for(const species of Object.keys(CAMP_TREE_SPECIES) as CampTreeSpecies[])for(const layer of layers)for(const seed of [71,1200,9182]){
    const source=makeCampTreeShape({species,layer},seed,false),repeat=makeCampTreeShape({species,layer},seed,false),far=makeCampTreeShape({species,layer},seed,true);
    try{
      assert.deepEqual(source.userData.woodSegments,repeat.userData.woodSegments);
      let triangles=0;
      source.children.forEach((child,i)=>{
        const mesh=child as THREE.Mesh,other=repeat.children[i] as THREE.Mesh;
        assert.deepEqual(mesh.geometry.attributes.position.array,other.geometry.attributes.position.array);
        assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
        assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite));
        const material=mesh.material as THREE.MeshStandardMaterial;
        assert.equal(material.transparent,false);assert.equal(material.alphaTest,0);
        triangles+=(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3;
      });
      assert.ok(triangles<5500,`${species}/${layer}: close template budget`);
      const nearBounds=new THREE.Box3().setFromObject(source),farBounds=new THREE.Box3().setFromObject(far);
      assert.ok(Math.abs(nearBounds.max.y-farBounds.max.y)<.9,'near form keeps the same tree height');
      assert.ok(nearBounds.min.y>=farBounds.min.y-.5,'root remains in its original buried envelope');
    }finally{dispose(source);dispose(repeat);dispose(far);}
  }
});

test('shared clay bark uses low-contrast smooth pigment and mipmapped normals without extra textures',()=>{
  const resources=new Resources(),surface=createBarkSurface(resources);
  try{
    const pigment=surface.map.image.data as Uint8Array,normal=surface.normalMap.image.data as Uint8Array;
    const tones=[];
    for(let i=0;i<pigment.length;i+=4){
      tones.push(pigment[i]);assert.equal(pigment[i],pigment[i+1]);assert.equal(pigment[i],pigment[i+2]);assert.equal(pigment[i+3],255);
      assert.ok(normal[i+2]>=254,'soft, shallow normal relief');
    }
    assert.ok(Math.max(...tones)-Math.min(...tones)<=10,'pigment retains the species base colour');
    for(const texture of Object.values(surface)){
      assert.equal(texture.image.width,128);assert.equal(texture.image.height,128);
      assert.equal(texture.generateMipmaps,true);assert.equal(texture.minFilter,THREE.LinearMipmapLinearFilter);
    }
  }finally{resources.dispose();}
});
