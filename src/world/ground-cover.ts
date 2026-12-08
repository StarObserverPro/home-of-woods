import {GROUND_PLAN} from '../content/biomes.ts';
import {PATH} from '../content/world.ts';
import {LANDSCAPE_ROUTES} from '../content/landscape-routes.ts';
import {riverX} from './river.ts';

const mainRoadBankMask=[6.8,8] as const;

const clamp=(value:number)=>Math.max(0,Math.min(1,value));
const smooth=(a:number,b:number,value:number)=>{const t=clamp((value-a)/(b-a));return t*t*(3-2*t);};

/** Stable, broad colonies with broken edges. Shared by the living carpet and its rooted tufts. */
export function groundCoverPatch(x:number,z:number){
  return clamp(.48+.29*Math.sin(x*.17+Math.sin(z*.11)*.75)+.23*Math.cos(z*.21-x*.085)
    +.09*Math.sin(x*.72+z*.18)*Math.sin(z*.67-x*.11));
}

export const groundCoverPatchGLSL=/* glsl */`
#ifndef HOW_GROUND_COVER_PATCH
#define HOW_GROUND_COVER_PATCH
float howCoverPatch(vec2 p){
  return clamp(.48+.29*sin(p.x*.17+sin(p.y*.11)*.75)+.23*cos(p.y*.21-p.x*.085)
    +.09*sin(p.x*.72+p.y*.18)*sin(p.y*.67-p.x*.11),0.,1.);
}
#endif
`;
export const groundCoverGLSL=/* glsl */`${groundCoverPatchGLSL}
float howMainRoadBankMask(float bankDistance){
  return smoothstep(${mainRoadBankMask[0].toFixed(1)},${mainRoadBankMask[1].toFixed(1)},bankDistance);
}
vec3 howCoverWeights(float forest,float colony,float road,float rock,float scree,float pocket){
  float soil=clamp(pocket,0.,1.)*(1.-clamp(rock,0.,1.)*.9)*(1.-clamp(scree,0.,1.))*(1.-clamp(road,0.,1.));
  return vec3(soil*mix(.10+.90*smoothstep(0.,.56,colony),.18*colony,forest),soil*forest*(.62+.30*(1.-colony)),clamp(scree,0.,1.)*(1.-road));
}
`;

export type GroundRouteFrame={along:number;cross:number;tangentX:number;tangentZ:number;distance:number;width:number};
export function routeFrameAt(points:readonly {x:number;z:number}[],x:number,z:number,width=2.4):GroundRouteFrame{
  let best:GroundRouteFrame={along:0,cross:0,tangentX:0,tangentZ:1,distance:Infinity,width},offset=0;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);if(length<1e-8)continue;
    const tx=dx/length,tz=dz/length,t=clamp(((x-a.x)*tx+(z-a.z)*tz)/length);
    const qx=x-a.x-dx*t,qz=z-a.z-dz*t,distance=Math.hypot(qx,qz);
    if(distance<best.distance)best={along:offset+t*length,cross:qx*(-tz)+qz*tx,tangentX:tx,tangentZ:tz,distance,width};
    offset+=length;
  }
  return best;
}
export const mainRouteFrameAt=(x:number,z:number)=>routeFrameAt(PATH,x,z,2.4);

const sceneryRoutes=LANDSCAPE_ROUTES.map(route=>{
  const lengths=route.points.slice(1).map((b,i)=>Math.hypot(b[0]-route.points[i][0],b[1]-route.points[i][1]));
  const total=lengths.reduce((a,b)=>a+b,0),padding=route.width+.25;let offset=0;
  const segments=lengths.map((length,i)=>{const a=route.points[i],b=route.points[i+1],start=offset;offset+=length;
    return {x:a[0],z:a[1],dx:b[0]-a[0],dz:b[1]-a[1],length,start};});
  const xs=route.points.map(p=>p[0]),zs=route.points.map(p=>p[1]);
  return {segments,total,width:route.width,gate:!!route.gate,minX:Math.min(...xs)-padding,maxX:Math.max(...xs)+padding,
    minZ:Math.min(...zs)-padding,maxZ:Math.max(...zs)+padding};
});

