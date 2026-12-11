import * as THREE from 'three';
import {ConvexGeometry} from 'three/addons/geometries/ConvexGeometry.js';
import {GORGE_DEBRIS as D} from '../content/gorge-debris.ts';
import {TERRAIN_RELIEF} from '../content/terrain-relief.ts';
import {CREEK_BRIDGE} from '../content/regions.ts';
import {MOVEMENT,WORLD} from '../content/world.ts';
import {sampleGorgeLandform} from '../world/gorge-landform.ts';
import {heightAt,pathDistance,riverX,slopeAt} from '../world/surface.ts';
import {random} from '../world/layout.ts';
import {applyGroundSurface} from './ground-surface.ts';
import {createRockContactAtlas} from './rock-contact.ts';
import {addRockContactTints} from './rock-contact-surface.ts';
import {createNearStoneView} from './near-stone-view.ts';
import {placeFieldRock,rockContactSamples,embedRockContact} from './ground-rocks.ts';
import type {Resources} from './resources.ts';

/** Broken blocks have bedding faces and chipped corners, rather than one scaled sphere. */
function debrisGeometry(variant:number){
  const points:THREE.Vector3[]=[],cut=.27+variant*.06;
  for(let axis=0;axis<3;axis++)for(const side of [-1,1])for(const a of [-1,1])for(const b of [-1,1]){
    const p=[a*(1-cut),b*(1-cut),side];
    const q=axis===0?[p[2],p[0],p[1]]:axis===1?[p[0],p[2],p[1]]:p;
    const [x,y,z]=q;
    const bedding=1+.12*Math.sin(x*2.4+z*3.1+variant);
    points.push(new THREE.Vector3(x*(.92+.08*y)+.15*y,Math.max(-.67,y*(variant===1?.62:.85))*bedding,z*(1+.1*x)-y*.10));
  }
  return new ConvexGeometry(points);
}

const potentiallyWalkable=(x:number,z:number)=>heightAt(x,z)>WORLD.waterY+.15&&slopeAt(x,z)<MOVEMENT.maxSlope+.04;
/** A steep centre does not keep a block's edge out of the walking surface. */
function touchesWalkingSurface(x:number,z:number,size:number){
  const radius=size*1.5+MOVEMENT.radius,steps=Math.ceil(radius/D.walkableFootprintStep);
  for(let iz=-steps;iz<=steps;iz++)for(let ix=-steps;ix<=steps;ix++){
    const dx=ix*radius/steps,dz=iz*radius/steps;
    if(dx*dx+dz*dz<=radius*radius&&potentiallyWalkable(x+dx,z+dz))return true;
  }
  return false;
}

