import type {BufferGeometry} from 'three';
import {RIVER_KNOTS,WORLD} from '../content/world.ts';
import {heightAt,terrainCellTriangles} from './surface.ts';
import {riverX,riverY} from './horizon.js';

export type RiverBedSample={depth:number;dx:number;dz:number};
export type RiverWaterPoint={x:number;z:number;level:number;depth:number};
export type RiverWaterTriangle={points:[RiverWaterPoint,RiverWaterPoint,RiverWaterPoint];gradient:[number,number];reach:-1|0|1};
type BedPoint={x:number;y:number;z:number};
type WetPolygon={points:RiverWaterPoint[];gradient:[number,number];reach:-1|0|1;seed:boolean};

const EPS=1e-8;
const pointKey=(p:{x:number;z:number})=>`${Math.round(p.x*1e5)}:${Math.round(p.z*1e5)}`;
export const riverWaterEdgeKey=(a:{x:number;z:number},b:{x:number;z:number})=>{
  const ka=pointKey(a),kb=pointKey(b);return ka<kb?`${ka}/${kb}`:`${kb}/${ka}`;
};
const area=(a:{x:number;z:number},b:{x:number;z:number},c:{x:number;z:number})=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
const lerp=(a:BedPoint,b:BedPoint,t:number):BedPoint=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});

function clip(points:BedPoint[],signed:(p:BedPoint)=>number){
  const out:BedPoint[]=[];
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length],da=signed(a),db=signed(b),inside=da>=-EPS;
    if(inside)out.push(a);
    if((da>EPS&&db< -EPS)||(da< -EPS&&db>EPS))out.push(lerp(a,b,da/(da-db)));
  }
  return out.filter((p,i)=>Math.hypot(p.x-out[(i+out.length-1)%out.length].x,p.z-out[(i+out.length-1)%out.length].z)>EPS);
}

function planeGradient(a:BedPoint,b:BedPoint,c:BedPoint):[number,number]{
  const det=area(a,b,c);
  return [((b.y-a.y)*(c.z-a.z)-(c.y-a.y)*(b.z-a.z))/det,
    ((b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y))/det];
}

const centerline=[...Array.from({length:285},(_,i)=>{const z=-720+i*2;return {x:riverX(z),z};}),
  ...RIVER_KNOTS,...Array.from({length:285},(_,i)=>{const z=152+i*2;return {x:riverX(z),z};})];
function containsCenterline(points:RiverWaterPoint[],gradient:[number,number]){
  const low=Math.min(...points.map(p=>p.z)),high=Math.max(...points.map(p=>p.z));
  for(let s=1;s<centerline.length;s++){
    const start=centerline[s-1],end=centerline[s];
    if(end.z<low-EPS)continue;if(start.z>high+EPS)break;
    let enter=0,leave=1;
    // Clockwise convex wet polygons: clip the centerline segment against
    // every true face edge. A thin intersection cannot fall between probes.
    for(let i=0;i<points.length&&enter<=leave;i++){
      const a=points[i],b=points[(i+1)%points.length],da=-area(a,b,start),db=-area(a,b,end);
      if(da< -EPS&&db< -EPS){leave=-1;break;}
      if(da< -EPS)enter=Math.max(enter,da/(da-db));
      else if(db< -EPS)leave=Math.min(leave,da/(da-db));
    }
    if(leave-enter<=EPS)continue;
    const t=(enter+leave)/2,x=start.x+(end.x-start.x)*t,z=start.z+(end.z-start.z)*t,p=points[0];
    if(p.depth+gradient[0]*(x-p.x)+gradient[1]*(z-p.z)>EPS)return true;
  }
  return false;
}

/** Clip only actual upward terrain faces. Closed volume walls and its bottom are excluded. */
function wetPolygons(geometry:BufferGeometry,minZ:number,maxZ:number):WetPolygon[]{
  const p=geometry.getAttribute('position'),index=geometry.index,polygons:WetPolygon[]=[];
  if(!p)return polygons;
  const top=geometry.groups.find(group=>group.materialIndex===0);
  const start=top?.start??0,end=start+(top?.count??index?.count??p.count);
  for(let i=start;i<end;i+=3){
    const triangle=[0,1,2].map(j=>{const id=index?index.getX(i+j):i+j;return {x:p.getX(id),y:p.getY(id),z:p.getZ(id)};});
    // Top faces are clockwise in x/z. This also rejects a closed bottom even
    // when a fixture has no material groups; vertical walls have zero x/z area.
    if(area(triangle[0],triangle[1],triangle[2])>=-EPS)continue;
    if(Math.max(...triangle.map(v=>v.z))<minZ||Math.min(...triangle.map(v=>v.z))>maxZ)continue;
    const bedGradient=planeGradient(triangle[0],triangle[1],triangle[2]);
    let parts=[clip(clip(triangle,p=>p.z-minZ),p=>maxZ-p.z)].filter(p=>p.length>=3);
    // The existing distant river changes grade only at +/-180. Splitting at
    // these planes makes both the bed and the water level affine on each face.
    for(const z of [-180,-150,150,180]){
      const next:BedPoint[][]=[];
      for(const part of parts){
        if(Math.min(...part.map(p=>p.z))<z-EPS&&Math.max(...part.map(p=>p.z))>z+EPS){
          next.push(clip(part,p=>z-p.z),clip(part,p=>p.z-z));
        }else next.push(part);
      }
      parts=next.filter(p=>p.length>=3);
    }
    for(const part of parts){
      const wet=clip(part,p=>riverY(p.z)-p.y);if(wet.length<3)continue;
      const meanZ=wet.reduce((sum,p)=>sum+p.z,0)/wet.length;
      const levelSlope=meanZ< -180?-.035:meanZ>180?-.012:0;
      const points=wet.map(p=>({x:p.x,z:p.z,level:riverY(p.z),depth:Math.max(0,riverY(p.z)-p.y)}));
      if(Math.abs(points.slice(1,-1).reduce((sum,p,i)=>sum+area(points[0],p,points[i+2]),0))<EPS)continue;
      const gradient:[number,number]=[-bedGradient[0],levelSlope-bedGradient[1]];
      polygons.push({points,gradient,reach:meanZ< -150?-1:meanZ>150?1:0,seed:containsCenterline(points,gradient)});
    }
  }
  return polygons;
}

