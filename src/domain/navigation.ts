import {canTraverse,onBridge} from '../world/traversal.ts';
import {bridgeOpen,CLOSED_ACCESS,regionAt,regionOpen,regionRoute} from '../world/regions.ts';
import type {TravelAccess} from '../world/regions.ts';
import { MOVEMENT,WORLD } from "../content/world.ts";
import {CREEK_BRIDGE} from "../content/regions.ts";
import type { Point } from "../content/world.ts";
import type { Collider } from "../world/layout.ts";
import {
  heightAt,riverX,slopeAt,
} from "../world/surface.ts";
export function canStand(
  p: Point,
  colliders: Collider[],
  radius = MOVEMENT.radius,
  access:TravelAccess=CLOSED_ACCESS,
) {
  if (!canTraverse(p.x,p.z,access,radius))
    return false;
  return !colliders.some((c) =>
    "radius" in c
      ? Math.hypot(p.x - c.x, p.z - c.z) < c.radius + radius
      : Math.abs(p.x - c.x) < c.halfX + radius &&
        Math.abs(p.z - c.z) < c.halfZ + radius,
  );
}
function segmentEntersBox(from:Point,to:Point,c:Extract<Collider,{halfX:number}>){
  let enter=0,exit=1;
  for(const [offset,delta,half] of [
    [from.x-c.x,to.x-from.x,c.halfX+MOVEMENT.radius],
    [from.z-c.z,to.z-from.z,c.halfZ+MOVEMENT.radius],
  ]){
    if(delta===0){if(Math.abs(offset)>=half)return false;continue;}
    const a=(-half-offset)/delta,b=(half-offset)/delta;
    enter=Math.max(enter,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));
    if(enter>=exit)return false;
  }
  return enter<exit;
}
/** An expanding trunk may overlap a stationary player. Only monotonic retreat is allowed. */
function canRetreat(from:Point,to:Point,colliders:Collider[],access:TravelAccess){
  if(!canTraverse(to.x,to.z,access))return false;
  const dx=to.x-from.x,dz=to.z-from.z,lengthSquared=dx*dx+dz*dz;
  if(!lengthSquared)return false;
  let overlap=false;
  for(const c of colliders){
    if(!('radius'in c)){
      if(segmentEntersBox(from,to,c))return false;
      continue;
    }
    const x=from.x-c.x,z=from.z-c.z,limit=(c.radius+MOVEMENT.radius)**2;
    const dot=x*dx+z*dz;
    if(x*x+z*z<limit){
      // Distance must increase throughout the segment, not only at its endpoint.
      if(dot<0)return false;
      overlap=true;
    }else{
      const t=Math.max(0,Math.min(1,-dot/lengthSquared));
      if((x+dx*t)**2+(z+dz*t)**2<limit)return false;
    }
  }
  return overlap;
}
export function move(
  p: Point,
  dx: number,
  dz: number,
  colliders: Collider[],
  access:TravelAccess=CLOSED_ACCESS,
): Point {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.16));
  let x = p.x,
    z = p.z;
  for (let i = 0; i < steps; i++) {
    const nx = x + dx / steps,
      nz = z + dz / steps;
    const current={x,z},legalStart=canStand(current,colliders,MOVEMENT.radius,access);
    const accepts=(next:Point)=>legalStart?canStand(next,colliders,MOVEMENT.radius,access):canRetreat(current,next,colliders,access);
    if (accepts({ x: nx, z: nz })) {
      x = nx;
      z = nz;
    } else if (accepts({ x: nx, z })) x = nx;
    else if (accepts({ x, z: nz })) z = nz;
  }
  return { x, z };
}
const GRID = 1.5;
/** An optional anchor for authored interactions; click targets remain exact. */
export const navigationGridPoint=(point:Point):Point=>({x:Math.round(point.x/GRID)*GRID,z:Math.round(point.z/GRID)*GRID});
const key=(x:number,z:number)=>`${x},${z}`;
const distance=(a:Point,b:Point)=>Math.hypot(b.x-a.x,b.z-a.z);
/** Structural Point inputs may be scene events; persisted route nodes contain coordinates only. */
const pointOnly=(point:Point):Point=>({x:point.x,z:point.z});

