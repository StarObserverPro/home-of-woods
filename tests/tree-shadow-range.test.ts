import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {bindTreeSolidShadowRange,mergeTreeGeometry,treeSolidShadowVertexCount} from '../src/scene/tree-shadow-range.ts';
import {createOutdoorShadows} from '../src/scene/lighting/outdoor-shadows.ts';
import {Resources} from '../src/scene/resources.ts';

function part(source:THREE.BufferGeometry,solid:boolean,offset:number){
  const geometry=source.index?source.toNonIndexed():source.clone();source.dispose();
  geometry.translate(offset,offset/2,-offset/3);
  const count=geometry.attributes.position.count;
  geometry.setAttribute('shadowSolidWeight',new THREE.Float32BufferAttribute(new Float32Array(count).fill(solid?1:0),1));
  geometry.setAttribute('barkWeight',new THREE.Float32BufferAttribute(Array.from({length:count},(_,i)=>solid&&i%3?1:0),1));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(Array.from({length:count*3},(_,i)=>((i+offset)%17)/17),3));
  return geometry;
}
function parts(){return [part(new THREE.ConeGeometry(2,5,7),false,4),part(new THREE.BoxGeometry(1,5,1),true,1),part(new THREE.SphereGeometry(2,8,4),false,-3),part(new THREE.CylinderGeometry(.2,.4,3,5),true,2)];}
function triangles(geometry:THREE.BufferGeometry,solidOnly=false){
  const names=Object.keys(geometry.attributes).sort(),out:string[]=[];
  for(let i=0;i<geometry.attributes.position.count;i+=3){
    if(solidOnly&&geometry.attributes.shadowSolidWeight.getX(i)!==1)continue;
    out.push(names.map(name=>{
      const attribute=geometry.attributes[name] as THREE.BufferAttribute,bytes=attribute.array.BYTES_PER_ELEMENT;
      return name+':'+Buffer.from(attribute.array.buffer,attribute.array.byteOffset+i*attribute.itemSize*bytes,3*attribute.itemSize*bytes).toString('hex');
    }).join('|'));
  }
  return out.sort();
}
function packed(){const source=parts(),geometry=mergeTreeGeometry(source);source.forEach(g=>g.dispose());return geometry;}
const renderer={} as THREE.WebGLRenderer,camera=new THREE.PerspectiveCamera(),shadowCamera=new THREE.OrthographicCamera(),depthMaterial=new THREE.MeshDepthMaterial();
function args(mesh:THREE.Mesh,group:unknown=null):Parameters<THREE.Mesh['onBeforeShadow']>{
  // Installed Three passes the object itself as argument 2 (the typings call it scene).
  return [renderer,mesh as unknown as THREE.Scene,camera,shadowCamera,mesh.geometry,mesh.customDepthMaterial??depthMaterial,group as THREE.Group];
}

test('shadow packing preserves every complete coloured triangle and bound while the prefix is exactly wood',()=>{
  const source=parts(),original=mergeGeometries(source,false)!,geometry=mergeTreeGeometry(source);
  try{
    assert.equal(geometry.index,null);assert.deepEqual(Object.keys(geometry.attributes).sort(),Object.keys(original.attributes).sort());
    assert.deepEqual(triangles(geometry),triangles(original),'position, normals, colour, UV and both masks retain their original per-triangle bytes');
    const expected=triangles(original,true),count=treeSolidShadowVertexCount(geometry)!;
    assert.equal(count,expected.length*3);
    const wood=geometry.clone();for(const name of Object.keys(wood.attributes)){
      const a=wood.attributes[name] as THREE.BufferAttribute;
      wood.setAttribute(name,new THREE.BufferAttribute(a.array.slice(0,count*a.itemSize),a.itemSize,a.normalized));
    }
    assert.deepEqual(triangles(wood),expected,'no discarded crown vertex enters the solid prefix');wood.dispose();
    original.computeBoundingBox();geometry.computeBoundingBox();original.computeBoundingSphere();geometry.computeBoundingSphere();
    assert.deepEqual(geometry.boundingBox,original.boundingBox);assert.deepEqual(geometry.boundingSphere,original.boundingSphere);
    assert.deepEqual(geometry.drawRange,{start:0,count:Infinity},'normal colour and reflection drawing stays complete');
    assert.equal(Object.values(geometry.attributes).reduce((n,a)=>n+a.array.byteLength,0),Object.values(original.attributes).reduce((n,a)=>n+a.array.byteLength,0),'packing adds no GPU buffer');
  }finally{source.forEach(g=>g.dispose());original.dispose();geometry.dispose();}
});

test('shadow range intersects the prior range and restores it for every shared instance and material group',()=>{
  const geometry=packed(),material=new THREE.MeshStandardMaterial(),a=new THREE.Mesh(geometry,material),b=new THREE.InstancedMesh(geometry,material,2);
  const originalA=a.onBeforeShadow,originalB=b.onBeforeShadow,releaseA=bindTreeSolidShadowRange(a),releaseB=bindTreeSolidShadowRange(b),prefix=treeSolidShadowVertexCount(geometry)!;
  try{
    geometry.addGroup(0,36,0);geometry.addGroup(36,geometry.attributes.position.count-36,1);
    for(const range of [{start:0,count:Infinity},{start:3,count:33},{start:3,count:Infinity},{start:prefix+3,count:12},{start:6,count:0}]){
      geometry.setDrawRange(range.start,range.count);
      for(const mesh of [a,b])for(const group of geometry.groups){
        const input=args(mesh,group);mesh.onBeforeShadow(...input);
        assert.deepEqual(geometry.drawRange,{start:range.start,count:Math.max(0,Math.min(prefix,range.start+range.count)-range.start)});
        assert.equal(mesh.geometry,geometry,'renderer keeps the original shared geometry object');
        mesh.onAfterShadow(...input);assert.deepEqual(geometry.drawRange,range,'the next material, instance, colour or reflection draw sees the original range');
      }
    }
  }finally{releaseA();releaseB();assert.equal(a.onBeforeShadow,originalA);assert.equal(b.onBeforeShadow,originalB);geometry.dispose();material.dispose();}
});

