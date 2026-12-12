import * as THREE from 'three';
import type {ExpeditionRoute} from '../content/forest-expedition.ts';
import {expeditionHeightAt,expeditionVertexHeight,expeditionWaterAt} from '../world/forest-expedition.ts';
import type {ExpeditionLayout} from '../world/forest-expedition.ts';
import {createExpeditionGroundMaterial} from './ground-material.ts';
import {finishTerrain,terrainSteps} from './expedition-terrain.ts';
import type {Resources} from './resources.ts';

/** The way back to camp is painted only. The play area, paths and anchors
 * owned by the expedition remain unchanged. */
export function expeditionApproach(current:ExpeditionLayout):ExpeditionRoute {
  const {x,z}=current.spawn,side=current.id==='mixed'?-1:1;
  return {id:current.id+'-approach',name:'回营小径',halfWidth:1.65,loop:false,
    points:[{x,z},{x:x-3*side,z:z+11},{x:x-1*side,z:z+21},{x:x+11*side,z:z+39},
      {x:x+15*side,z:z+53},{x:x+8*side,z:z+74},{x:x+12*side,z:z+92},{x:x+35*side,z:z+124}]};
}

// Match the full resolution border, then coarsen the relief into the fog.
// The stream stays in the central 2u columns even on the most distant rows.
const skirt=[...Array(6).fill(2),...Array(6).fill(3),...Array(10).fill(6),...Array(10).fill(12)] as number[];
function extendAxis(min:number,max:number,step:number,count:number){
  const axis=Array.from({length:count},(_,i)=>min+i*step);
  for(const pitch of skirt){min-=pitch;max+=pitch;axis.unshift(min);axis.push(max);}
  return axis;
}
function cell(axis:number[],value:number){
  let a=0,b=axis.length-1;
  while(a+1<b){
    const mid=(a+b)>>1;
    if(axis[mid]>value)b=mid;else a=mid;
  }
  return a;
}

export function* expeditionApronSteps(current:ExpeditionLayout,core:THREE.BufferGeometry) {
  const {bounds,grid,definition,id}=current;
  const {minX,minZ,maxX,maxZ}=bounds;
  const xs=extendAxis(minX,maxX,grid.step,grid.columns),zs=extendAxis(minZ,maxZ,grid.step,grid.rows);
  const cols=xs.length,rows=zs.length;
  const vertices=rows*cols-(grid.columns-2)*(grid.rows-2);
  const cells=(rows-1)*(cols-1)-(grid.columns-1)*(grid.rows-1);
  const positions=new Float32Array(vertices*3),indices=new Uint16Array(cells*6);
  const offsets=new Int32Array(cols*rows);
  const seam:{outer:number;inner:number}[]=[];
  const waterAt=(z:number)=>expeditionWaterAt(id,z,true);
  const phase=definition.seed%31/7,{relief}=definition.terrain;
  let v=0,k=0;
  for(let row=0;row<rows;row++){
    if(row%2===0)yield;
    const z=zs[row],water=waterAt(z);
    for(let col=0;col<cols;col++){
      const x=xs[col],over=Math.max(minX-x,x-maxX,minZ-z,z-maxZ);
      if(over<0)continue;
      const i=row*cols+col;
      offsets[i]=v;
      if(over===0){
        const inner=(row-skirt.length)*grid.columns+col-skirt.length;
        positions.set(grid.positions.subarray(3*inner,3*inner+3),3*v);
        seam.push({outer:v,inner});
      }else{
        // Continue the original mountain slope and the channel bed. Broad
        // diagonal folds build up away from the rim, sparing the watercourse.
        const bank=THREE.MathUtils.smoothstep(Math.abs(x-water.x),definition.stream.bankWidth,22);
        const blend=THREE.MathUtils.smoothstep(over,0,62)*bank;
        const folds=1.2+Math.sin(x*.048+z*.021+phase)*Math.cos(z*.036-phase)
          +.86*Math.cos(x*.013-z*.039+phase)+.33*Math.sin(x*.092+z*.064);
        const y=expeditionVertexHeight(id,x,z,water)+blend*folds*relief;
        positions.set([x,y,z],3*v);
      }
      v++;
      if(!col||!row||x>minX&&x<=maxX&&z>minZ&&z<=maxZ)continue;
      const a=offsets[i-cols-1],b=offsets[i-cols],c=offsets[i-1],d=offsets[i];
      indices.set([a,c,b,b,c,d],k);k+=6;
    }
  }
  const geometry=yield* terrainSteps(current,{positions,indices},waterAt);
  for(const key of ['normal','color','groundLandform']){
    const target=geometry.getAttribute(key) as THREE.BufferAttribute;
    const source=core.getAttribute(key) as THREE.BufferAttribute;
    for(const {outer,inner} of seam)target.copyAt(outer,source,inner);
  }
  function heightAt(x:number,z:number){
    if(x>=minX&&x<=maxX&&z>=minZ&&z<=maxZ)return expeditionHeightAt(id,x,z);
    const col=cell(xs,x),row=cell(zs,z);
    const u=THREE.MathUtils.clamp((x-xs[col])/(xs[col+1]-xs[col]),0,1);
    const w=THREE.MathUtils.clamp((z-zs[row])/(zs[row+1]-zs[row]),0,1);
    const i=row*cols+col;
    const a=positions[3*offsets[i]+1],b=positions[3*offsets[i+1]+1];
    const c=positions[3*offsets[i+cols]+1],d=positions[3*offsets[i+cols+1]+1];
    return u+w<=1?a+(b-a)*u+(c-a)*w:d+(c-d)*(1-u)+(b-d)*(1-w);
  }
  return {geometry,heightAt,waterAt,trail:expeditionApproach(current),edgeVertices:seam.length,startZ:zs[0],endZ:zs[rows-1]};
}
export type ExpeditionApronData=ReturnType<typeof expeditionApronSteps> extends Generator<void,infer T>?T:never;

