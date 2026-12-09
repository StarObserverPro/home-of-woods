import * as THREE from 'three';
import {FOREST_CROWN_LOD} from '../content/forest-detail.ts';
import {treeSolidShadowVertexCount} from './tree-shadow-range.ts';
import type {ForestViewPlan} from './forest-view-plan.ts';

export type ForestCrownLodTemplates = {
  near:THREE.BufferGeometry;
  coarse:THREE.BufferGeometry;
  /** The union is independent of the current tier and includes the whole tree. */
  bounds:THREE.Sphere;
};
type Batch = {mesh:THREE.InstancedMesh;crownLod?:ForestCrownLodTemplates};
const triangles=(geometry:THREE.BufferGeometry)=>(geometry.index?.count??geometry.getAttribute('position').count)/3;

/** Keep every exact near wood vertex; only the distant crown replaces detail. */
export function createSceneryCrownLodGeometry(near:THREE.BufferGeometry,distant:THREE.BufferGeometry) {
  const solid=treeSolidShadowVertexCount(near),distantSolid=treeSolidShadowVertexCount(distant);
  if(solid===undefined||distantSolid===undefined)throw new Error('Crown LOD requires packed tree wood and crown');
  const crownCount=distant.getAttribute('position').count-distantSolid;
  const geometry=new THREE.BufferGeometry();
  for(const [name,attribute] of Object.entries(near.attributes)){
    if(attribute instanceof THREE.InterleavedBufferAttribute)throw new Error('Crown LOD requires plain packed attributes');
    const values=new Float32Array((solid+crownCount)*attribute.itemSize);
    values.set(attribute.array.subarray(0,solid*attribute.itemSize));
    const coarse=distant.getAttribute(name);
    if(coarse){
      if(coarse instanceof THREE.InterleavedBufferAttribute||coarse.itemSize!==attribute.itemSize)
        throw new Error(`Mismatched crown LOD attribute: ${name}`);
      values.set(coarse.array.subarray(distantSolid*coarse.itemSize),solid*attribute.itemSize);
    }else if(name==='uv')values.fill(.96,solid*attribute.itemSize);
    else if(name!=='barkWeight')throw new Error(`Missing crown LOD attribute: ${name}`);
    geometry.setAttribute(name,new THREE.Float32BufferAttribute(values,attribute.itemSize,attribute.normalized));
  }
  geometry.userData.treeSolidShadowVertexCount=solid;
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return geometry;
}

/** No new meshes, draw calls, instance writes, material variants or frame jobs. */
export function createForestCrownLod(batches:readonly Batch[],enabled=true) {
  const entries=batches.flatMap(batch=>batch.crownLod?[{...batch,lod:batch.crownLod,coarse:false,maxPixels:Infinity}]:[]);
  let switches=0,updates=0,disposed=false;
  return {
    update(plan:ForestViewPlan) {
      if(disposed)return false;
      let changed=false;updates++;
      for(const entry of entries){
        const demand=plan.crownDemand.get(entry.mesh);
        // Missing viewport/plan data keeps the fully detailed path intact.
        entry.maxPixels=demand?.maxProjectedPixels??Infinity;
        const coarse=enabled&&(entry.coarse?entry.maxPixels<FOREST_CROWN_LOD.detailAbovePixels:
          entry.maxPixels<FOREST_CROWN_LOD.coarseBelowPixels);
        if(coarse===entry.coarse)continue;
        entry.coarse=coarse;entry.mesh.geometry=coarse?entry.lod.coarse:entry.lod.near;
        switches++;changed=true;
      }
      return changed;
    },
    stats(){
      let nearBatches=0,coarseBatches=0,nearInstances=0,coarseInstances=0,submittedTriangles=0,allNearTriangles=0;
      for(const entry of entries){
        const count=entry.mesh.visible?entry.mesh.count:0;
        if(entry.coarse){coarseBatches++;coarseInstances+=count;}else{nearBatches++;nearInstances+=count;}
        submittedTriangles+=count*triangles(entry.mesh.geometry);allNearTriangles+=count*triangles(entry.lod.near);
      }
      return {policy:'whole-scenic-batch; exact-near-wood; projected-crown-detail',enabled,
        ...FOREST_CROWN_LOD,batches:entries.length,nearBatches,coarseBatches,nearInstances,coarseInstances,
        geometryCapacityTriangles:submittedTriangles,allNearGeometryCapacityTriangles:allNearTriangles,
        savedGeometryCapacityTriangles:allNearTriangles-submittedTriangles,switches,updates,
        submittedBatches:entries.filter(entry=>entry.mesh.visible&&entry.mesh.count>0).length,
        tiers:entries.map(entry=>({batch:entry.mesh.name,tier:entry.coarse?'coarse':'near',instances:entry.mesh.count,
          maxProjectedPixels:Number.isFinite(entry.maxPixels)?Math.round(entry.maxPixels*100)/100:null}))};
    },
    dispose(){if(disposed)return;disposed=true;entries.length=0;},
  };
}
