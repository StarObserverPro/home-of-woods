import {TERRAIN_RELIEF} from '../content/terrain-relief.ts';
import {WORLD} from '../content/world.ts';
import {gorgeSection} from './gorge-profile.ts';
import {riverX} from './river.ts';
import {authoredBaseHeight} from './terrain-layout.ts';

const G=TERRAIN_RELIEF.gorge;
const clamp=(v:number,a=0,b=1)=>Math.max(a,Math.min(b,v));
const smooth=(a:number,b:number,v:number)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
function hash(i:number,j:number,salt:number){let n=Math.imul(i,73856093)^Math.imul(j,19349663)^TERRAIN_RELIEF.seed^salt;n=Math.imul(n^(n>>>15),2246822519);return ((n^(n>>>13))>>>0)/4294967296;}
type Node={u:number;v:number;z:number;h:number};
type Cell={nodes:Node[];triangles:Node[][];bench:number};
const nodes=new Map<string,Node>(),cells=new Map<string,Cell>();
export const gorgeToeFloor=(u:number,base:number)=>Math.min(base,WORLD.waterY+G.toeFloorAboveWater+Math.max(0,u)*G.toeFloorGrade);
function node(i:number,j:number,side:number):Node{
  const key=`${side}:${i}:${j}`,cached=nodes.get(key);if(cached)return cached;
  // Independent row/column drift keeps the joint network convex while varying
  // block width, length and lean. It is unrelated to the one-unit render grid.
  const u=G.blockAcross*(i+(hash(i,side,31)-.5)*.30+(hash(j,side,73)-.5)*.12);
  const v=G.blockAlong*(j+(hash(j,side,107)-.5)*.30+(hash(i,side,151)-.5)*.18);
  const z=v-side*3.7-u*.14,bank=gorgeSection(riverX(z)+side*30,z).bank;
  const h=authoredBaseHeight(bank+side*u,z)+(hash(i,j,side*181)-.5)*2*G.nodeRelief;
  const value={u,v,z,h};nodes.set(key,value);return value;
}
function cell(i:number,j:number,side:number):Cell{
  const key=`${side}:${i}:${j}`,cached=cells.get(key);if(cached)return cached;
  const a=node(i,j,side),b=node(i+1,j,side),c=node(i,j+1,side),d=node(i+1,j+1,side);
  const triangles=hash(i,j,side*223)>.5?[[a,b,d],[a,d,c]]:[[a,b,c],[b,d,c]];
  const value={nodes:[a,b,d,c],triangles,bench:hash(i,j,side*269)>1-G.benchFraction?1:0};
  cells.set(key,value);return value;
}
function weights(a:Node,b:Node,c:Node,u:number,v:number){
  const det=(b.v-c.v)*(a.u-c.u)+(c.u-b.u)*(a.v-c.v);
  const wa=((b.v-c.v)*(u-c.u)+(c.u-b.u)*(v-c.v))/det;
  const wb=((c.v-a.v)*(u-c.u)+(a.u-c.u)*(v-c.v))/det;
  return [wa,wb,1-wa-wb];
}
function distanceToEdge(u:number,z:number,a:Node,b:Node){
  const du=b.u-a.u,dz=b.z-a.z,t=clamp(((u-a.u)*du+(z-a.z)*dz)/(du*du+dz*dz));
  return Math.hypot(u-a.u-du*t,z-a.z-dz*t);
}

/** Broad tilted faces, finite joint cuts and a minority of local rock shelves. */
export function gorgeBlockHeight(u:number,z:number,side:number,base:number){
  const v=z+side*3.7+u*.14,ix=Math.floor(u/G.blockAcross),iz=Math.floor(v/G.blockAlong);
  let containing:Cell|undefined,faceHeight=base;
  outer:for(let j=iz-1;j<=iz+1;j++)for(let i=ix-1;i<=ix+1;i++){
    const candidate=cell(i,j,side);
    for(const triangle of candidate.triangles){
      const w=weights(triangle[0],triangle[1],triangle[2],u,v);
      if(Math.min(...w)<-1e-8)continue;
      faceHeight=triangle.reduce((sum,p,k)=>sum+p.h*w[k],0);containing=candidate;break outer;
    }
  }
  let height=base+clamp(faceHeight-base,-G.faceLimit,G.faceLimit),joint=0,jointCut=0,jointDistance=Infinity;
  // Only selected shared block edges become open fractures. Query neighbouring
  // segments as well, so a finite fracture end stays continuous across a cell.
  for(let j=iz-1;j<=iz+1;j++)for(let i=ix-1;i<=ix+1;i++)for(const axis of [0,1]){
    const strength=hash(i,j,side*313+axis*127);
    if(strength<(axis?.36:.56))continue;
    const a=node(i,j,side),b=node(i+(axis?0:1),j+(axis?1:0),side);
    const distance=distanceToEdge(u,z,a,b),width=G.jointWidth*(.72+hash(i,j,side*367+axis)*.52);
    const cut=1-smooth(.08,width,distance);
    jointDistance=Math.min(jointDistance,distance);joint=Math.max(joint,cut);
    jointCut=Math.max(jointCut,cut*G.jointDepth*(.58+.42*strength));
  }
  height-=jointCut;
  let bench=0;
  if(containing?.bench){
    const points=containing.nodes,cu=points.reduce((s,p)=>s+p.u,0)/4,cz=points.reduce((s,p)=>s+p.z,0)/4;
    const across=(Math.max(...points.map(p=>p.u))-Math.min(...points.map(p=>p.u)))*.42;
    const along=(Math.max(...points.map(p=>p.z))-Math.min(...points.map(p=>p.z)))*.29;
    const du=(u-cu)/across,dz=(z-cz)/along,distance=Math.max(Math.abs(du),Math.abs(dz),Math.abs(du*.62+dz*.54));
    bench=(1-smooth(.42,1,distance))*(1-joint)*smooth(3,5,cu);
    if(bench){
      const bank=gorgeSection(riverX(cz)+side*30,cz).bank;
      const shelf=authoredBaseHeight(bank+side*cu,cz)+.4+(u-cu)*.23+(z-cz)*.08;
      const bounded=base+clamp(shelf-base,-G.faceLimit,G.faceLimit);
      height+=(bounded-height)*bench;
    }
  }
  // Deep joints terminate in a gently rising depositional floor. Preserve an
  // already lower authored channel bank, but never excavate a new dry pit below
  // that floor outside the water strip when the rock faces gain more relief.
  const toeFloor=gorgeToeFloor(u,base);
  return {height:Math.max(toeFloor,base-G.maximumCut,height),joint,jointDistance,bench};
}
