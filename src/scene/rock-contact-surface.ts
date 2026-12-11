import * as THREE from 'three';
import {GROUND_SURFACE as S} from '../content/ground-surfaces.ts';
import {ROCK_CONTACT_SURFACE as CONTACT} from '../content/rocks.ts';
import {groundCoverAt} from '../world/ground-cover.ts';
import {sampleGorgeLandform} from '../world/gorge-landform.ts';
import {packStoneContactBand} from './stone-sink.ts';

export type RockContactCover = {grass:number;litter:number;scree:number};
export type RockContactCoverSampler = (x:number,z:number)=>RockContactCover;
export const mainRockContactCover:RockContactCoverSampler=(x,z)=>groundCoverAt(x,z,sampleGorgeLandform(x,z));

/** The low rim borrows its surrounding soil/cover palette, never a fixed black border. */
export function addRockContactTints(mesh:THREE.InstancedMesh,coverAt:RockContactCoverSampler=mainRockContactCover,
  sinkExposure?:(sourceIndex:number)=>number|undefined){
  const values=new Float32Array(mesh.instanceMatrix.count*4),matrix=new THREE.Matrix4(),position=new THREE.Vector3();
  const earth=new THREE.Color(S.soilColor),grass=new THREE.Color(S.grassColor);
  const litter=new THREE.Color(S.litterColors[0]).lerp(new THREE.Color(S.litterColors[1]),.50),gravel=new THREE.Color('#929581');
  const color=new THREE.Color(),size=new THREE.Vector3();
  mesh.geometry.computeBoundingBox();mesh.geometry.boundingBox!.getSize(size);
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,matrix);matrix.premultiply(mesh.matrixWorld);position.setFromMatrixPosition(matrix);
    const cover=coverAt(position.x,position.z),sum=Math.max(1,cover.grass+cover.litter+cover.scree);
    const g=cover.grass/sum,l=cover.litter/sum,s=cover.scree/sum;
    const bare=1-g-l-s;
    color.setRGB(earth.r*bare+grass.r*g+litter.r*l+gravel.r*s,
      earth.g*bare+grass.g*g+litter.g*l+gravel.g*s,earth.b*bare+grass.b*g+litter.b*l+gravel.b*s);
    color.toArray(values,i*4);
    const e=matrix.elements,radius=Math.max(Math.hypot(e[0],e[1],e[2])*size.x,Math.hypot(e[8],e[9],e[10])*size.z)*.5;
    const band=THREE.MathUtils.clamp(radius*CONTACT.radiusToBand,CONTACT.minimumBand,CONTACT.maximumBand);
    values[i*4+3]=packStoneContactBand(band,sinkExposure?.(i));
  }
  // Understory compacts the visible prefix. Its immutable row data moves with the instance matrix.
  const attribute=new THREE.InstancedBufferAttribute(values.slice(),4);
  mesh.geometry.setAttribute('rockContactTint',attribute);
  return {reorder(indices:ArrayLike<number>){
    for(let i=0;i<indices.length;i++){const offset=indices[i]*4;attribute.setXYZW(i,values[offset],values[offset+1],values[offset+2],values[offset+3]);}
    attribute.needsUpdate=true;
  }};
}
