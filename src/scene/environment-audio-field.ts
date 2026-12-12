import {RIVER_KNOTS,WORLD} from '../content/world.ts';
import {sampleRiverBed} from '../world/river-water.ts';
import {heightAt} from '../world/surface.ts';
import {campTreeDimensions} from '../world/tree-dimensions.ts';
import type {Tree} from '../world/layout.ts';

export type AudioPoint={x:number;y:number;z:number};
export type EnvironmentAudioSpace='outdoor'|'tent'|'cabin';
export type EnvironmentAudioPose={listener:AudioPoint;forward:{x:number;z:number};space:EnvironmentAudioSpace;time:number;wind?:number};
export type EnvironmentAudioReviewOptions={seconds?:number;volume?:number;listener?:{x:number;z:number};forward?:{x:number;z:number};space?:EnvironmentAudioSpace};
export type EnvironmentAudioSource={point:AudioPoint;distance:number;pan:number;gain:number;id?:string};
export type EnvironmentAudioMix={
  listener:AudioPoint;forward:{x:number;z:number};space:EnvironmentAudioSpace;
  lowpass:number;enclosureGain:number;windGain:number;
  creek:EnvironmentAudioSource|null;leaves:EnvironmentAudioSource[];
};
type TreeLives=Readonly<Record<string,{status:string}>>;
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));

/** Screen-relative azimuth, with distance measured at the actor's ears, not the orbit camera. */
export function spatialAudioSource(point:AudioPoint,pose:EnvironmentAudioPose,reference:number,reach:number):EnvironmentAudioSource{
  const dx=point.x-pose.listener.x,dy=point.y-pose.listener.y,dz=point.z-pose.listener.z;
  const distance=Math.hypot(dx,dy,dz),horizontal=Math.hypot(dx,dz),f=pose.forward;
  const length=Math.hypot(f.x,f.z)||1;
  const pan=horizontal<.001?0:clamp((-f.z*dx+f.x*dz)/(length*horizontal),-.92,.92);
  const edge=clamp((reach-distance)/(reach*.24),0,1);
  const taper=edge*edge*(3-2*edge);
  return {point:{...point},distance,pan,gain:taper/(1+(distance/reference)**2)};
}

/** The existing river polyline locates the sound; the shared support triangles reject dry bars. */
export function nearestWetRiverPoint(listener:AudioPoint):AudioPoint|null{
  let nearest:AudioPoint|null=null,best=Infinity;
  for(let i=1;i<RIVER_KNOTS.length;i++){
    const a=RIVER_KNOTS[i-1],b=RIVER_KNOTS[i],dx=b.x-a.x,dz=b.z-a.z,span=Math.hypot(dx,dz);
    const along=clamp(((listener.x-a.x)*dx+(listener.z-a.z)*dz)/(span*span),0,1);
    // Nearby longitudinal/lateral probes cover a centerline crossing a deposited
    // bar. Every accepted point still has positive depth on the actual terrain.
    for(const offset of [0,-2,2,-5,5]){
      const t=clamp(along+offset/span,0,1),cx=a.x+dx*t,cz=a.z+dz*t;
      for(const lateral of [0,-2,2]){
        const x=cx+dz/span*lateral,z=cz-dx/span*lateral;
        if(x<WORLD.minX||x>WORLD.maxX||z<WORLD.minZ||z>WORLD.maxZ)continue;
        const distance=(x-listener.x)**2+(WORLD.waterY-listener.y)**2+(z-listener.z)**2;
        if(distance>=best||sampleRiverBed(x,z).depth<.045)continue;
        nearest={x,y:WORLD.waterY,z};best=distance;
      }
    }
  }
  return nearest;
}

/** Immutable tree positions are indexed once; current standing state remains owned by forestry. */
export function createEnvironmentAudioField(trees:readonly Tree[]){
  const cell=32,buckets=new Map<string,Array<AudioPoint&{id:string}>>();
  for(const tree of trees){
    const height=tree.woodland?campTreeDimensions(tree.woodland).height:tree.kind==='pine'?7.4:6.1;
    const point={id:tree.id,x:tree.x,z:tree.z,y:heightAt(tree.x,tree.z)+height*tree.scale*.68};
    const key=`${Math.floor(tree.x/cell)}:${Math.floor(tree.z/cell)}`;
    const bucket=buckets.get(key)??[];bucket.push(point);buckets.set(key,bucket);
  }
  let previous:AudioPoint|null=null,creekPoint:AudioPoint|null=null;
  return {
    sample(pose:EnvironmentAudioPose,lives:TreeLives={}):EnvironmentAudioMix{
      if(!previous||Math.hypot(previous.x-pose.listener.x,previous.y-pose.listener.y,previous.z-pose.listener.z)>.35){
        creekPoint=nearestWetRiverPoint(pose.listener);previous={...pose.listener};
      }
      const foliage:EnvironmentAudioSource[]=[],bx=Math.floor(pose.listener.x/cell),bz=Math.floor(pose.listener.z/cell);
      for(let x=bx-1;x<=bx+1;x++)for(let z=bz-1;z<=bz+1;z++){
        for(const point of buckets.get(`${x}:${z}`)??[]){
          const life=lives[point.id];if(life&&!['standing','chopping'].includes(life.status))continue;
          const source={...spatialAudioSource(point,pose,15,42),id:point.id};
          if(source.gain>0)foliage.push(source);
        }
      }
      foliage.sort((a,b)=>a.distance-b.distance||a.id!.localeCompare(b.id!));
      const enclosureGain=pose.space==='cabin'?.12:pose.space==='tent'?.36:1;
      const lowpass=pose.space==='cabin'?720:pose.space==='tent'?1550:4200;
      const wind=clamp(pose.wind??.24,0,1);
      const breath=.78+.12*Math.sin(pose.time*.17)+.1*Math.sin(pose.time*.071+1.2);
      return {listener:{...pose.listener},forward:{...pose.forward},space:pose.space,lowpass,enclosureGain,
        windGain:(.16+.32*wind)*breath,creek:creekPoint?spatialAudioSource(creekPoint,pose,12,85):null,
        leaves:foliage.slice(0,2).map(source=>({...source,gain:source.gain*(.20+.33*wind)*breath}))};
    },
  };
}