/** Same route union, taper and edge widths as the painted scenery material. */
export function sceneryRoadAt(x:number,z:number){
  let roadCoverage=0,frame:GroundRouteFrame|null=null;
  for(const route of sceneryRoutes){
    if(x<=route.minX||x>=route.maxX||z<=route.minZ||z>=route.maxZ)continue;
    for(const segment of route.segments){
      if(segment.length<1e-8)continue;
      const t=clamp(((x-segment.x)*segment.dx+(z-segment.z)*segment.dz)/(segment.length*segment.length));
      const along=segment.start+t*segment.length,progress=along/route.total;
      const width=route.width*(route.gate?1-.70*smooth(.82,1,progress):1);
      const qx=x-segment.x-segment.dx*t,qz=z-segment.z-segment.dz*t,distance=Math.hypot(qx,qz);
      const coverage=(1-smooth(width-.12,width+.20,distance))*(route.gate?1-smooth(.78,1,progress):1);
      if(coverage>roadCoverage){
        const tangentX=segment.dx/segment.length,tangentZ=segment.dz/segment.length;
        roadCoverage=coverage;frame={along,cross:-qx*tangentZ+qz*tangentX,tangentX,tangentZ,distance,width};
      }
    }
  }
  return {roadCoverage,compaction:roadCoverage*(.58+.42*(1-smooth(.5,1.4,Math.abs(frame?.cross??0)))),frame};
}

export function groundForestWeight(x:number,z:number){
  const weight=(zones:readonly {x:number;z:number;rx:number;rz:number;weight:number}[])=>zones.reduce((value,p)=>Math.max(value,
    (1-smooth(.5,1,Math.hypot((x-p.x)/p.rx,(z-p.z)/p.rz)))*p.weight),0);
  return clamp(weight(GROUND_PLAN.woodland)*(1-weight(GROUND_PLAN.clearings)));
}
export type GroundCoverInput={
  exposedRock?:number;scree?:number;soilPocket?:number;moisture?:number;
  roadDistance?:number;roadHalfWidth?:number;roadCoverage?:number;forest?:number;
};
/** Cover identity only: no terrain sampling, mutable trees or rendering dependency. */
export function groundCoverAt(x:number,z:number,input:GroundCoverInput={}){
  const patch=groundCoverPatch(x,z),forest=clamp(input.forest??groundForestWeight(x,z));
  const width=input.roadHalfWidth??2.4,distance=input.roadDistance??mainRouteFrameAt(x,z).distance;
  const edge=(patch-.5)*.26;
  let roadCoverage=clamp(input.roadCoverage??1-smooth(width-.16+edge,width+.15+edge,distance));
  const defaultRoad=input.roadDistance===undefined&&input.roadHalfWidth===undefined&&input.roadCoverage===undefined;
  if(defaultRoad)roadCoverage*=smooth(...mainRoadBankMask,Math.abs(x-riverX(z)));
  let compaction=roadCoverage*(.58+.42*(1-smooth(width*.27,width*.79,distance)));
  // Explicit route inputs belong to independent forest maps. Default world
  // cover includes the same additional trails that the main ground paints.
  if(defaultRoad){
    const scenery=sceneryRoadAt(x,z);roadCoverage=Math.max(roadCoverage,scenery.roadCoverage);compaction=Math.max(compaction,scenery.compaction);
  }
  const rock=clamp(input.exposedRock??0),scree=clamp(input.scree??0),pocket=clamp(input.soilPocket??1);
  const soil=pocket*(1-rock*.9)*(1-scree)*(1-roadCoverage);
  // Keep rooted colony selection stable while the carpet opens into real soil gaps.
  const grassPotential=soil*((.62+.38*patch)*(1-forest)+.18*patch*forest);
  const grass=soil*((.10+.90*smooth(0,.56,patch))*(1-forest)+.18*patch*forest);
  const litter=soil*forest*(.62+.30*(1-patch));
  return {grass,grassPotential,litter,scree:scree*(1-roadCoverage),roadCoverage,compaction,patch,forest};
}
