import type {Point} from '../content/world.ts';

export type RouteProgressOutcome='moving'|'arrived'|'replan'|'blocked';

const ARRIVAL_EPSILON=1e-5;
const samePoint=(a:Point|null,b:Point)=>a!==null&&Math.hypot(a.x-b.x,a.z-b.z)<=ARRIVAL_EPSILON;

/** Session-only route recovery; a replacement plan to the same goal keeps its retry budget. */
export function createRouteProgressTracker(stallSeconds=.6){
  let goal:Point|null=null,waypoint:Point|null=null;
  let stalled=0,retried=false,blocked=false;

  /** Call for a new movement intent, including another click at the same destination. */
  function reset(){goal=waypoint=null;stalled=0;retried=blocked=false;}

  /** Observe only actual movement ticks, excluding pause and camera-return waits. */
  function observe(before:Point,after:Point,route:readonly Point[],dt:number):RouteProgressOutcome{
    const target=route.at(-1);
    if(!target){reset();return 'arrived';}
    // Action approaches also replace routes. A genuinely new destination gets
    // one recovery attempt even when it did not originate from a ground click.
    if(!samePoint(goal,target)){reset();goal={...target};}
    if(Math.hypot(after.x-target.x,after.z-target.z)<=ARRIVAL_EPSILON){reset();return 'arrived';}
    if(blocked)return 'blocked';

    const next=route[0];
    if(!samePoint(waypoint,next)){waypoint={...next};stalled=0;}
    const beforeDistance=Math.hypot(before.x-next.x,before.z-next.z);
    const afterDistance=Math.hypot(after.x-next.x,after.z-next.z);
    const travelled=Math.hypot(after.x-before.x,after.z-before.z);
    // A wall slide can move the actor without bringing it toward this waypoint.
    // Keep tiny loaded steps valid while ignoring tangential numerical drift.
    const requiredProgress=Math.max(1e-5,Math.min(.001,travelled*.05));
    if(beforeDistance-afterDistance>requiredProgress){stalled=0;return 'moving';}
    stalled+=Math.max(0,dt);
    if(stalled+1e-9<stallSeconds)return 'moving';
    stalled=0;
    if(retried){blocked=true;return 'blocked';}
    retried=true;return 'replan';
  }

  return {reset,observe};
}
