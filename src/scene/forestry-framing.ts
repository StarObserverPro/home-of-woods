import {Vector3} from 'three';
import {FORESTRY} from '../content/forestry.ts';
import type {Point} from '../content/world.ts';
import type {Tree} from '../world/layout.ts';
import {heightAt} from '../world/surface.ts';
import {onStem} from './forestry-trim.ts';

/** Keep the user's bearing. Fit the entire work area once, including both
 * possible work stances, so the shot stays still as the worker steps around. */
export function forestryFraming(tree:Tree,dir:Point,stand:Point,yaw:number,pitch:number,width:number,height:number,finished:boolean){
  const {logs,branches,scraps}=FORESTRY.pileOffsets;
  const tip=onStem(tree,dir,scraps),log=onStem(tree,dir,logs);
  const x=(stand.x+tip.x)/2,z=(stand.z+tip.z)/2;
  const target=new Vector3(x,heightAt(x,z)+1.5,z);
  const sx=Math.sin(yaw),sz=Math.cos(yaw);
  // An end-on tree needs more pitch to separate the three piles. Check the
  // slope on the eye side as well: the camera can otherwise hide behind a rise.
  const distance=12;
  let elevation=Math.max(pitch,.51+.22*Math.abs(dir.x*sx+dir.z*sz));
  for(const d of [3,6,9,12]){
    const rise=heightAt(x+d*sx,z+d*sz)-target.y;
    elevation=Math.max(elevation,Math.atan2(rise+.8,d)+.19);
  }
  elevation=Math.min(elevation,.98);
  const sin=Math.sin(elevation),cos=Math.cos(elevation);
  const lens=height/(2*Math.tan(20*Math.PI/180)); // 40 degree vertical field
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  function include(p:Point,lift:number){
    const dx=p.x-x,dz=p.z-z,dy=heightAt(p.x,p.z)+lift-target.y;
    const side=dx*sx+dz*sz;
    const scale=lens/(distance-side*cos-dy*sin);
    const u=(dx*sz-dz*sx)*scale,v=(side*sin-dy*cos)*scale;
    left=Math.min(left,u);right=Math.max(right,u);
    top=Math.min(top,v);bottom=Math.max(bottom,v);
  }
  include(stand,0);include(stand,2.35);
  if(!finished)for(const sign of [-1,1]){
    const stance=onStem(tree,dir,1,1.3*sign);
    include(stance,0);include(stance,2.35);
  }
  include({x:log.x-1.3,z:log.z},.16);include({x:log.x+1.3,z:log.z},.16);
  include(onStem(tree,dir,branches),.1);include(tip,0);
  // Keep the work clear of the action strip. Once the stump card opens, use
  // the area below it on phones or beside it in landscape.
  const portrait=width<height;
  // In landscape the work strip is on the left, but the 408px target
  // card appears at the upper right. Reserve different sides for each.
  const x0=portrait ? .08 : finished ? .05 : height<=520 ? Math.min(.54,300/width) : .12;
  const y0=portrait&&finished?Math.min(.58,410/height):.16;
  const x1=portrait ? .92 : finished ? Math.max(.22,1-438/width) : .94;
  const y1=portrait ? (finished ? .84 : .66) : .78;
  const zoom=Math.min(1.32,width*(x1-x0)/(right-left),height*(y1-y0)/(bottom-top));
  return {target,elevation,distance,zoom,
    offsetX:((1-x0-x1)*width+(left+right)*zoom)/2,
    offsetY:((1-y0-y1)*height+(top+bottom)*zoom)/2};
}
