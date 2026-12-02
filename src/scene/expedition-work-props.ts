import * as THREE from 'three';

export type ExpeditionWorkProp={root:THREE.Object3D;grip:THREE.Object3D;otherGrip?:THREE.Object3D};

export const workRamp=(at:number,from:number,to:number)=>THREE.MathUtils.smoothstep(at,from,to);

export function worldPoint(object:THREE.Object3D) {return object.getWorldPosition(new THREE.Vector3());}
export function worldRotation(object:THREE.Object3D) {return object.getWorldQuaternion(new THREE.Quaternion());}
export function workYaw(facing:number) {return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),facing);}

export function workFacing(player:THREE.Vector3,target:THREE.Vector3,fallback:number) {
  return Math.hypot(target.x-player.x,target.z-player.z)>.06 ? Math.atan2(target.x-player.x,target.z-player.z) : fallback;
}

export function palmRest(player:THREE.Vector3,facing:number) {
  return new THREE.Vector3(-.25,1.16,.30).applyQuaternion(workYaw(facing)).add(player);
}

/** Put a named feature of a real mesh at a world contact without accumulating transform error. */
export function placeWorkProp(root:THREE.Object3D,feature:THREE.Object3D,point:THREE.Vector3,rotation:THREE.Quaternion) {
  const parent=root.parent;
  root.quaternion.copy(parent?worldRotation(parent).invert().multiply(rotation):rotation);
  root.updateWorldMatrix(true,true);
  const offset=worldPoint(feature).sub(worldPoint(root));
  root.position.copy(point).sub(offset);
  parent?.worldToLocal(root.position);
  root.updateWorldMatrix(true,true);
}

export function mountWorkProp(root:THREE.Object3D,marker:THREE.Object3D) {
  placeWorkProp(root,root,worldPoint(marker),worldRotation(marker));
}
