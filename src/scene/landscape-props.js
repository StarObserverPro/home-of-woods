import * as THREE from 'three';
import {createSign} from './wayfinding-sign.ts';
import {heightAt} from '../world/surface.ts';
import {random,riverX,riverY,ROUTES,portalFrame} from '../world/horizon.js';
import {createTerrainRockBatches} from './terrain-rocks.ts';
import {rockFootprintImpassable} from '../world/rock-layout.ts';
const ownMesh=(r,geometry,material,name)=>{const mesh=new THREE.Mesh(r.own(geometry),material);mesh.name=name;return mesh;};
export function createRocks(r,sample){
 const group=new THREE.Group(),rng=random(3821),positions=[];
 // Existing river banks, distant floodplain, and termini use the same height field.
 for(let i=0;i<235;i++){
  const z=-470+rng()*1040,x=riverX(z)+(rng()<.5?-1:1)*(7+rng()*12);
  if(x>5&&x<47&&Math.abs(z-38)<6)continue;
  const y=sample(x,z);if(y>riverY(z)+13)continue;
  positions.push({x,y:y-.25,z,s:.65+rng()*2.3,ry:rng()*6.28});
 }
 for(const route of ROUTES)if(route.gate){
  const {x,z,nx,nz}=portalFrame(route);for(const side of [-1,1]){const px=x+nx*side*4.2,pz=z+nz*side*4.2;positions.push({x:px,y:sample(px,pz)-.3,z:pz,s:2.1,ry:side*.7});}
 }
 const near=[],far=[];
 positions.forEach((p,i)=>{
  const distant=Math.max(Math.abs(p.x),Math.abs(p.z))>150,radius=p.s*.9;
  const placement={id:`bank-rock-${i}`,x:p.x,z:p.z,radius,height:p.s*.71,aspect:.87,yaw:p.ry,
   kind:'river',variant:i%3,tint:.93+(i%5)*.027,role:'bank',
   ...(!distant&&!rockFootprintImpassable(p.x,p.z,radius*1.12)?{maxExposure:.22}:{})};
  (distant?far:near).push(placement);
 });
 const local=createTerrainRockBatches(r,near,sample,{name:'near-riverbank-rocks',seed:3821,outerRiver:true}),outer=createTerrainRockBatches(r,far,sample,{name:'distant-riverbank-rocks',distant:true,horizon:true,seed:3821,outerRiver:true});
 group.name='riverbank-and-portal-rocks';group.add(local.group,outer.group);group.userData.rocks={near:local.stats(),far:outer.stats()};return group;
}
export function portalProps(r,sample){
 const group=new THREE.Group(),wood=r.material('#756447',.95),box=r.geometry('portal-unit',()=>new THREE.BoxGeometry(1,1,1));
 for(const route of [...ROUTES.filter(r=>r.gate),{...ROUTES.find(r=>r.id==='bridge'),gate:[8,38]}]){
  if(!route.gate)continue;const {x,z,nx,nz,facing}=portalFrame(route),sign=createSign(r,`${route.name}\n${route.id==='bridge'?'待修建':'暂未开放'}`);
  const sx=x+nx*3.3,sz=z+nz*3.3;sign.position.set(sx,sample(sx,sz),sz);sign.rotation.y=facing;group.add(sign);
  for(const side of [-1,1]){const px=x+nx*side*2.2,pz=z+nz*side*2.2,y=sample(px,pz),post=new THREE.Mesh(box,wood);post.position.set(px,y+.7,pz);post.scale.set(.14,1.4,.14);post.rotation.z=side*.08;group.add(post);}
  const curve=new THREE.CatmullRomCurve3([-1,0,1].map(side=>{const px=x+nx*side*2.2,pz=z+nz*side*2.2;return new THREE.Vector3(px,sample(px,pz)+(side?1.1:.65),pz);}));
  group.add(ownMesh(r,new THREE.TubeGeometry(curve,12,.055,4,false),r.material('#b29d74',1),`rope-${route.id}`));
 }
 const fork=createSign(r,'← 营地　溪岸 →');fork.position.set(-27,heightAt(-27,54),54);group.add(fork);
 const lookout=createSign(r,'山口 ↑　↓ 溪谷');lookout.position.set(-23,heightAt(-23,-68),-68);group.add(lookout);
 group.name='route-termini-and-direction-signs';return group;
}
