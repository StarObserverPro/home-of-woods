import * as THREE from 'three';
import {heightAt} from '../world/surface.ts';
import {treeScaleFactor} from '../domain/forestry.ts';
import type {GameState} from '../domain/state.ts';
import type {Tree} from '../world/layout.ts';
import type {ForestCrownLodTemplates} from './forest-crown-lod.ts';

type ForestBatch={mesh:THREE.InstancedMesh;members:readonly Tree[];crownLod?:ForestCrownLodTemplates};
type Viewport={width:number;height:number};
const projectedAxisRange=(center:number,depth:number,radius:number)=>{
  const a=(center-radius)/(depth-radius),b=(center-radius)/(depth+radius);
  const c=(center+radius)/(depth-radius),d=(center+radius)/(depth+radius);
  return Math.max(a,b,c,d)-Math.min(a,b,c,d);
};
export type ForestViewInput={
  camera:THREE.Camera;
  state?:GameState;
  /** Actual rig projections along a bounded lookahead, including intermediate turns. */
  forecastCameras?:readonly THREE.Camera[];
  /** The current solid-shadow camera, after sun.shadow.updateMatrices(sun). */
  shadowCamera?:THREE.Camera;
  /** Horizontal planar reflection: reflect the world sphere, not a stale mirror camera. */
  mirrorY?:number;
  /** World-space safety margin around the complete transformed tree bounds. */
  guard?:number;
  /** Actual CSS viewport dimensions, independent of rendering DPR. */
  viewport?:Viewport;
};

/** Project the camera-space enclosing cube; this remains conservative off axis. */
export function projectedTreeDiameter(sphere:THREE.Sphere,camera:THREE.Camera,viewport:Viewport,scratch=new THREE.Vector3()) {
  if(!(viewport.width>0&&viewport.height>0&&Number.isFinite(viewport.width+viewport.height)))return Infinity;
  scratch.copy(sphere.center).applyMatrix4(camera.matrixWorldInverse);
  const p=camera.projectionMatrix.elements,r=sphere.radius,depth=-scratch.z;
  if((camera as THREE.OrthographicCamera).isOrthographicCamera)
    return r*Math.max(Math.abs(p[0])*viewport.width,Math.abs(p[5])*viewport.height);
  if(depth<=r)return Infinity;
  return Math.max(projectedAxisRange(scratch.x,depth,r)*Math.abs(p[0])*viewport.width,
    projectedAxisRange(scratch.y,depth,r)*Math.abs(p[5])*viewport.height)*.5;
}

/** Visibility and crown detail affect presenters only; the roster stays fixed. */
export function createForestViewPlanner(batches:readonly ForestBatch[]) {
  const transform=new THREE.Object3D(),world=new THREE.Matrix4(),sphere=new THREE.Sphere(),mirror=new THREE.Sphere(),growth=new THREE.Vector3();
  const shape=new THREE.Sphere(),reflectedShape=new THREE.Sphere(),projectionPoint=new THREE.Vector3();
  const entries=batches.flatMap(batch=>{
    if(!batch.mesh.geometry.boundingSphere)batch.mesh.geometry.computeBoundingSphere();
    return batch.members.map(tree=>{
      // Same transform as streamed-forest.writeTree, including terrain height,
      // authored rotation and scale. A stem point cannot stand in for a crown.
      transform.position.set(tree.x,heightAt(tree.x,tree.z),tree.z);
      transform.rotation.set(0,tree.variant*Math.PI*2,0);transform.scale.setScalar(tree.scale);transform.updateMatrix();
      return {tree,mesh:batch.mesh,crownLod:batch.crownLod,
        local:(batch.crownLod?.bounds??batch.mesh.geometry.boundingSphere!).clone(),matrix:transform.matrix.clone()};
    });
  });
  const projection=new THREE.Matrix4();
  function frustum(camera:THREE.Camera) {
    // The owner commits camera projection/pose before asking for a plan. Only
    // refresh world matrices here; do not invent a different camera trajectory.
    camera.updateWorldMatrix(true,false);
    return new THREE.Frustum().setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth);
  }
  return {
    plan(input:ForestViewInput) {
      const guard=Number.isFinite(input.guard)?Math.max(0,input.guard!):5;
      const current=frustum(input.camera),future=(input.forecastCameras??[]).map(frustum);
      const shadow=input.shadowCamera?frustum(input.shadowCamera):undefined,hasMirror=Number.isFinite(input.mirrorY);
      const currentIDs=new Set<string>(),wantedIDs=new Set<string>();
      const crownDemand=new Map<THREE.InstancedMesh,{maxProjectedPixels:number;visibleTrees:number}>();
      for(const batch of batches)if(batch.crownLod)crownDemand.set(batch.mesh,{maxProjectedPixels:input.viewport?0:Infinity,visibleTrees:0});
      let directCount=0,reflectionCount=0,shadowCount=0;
      for(const batch of batches)batch.mesh.updateWorldMatrix(true,false);
      for(const entry of entries){
        const {tree}=entry,life=input.state?.forestry.slots[tree.id];
        if(tree.role!=='scenery'&&(life?.status==='falling'||life?.status==='stump'))continue;
        const factor=input.state?treeScaleFactor(life,input.state.time):1;
        world.copy(entry.matrix).scale(growth.setScalar(factor)).premultiply(entry.mesh.matrixWorld);
        shape.copy(entry.local).applyMatrix4(world);sphere.copy(shape);sphere.radius+=guard;
        if(hasMirror){mirror.copy(sphere);mirror.center.y=2*input.mirrorY!-sphere.center.y;
          reflectedShape.copy(shape);reflectedShape.center.y=2*input.mirrorY!-shape.center.y;}
        const direct=current.intersectsSphere(sphere),reflected=hasMirror&&current.intersectsSphere(mirror);
        const casts=!!shadow&&entry.mesh.castShadow&&shadow.intersectsSphere(sphere);
        if(entry.crownLod&&input.viewport){
          const demand=crownDemand.get(entry.mesh)!;let seen=false;
          const include=(camera:THREE.Camera,view:THREE.Frustum)=>{
            if(view.intersectsSphere(sphere)){seen=true;demand.maxProjectedPixels=Math.max(demand.maxProjectedPixels,
              projectedTreeDiameter(shape,camera,input.viewport!,projectionPoint));}
            if(hasMirror&&view.intersectsSphere(mirror)){seen=true;demand.maxProjectedPixels=Math.max(demand.maxProjectedPixels,
              projectedTreeDiameter(reflectedShape,camera,input.viewport!,projectionPoint));}
          };
          include(input.camera,current);
          for(let i=0;i<future.length;i++)include(input.forecastCameras![i],future[i]);
          if(seen)demand.visibleTrees++;
        }
        if(direct)directCount++;if(reflected)reflectionCount++;if(casts)shadowCount++;
        if(direct||reflected||casts){currentIDs.add(tree.id);wantedIDs.add(tree.id);continue;}
        for(const view of future)if(view.intersectsSphere(sphere)||hasMirror&&view.intersectsSphere(mirror)){wantedIDs.add(tree.id);break;}
      }
      return {currentIDs,wantedIDs,crownDemand,stats:{sourceCount:entries.length,current:currentIDs.size,wanted:wantedIDs.size,
        forecastOnly:wantedIDs.size-currentIDs.size,direct:directCount,reflection:reflectionCount,shadow:shadowCount,guard}};
    },
  };
}

export type ForestViewPlan=ReturnType<ReturnType<typeof createForestViewPlanner>['plan']>;
