import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createNearDetailShadows} from '../src/scene/lighting/near-detail-shadows.ts';
import {createNearbyGrass} from '../src/scene/nearby-grass.ts';
import {applyGroundSurface} from '../src/scene/ground-surface.ts';
import {NEAR_DETAIL as D} from '../src/content/forest-detail.ts';
import {Resources} from '../src/scene/resources.ts';

const center={x:0,z:0},sun=new THREE.Vector3(1,1,0).normalize();
function setup(owner:Resources,lift:number){
  const ground=applyGroundSurface(owner.own(new THREE.MeshStandardMaterial()),owner);
  const mesh=owner.own(new THREE.InstancedMesh(owner.own(new THREE.BoxGeometry()),owner.own(new THREE.MeshStandardMaterial()),2));
  mesh.userData.nearStone=true;mesh.userData.nearExposure=new Float32Array([lift,lift]);
  const matrix=new THREE.Matrix4().makeScale(.24,.2,.14);
  mesh.setMatrixAt(0,matrix);mesh.setMatrixAt(1,matrix);mesh.count=1;
  const shadows=createNearDetailShadows(owner,ground,[mesh]);
  return {mesh,shadows,matrix};
}
function profile(texture:THREE.DataTexture,channel:number){
  const {width,data}=texture.image;
  const pixelSize=2*Math.ceil(D.shadow+.5)/width;
  let sum=0,first=0,edge=0,peak=0;
  for(let i=0;i<data.length;i+=2){
    const value=data[i+channel],x=(i/2%width+.5-width*.5)*pixelSize;
    first+=x*value;sum+=value;peak=Math.max(peak,value);
    if(value>0&&value<190)edge++;
  }
  assert.ok(sum>0);
  return {center:first/sum,edge,peak};
}

test('low stones have anchored contacts and a short medium-hard projection proportional to exposed height',t=>{
  const owner=new Resources();t.after(()=>owner.dispose());
  const low=setup(owner,.028).shadows,high=setup(owner,.14).shadows;
  low.update(center,sun);high.update(center,sun);
  const a=profile(low.texture,1),b=profile(high.texture,1);
  assert.ok(a.center<0&&Math.abs(a.center)<.06&&b.center<a.center-.05);
  assert.ok(a.peak>170&&b.peak>170);
  assert.ok(b.edge>=a.edge,'the higher silhouette has a wider transition');
  const contact=profile(high.texture,0);assert.ok(Math.abs(contact.center)<1e-5);
  high.update(center,sun.clone().setX(-sun.x));
  assert.ok(profile(high.texture,1).center>.075);
  assert.deepEqual(profile(high.texture,0),contact);
});

test('visibility, duplicate stamps, reflection and idle frames share a single bounded layer',t=>{
  const owner=new Resources();t.after(()=>owner.dispose());
  const {mesh,shadows,matrix}=setup(owner,.09);
  shadows.update(center,sun);
  const start=shadows.texture.image.data.slice(),version=shadows.texture.version;
  for(let i=0;i<60;i++)shadows.update(center,sun);
  assert.equal(shadows.texture.version,version);
  mesh.count=2;shadows.update(center,sun);
  assert.deepEqual(shadows.texture.image.data,start,'overlaps do not accumulate');
  shadows.beforeReflection();assert.equal(mesh.visible,false);
  shadows.afterReflection();assert.equal(mesh.visible,true);
  mesh.setMatrixAt(1,matrix.setPosition(D.shadow+.6,0,0));mesh.instanceMatrix.needsUpdate=true;
  shadows.update(center,sun);assert.equal(shadows.stats().stones,1);
  const steady=shadows.texture.version;
  mesh.setMatrixAt(1,matrix.setPosition(D.shadow+1,0,0));mesh.instanceMatrix.needsUpdate=true;
  shadows.update(center,sun);assert.equal(shadows.texture.version,steady,'outer draw slots do not dirty the inner mask');
  mesh.visible=false;shadows.update(center,sun);assert.equal(shadows.stats().active,false);
  assert.equal(shadows.texture.version,steady,'empty views bypass a clear upload');
  shadows.beforeReflection();shadows.afterReflection();assert.equal(mesh.visible,false);
  mesh.visible=true;shadows.update(center,sun);assert.deepEqual(shadows.texture.image.data,start);
  shadows.update({x:50,z:0},sun);assert.equal(shadows.stats().active,false);
  let releases=0;shadows.texture.addEventListener('dispose',()=>releases++);
  owner.dispose();assert.equal(releases,1);
});