/** Actual water/ground intersection, including bars and holes, with no lateral width cutoff. */
export function createRiverWaterDomain(ground:BufferGeometry,apron:BufferGeometry,minZ=-720,maxZ=720){
  const polygons=[...wetPolygons(ground,minZ,maxZ),...wetPolygons(apron,minZ,maxZ)];
  const parent=polygons.map((_,i)=>i),rank=new Uint8Array(polygons.length);
  const root=(i:number):number=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
  const join=(a:number,b:number)=>{a=root(a);b=root(b);if(a===b)return;if(rank[a]<rank[b])[a,b]=[b,a];parent[b]=a;if(rank[a]===rank[b])rank[a]++;};
  const edges=new Map<string,number>();
  polygons.forEach((polygon,i)=>polygon.points.forEach((a,j)=>{
    const b=polygon.points[(j+1)%polygon.points.length];
    // Two pockets touching at a dry vertex or shoreline are not a water connection.
    if(a.depth+b.depth<=EPS)return;
    const key=riverWaterEdgeKey(a,b),other=edges.get(key);if(other===undefined)edges.set(key,i);else join(i,other);
  }));
  const seeded=new Set<number>();polygons.forEach((p,i)=>{if(p.seed)seeded.add(root(i));});
  const triangles:RiverWaterTriangle[]=[];let retainedPolygons=0;
  polygons.forEach((polygon,i)=>{
    if(!seeded.has(root(i)))return;retainedPolygons++;
    for(let j=1;j<polygon.points.length-1;j++){
      const points:[RiverWaterPoint,RiverWaterPoint,RiverWaterPoint]=[polygon.points[0],polygon.points[j],polygon.points[j+1]];
      if(Math.abs(area(...points))>EPS)triangles.push({points,gradient:polygon.gradient,reach:polygon.reach});
    }
  });
  // The immutable numeric index may be used by CPU diagnostics without keeping
  // either source geometry alive or constructing a second terrain/apron.
  const bucketSize=8,buckets=new Map<string,number[]>();
  triangles.forEach((triangle,i)=>{
    const xs=triangle.points.map(p=>p.x),zs=triangle.points.map(p=>p.z);
    for(let x=Math.floor(Math.min(...xs)/bucketSize);x<=Math.floor(Math.max(...xs)/bucketSize);x++)
      for(let z=Math.floor(Math.min(...zs)/bucketSize);z<=Math.floor(Math.max(...zs)/bucketSize);z++){
        const key=`${x}:${z}`,list=buckets.get(key)??[];list.push(i);buckets.set(key,list);
      }
  });
  function sample(x:number,z:number):RiverBedSample|null{
    for(const i of buckets.get(`${Math.floor(x/bucketSize)}:${Math.floor(z/bucketSize)}`)??[]){
      const triangle=triangles[i],[a,b,c]=triangle.points,det=area(a,b,c);
      const wa=((b.z-c.z)*(x-c.x)+(c.x-b.x)*(z-c.z))/det;
      const wb=((c.z-a.z)*(x-c.x)+(a.x-c.x)*(z-c.z))/det,wc=1-wa-wb;
      if(Math.min(wa,wb,wc)>=-1e-7)return {depth:Math.max(0,a.depth*wa+b.depth*wb+c.depth*wc),dx:triangle.gradient[0],dz:triangle.gradient[1]};
    }
    return null;
  }
  return {triangles,sample,stats:{sourceWetPolygons:polygons.length,retainedPolygons,seededComponents:seeded.size,
    excludedPolygons:polygons.length-retainedPolygons,sourceTriangles:triangles.length}};
}

/** Near-world contacts use the same exact support triangles as the visible terrain. */
export function sampleRiverBed(x:number,z:number):RiverBedSample{
  const ix=Math.floor((x-WORLD.minX)/WORLD.step),iz=Math.floor((z-WORLD.minZ)/WORLD.step);
  for(const triangle of terrainCellTriangles(ix,iz)){
    const [a,b,c]=triangle,det=area(a,b,c);
    const wa=((b.z-c.z)*(x-c.x)+(c.x-b.x)*(z-c.z))/det;
    const wb=((c.z-a.z)*(x-c.x)+(a.x-c.x)*(z-c.z))/det,wc=1-wa-wb;
    if(Math.min(wa,wb,wc)>=-1e-7){
      const gradient=planeGradient(a,b,c);
      return {depth:WORLD.waterY-(a.y*wa+b.y*wb+c.y*wc),dx:-gradient[0],dz:-gradient[1]};
    }
  }
  return {depth:WORLD.waterY-heightAt(x,z),dx:0,dz:0};
}
