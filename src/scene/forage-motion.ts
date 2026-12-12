import * as THREE from 'three';
import {workRamp,workYaw,palmRest} from './expedition-work-props.ts';

export const PLUCK_AT=.56;

/** Lower a loaded stem around the wood joint, then let it spring back.
 * Sampling the release pose twice gives the hand its original cut point
 * while the leaves and neighbours continue moving after separation. */
export function bendShoot(wood:THREE.Object3D,crop:THREE.Group,joint:THREE.Vector3,tip:THREE.Vector3){
  const axis=new THREE.Vector3().subVectors(tip,joint).setY(0);
  const amount=Math.min(.079,.058/Math.max(.1,axis.length()));
  axis.normalize().cross(new THREE.Vector3(0,-1,0));
  const rotation=new THREE.Quaternion(),offset=new THREE.Vector3();
  let last=0;
  return (progress:number)=>{
    const t=Math.max(0,progress-PLUCK_AT);
    const flex=t>0?Math.exp(-11*t)*Math.cos(24*t)*(1-workRamp(t,.27,.41)):workRamp(progress,.34,PLUCK_AT);
    if(last===flex)return;
    last=flex;
    rotation.setFromAxisAngle(axis,flex*amount);
    offset.copy(joint).applyQuaternion(rotation).negate().add(joint);
    for(const part of [wood,crop]){
      part.quaternion.copy(rotation);part.position.copy(offset);part.updateMatrixWorld(true);
    }
  };
}

/** Preparation and release share one local arm frame. Draw a berry down
 * before bringing it inward, lift a cap out of the soil before turning it. */
export function takeProduce(player:THREE.Vector3,facing:number,point:THREE.Vector3,rotation:THREE.Quaternion,
  progress:number,kind:'fruit'|'soil'|'fan'){
  const lift=workRamp(progress,PLUCK_AT,.74);
  const inward=workRamp(progress,.635,.96);
  const arc=lift*(1-inward),turn=workYaw(facing);
  const rest=palmRest(player,facing);
  point.lerp(rest,inward);
  if(kind==='soil')point.y+=.235*arc;
  else if(kind==='fruit')point.y-=.108*arc;
  else point.addScaledVector(new THREE.Vector3(0,.054,-.16).applyQuaternion(turn),arc);
  point.addScaledVector(new THREE.Vector3(-.085,.045,0).applyQuaternion(turn),Math.sin(inward*Math.PI));
  rotation.slerp(turn,inward);
  rotation.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),arc*(kind==='soil'?.55:-.24)));
  rotation.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),arc*(kind==='fruit'?.28:-.145)));
  return inward;
}