/** True straight-line clearance. Unlike move(), this never slides along an obstacle. */
export function canWalkSegment(from:Point,to:Point,colliders:Collider[],access:TravelAccess=CLOSED_ACCESS){
  if(![from.x,from.z,to.x,to.z].every(Number.isFinite))return false;
  const length=distance(from,to),legalStart=canStand(from,colliders,MOVEMENT.radius,access);
  if(length<1e-8)return legalStart;
  if(!canStand(to,colliders,MOVEMENT.radius,access))return false;
  if(!legalStart){
    if(!canRetreat(from,to,colliders,access))return false;
  }else{
    const dx=to.x-from.x,dz=to.z-from.z,lengthSquared=length*length;
    const minX=Math.min(from.x,to.x)-MOVEMENT.radius,maxX=Math.max(from.x,to.x)+MOVEMENT.radius;
    const minZ=Math.min(from.z,to.z)-MOVEMENT.radius,maxZ=Math.max(from.z,to.z)+MOVEMENT.radius;
    for(const c of colliders){
      const halfX='radius'in c?c.radius:c.halfX,halfZ='radius'in c?c.radius:c.halfZ;
      if(c.x+halfX<=minX||c.x-halfX>=maxX||c.z+halfZ<=minZ||c.z-halfZ>=maxZ)continue;
      if('radius'in c){
        const x=from.x-c.x,z=from.z-c.z,t=Math.max(0,Math.min(1,-(x*dx+z*dz)/lengthSquared));
        if((x+dx*t)**2+(z+dz*t)**2<(c.radius+MOVEMENT.radius)**2)return false;
      }else if(segmentEntersBox(from,to,c))return false;
    }
  }
  // Finer than the movement integrator. Include both endpoints and every part
  // of the actual terrain/bridge segment, rather than just the destination.
  const steps=Math.max(1,Math.ceil(length/.12));
  for(let i=0;i<=steps;i++){
    const t=i/steps;
    if(!canTraverse(from.x+(to.x-from.x)*t,from.z+(to.z-from.z)*t,access))return false;
  }
  return true;
}

type SearchNode={id:string;x:number;z:number;g:number;f:number};
class Frontier {
  private nodes:SearchNode[]=[];
  get size(){return this.nodes.length;}
  push(node:SearchNode){
    const a=this.nodes;let i=a.length;a.push(node);
    while(i>0){const p=(i-1)>>1;if(a[p].f<=node.f)break;a[i]=a[p];i=p;}a[i]=node;
  }
  pop(){
    const a=this.nodes,result=a[0],last=a.pop()!;
    if(a.length){let i=0;while(i*2+1<a.length){let child=i*2+1;if(child+1<a.length&&a[child+1].f<a[child].f)child++;if(a[child].f>=last.f)break;a[i]=a[child];i=child;}a[i]=last;}
    return result;
  }
}

/** Per-search spatial bins leave small edge checks independent of the world tree count. */
function colliderQuery(colliders:Collider[]){
  const bins=new Map<string,Collider[]>(),size=6;
  for(const c of colliders){
    const hx=('radius'in c?c.radius:c.halfX)+MOVEMENT.radius,hz=('radius'in c?c.radius:c.halfZ)+MOVEMENT.radius;
    for(let x=Math.floor((c.x-hx)/size);x<=Math.floor((c.x+hx)/size);x++)for(let z=Math.floor((c.z-hz)/size);z<=Math.floor((c.z+hz)/size);z++){
      const id=key(x,z),list=bins.get(id);if(list)list.push(c);else bins.set(id,[c]);
    }
  }
  return (a:Point,b:Point=a)=>{
    const found=new Set<Collider>();
    for(let x=Math.floor(Math.min(a.x,b.x)/size);x<=Math.floor(Math.max(a.x,b.x)/size);x++)for(let z=Math.floor(Math.min(a.z,b.z)/size);z<=Math.floor(Math.max(a.z,b.z)/size);z++){
      for(const c of bins.get(key(x,z))??[])found.add(c);
    }
    return [...found];
  };
}

