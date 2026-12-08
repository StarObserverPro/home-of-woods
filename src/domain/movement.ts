import {MOVEMENT} from '../content/world.ts';
import type {Point} from '../content/world.ts';

export type RouteSteering = {direction:Point;remainingDistance:number};

/** Consume reached nodes before steering, so a waypoint never inserts an idle tick. */
export function routeSteering(position:Point,route:Point[]):RouteSteering {
  while(route.length){
    const x=route[0].x-position.x,z=route[0].z-position.z;
    const distance=Math.hypot(x,z);
    // Only floating-point arrival counts: skipping a merely nearby corner can
    // cut across the obstacle that made the planner retain that corner.
    if(distance<=1e-5){route.shift();continue;}
    return {direction:{x:x/distance,z:z/distance},remainingDistance:distance};
  }
  return {direction:{x:0,z:0},remainingDistance:0};
}

/** Turn toward actual travel (including collision sliding), along the shortest arc. */
export function movementFacing(previous:number,actualOffset:Point,dt:number,turnSpeed=Math.PI*5):number {
  if(Math.hypot(actualOffset.x,actualOffset.z)<=1e-7)return previous;
  const target=Math.atan2(actualOffset.x,actualOffset.z);
  const difference=Math.atan2(Math.sin(target-previous),Math.cos(target-previous));
  const limit=Math.max(0,dt)*turnSpeed;
  return previous+Math.max(-limit,Math.min(limit,difference));
}

/** Route steps stop at the current waypoint, including when running downhill. */
export function movementOffset(direction:Point,loadSpeed:number,running:boolean,dt:number,remainingDistance=Infinity,walkSpeed=MOVEMENT.speed,runSpeed=walkSpeed*MOVEMENT.runMultiplier):Point {
  const speed=(running?runSpeed:walkSpeed)*loadSpeed;
  const distance=Math.min(speed*dt,remainingDistance);
  return {x:direction.x*distance,z:direction.z*distance};
}