/** Deposition is tied to the shared toe/bar field, with a coarse tail near the wall. */
export function createGorgeDebris(owner:Resources){
  const group=new THREE.Group();group.name='gorge-talus-and-gravel-bars';
  const rng=random(D.seed),dummy=new THREE.Object3D(),records:{id:string;x:number;z:number;size:number;yaw:number;variant:number;walkingEdge:boolean}[]=[];
  const bar=TERRAIN_RELIEF.gorge.gravelBar;
  for(let i=0;i<D.attempts&&records.length<D.limit;i++){
    const onBar=i<D.barAttempts;
    const z=onBar?bar.z+(rng()*2-1)*bar.halfLength:D.minZ+rng()*(D.maxZ-D.minZ),side=onBar?bar.side:rng()<.5?-1:1;
    const distance=onBar?Math.max(.4,bar.distance+(rng()*2-1)*bar.halfWidth):D.band[0]+rng()*(D.band[1]-D.band[0]),x=riverX(z)+side*distance;
    const rank=rng(),yaw=rng()*Math.PI*2,sizeRoll=rng();
    if(Math.abs(x)>D.nearBound||pathDistance(x,z)<4.1||Math.abs(z-CREEK_BRIDGE.west.z)<CREEK_BRIDGE.width*.5+2.5)continue;
    const field=sampleGorgeLandform(x,z),slope=slopeAt(x,z);
    if(onBar&&(field.bar<.3||heightAt(x,z)<WORLD.waterY+.15))continue;
    if(field.scree<D.minimumDeposit||rng()>field.scree||slope>D.maximumSlope)continue;
    const band=distance>7.5&&rank>.84?D.large:rank>.34?D.medium:D.small;
    const y=heightAt(x,z),candidateSize=band[0]+sizeRoll*(band[1]-band[0]);
    const walkingEdge=potentiallyWalkable(x,z)||touchesWalkingSurface(x,z,candidateSize);
    // Large traversable blocks belong to the authoritative landform. Decorative
    // gravel on a walkable bar is small and buried nearly flush with its support.
    const size=walkingEdge?D.small[0]+sizeRoll*(D.small[1]-D.small[0]):candidateSize;
    if(y+size*.58<WORLD.waterY+.03||y>WORLD.waterY+8)continue;
    // Deposit clusters have gaps; stones may partly overlap at the base but not become a packed bead carpet.
    if(records.some(p=>Math.hypot(x-p.x,z-p.z)<(size+p.size)*.48))continue;
    records.push({id:'gorge-gravel-'+records.length,x,z,size,yaw,variant:records.length%3,walkingEdge});
  }
  const material=owner.own(new THREE.MeshStandardMaterial({color:'#9c9e8d',roughness:.9})),meshes:THREE.InstancedMesh[]=[];
  const color=new THREE.Color(),view=createNearStoneView(owner),radii:number[][]=[],exposures:Float32Array[]=[];
  for(let variant=0;variant<3;variant++){
    const geometry=owner.geometry(`gorge-deposit-${variant}`,()=>debrisGeometry(variant)),samples=rockContactSamples(geometry);
    // Keep the blocks independent of the shallow gravel so the gravel can
    // leave the main directional map without erasing the gorge silhouette.
    for(const small of [false,true]){
      const stones=records.filter(p=>p.variant===variant&&(p.size<=D.small[1])===small);
      if(!stones.length)continue;
      const mesh=owner.own(new THREE.InstancedMesh(geometry,material,stones.length));
      mesh.name=`gorge-deposit-${variant}-${small?'gravel':'blocks'}`;
      mesh.userData.rockIds=stones.map(p=>p.id);
      const exposure=new Float32Array(stones.length);
      stones.forEach((p,i)=>{placeFieldRock(dummy,p.x,p.z,p.size,p.yaw,heightAt);
        if(p.walkingEdge){dummy.scale.y*=.50;dummy.position.y-=p.size*.08;dummy.updateMatrix();}
        exposure[i]=embedRockContact(dummy,samples,heightAt,D.maximumWalkableProtrusion,potentiallyWalkable);
        mesh.setMatrixAt(i,dummy.matrix);
        const tone=.5+.5*Math.sin(p.x*1.71+p.z*.83);
        mesh.setColorAt(i,color.setRGB(.80+.20*tone,.81+.17*tone,.79+.18*tone));});
      mesh.castShadow=true;mesh.receiveShadow=true;mesh.computeBoundingSphere();group.add(mesh);meshes.push(mesh);
      radii.push(stones.map(p=>small?p.size:0));exposures.push(exposure);
    }
  }
  const atlas=createRockContactAtlas(owner,meshes.map(mesh=>({mesh,heightAt})));
  meshes.forEach((mesh,i)=>view.register(mesh,radii[i],exposures[i],atlas.getBinding(mesh),
    addRockContactTints(mesh,undefined,source=>radii[i][source]>0?exposures[i][source]:undefined)));
  applyGroundSurface(material,owner,{kind:'stone',contactTexture:atlas.texture,stoneSinkActor:view.sinkActor});
  group.userData={stones:records.length,placement:'shared-gorge-deposition',barStones:records.filter(p=>sampleGorgeLandform(p.x,p.z).bar>.3).length,largestRadius:Math.max(0,...records.map(p=>p.size)),
    maximumWalkableProtrusion:D.maximumWalkableProtrusion,contact:atlas.stats()};
  return Object.assign(group,{updateView:view.updateView});
}
