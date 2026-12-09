import * as THREE from 'three';
import {ROAD_RELIEF as R} from '../content/road-relief.ts';
import {PATH} from '../content/world.ts';
import {heightAt,slopeAt} from '../world/surface.ts';
import {roadWashout} from '../world/road-relief.ts';
import {terrainReliefEnvelope} from '../world/terrain-relief.ts';
import {random} from '../world/layout.ts';
import {fieldRockGeometry,rockContactSamples,embedRockContact} from './ground-rocks.ts';
import {applyGroundSurface} from './ground-surface.ts';
import {createRockContactAtlas} from './rock-contact.ts';
import {addRockContactTints} from './rock-contact-surface.ts';
import type {Resources} from './resources.ts';

/** Small embedded mineral pieces expose the loose shoulders around actual washouts. */
export function createRoadDebris(owner:Resources){
  let total=0;
  const segments=PATH.slice(1).map((b,i)=>{const a=PATH[i],length=Math.hypot(b.x-a.x,b.z-a.z),start=total;total+=length;return {a,b,length,start};});
  const rng=random(0x732cb91),dummy=new THREE.Object3D(),up=new THREE.Vector3(0,1,0),normal=new THREE.Vector3(),spin=new THREE.Quaternion();
  const material=owner.own(new THREE.MeshStandardMaterial({color:'#aa9b7e',vertexColors:true,roughness:.9}));
  const mesh=owner.own(new THREE.InstancedMesh(owner.geometry('road-embedded-stone',fieldRockGeometry),material,R.embeddedStones));
  const contact=rockContactSamples(mesh.geometry);
  let count=0;
  for(let i=0;i<2400&&count<R.embeddedStones;i++){
    const index=Math.floor(rng()*total/R.hollowSpacing),feature=roadWashout(index);if(!feature)continue;
    const along=feature.center+(rng()-.35)*feature.length*2;
    const segment=segments.find(s=>along>=s.start&&along<=s.start+s.length);if(!segment)continue;
    const t=(along-segment.start)/segment.length,tx=(segment.b.x-segment.a.x)/segment.length,tz=(segment.b.z-segment.a.z)/segment.length;
    const cross=(rng()<.5?-1:1)*(1.65+rng()*1.25),x=segment.a.x+(segment.b.x-segment.a.x)*t-tz*cross,z=segment.a.z+(segment.b.z-segment.a.z)*t+tx*cross;
    if(terrainReliefEnvelope(x,z)<.3||slopeAt(x,z)>.75)continue;
    const size=.08+rng()*.24,y=heightAt(x,z),e=.3;
    normal.set(-(heightAt(x+e,z)-heightAt(x-e,z))/(e*2),1,-(heightAt(x,z+e)-heightAt(x,z-e))/(e*2)).normalize();
    dummy.position.set(x,y+.012,z);dummy.scale.set(size,size*.21,size*(.7+rng()*.3));
    dummy.quaternion.setFromUnitVectors(up,normal).multiply(spin.setFromAxisAngle(up,rng()*Math.PI*2));dummy.updateMatrix();
    embedRockContact(dummy,contact,heightAt,.075);
    mesh.setMatrixAt(count++,dummy.matrix);
  }
  mesh.count=count;mesh.name='embedded-road-shoulder-gravel';mesh.castShadow=true;mesh.receiveShadow=true;mesh.computeBoundingSphere();
  const atlas=createRockContactAtlas(owner,[{mesh,heightAt}]);addRockContactTints(mesh);
  applyGroundSurface(material,owner,{kind:'stone',contactTexture:atlas.texture});
  mesh.userData={stones:count,placement:'washout-shoulders',targetHeightAboveSupport:.075,contact:atlas.stats()};return mesh;
}