function simplifyRoute(from:Point,route:Point[],clear:(a:Point,b:Point)=>boolean){
  const result:Point[]=[];let cursor=from,index=0;
  while(index<route.length){
    let end=index;
    if(!clear(cursor,route[end]))return [];
    while(end+1<route.length&&clear(cursor,route[end+1]))end++;
    if(distance(cursor,route[end])>1e-8)result.push(pointOnly(route[end]));
    cursor=route[end];index=end+1;
  }
  return result.length?result:[pointOnly(route[route.length-1])];
}

function localPath(from:Point,to:Point,colliders:Collider[],access:TravelAccess):Point[]{
  if(!canStand(to,colliders,MOVEMENT.radius,access))return [];
  if(canWalkSegment(from,to,colliders,access))return [pointOnly(to)];
  const legal=new Map<string,boolean>(),edgeClear=new Map<string,boolean>(),nearby=colliderQuery(colliders);
  const clear=(a:Point,b:Point)=>canWalkSegment(a,b,nearby(a,b),access);
  const gridPoint=(x:number,z:number):Point=>({x:x*GRID,z:z*GRID});
  const allowed=(x:number,z:number)=>{
    const id=key(x,z);let value=legal.get(id);
    if(value===undefined){const p=gridPoint(x,z);value=canStand(p,nearby(p),MOVEMENT.radius,access);legal.set(id,value);}return value;
  };
  // Virtual start and destination connect to several surrounding nodes. A
  // blocked nearest grid centre must not invalidate an otherwise legal click.
  const anchors=(p:Point,fromAnchor:boolean)=>{
    const center=navigationGridPoint(p),cx=Math.round(center.x/GRID),cz=Math.round(center.z/GRID),result:SearchNode[]=[];
    for(let dx=-2;dx<=2;dx++)for(let dz=-2;dz<=2;dz++){
      const x=cx+dx,z=cz+dz;if(!allowed(x,z))continue;
      const node=gridPoint(x,z);
      if(!clear(fromAnchor?p:node,fromAnchor?node:p))continue;
      result.push({id:key(x,z),x,z,g:distance(p,node),f:0});
    }
    return result;
  };
  const starts=anchors(from,true),goals=new Map(anchors(to,false).map(node=>[node.id,node.g]));
  if(!starts.length||!goals.size)return [];
  const scores=new Map<string,number>(),parents=new Map<string,string|null>(),closed=new Set<string>(),open=new Frontier();
  for(const start of starts){scores.set(start.id,start.g);parents.set(start.id,null);open.push({...start,f:start.g+distance(gridPoint(start.x,start.z),to)});}
  for(let count=0;count<14000&&open.size;){
    const current=open.pop();if(closed.has(current.id)||current.g!==scores.get(current.id))continue;
    count++;
    if(goals.has(current.id)){
      const route:Point[]=[pointOnly(to)];let cursor:string|null=current.id;
      while(cursor!==null){const [x,z]=cursor.split(',').map(Number);route.push(gridPoint(x,z));cursor=parents.get(cursor)??null;}
      return simplifyRoute(from,route.reverse(),clear);
    }
    closed.add(current.id);
    for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
      if(!dx&&!dz)continue;
      const x=current.x+dx,z=current.z+dz,id=key(x,z);
      if(closed.has(id)||!allowed(x,z))continue;
      const cost=current.g+Math.hypot(dx,dz)*GRID;if(cost>=(scores.get(id)??Infinity))continue;
      const edge=current.id<id?`${current.id}|${id}`:`${id}|${current.id}`;
      let edgeAllowed=edgeClear.get(edge);
      if(edgeAllowed===undefined){edgeAllowed=clear(gridPoint(current.x,current.z),gridPoint(x,z));edgeClear.set(edge,edgeAllowed);}
      if(!edgeAllowed)continue;
      scores.set(id,cost);parents.set(id,current.id);open.push({id,x,z,g:cost,f:cost+distance(gridPoint(x,z),to)});
    }
  }
  return [];
}

