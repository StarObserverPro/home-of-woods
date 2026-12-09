import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const PREFIX='treeSolidShadowVertexCount';

/** Keep the exact coloured triangles, with the solid-shadow wood first. */
export function mergeTreeGeometry(parts:readonly THREE.BufferGeometry[]) {
  const wood:THREE.BufferGeometry[]=[],crown:THREE.BufferGeometry[]=[];
  let solidCount=0;
  for(const part of parts){
    const position=part.getAttribute('position'),weight=part.getAttribute('shadowSolidWeight');
    if(part.index||!position||position.count%3||!weight||weight.itemSize!==1||weight.count!==position.count)
      throw new Error('Tree shadow packing requires non-indexed weighted triangles');
    const solid=weight.count?weight.getX(0):0;
    // Models assigns one exact weight to each source mesh. Do not turn mixed
    // triangles into a hard cutoff: interpolation could make them visible.
    if(solid!==0&&solid!==1)throw new Error('Tree shadow packing requires binary source weights');
    for(let i=1;i<weight.count;i++)if(weight.getX(i)!==solid)throw new Error('Tree shadow packing requires uniform source weights');
    if(solid){wood.push(part);solidCount+=position.count;}else crown.push(part);
  }
  const merged=mergeGeometries([...wood,...crown],false);
  if(!merged)throw new Error('Tree geometry merge failed');
  merged.userData[PREFIX]=solidCount;
  return merged;
}

export function treeSolidShadowVertexCount(geometry:THREE.BufferGeometry):number|undefined {
  const count=geometry.userData[PREFIX],vertices=geometry.getAttribute('position')?.count;
  return !geometry.index&&Number.isInteger(count)&&count>=0&&count%3===0&&count<=vertices?count:undefined;
}

/**
 * WebGLShadowMap calls these hooks synchronously around renderBufferDirect,
 * which reads drawRange after onBeforeShadow. Restore before the previous
 * after-hook, so a caller's own paired range changes keep their semantics.
 * The main and reflection passes retain the complete shared geometry.
 */
export function bindTreeSolidShadowRange(mesh:THREE.Mesh):()=>void {
  const geometry=mesh.geometry,count=treeSolidShadowVertexCount(geometry);
  if(count===undefined)return ()=>{};
  const previousBefore=mesh.onBeforeShadow,previousAfter=mesh.onAfterShadow;
  const pending:Array<{start:number;count:number}>=[];
  let released=false;
  const restore=()=>{
    const range=pending.pop();if(range)geometry.setDrawRange(range.start,range.count);
  };
  const before:THREE.Mesh['onBeforeShadow']=function(this:THREE.Mesh,...args){
    previousBefore.apply(this,args);
    if(released||args[4]!==geometry)return;
    const range={...geometry.drawRange};pending.push(range);
    const start=Math.max(0,range.start),end=Math.min(count,range.start+range.count);
    geometry.setDrawRange(start,Math.max(0,end-start));
  };
  const after:THREE.Mesh['onAfterShadow']=function(this:THREE.Mesh,...args){
    if(args[4]===geometry)restore();
    previousAfter.apply(this,args);
  };
  mesh.onBeforeShadow=before;mesh.onAfterShadow=after;
  return ()=>{
    if(released)return;released=true;
    // Also recover an interrupted depth draw when its owner is released.
    while(pending.length)restore();
    if(mesh.onBeforeShadow===before)mesh.onBeforeShadow=previousBefore;
    if(mesh.onAfterShadow===after)mesh.onAfterShadow=previousAfter;
  };
}
