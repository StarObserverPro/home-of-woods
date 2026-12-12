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

/** Leave the top of a portrait view for the progress panel. On a short
 * landscape display the compact 304 px card sits to the right of the pot. */
export function kitchenFrame(width:number,height:number,shelf=false){
  const aspect=width/Math.max(1,height);
  const tall=aspect<.8;
  const beside=width>=541&&height<=590;
  return {
    distance:shelf?(tall?Math.max(6.18,2.98/Math.max(.3,aspect)):beside?5.08:4.55):
      tall?Math.max(8.35,4.2/Math.max(.3,aspect)):6.55,
    offsetX:tall?-.035*width:beside?Math.min(166,width*.215):0,
    offsetY:tall?-.085*height:0,
  };
}
