import {MathUtils} from 'three';
import {CHARACTER} from '../content/characters.ts';
import {FORESTRY} from '../content/forestry.ts';
import type {Point} from '../content/world.ts';
import {canWalkSegment} from '../domain/navigation.ts';
import type {TreeLife} from '../domain/forestry.ts';
import type {Collider,Tree} from '../world/layout.ts';
import type {TravelAccess} from '../world/regions.ts';
import {treeFootRadius,treeTrunkRadius} from '../world/tree-dimensions.ts';
import {heightAt} from '../world/surface.ts';
import {ramp} from './actions/motion.js';

const approach=.28,stroke=.22;
export const trimBeat=approach+stroke*CHARACTER.strikePhase;
export const crosscutBeat=trimBeat+stroke;
export const trimProgress=(time:number,life:TreeLife)=>
  MathUtils.clamp((time-((life.felledAt??time)+FORESTRY.impactSeconds))/FORESTRY.sortSeconds,0,1);
export function onStem(tree:Tree,dir:Point,along:number,side=0){
  return {x:tree.x+dir.x*along-dir.z*side,z:tree.z+dir.z*along+dir.x*side};
}
// Use the same free end of the fallen bole for both the timber and the work stance.
export const endOffset=(tree:Tree)=>treeTrunkRadius(tree)*2.15+.22*tree.scale;
const yaw=(a:Point,b:Point)=>Math.atan2(b.x-a.x,b.z-a.z);
const turn=(a:number,b:number,t:number)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;

/** A short out-and-back step around the stump. Reject blocked approaches, including
 * their corners; the world player stays at the original interaction anchor. */
export function trimPath(tree:Tree,life:TreeLife,from:Point,blockers:Collider[],access:TravelAccess){
  const dir=life.fallDirection,inner=Math.max(1,treeFootRadius(tree)+.64);
  const end=endOffset(tree)+.28;
  const target=onStem(tree,dir,end);
  const blade={kind:'support' as const,...target,y:heightAt(target.x,target.z)+treeTrunkRadius(tree)*2,radius:.38};
  // On a cross slope, prefer the side where the head can meet the timber
  // without digging into the soil. An oblique stance also clears nearby trunks.
  const choices=[1,-1].flatMap(sign=>[0,-.46,.46,-.83,.83].map(angle=>{
    const reach=1.27;
    const p=onStem(tree,dir,end+reach*Math.sin(angle),reach*sign*Math.cos(angle));
    const height=blade.y-heightAt(p.x,p.z);
    return {sign,p,height,score:Math.abs(height-.51)+Math.abs(angle)*.17};
  })).sort((a,b)=>a.score-b.score);
  for(const {sign,p,height} of choices){
    const points=[{x:from.x,z:from.z},onStem(tree,dir,-.75*inner,.75*inner*sign),
      onStem(tree,dir,0,1.27*sign),p];
    if(points.some((p,i)=>i>0&&!canWalkSegment(points[i-1],p,blockers,access)))continue;
    const lengths=points.map((point,i)=>i?Math.hypot(point.x-points[i-1].x,point.z-points[i-1].z):0);
    const length=lengths.reduce((a,b)=>a+b,0);
    // The two-handed downward clip drifts to the right with higher contact.
    const yawOffset=MathUtils.clamp((height-.44)*-.59,-.30,.14);
    return {points,lengths,length,blade,yawOffset};
  }
  return null;
}

/** Two short downward strokes share the same beats as the cut ends and chips. */
export function trimPose(path:NonNullable<ReturnType<typeof trimPath>>,p:number,facing:number){
  const {points,lengths,length,blade}=path,returning=p>.5;
  const progress=MathUtils.clamp((returning?1-p:p)/approach,0,1);
  const step=.64*progress+.36*ramp(progress,0,1);
  let distance=length*step,index=1;
  while(index<points.length-1&&distance>lengths[index])distance-=lengths[index++];
  const a=points[index-1],b=points[index],t=distance/(lengths[index]||1);
  const here={x:MathUtils.lerp(a.x,b.x,t),z:MathUtils.lerp(a.z,b.z,t)};
  const travelYaw=yaw(points[returning?3:0],points[returning?0:3]);
  const aim=turn(turn(facing,travelYaw,ramp(progress,0,.31)),yaw(points[3],blade)+path.yawOffset,ramp(progress,.61,1));
  const phase=progress<1?null:MathUtils.clamp((p-(returning?.5:approach))/stroke,0,1);
  return {...here,facing:aim,phase,blade};
}
