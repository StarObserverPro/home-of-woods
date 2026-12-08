import type * as THREE from 'three';

type Point = {x:number;y:number;z:number};
type OrbitFrame = {elevation:number;distance:number};

export const outdoorCameraLift=(elevation:number,distance:number)=>Math.max(0,-Math.sin(elevation)*distance);

/** Looking up rotates the view above a shoulder-height eye instead of orbiting
 * the eye below the ground. The subject focus and optical target are distinct. */
export function outdoorCameraTarget(out:THREE.Vector3,focus:Point,elevation:number,distance:number){
  return out.set(focus.x,focus.y+outdoorCameraLift(elevation,distance),focus.z);
}

/** Follow the subject's translation, applying this frame's look compensation
 * immediately. Smoothing the optical lift would push the eye downward during
 * an upward turn and make even a flat floor retract a long camera boom. */
export function followOutdoorCameraTarget<T extends Point>(out:T,desired:Point,previous:OrbitFrame,current:OrbitFrame,weight:number):T{
  const focusY=out.y-outdoorCameraLift(previous.elevation,previous.distance);
  const desiredFocusY=desired.y-outdoorCameraLift(current.elevation,current.distance);
  out.x+=(desired.x-out.x)*weight;
  out.y=focusY+(desiredFocusY-focusY)*weight+outdoorCameraLift(current.elevation,current.distance);
  out.z+=(desired.z-out.z)*weight;
  return out;
}
