import {CREEK_BRIDGE} from '../content/regions.ts';
import {MOVEMENT,WORLD} from '../content/world.ts';
import type {Point} from '../content/world.ts';
import {heightAt,slopeAt,terrainCellTriangles,SLOPE_SAMPLE_RADIUS} from './surface.ts';
import {bridgeOpen,CLOSED_ACCESS,regionAt,regionOpen} from './regions.ts';
import type {TravelAccess} from './regions.ts';

export function onBridge(x:number,z:number,radius=0){
  return x>=CREEK_BRIDGE.west.x&&x<=CREEK_BRIDGE.east.x&&Math.abs(z-CREEK_BRIDGE.west.z)<=CREEK_BRIDGE.width/2-radius;
}
/** Ends blend into the same terrain triangles used by the banks. No hidden teleports. */
export function bridgeHeightAt(x:number,z:number){
  const {west,east}=CREEK_BRIDGE,t=(x-west.x)/(east.x-west.x);
  const center=heightAt(west.x,west.z)*(1-t)+heightAt(east.x,east.z)*t+.12*Math.sin(Math.PI*t);
  const blend=Math.max(0,Math.min(1,(x-west.x)/3,(east.x-x)/3));
  const smooth=blend*blend*(3-2*blend);
  const bank=heightAt(x,z);
  return bank+Math.max(0,center-bank)*smooth;
}
export function travelHeightAt(x:number,z:number,access:TravelAccess=CLOSED_ACCESS){
  return bridgeOpen(access)&&onBridge(x,z)?bridgeHeightAt(x,z):heightAt(x,z);
}
export function canTraverse(x:number,z:number,access:TravelAccess=CLOSED_ACCESS,radius=MOVEMENT.radius){
  if(bridgeOpen(access)&&onBridge(x,z,radius)){
    const slope=Math.hypot((bridgeHeightAt(x+.15,z)-bridgeHeightAt(x-.15,z))/.3,(bridgeHeightAt(x,z+.15)-bridgeHeightAt(x,z-.15))/.3);
    return slope<=MOVEMENT.maxSlope;
  }
  // A raised deck has railings: don't step sideways through it onto the water or bank below.
  if(bridgeOpen(access)&&onBridge(x,z)&&x>CREEK_BRIDGE.west.x+.5&&x<CREEK_BRIDGE.east.x-.5)return false;
  const region=regionAt(x,z);
  return !!region&&regionOpen(region,access)&&heightAt(x,z)>WORLD.waterY+.15&&slopeAt(x,z)<=MOVEMENT.maxSlope;
}

/** Visit the actual triangle crossings of one translated terrain sampling ray. */
export function terrainCrossings(from:Point,to:Point,offset:Point,visit:(t:number)=>boolean){
  const x=from.x+offset.x,z=from.z+offset.z,dx=to.x-from.x,dz=to.z-from.z;
  const cellX=(x:number)=>Math.floor((x-WORLD.minX)/WORLD.step),cellZ=(z:number)=>Math.floor((z-WORLD.minZ)/WORLD.step);
  let ix=cellX(x),iz=cellZ(z);
  const endX=cellX(to.x+offset.x),endZ=cellZ(to.z+offset.z),sx=Math.sign(dx),sz=Math.sign(dz);
  const deltaX=dx?WORLD.step/Math.abs(dx):Infinity,deltaZ=dz?WORLD.step/Math.abs(dz):Infinity;
  let nextX=dx?(WORLD.minX+(ix+(sx>0?1:0))*WORLD.step-x)/dx:Infinity;
  let nextZ=dz?(WORLD.minZ+(iz+(sz>0?1:0))*WORLD.step-z)/dz:Infinity;
  const maxCells=Math.abs(endX-ix)+Math.abs(endZ-iz)+1;
  for(let cell=0;cell<maxCells;cell++){
    for(const triangle of terrainCellTriangles(ix,iz))for(let edge=0;edge<3;edge++){
      const a=triangle[edge],b=triangle[(edge+1)%3],ex=b.x-a.x,ez=b.z-a.z;
      const determinant=dx*ez-dz*ex;
      // Collinear edges have the same height on either side; their endpoints
      // are also intersections with the triangle's two nonparallel edges.
      if(Math.abs(determinant)<1e-12)continue;
      const ax=a.x-x,az=a.z-z,t=(ax*ez-az*ex)/determinant,u=(ax*dz-az*dx)/determinant;
      if(t>=-1e-10&&t<=1+1e-10&&u>=-1e-10&&u<=1+1e-10&&!visit(Math.max(0,Math.min(1,t))))return false;
    }
    if(ix===endX&&iz===endZ)break;
    if(nextX<nextZ){ix+=sx;nextX+=deltaX;}
    else{iz+=sz;nextZ+=deltaZ;}
  }
  return true;
}

/** Terrain admission is independent of the chosen character's speed or load. */
export function canTraverseSegment(from:Point,to:Point,access:TravelAccess=CLOSED_ACCESS){
  if(![from.x,from.z,to.x,to.z].every(Number.isFinite))return false;
  const dx=to.x-from.x,dz=to.z-from.z,length=Math.hypot(dx,dz);
  if(!Number.isFinite(length))return false;
  if(length<1e-8)return canTraverse(from.x,from.z,access);
  const checked=new Set<number>();
  const inspect=(t:number)=>{
    // Shared edges/corners can appear in several cells. Deduplicate within
    // 1e-8 world units, not at a movement-sized interval that can hide a band.
    const key=Math.round(t*length/1e-8);if(checked.has(key))return true;checked.add(key);
    return canTraverse(from.x+dx*t,from.z+dz*t,access);
  };
  if(!inspect(0)||!inspect(1))return false;
  // Keep the existing coarse checks for region, bank and curved bridge rules.
  const steps=Math.max(1,Math.ceil(length/.12));
  for(let i=1;i<steps;i++)if(!inspect(i/steps))return false;
  // On the terrain, height is affine between actual triangle crossings.
  // Split at crossings of the centre and all four slopeAt probes: each height
  // difference is then affine and its vector norm is convex. Checking those
  // interval endpoints catches narrow slope peaks regardless of step length.
  const r=SLOPE_SAMPLE_RADIUS;
  for(const offset of [{x:0,z:0},{x:r,z:0},{x:-r,z:0},{x:0,z:r},{x:0,z:-r}]){
    if(!terrainCrossings(from,to,offset,inspect))return false;
  }
  return true;
}
