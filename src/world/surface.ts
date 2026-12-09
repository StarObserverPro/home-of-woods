import { GIANT, HOME, WORLD } from "../content/world.ts";
import {CLIFF} from '../content/cliffs.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {riverX} from './river.ts';
import {regionAt,regionOpen,CLOSED_ACCESS} from './regions.ts';
import type {TravelAccess} from './regions.ts';
export {riverX} from './river.ts';
import {gorgeSection} from './gorge-profile.ts';
import {splitRimTriangle} from './rim-triangles.ts';
import type {SurfaceVertex} from './rim-triangles.ts';
import {facetRockTriangle} from './rock-facets.ts';
import {TERRAIN_RELIEF} from '../content/terrain-relief.ts';
import {terrainReliefAt,terrainReliefEnvelope} from './terrain-relief.ts';
import {authoredBaseHeight,plateauHeight,pathDistance} from './terrain-layout.ts';
import {gorgeHeightDeltaAt,gorgeInfluenceAt} from './gorge-landform.ts';
import {roadReliefAt} from './road-relief.ts';
import {createLowerTrailGrader} from './trail-grading.ts';
export {pathDistance,segmentDistance} from './terrain-layout.ts';
export const clamp = (v: number, a: number, b: number) =>
  Math.max(a, Math.min(b, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const gradeLowerTrail=createLowerTrailGrader(authoredBaseHeight);
// Grading affects shared visible triangles, not the persistent woodland layout.
const altar=CAMP_PROPS.altar;
const lowerTrailAt=(x:number,z:number)=>z>32&&pathDistance(x,z)<5.5&&x<riverX(z)-4.6
  &&Math.hypot(x-altar.x,z-altar.z)>altar.radius+2.2
  &&Math.hypot(x-GIANT.x,z-GIANT.z)>6.4;
function preserveTrail(x:number,z:number){return pathDistance(x,z)<7||Math.hypot(x-HOME.x,z-HOME.z)<22;}
export function cliffFaceAt(x:number,z:number){
  if(preserveTrail(x,z))return false;
  const s=gorgeSection(x,z);
  return plateauHeight(s.rim,z)-.7>=CLIFF.minimumRelief&&s.inset>=.7&&s.inset<s.width+CLIFF.stoneCap;
}
// Large planar facets on the gorge; every gameplay consumer shares the result.
const terrainHeights=new Map<string,number>(),layoutHeights=new Map<string,number>();
function sampledVertexHeight(x:number,z:number,detail:boolean):number{
  const key=`${x}:${z}`;
  const cache=detail?terrainHeights:layoutHeights,cached=cache.get(key);if(cached!==undefined)return cached;
  // Refined protected vertices inherit the authored visible triangle, including
  // its rim cuts and old rock facets. Resampling the analytic recipe would move
  // a bridge foundation even though its relief envelope is exactly zero.
  if(detail&&terrainReliefEnvelope(x,z)===0){
    const original=sampleTerrainTriangles(x,z,false);
    const height=lowerTrailAt(x,z)?gradeLowerTrail(x,z,original):original;
    cache.set(key,height);return height;
  }
  const gorgeWeight=detail?gorgeInfluenceAt(x,z):0,faceted=facetedHeight(x,z,detail);
  // The new geological surface replaces the old broad 8u plane where it is
  // fully expressed, instead of inheriting an unrelated second plane offset.
  const base=faceted+(authoredBaseHeight(x,z)-faceted)*gorgeWeight;
  const section=gorgeSection(x,z);
  const rockWeight=smooth(.7,2.7,section.inset)*(1-smooth(section.width-1,section.width+CLIFF.stoneCap+2,section.inset));
  const height=base+(detail?
    terrainReliefAt(x,z,pathDistance(x,z),Math.abs(x-riverX(z)),base,rockWeight)*(1-gorgeWeight)+
    gorgeHeightDeltaAt(x,z):0);
  const graded=detail&&lowerTrailAt(x,z)?gradeLowerTrail(x,z,height):height;
  // Keep a shallow wear texture in geometry on the graded walking core.
  const wearScale=lowerTrailAt(x,z)?1-.75*(1-smooth(3.3,5.5,pathDistance(x,z)))*smooth(32,38,z)*smooth(4.6,6.2,riverX(z)-x):1;
  const final=graded+(detail?wearScale*roadReliefAt(x,z,(px,pz)=>facetedHeight(px,pz,false)):0);
  cache.set(key,final);return final;
}
const rawHeight=(x:number,z:number)=>sampledVertexHeight(x,z,true);
function facetedHeight(x:number,z:number,detail:boolean){
  const original=authoredBaseHeight(x,z);
  if(pathDistance(x,z)<7||Math.hypot(x-HOME.x,z-HOME.z)<22)return original;
  const gorge=gorgeSection(x,z);
  if(Math.abs(gorge.inset-gorge.width)<8)return original;
  const slope=Math.hypot((authoredBaseHeight(x+2,z)-authoredBaseHeight(x-2,z))/4,(authoredBaseHeight(x,z+2)-authoredBaseHeight(x,z-2))/4);
  if(slope<.58)return original;
  const step=8,ax=Math.floor(x/step)*step,az=Math.floor(z/step)*step,u=(x-ax)/step,v=(z-az)/step;
  const a=authoredBaseHeight(ax,az),b=authoredBaseHeight(ax+step,az),c=authoredBaseHeight(ax,az+step),d=authoredBaseHeight(ax+step,az+step);
  const plane=u+v<=1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v);
  // Retain broad rock planes without flattening the complete slope into 8-unit tiles.
  // Blend the authored trail/camp boundaries over several cells instead of a hard cut.
  const originalBlend=smooth(.58,1.1,slope);
  const reliefBlend=smooth(TERRAIN_RELIEF.slope.facetStart,TERRAIN_RELIEF.slope.facetEnd,slope);
  const margin=smooth(7,TERRAIN_RELIEF.road.facetTransitionEnd,pathDistance(x,z));
  const localWeight=detail?terrainReliefEnvelope(x,z):0;
  const blend=originalBlend*(1-localWeight)+reliefBlend*localWeight*margin*TERRAIN_RELIEF.slope.retainedPlaneWeight;
  return original*(1-blend)+plane*blend;
}
const surfaceCells=new Map<string,SurfaceVertex[][]>(),layoutCells=new Map<string,SurfaceVertex[][]>();
const refinedCells=new Map<string,boolean>();
/** One-unit cells are confined to structured rock and the narrow working trail. */
export function terrainCellRefined(ix:number,iz:number):boolean{
  const key=`${ix}:${iz}`,cached=refinedCells.get(key);if(cached!==undefined)return cached;
  const x=WORLD.minX+ix*WORLD.step,z=WORLD.minZ+iz*WORLD.step;
  const inside=Math.max(Math.abs(x),Math.abs(z),Math.abs(x+2),Math.abs(z+2))<89;
  const value=inside&&[[x,z],[x+2,z],[x,z+2],[x+2,z+2],[x+1,z+1]].some(([px,pz])=>
    gorgeInfluenceAt(px,pz)>.015||lowerTrailAt(px,pz)||(pathDistance(px,pz)<3.8&&terrainReliefEnvelope(px,pz)>.01));
  refinedCells.set(key,value);return value;
}
const detailNeighbors=(ix:number,iz:number)=>terrainCellRefined(ix,iz)||terrainCellRefined(ix-1,iz)||terrainCellRefined(ix+1,iz)||terrainCellRefined(ix,iz-1)||terrainCellRefined(ix,iz+1);
const rimRows=new Map<number,number[]>();
function needsRimCell(ix:number,iz:number){
  let bounds=rimRows.get(iz);
  if(!bounds){const z=WORLD.minZ+iz*WORLD.step;bounds=[];for(const side of [-1,1]){const a=gorgeSection(riverX(z)+side*30,z),b=gorgeSection(riverX(z+2)+side*30,z+2);bounds.push(Math.min(a.rim,b.rim,a.bank,b.bank)-2,Math.max(a.rim,b.rim,a.bank,b.bank)+2);}rimRows.set(iz,bounds);}
  const x=WORLD.minX+ix*WORLD.step;return (x+2>=bounds[0]&&x<=bounds[1])||(x+2>=bounds[2]&&x<=bounds[3]);
}
function cellTriangles(ix:number,iz:number,detail:boolean):SurfaceVertex[][]{
  const key=`${ix}:${iz}`,cache=detail?surfaceCells:layoutCells;if(cache.has(key))return cache.get(key)!;
  const x=WORLD.minX+ix*WORLD.step,z=WORLD.minZ+iz*WORLD.step;
  const height=(x:number,z:number)=>sampledVertexHeight(x,z,detail);
  const v=(x:number,z:number)=>({x,y:height(x,z),z}),a=v(x,z),b=v(x+2,z),c=v(x,z+2),d=v(x+2,z+2);
  if(!detail){const triangles=[...splitRimTriangle([a,c,b],height),...splitRimTriangle([b,c,d],height)].flatMap(triangle=>facetRockTriangle(triangle,cliffFaceAt,false));cache.set(key,triangles);return triangles;}
  if([[x,z],[x+2,z],[x,z+2],[x+2,z+2],[x+1,z+1]].every(([px,pz])=>terrainReliefEnvelope(px,pz)===0&&!lowerTrailAt(px,pz))){
    const points:SurfaceVertex[]=[];
    for(const [dx,dz,px,pz] of [[-1,0,x,z+1],[0,1,x+1,z+2],[1,0,x+2,z+1],[0,-1,x+1,z]]){
      if(terrainCellRefined(ix+dx,iz+dz))points.push(v(px,pz));
    }
    // Keep every existing face. Only a shared outer edge that meets a finer
    // neighbour is subdivided; each resulting triangle is coplanar with it.
    const triangles=cellTriangles(ix,iz,false).flatMap(triangle=>{
      const ring:SurfaceVertex[]=[];
      for(let i=0;i<3;i++){
        const p=triangle[i],q=triangle[(i+1)%3],dx=q.x-p.x,dz=q.z-p.z,length=dx*dx+dz*dz;
        ring.push(p);
        const between=points.map(point=>({point,t:((point.x-p.x)*dx+(point.z-p.z)*dz)/length}))
          .filter(({point,t})=>t>1e-7&&t<1-1e-7&&Math.abs((point.x-p.x)*dz-(point.z-p.z)*dx)<1e-7)
          .sort((a,b)=>a.t-b.t);
        for(const {point,t} of between)ring.push({x:point.x,y:p.y+(q.y-p.y)*t,z:point.z});
      }
      if(ring.length===3)return [triangle];
      const center={x:triangle.reduce((s,p)=>s+p.x,0)/3,y:triangle.reduce((s,p)=>s+p.y,0)/3,z:triangle.reduce((s,p)=>s+p.z,0)/3};
      return ring.map((p,i)=>[p,ring[(i+1)%ring.length],center]);
    });
    cache.set(key,triangles);return triangles;
  }
  const raw:SurfaceVertex[][]=[];
  if(terrainCellRefined(ix,iz)){
    for(let dz=0;dz<2;dz++)for(let dx=0;dx<2;dx++){
      const a=v(x+dx,z+dz),b=v(x+dx+1,z+dz),c=v(x+dx,z+dz+1),d=v(x+dx+1,z+dz+1);raw.push([a,c,b],[b,c,d]);
    }
  }else{
    const edges=[terrainCellRefined(ix-1,iz),terrainCellRefined(ix,iz+1),terrainCellRefined(ix+1,iz),terrainCellRefined(ix,iz-1)];
    if(!edges.some(Boolean))raw.push([a,c,b],[b,c,d]);
    else{
      const corners=[a,c,d,b],ring:SurfaceVertex[]=[];
      corners.forEach((p,i)=>{ring.push(p);if(edges[i]){const q=corners[(i+1)%4];ring.push(v((p.x+q.x)/2,(p.z+q.z)/2));}});
      const center=v(x+1,z+1);for(let i=0;i<ring.length;i++)raw.push([ring[i],ring[(i+1)%ring.length],center]);
    }
  }
  const triangles=raw.flatMap(triangle=>splitRimTriangle(triangle,height));cache.set(key,triangles);return triangles;
}
/** Rendering and contact borrow these exact triangles, including transition edges. */
export const terrainCellTriangles=(ix:number,iz:number)=>cellTriangles(ix,iz,true);
function sampleTerrainTriangles(x: number, z: number, detail:boolean):number {
  const gx = clamp(
    (x - WORLD.minX) / WORLD.step,
    0,
    (WORLD.maxX - WORLD.minX) / WORLD.step - 0.00001,
  );
  const gz = clamp(
    (z - WORLD.minZ) / WORLD.step,
    0,
    (WORLD.maxZ - WORLD.minZ) / WORLD.step - 0.00001,
  );
  const ix = Math.floor(gx),
    iz = Math.floor(gz),
    u = gx - ix,
    v = gz - iz;
  const ax = WORLD.minX + ix * WORLD.step,
    az = WORLD.minZ + iz * WORLD.step;
  const px=ax+u*WORLD.step,pz=az+v*WORLD.step;
  if(!needsRimCell(ix,iz)&&(!detail||!detailNeighbors(ix,iz))){
    const a=sampledVertexHeight(ax,az,detail),b=sampledVertexHeight(ax+2,az,detail),c=sampledVertexHeight(ax,az+2,detail),d=sampledVertexHeight(ax+2,az+2,detail);
    return u+v<=1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v);
  }
  for(const [a,b,c] of cellTriangles(ix,iz,detail)){
    const det=(b.z-c.z)*(a.x-c.x)+(c.x-b.x)*(a.z-c.z);
    const wa=((b.z-c.z)*(px-c.x)+(c.x-b.x)*(pz-c.z))/det,wb=((c.z-a.z)*(px-c.x)+(a.x-c.x)*(pz-c.z))/det,wc=1-wa-wb;
    if(Math.min(wa,wb,wc)>=-1e-6)return a.y*wa+b.y*wb+c.y*wc;
  }
  throw new Error(`Surface triangle missing at ${x},${z}`);
}
// All contact, navigation, roots and placement query the final visible triangles.
export const heightAt=(x:number,z:number)=>sampleTerrainTriangles(x,z,true);
/** Layout authoring only: keep established tree identities independent of later surface detail. */
export const layoutBaseHeightAt=(x:number,z:number)=>sampleTerrainTriangles(x,z,false);
export const layoutBaseSlopeAt=(x:number,z:number)=>Math.hypot(
  (layoutBaseHeightAt(x+.3,z)-layoutBaseHeightAt(x-.3,z))/.6,
  (layoutBaseHeightAt(x,z+.3)-layoutBaseHeightAt(x,z-.3))/.6,
);
export const vertexHeight = rawHeight;
export const SLOPE_SAMPLE_RADIUS = .3;
export function slopeAt(x: number, z: number) {
  const r=SLOPE_SAMPLE_RADIUS;
  return Math.hypot(
    (heightAt(x + r, z) - heightAt(x - r, z)) / (2*r),
    (heightAt(x, z + r) - heightAt(x, z - r)) / (2*r),
  );
}
export function inOpenArea(x: number, z: number,access:TravelAccess=CLOSED_ACCESS) {
  const region=regionAt(x,z);return !!region&&regionOpen(region,access)&&heightAt(x,z)>WORLD.waterY+.15;
}
export function zoneName(x: number, z: number) {
  if(regionAt(x,z)==='east-woodland')return '溪流东岸林';
  if(x>=8&&x<=44&&Math.abs(z-38)<2.5)return '跨溪木桥';
  if (z < -40) return "宅后望台";
  if (Math.hypot(x - HOME.x, z - HOME.z) < 18) return "山间营地";
  if (z > 36) return "溪谷河岸";
  return "下坡混交林";
}
