import * as THREE from 'three';
import type {ExpeditionPoint} from '../content/forest-expedition.ts';
import {placeWorkProp} from './expedition-work-props.ts';

type HeightAt=(x:number,z:number)=>number;
type GroundPose={heightAt:HeightAt;yaw:number;position:THREE.Vector3;orientation:THREE.Quaternion};
const poses=new WeakMap<THREE.Object3D,GroundPose>();
const up=new THREE.Vector3(0,1,0);

/** Align a rigid model to the terrain and lift just enough to clear its rendered footprint. */
export function placeExpeditionGroundSupport(object:THREE.Object3D,{x,z}:ExpeditionPoint,yaw:number,heightAt:HeightAt) {
  const cached=poses.get(object);
  if(cached?.heightAt===heightAt&&cached.yaw===yaw&&cached.position.x===x&&cached.position.z===z){
    placeWorkProp(object,object,cached.position,cached.orientation);
    return;
  }

  const sample=.26;
  const normal=new THREE.Vector3(heightAt(x-sample,z)-heightAt(x+sample,z),sample*2,
    heightAt(x,z-sample)-heightAt(x,z+sample)).normalize();
  const orientation=new THREE.Quaternion().setFromUnitVectors(up,normal)
    .multiply(new THREE.Quaternion().setFromAxisAngle(up,yaw));
  const position=new THREE.Vector3(x,heightAt(x,z),z);
  placeWorkProp(object,object,position,orientation);

  const vertex=new THREE.Vector3();
  let correction=-Infinity;
  object.traverse(child=>{
    if(!(child instanceof THREE.Mesh)||!child.visible)return;
    const materials=Array.isArray(child.material)?child.material:[child.material];
    if(!materials.some(material=>material.visible))return;
    const vertices=child.geometry.getAttribute('position');
    if(!vertices)return;
    for(let i=0;i<vertices.count;i++){
      vertex.fromBufferAttribute(vertices,i).applyMatrix4(child.matrixWorld);
      correction=Math.max(correction,heightAt(vertex.x,vertex.z)-vertex.y);
    }
  });
  position.y+=(Number.isFinite(correction)?correction:0)+.002;
  placeWorkProp(object,object,position,orientation);
  poses.set(object,{heightAt,yaw,position,orientation});
}