test('rooted blades project along the planted normal and sun, and turning away drops every shadow',t=>{
  const owner=new Resources();t.after(()=>owner.dispose());
  const grass=createNearbyGrass(owner,[center],(_,o)=>{o.position.set(0,0,0);o.scale.setScalar(1);},'grass');
  const ground=applyGroundSurface(owner.own(new THREE.MeshStandardMaterial()),owner);
  const shadows=createNearDetailShadows(owner,ground,[grass.mesh]);
  const camera=new THREE.PerspectiveCamera(45,1,.1,50);camera.position.set(0,2,4);camera.lookAt(0,0,0);
  grass.update(center,camera,760);shadows.update(center,sun);
  assert.equal(shadows.stats().tufts,1);assert.equal(grass.mesh.castShadow,false);
  assert.ok(Math.abs(profile(shadows.texture,0).center)<.01);
  assert.ok(profile(shadows.texture,1).center<-.07);
  const initial=shadows.texture.image.data.slice(),builds=shadows.stats().stampBuilds;
  shadows.update({x:.55,z:0},sun);
  assert.equal(shadows.stats().stampBuilds,builds);
  shadows.update(center,sun);
  assert.deepEqual(shadows.texture.image.data,initial,'scrolling by whole texels preserves rooted shadows');
  shadows.update(center,sun.clone().setX(-sun.x));
  assert.ok(shadows.stats().stampBuilds>builds&&profile(shadows.texture,1).center>.07);
  camera.lookAt(0,2,8);grass.update(center,camera,760);shadows.update(center,sun);
  assert.equal(shadows.stats().tufts,0);assert.equal(shadows.stats().active,false);
});

test('edible caps cast a soft travelling silhouette while the stipes stay planted and fruit never darkens the soil contact',async t=>{
  const {mushroomGeometry}=await import('../src/scene/forage-mushrooms.ts');
  const {fruitGeometry}=await import('../src/scene/forage-fruit.ts');
  const r=new Resources();t.after(()=>r.dispose());
  const shadows=createNearDetailShadows(r,applyGroundSurface(r.own(new THREE.MeshStandardMaterial()),r),[]);
  let show=true;
  const stem=new THREE.Matrix4(),fruit=new THREE.Matrix4().makeTranslation(0,1.45,0);
  const ground=(x:number)=>x*.12;
  shadows.addForage(r.own(mushroomGeometry('mushroom')),stem,()=>show,ground);
  shadows.addForage(r.own(fruitGeometry('serviceberry')),fruit,()=>!show,ground);
  shadows.update(center,sun);
  const contact=profile(shadows.texture,0),cap=profile(shadows.texture,1);
  assert.ok(cap.peak>190&&cap.edge>contact.edge&&cap.center<contact.center-.07);
  shadows.update(center,sun);assert.equal(shadows.stats().updates,1);
  shadows.update(center,sun.clone().setX(-sun.x));
  assert.deepEqual(profile(shadows.texture,0),contact);assert.ok(profile(shadows.texture,1).center>cap.center+.16);
  show=false;shadows.update(center,sun);
  const hanging=profile(shadows.texture,1);
  assert.ok(hanging.center<-.9&&hanging.peak<cap.peak);
  assert.ok(shadows.texture.image.data.every((v,i)=>i%2||v===0));
  fruit.elements[13]-=.26;shadows.update(center,sun);
  assert.ok(profile(shadows.texture,1).center>hanging.center+.16);
  shadows.update({x:20,z:0},sun);
  assert.equal(shadows.stats().active,false);
});