test('paired custom callbacks keep their range ownership and release does not replace later callbacks',()=>{
  const geometry=packed(),material=new THREE.MeshStandardMaterial(),mesh=new THREE.Mesh(geometry,material),events:string[]=[];
  const original={start:6,count:Infinity};geometry.setDrawRange(original.start,original.count);
  mesh.onBeforeShadow=function(...input){assert.equal(this,mesh);assert.equal(input[4],geometry);events.push('before');geometry.setDrawRange(9,120);};
  mesh.onAfterShadow=function(...input){assert.equal(this,mesh);assert.equal(input[4],geometry);events.push('after');assert.deepEqual(geometry.drawRange,{start:9,count:120});geometry.setDrawRange(original.start,original.count);};
  const before=mesh.onBeforeShadow,after=mesh.onAfterShadow,release=bindTreeSolidShadowRange(mesh),input=args(mesh);
  mesh.onBeforeShadow(...input);assert.deepEqual(events,['before']);assert.equal(geometry.drawRange.count,Math.min(120,treeSolidShadowVertexCount(geometry)!-9));
  mesh.onAfterShadow(...input);assert.deepEqual(events,['before','after']);assert.deepEqual(geometry.drawRange,original);
  release();release();assert.equal(mesh.onBeforeShadow,before);assert.equal(mesh.onAfterShadow,after);
  const releaseAgain=bindTreeSolidShadowRange(mesh),later=()=>{};mesh.onBeforeShadow=later;releaseAgain();assert.equal(mesh.onBeforeShadow,later);assert.equal(mesh.onAfterShadow,after);
  geometry.dispose();material.dispose();
});

test('zero wood draws no depth vertices and mixed, indexed or unmarked geometry cannot be silently cut',()=>{
  const crown=part(new THREE.SphereGeometry(1,8,4),false,0),geometry=mergeTreeGeometry([crown]),material=new THREE.MeshStandardMaterial(),mesh=new THREE.Mesh(geometry,material);
  assert.equal(treeSolidShadowVertexCount(geometry),0);const release=bindTreeSolidShadowRange(mesh),input=args(mesh);
  mesh.onBeforeShadow(...input);assert.deepEqual(geometry.drawRange,{start:0,count:0});mesh.onAfterShadow(...input);assert.deepEqual(geometry.drawRange,{start:0,count:Infinity});release();
  crown.attributes.shadowSolidWeight.setX(1,1);assert.throws(()=>mergeTreeGeometry([crown]),/uniform source weights/);
  crown.attributes.shadowSolidWeight.setX(0,.6);assert.throws(()=>mergeTreeGeometry([crown]),/binary source weights/);
  const indexed=new THREE.BoxGeometry();assert.throws(()=>mergeTreeGeometry([indexed]),/non-indexed weighted triangles/);
  const unmarked=new THREE.Mesh(indexed,material),before=unmarked.onBeforeShadow;bindTreeSolidShadowRange(unmarked)();assert.equal(unmarked.onBeforeShadow,before,'ordinary/action geometry retains shader-only behaviour');
  indexed.dispose();crown.dispose();geometry.dispose();material.dispose();
});

test('outdoor shadow rebinding, geometry disposal and interrupted-owner release restore the original hooks and range',()=>{
  const owner=new Resources(),sun=new THREE.DirectionalLight(),gl={shadowMap:{enabled:false,type:THREE.BasicShadowMap}} as unknown as THREE.WebGLRenderer;
  const shadows=createOutdoorShadows(owner,{renderer:gl,sun,bounds:{min:[-2,-2,-2],max:[2,2,2]}}),geometry=packed(),material=new THREE.MeshStandardMaterial(),mesh=new THREE.Mesh(geometry,material);
  const before=mesh.onBeforeShadow,after=mesh.onAfterShadow;
  shadows.configureTreeDepth(mesh,'solid-weight');assert.notEqual(mesh.onBeforeShadow,before);
  mesh.onBeforeShadow(...args(mesh));shadows.configureTreeDepth(mesh,'solid');
  assert.deepEqual(geometry.drawRange,{start:0,count:Infinity});assert.equal(mesh.onBeforeShadow,before);assert.equal(mesh.onAfterShadow,after);
  shadows.configureTreeDepth(mesh,'solid-weight');const replacement=packed();mesh.geometry=replacement;shadows.configureTreeDepth(mesh,'solid-weight');
  geometry.dispose();assert.equal(shadows.stats().treeDepthBindings,1,'disposing the former geometry does not release its replacement');
  const input=args(mesh);mesh.onBeforeShadow(...input);mesh.onAfterShadow(...input);assert.deepEqual(replacement.drawRange,{start:0,count:Infinity});
  replacement.dispose();assert.equal(mesh.onBeforeShadow,before);assert.equal(mesh.onAfterShadow,after);assert.equal(shadows.stats().treeDepthBindings,0);
  shadows.dispose();material.dispose();owner.dispose();
});
