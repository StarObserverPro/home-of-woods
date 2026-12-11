import * as THREE from 'three';
import {WORLD} from '../content/world.ts';
import type {RiverWaterTriangle} from '../world/river-water.ts';
import {creekSection} from './creek-surface.ts';

export type CreekViewport = {width:number;height:number};
export type WaterTier = 0 | 1 | 2 | 3;
type Rect = {minX:number;minY:number;maxX:number;maxY:number};
const emptyRect = (): Rect => ({minX:1,minY:1,maxX:-1,maxY:-1});
const include = (rect:Rect,x:number,y:number) => {
  rect.minX=Math.min(rect.minX,x); rect.maxX=Math.max(rect.maxX,x);
  rect.minY=Math.min(rect.minY,y); rect.maxY=Math.max(rect.maxY,y);
};
const waveMargin=.055; // .045 maximum vertical travel plus float/edge tolerance.
const gridWidth=96,gridHeight=64;

export function creekTier(previous:WaterTier,exposed:boolean,area:number,width:number):WaterTier {
  if(!exposed)return 0;
  if(previous===3 ? width>=9 && area>=.01 : width>=12 && area>=.015)return 3;
  if(previous>=2 ? width>=4 && area>=.003 : width>=6 && area>=.005)return 2;
  return 1;
}

/** Lower envelope of the *drawn*, sealed terrain top. For each cell every
 * overlapping triangle contributes its lowest vertex, including triangles
 * crossing a cell with no vertex inside. Never extrapolate across the apron. */
export function createCreekTerrainOcclusion(ground:THREE.BufferGeometry) {
  const top=ground.groups.find(g=>g.materialIndex===0);
  if(!top || !ground.userData.closed)return ()=>false;
  const step=WORLD.step, n=(WORLD.maxX-WORLD.minX)/step, minimum=new Float32Array(n*n).fill(Infinity);
  const p=ground.getAttribute('position'),index=ground.index;
  const cell=(x:number)=>Math.floor((x-WORLD.minX)/step);
  for(let i=top.start;i<top.start+top.count;i+=3){
    const a=index?index.getX(i):i,b=index?index.getX(i+1):i+1,c=index?index.getX(i+2):i+2;
    const x0=cell(Math.min(p.getX(a),p.getX(b),p.getX(c))),x1=Math.min(n-1,cell(Math.max(p.getX(a),p.getX(b),p.getX(c))));
    const z0=cell(Math.min(p.getZ(a),p.getZ(b),p.getZ(c))),z1=Math.min(n-1,cell(Math.max(p.getZ(a),p.getZ(b),p.getZ(c))));
    const y=Math.min(p.getY(a),p.getY(b),p.getY(c));
    for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++)minimum[z*n+x]=Math.min(minimum[z*n+x],y);
  }
  // A single t where the complete eye-to-box ray bundle is below solid
  // terrain proves occlusion. Failed probes only reduce culling efficiency.
  const probes=[.04,.09,.16,.25,.36,.5,.64,.76,.86,.93,.97];
  return (eye:THREE.Vector3,box:THREE.Box3,nearDistance:number)=>{
    if(eye.x<=WORLD.minX || eye.x>=WORLD.maxX || eye.z<=WORLD.minZ || eye.z>=WORLD.maxZ)return false;
    const {min,max}=box;
    for(const t of probes){
      if(t<nearDistance)continue;
      const x0=cell(eye.x+(min.x-eye.x)*t),x1=cell(eye.x+(max.x-eye.x)*t);
      const z0=cell(eye.z+(min.z-eye.z)*t),z1=cell(eye.z+(max.z-eye.z)*t);
      if(x0<0||x1>=n||z0<0||z1>=n)continue;
      const ceiling=eye.y+(max.y-eye.y)*t+.06;
      let covered=true;
      for(let z=z0;covered&&z<=z1;z++)for(let x=x0;x<=x1;x++){
        const y=minimum[z*n+x];
        if(!Number.isFinite(y)||y<=ceiling){covered=false;break;}
      }
      if(covered)return true;
    }
    return false;
  };
}

