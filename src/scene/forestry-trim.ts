import {MathUtils} from 'three';
import {CHARACTER} from '../content/characters.ts';
import {FORESTRY,FORESTRY_TIMING as timing,forestryBeat} from '../content/forestry.ts';
import type {Point} from '../content/world.ts';
import type {TreeLife} from '../domain/forestry.ts';
import type {Collider,Tree} from '../world/layout.ts';
import type {TravelAccess} from '../world/regions.ts';
import {fellingFootwork,workStands} from '../world/felling-footwork.ts';
import type {WorkStands} from '../world/felling-footwork.ts';
import {ramp} from './actions/motion.js';

export {endOffset,onStem,workTargets} from '../world/felling-footwork.ts';
const sortFraction=(elapsed:number)=>(elapsed-timing.settle.start)/FORESTRY.sortSeconds;
export const trimBeat=sortFraction(timing.limb.start+timing.limb.seconds*CHARACTER.strikePhase/timing.limb.count);
export const crosscutBeat=sortFraction(timing.buck.end);
export const trimProgress=(time:number,life:TreeLife)=>
  MathUtils.clamp((time-((life.felledAt??time)+FORESTRY.impactSeconds))/FORESTRY.sortSeconds,0,1);

const yaw=(a:Point,b:Point)=>Math.atan2(b.x-a.x,b.z-a.z);
const turn=(a:number,b:number,t:number)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;
// Finish tracing the crown before turning away to walk to the notch.
export const surveyLift=(progress:number)=>ramp(progress,.08,.52)*(1-ramp(progress,.68,.99));
const gatherWalk=.57;
type Leg=keyof WorkStands['routes'];
type Blade=WorkStands['targets']['notch'];
type Stance='survey'|'walk'|'notch'|'saw'|'retreat'|'limb'|'buck'|'gather'|'wait';
export type WorkPose=Point & {
  facing:number;walked:number;moving:boolean;stance:Stance;
  phase:number;progress:number;side:number;blade:Blade;lookDown?:number;
};

/** Plan once per tree. Distances are cumulative so restarting a saved
 * mid-step pose does not need to replay the worker's earlier strides. */
export function workPath(tree:Tree,life:TreeLife,from:Point,blockers:Collider[],access:TravelAccess,approvedSide?:number){
  const dir=life.fallDirection;
  const stands=approvedSide===1||approvedSide===-1 ? workStands(tree,dir,from,approvedSide)
    : fellingFootwork(tree,dir,from,blockers,access);
  if(!stands)return null;
  const {routes,notch,retreat,side,targets,limb,gather}=stands;
  let total=0;
  function leg(name:Leg){
    const points=routes[name],start=total,stops=[0];
    for(let i=1;i<points.length;i++){
      total+=Math.hypot(points[i].x-points[i-1].x,points[i].z-points[i-1].z);
      stops.push(total-start);
    }
    return {points,stops,start,length:total-start};
  }
  const walks={approach:leg('approach'),circle:leg('circle'),retreat:leg('retreat'),
    limbWalk:leg('limbWalk'),buckWalk:leg('buckWalk'),gather:leg('gather'),return:leg('return')};
  const crosswise=Math.atan2(dir.z*side,-dir.x*side);
  const aim={notch:yaw(notch,tree),saw:crosswise,retreat:yaw(retreat,tree),
    limb:yaw(limb,targets.limb),buck:crosswise,gather:yaw(gather,targets.gather)};
  return {stands,walks,aim};
}
export type WorkPath=NonNullable<ReturnType<typeof workPath>>;

function onWalk(walk:WorkPath['walks'][Leg],distance:number):Point{
  const {points,stops}=walk;
  let i=1;
  while(i<stops.length-1&&distance>stops[i])i++;
  const a=points[i-1],b=points[i],t=(distance-stops[i-1])/(stops[i]-stops[i-1]||1);
  return {x:MathUtils.lerp(a.x,b.x,t),z:MathUtils.lerp(a.z,b.z,t)};
}

/** Short acceleration and braking ramps with a steady walking pace between. */
function pace(p:number,ease:number){
  if(p<ease)return p*p/(2*ease*(1-ease));
  if(p>1-ease)return 1-(1-p)*(1-p)/(2*ease*(1-ease));
  return (p-ease/2)/(1-ease);
}

/** The game player's interaction anchor stays fixed. Pose, stride, tool
 * contact and retreat all follow the same absolute forestry beat. */
export function workPose(path:WorkPath,elapsed:number,facing:number):WorkPose{
  const {stands,walks,aim}=path,{targets,side}=stands;
  const {stage,progress,cycle}=forestryBeat(elapsed);
  function walk(name:Leg,from:number,to:number,blade:Blade,p=progress):WorkPose{
    // Allow time to turn away from the pile before the longer return walk.
    const route=walks[name],distance=pace(p,name==='return' ? .28 : .18)*route.length;
    const here=onWalk(route,distance);
    // Look a step ahead on bends without cutting any of the cleared corners.
    const travel=yaw(onWalk(route,Math.max(0,distance-.40)),onWalk(route,Math.min(route.length,distance+.40)));
    const retreat=name==='retreat',sidestep=name==='buckWalk'||name==='gather';
    // Shift along the log with the chest partly turned towards the work.
    const stride=sidestep ? turn(from,travel,.55) : travel;
    const heading=retreat?turn(from,to,ramp(p,0,.76)):
      turn(turn(from,stride,ramp(p,0,sidestep ? .39 : .23)),to,ramp(p,sidestep ? .51 : .71,1));
    return {...here,facing:heading,walked:route.start+distance,moving:p>0&&p<1,
      stance:retreat?'retreat':'walk',phase:p,progress,side,blade};
  }
  function at(station:keyof typeof targets,next:Leg,phase=cycle):WorkPose{
    return {...stands[station],facing:aim[station],walked:walks[next].start,moving:false,
      stance:station,phase,progress,side,blade:targets[station]};
  }
  switch(stage){
    case 'survey':
      return {...stands.start,facing,walked:0,moving:false,stance:'survey',phase:progress,progress,side,blade:targets.notch};
    case 'approach':return {...walk(stage,facing,aim.notch,targets.notch),lookDown:ramp(progress,.76,1)};
    case 'notch':return at(stage,'circle');
    case 'circle':return {...walk(stage,aim.notch,aim.saw,targets.saw),lookDown:ramp(progress,.76,1)};
    case 'saw':return at(stage,'retreat');
    case 'retreat':return walk(stage,aim.saw,aim.retreat,targets.saw);
    case 'fall':case 'settle':
      return {...stands.retreat,facing:aim.retreat,walked:walks.limbWalk.start,moving:false,
        stance:'wait',phase:progress,progress,side,blade:targets.saw};
    case 'limbWalk':return walk(stage,aim.retreat,aim.limb,targets.limb);
    case 'limb':return at(stage,'buckWalk');
    case 'buckWalk':return walk(stage,aim.limb,aim.buck,targets.buck);
    case 'buck':return at(stage,'gather');
    case 'gather':return progress<gatherWalk?walk(stage,aim.buck,aim.gather,targets.gather,progress/gatherWalk):
      at(stage,'return',(progress-gatherWalk)/(1-gatherWalk));
    case 'return':return walk(stage,aim.gather,facing,targets.gather);
  }
}