export function expeditionStreamMaterial(resources:Resources,current:ExpeditionLayout) {
  return resources.own(new THREE.MeshStandardMaterial({
    color:current.definition.palette.water,roughness:.32,metalness:.05,side:THREE.DoubleSide,
  }));
}

/** The same channel width, grade and water material meet both terminal
 * cross sections. There is no triangle between the two disjoint strips. */
function streamGeometry(current:ExpeditionLayout,apron:ExpeditionApronData){
  const points:number[]=[],indices:number[]=[];
  const {halfWidth,points:center}=current.water[0];
  const spacing=center[1].z-center[0].z;
  for(const [start,end] of [[apron.startZ,current.bounds.minZ],[current.bounds.maxZ,apron.endZ]]){
    for(let z=start;z<=end;z+=spacing){
      const {x,y}=apron.waterAt(z),i=points.length/3;
      points.push(x-halfWidth,y,z,x+halfWidth,y,z);
      if(z>start)indices.push(i-2,i,i-1,i-1,i,i+1);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return geometry;
}

export function createExpeditionApron(resources:Resources,current:ExpeditionLayout,terrain?:THREE.Mesh,
  prepared?:ExpeditionApronData,stream=expeditionStreamMaterial(resources,current)) {
  const data=prepared??finishTerrain(expeditionApronSteps(current,
    terrain?.geometry??resources.own(finishTerrain(terrainSteps(current)))));
  const trail=data.trail;
  const material=terrain?.material??createExpeditionGroundMaterial(resources,{...current,routes:[...current.routes,trail]});
  const group=new THREE.Group(),soil=new THREE.Mesh(resources.own(data.geometry),material);
  const water=new THREE.Mesh(resources.own(streamGeometry(current,data)),stream);
  group.name='expedition-horizon';soil.name='expedition-outer-slopes';water.name='expedition-creek-extension';
  group.add(soil,water);
  return {group,trail,heightAt:data.heightAt,waterAt:data.waterAt,stats:()=>({
    radius:data.endZ,edgeVertices:data.edgeVertices,vertices:data.geometry.getAttribute('position').count,
    triangles:data.geometry.index!.count/3,waterTriangles:water.geometry.index!.count/3,prewarmed:!!prepared,
  })};
}