type WetFace = readonly THREE.Vector3[];
type Patch = {box:THREE.Box3;faces:WetFace[]};
type Reach = {
  id:string; section:number; reach:number; box:THREE.Box3; patches:Map<number,Patch>;
  rect:Rect; tier:WaterTier; width:number; area:number; exposed:boolean;
};
const keyOf=(reach:number,section:number)=>reach*1000+section;
const createReach=(reach:number,section:number):Reach=>({
  id:reach+'/'+section,reach,section,box:new THREE.Box3(),patches:new Map(),
  rect:emptyRect(),tier:0,width:0,area:0,exposed:false,
});

export function createCreekVisibility(triangles:readonly RiverWaterTriangle[],ground:THREE.BufferGeometry) {
  const blocked=createCreekTerrainOcclusion(ground),sections=new Map<number,Reach>();
  for(const triangle of triangles){
    const section=creekSection(triangle),key=keyOf(triangle.reach,section);
    let reach=sections.get(key);
    if(!reach){reach=createReach(triangle.reach,section);sections.set(key,reach);}
    const [a,b,c]=triangle.points;
    const patchKey=Math.floor((a.x+b.x+c.x)/12)*1000+Math.floor((a.z+b.z+c.z)/12);
    let patch=reach.patches.get(patchKey);
    if(!patch){patch={box:new THREE.Box3(),faces:[]};reach.patches.set(patchKey,patch);}
    const face=triangle.points.map(p=>new THREE.Vector3(p.x,p.level,p.z));
    patch.faces.push(face);
    for(const point of face){patch.box.expandByPoint(point);reach.box.expandByPoint(point);}
  }
  for(const reach of sections.values()){
    reach.box.expandByScalar(waveMargin);
    for(const patch of reach.patches.values())patch.box.expandByScalar(waveMargin);
  }
  const frustum=new THREE.Frustum(),vp=new THREE.Matrix4(),previous=new THREE.Matrix4(),eye=new THREE.Vector3();
  const grid=new Uint8Array(gridWidth*gridHeight),counts=[0,0,0,0];
  let w=0,h=0,near=Infinity,changes=0,revision=0,coveredCells=0,blockedPatches=0,mirror:Rect|undefined;
  const effects:Reach[]=[];
  const clipA=Array.from({length:12},()=>new THREE.Vector3()),clipB=clipA.map(()=>new THREE.Vector3());
  // Clip the mean wet polygon before dividing by w. A grazing polygon whose
  // displacement envelope alone can cross a plane keeps the cheap W1 strip.
  function project(face:WetFace,reach:Reach){
    let src=clipA,dst=clipB,n=3;
    for(let i=0;i<3;i++)src[i].copy(face[i]);
    for(const plane of frustum.planes){
      const a=plane.distanceToPoint(face[0]),b=plane.distanceToPoint(face[1]),c=plane.distanceToPoint(face[2]);
      if(Math.max(a,b,c)<-waveMargin*Math.abs(plane.normal.y)-1e-5)return;
      if(Math.min(a,b,c)>=0 || n===0)continue;
      let out=0;
      for(let i=0;i<n;i++){
        const first=src[i],last=src[(i+1)%n],d0=plane.distanceToPoint(first),d1=plane.distanceToPoint(last);
        if(d0>=0)dst[out++].copy(first);
        if((d0>=0)!==(d1>=0))dst[out++].lerpVectors(first,last,d0/(d0-d1));
      }
      const swap=src;src=dst;dst=swap;n=out;
    }
    reach.exposed=true;
    if(n<3)return;
    let lo=1,hi=-1,area=0;
    for(let i=0;i<n;i++){
      const p=src[i].applyMatrix4(vp);
      include(reach.rect,p.x,p.y);lo=Math.min(lo,p.y);hi=Math.max(hi,p.y);
    }
    for(let i=0;i<n;i++){
      const a=src[i],b=src[(i+1)%n];area+=a.x*b.y-b.x*a.y;
    }
    reach.area+=Math.abs(area)*.125; // polygon area / NDC area
    // Centre samples count the union only once across bends/grades. Use
    // analytic polygon area above for thin strips smaller than a grid cell.
    for(let row=Math.max(0,Math.ceil((lo+1)*gridHeight/2-.5));row<gridHeight && row+.5<(hi+1)*gridHeight/2;row++){
      const y=2*(row+.5)/gridHeight-1;
      let left=1,right=-1;
      for(let i=0;i<n;i++){
        const a=src[i],b=src[(i+1)%n];
        if((a.y>y)===(b.y>y))continue;
        const x=a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y);
        left=Math.min(left,x);right=Math.max(right,x);
      }
      for(let col=Math.max(0,Math.ceil((left+1)*gridWidth/2-.5));col<gridWidth&&col+.5<(right+1)*gridWidth/2;col++){
        const k=row*gridWidth+col;if(!grid[k]){grid[k]=1;coveredCells++;}
      }
    }
  }
  const corner=new THREE.Vector3();
  function occluded(box:THREE.Box3,near:number){
    if(!Number.isFinite(near))return false;
    const plane=frustum.planes[5];
    // THREE's near plane is inward facing. Its minimum over this box keeps
    // every blocker behind the near clip even with an off-centre projection.
    const {min,max}=box,{normal}=plane;
    corner.set(normal.x>=0?min.x:max.x,normal.y>=0?min.y:max.y,normal.z>=0?min.z:max.z);
    const distance=plane.distanceToPoint(corner);
    return distance>0 && blocked(eye,box,(near+.02)/(distance+near));
  }
  function measure(camera:THREE.Camera,viewport:CreekViewport){
    camera.updateWorldMatrix(true,false);
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(previous.equals(vp)&&w===viewport.width&&h===viewport.height&&revision)return;
    previous.copy(vp);w=viewport.width;h=viewport.height;revision++;
    frustum.setFromProjectionMatrix(vp,camera.coordinateSystem,camera.reversedDepth);
    eye.setFromMatrixPosition(camera.matrixWorld);
    near=camera instanceof THREE.PerspectiveCamera?camera.near:Infinity;
    effects.length=0;
    grid.fill(0);counts.fill(0);coveredCells=blockedPatches=0;mirror=undefined;
    for(const section of sections.values()){
      section.area=0;section.exposed=false;section.rect=emptyRect();
      if(frustum.intersectsBox(section.box)){
        for(const patch of section.patches.values()){
          if(!frustum.intersectsBox(patch.box))continue;
          if(occluded(patch.box,near)){blockedPatches++;continue;}
          for(const face of patch.faces)project(face,section);
        }
      }
      const {minX,minY,maxX,maxY}=section.rect;
      section.area=Math.min(1,section.area);
      section.width=section.area*w*h/Math.max(1,(maxX-minX)*w*.5,(maxY-minY)*h*.5);
      const next=creekTier(section.tier,section.exposed,section.area,section.width);
      if(next!==section.tier){section.tier=next;changes++;}
      counts[next]++;
      if(next>=2 && section.reach===0)effects.push(section);
      if(next===3){
        mirror??=emptyRect();include(mirror,minX,minY);include(mirror,maxX,maxY);
      }
    }
  }
  const tier=(reach:number,section:number):WaterTier=>sections.get(keyOf(reach,section))?.tier??0;
  function effectTier(box:THREE.Box3):WaterTier{
    if(!frustum.intersectsBox(box)||occluded(box,near))return 0;
    let result:WaterTier=0;
    for(const section of effects){
      if(section.tier>result && section.box.intersectsBox(box))result=section.tier;
    }
    return result;
  }
  return {measure,tier,effectTier,terrainOccluded:blocked,mirror:()=>mirror,changes:()=>changes,
    visible:()=>counts[0]!==sections.size,hasFoam:()=>counts[2]+counts[3]>0,
    stats:()=>({tiers:{W0:counts[0],W1:counts[1],W2:counts[2],W3:counts[3]},
      changes,revision,blockedPatches,coverage:coveredCells/grid.length,mirror,
      sections:[...sections.values()].map(s=>({id:s.id,tier:s.tier,area:s.area,width:s.width}))})};
}