export type NavigationPlan={
  status:'reachable'|'blocked';
  requested:Point;
  destination:Point|null;
  route:Point[];
  reason:string;
  distance:number;
};

function destinationBlockReason(point:Point,colliders:Collider[],access:TravelAccess):string|null{
  const {x,z}=point;
  if(!Number.isFinite(x)||!Number.isFinite(z))return '没有找到可行走的地面。';
  if(bridgeOpen(access)&&onBridge(x,z)){
    if(!onBridge(x,z,MOVEMENT.radius))return '木桥边沿有护栏，请沿桥面行走。';
    if(!canTraverse(x,z,access))return '这里的坡面太陡，无法站稳。';
  }else{
    const region=regionAt(x,z);
    if(!region)return Math.abs(x-riverX(z))<=4.6?'这里是溪水，请从木桥过河。':'这片区域还没有开放。';
    if(!regionOpen(region,access))return '对岸还未连通，需要先修好木桥。';
    if(heightAt(x,z)<=WORLD.waterY+.15)return '这里是低洼水岸，无法站稳。';
    if(slopeAt(x,z)>MOVEMENT.maxSlope)return '这里的坡面太陡，无法站稳。';
    if(!canTraverse(x,z,access))return '木桥边沿有护栏，请沿桥面行走。';
  }
  if(!canStand(point,colliders,MOVEMENT.radius,access))return '落点被树木、岩石或设施挡住，请点旁边的空地。';
  return null;
}

/** Route and feedback come from the same clearance checks used by movement. */
export function planNavigation(from:Point,to:Point,colliders:Collider[],access:TravelAccess=CLOSED_ACCESS):NavigationPlan{
  const blocked=(reason:string):NavigationPlan=>({status:'blocked',requested:pointOnly(to),destination:null,route:[],reason,distance:0});
  if(!Number.isFinite(from.x)||!Number.isFinite(from.z))return blocked('没有找到角色所在的地面。');
  const reason=destinationBlockReason(to,colliders,access);if(reason)return blocked(reason);
  const a=regionAt(from.x,from.z),b=regionAt(to.x,to.z);
  const portals=a&&b&&a!==b&&!onBridge(from.x,from.z)&&!onBridge(to.x,to.z)?regionRoute(a,b,access):[];
  if(portals===null)return blocked('两处地面还未连通，需要先修好木桥。');
  // Preserve the two physical bridge entrances as useful route anchors. They
  // are also the boundaries where ground changes to the constructed deck.
  const points:Point[]=[];
  for(let i=0;i<portals.length;i++){
    points.push(portals[i]);
    if(i+1<portals.length&&Math.abs(portals[i].z-CREEK_BRIDGE.west.z)<.01&&Math.abs(portals[i+1].z-CREEK_BRIDGE.east.z)<.01){
      points.push(...(portals[i].x<portals[i+1].x?[CREEK_BRIDGE.west,CREEK_BRIDGE.east]:[CREEK_BRIDGE.east,CREEK_BRIDGE.west]));
    }
  }
  points.push(to);
  let cursor=from,total=0;const route:Point[]=[];
  for(const point of points){
    if(distance(cursor,point)<1e-8)continue;
    const section=localPath(cursor,point,colliders,access);
    if(!section.length)return blocked('落点可以站立，但当前没有连通的行走路线。');
    for(const node of section){if(distance(cursor,node)>1e-8){total+=distance(cursor,node);route.push(node);}cursor=node;}
  }
  if(!route.length)route.push(pointOnly(to));
  return {status:'reachable',requested:pointOnly(to),destination:pointOnly(to),route,reason:'可以到达。',distance:total};
}

/** Existing interactions consume the same planner without introducing a second route rule. */
export function findPath(from:Point,to:Point,colliders:Collider[],access:TravelAccess=CLOSED_ACCESS):Point[]{
  return planNavigation(from,to,colliders,access).route;
}
