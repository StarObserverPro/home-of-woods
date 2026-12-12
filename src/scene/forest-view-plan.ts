import * as THREE from 'three';
import {FOREGROUND_BOUGHS} from '../content/foreground-boughs.ts';
import {WORLD_STREAMING} from '../content/regions.ts';
import {FOREST_VIEW as V} from '../content/forest-detail.ts';
import {chunkKey} from '../world/regions.ts';
import {forestIdleCandidates} from './forest-idle-prewarm.ts';
import {createForestLayers} from './forest-depth-layers.ts';
import {heightAt} from '../world/surface.ts';
import {treeScaleFactor} from '../domain/forestry.ts';
import type {GameState} from '../domain/state.ts';
import type {Tree} from '../world/layout.ts';
import type {ForestCrownLodTemplates} from './forest-crown-lod.ts';

type ForestBatch={mesh:THREE.InstancedMesh;members:readonly Tree[];crownLod?:ForestCrownLodTemplates;fullGeometry?:THREE.BufferGeometry};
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
  mirrorBounds?:{minX:number;minY:number;maxX:number;maxY:number};
  terrainOccluded?:(eye:THREE.Vector3,box:THREE.Box3,nearFraction:number)=>boolean;
  forecastGuard?:number;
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

/** The same tree can have independent main, shadow, mirror and future demand. */
export function createForestViewPlanner(batches:readonly ForestBatch[]) {
  const transform=new THREE.Object3D(),world=new THREE.Matrix4(),growth=new THREE.Vector3(),root=new THREE.Vector3();
  const shape=new THREE.Sphere(),sphere=new THREE.Sphere(),mirror=new THREE.Sphere(),point=new THREE.Vector3();
  const box=new THREE.Box3(),eye=new THREE.Vector3(),projection=new THREE.Matrix4(),identity=new THREE.Matrix4();
  const entries=batches.flatMap(batch=>{
    const geometry=batch.fullGeometry??batch.mesh.geometry;
    if(!geometry.boundingSphere)geometry.computeBoundingSphere();
    if(!geometry.boundingBox)geometry.computeBoundingBox();
    if(!batch.mesh.geometry.boundingSphere)batch.mesh.geometry.computeBoundingSphere();
    const bounds=(batch.crownLod?.bounds??batch.mesh.geometry.boundingSphere!).clone().union(geometry.boundingSphere!);
    const size=geometry.boundingBox!.getSize(new THREE.Vector3());
    // The enclosing sphere remains authoritative for culling. At a high
    // angle a tall trunk exaggerates the screen area of a narrow conifer.
    // At full tilt a narrow crown carries most of the weight in log space.
    const radius=Math.max(size.x,size.z)*.5;
    const spanWeight=Math.pow(Math.min(1,Math.max(.3,radius/Math.max(.01,bounds.radius))),.80);
    return batch.members.map(tree=>{
      transform.position.set(tree.x,heightAt(tree.x,tree.z),tree.z);
      transform.rotation.set(0,tree.variant*Math.PI*2,0);transform.scale.setScalar(tree.scale);transform.updateMatrix();
      return {tree,batch,bounds,matrix:transform.matrix.clone(),radius,spanWeight};
    });
  });
  const cells=new Map<string,{bounds:THREE.Box3;entries:typeof entries}>();
  for(const item of entries){
    const key=chunkKey(item.tree);
    let cell=cells.get(key);
    if(!cell){cell={bounds:new THREE.Box3(),entries:[]};cells.set(key,cell);}
    cell.entries.push(item);
    // Include the root as well as the full size so every regrowth scale fits.
    cell.bounds.expandByPoint(root.setFromMatrixPosition(item.matrix));
    cell.bounds.union(shape.copy(item.bounds).applyMatrix4(item.matrix).getBoundingBox(box));
  }
  function frustum(camera:THREE.Camera) {
    camera.updateWorldMatrix(true,false);
    return new THREE.Frustum().setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth);
  }
  function meetsWater(camera:THREE.Camera,bounds:ForestViewInput['mirrorBounds']){
    if(!bounds)return true;
    point.copy(mirror.center).applyMatrix4(camera.matrixWorldInverse);
    const d=-point.z,r=mirror.radius;
    if(d<=r)return true;
    const p=camera.projectionMatrix.elements;
    const w=projectedAxisRange(point.x,d,r)*Math.abs(p[0])+V.mirrorGuardNdc;
    const h=projectedAxisRange(point.y,d,r)*Math.abs(p[5])+V.mirrorGuardNdc;
    point.applyMatrix4(camera.projectionMatrix);
    return point.x+w>=bounds.minX&&point.x-w<=bounds.maxX&&point.y+h>=bounds.minY&&point.y-h<=bounds.maxY;
  }
  return {
    plan(input:ForestViewInput) {
      const guard=Number.isFinite(input.guard)?Math.max(0,input.guard!):V.guard;
      const futureGuard=Math.max(guard,input.forecastGuard??guard);
      const {camera,state,viewport}=input,current=frustum(camera),future=(input.forecastCameras??[]).map(frustum);
      const shadow=input.shadowCamera?frustum(input.shadowCamera):undefined,hasMirror=Number.isFinite(input.mirrorY);
      const currentIDs=new Set<string>(),wantedIDs=new Set<string>(),directIDs=new Set<string>(),shadowIDs=new Set<string>(),reflectionIDs=new Set<string>();
      const boughIDs=new Set<string>();
      const pixels=new Map<string,number>(),layers=createForestLayers(camera);
      const crownDemand=new Map<THREE.InstancedMesh,{maxProjectedPixels:number;visibleTrees:number}>();
      let worldFixed=true,visited=0,occluded=0;
      for(const batch of batches){
        batch.mesh.updateWorldMatrix(true,false);
        if(!batch.mesh.matrixWorld.equals(identity))worldFixed=false;
        if(batch.crownLod)crownDemand.set(batch.mesh,{maxProjectedPixels:viewport?0:Infinity,visibleTrees:0});
      }
      eye.setFromMatrixPosition(camera.matrixWorld);
      const near=camera instanceof THREE.PerspectiveCamera?camera.near:Infinity;
      const overhead=THREE.MathUtils.smoothstep(camera.matrixWorld.elements[9],.18,.57);
      for(const cell of cells.values()){
        if(worldFixed){
          box.copy(cell.bounds).expandByScalar(futureGuard);
          if(!current.intersectsBox(box)&&!shadow?.intersectsBox(box)&&!future.some(v=>v.intersectsBox(box))){
            if(!hasMirror)continue;
            const low=box.min.y;box.min.y=2*input.mirrorY!-box.max.y;box.max.y=2*input.mirrorY!-low;
            if(!current.intersectsBox(box)&&!future.some(v=>v.intersectsBox(box)))continue;
          }
        }
        visited++;
        for(const entry of cell.entries){
          const {tree,batch}=entry,id=tree.id,life=state?.forestry.slots[id];
          if(tree.role!=='scenery'&&(life?.status==='falling'||life?.status==='stump'))continue;
          const factor=state?treeScaleFactor(life,state.time):1;
          world.copy(entry.matrix).scale(growth.setScalar(factor));
          if(!worldFixed)world.premultiply(batch.mesh.matrixWorld);
          shape.copy(entry.bounds).applyMatrix4(world);sphere.copy(shape);sphere.radius+=guard;
          if(hasMirror){mirror.copy(sphere);mirror.center.y=2*input.mirrorY!-sphere.center.y;}
          let direct=current.intersectsSphere(sphere);
          if(direct&&input.terrainOccluded&&state?.selected!==id&&state?.forestry.active?.treeId!==id){
            const depth=-point.copy(shape.center).applyMatrix4(camera.matrixWorldInverse).z-sphere.radius;
            if(depth>near&&input.terrainOccluded(eye,sphere.getBoundingBox(box),(near+.02)/depth)){direct=false;occluded++;}
          }
          const reflected=hasMirror&&current.intersectsSphere(mirror)&&meetsWater(camera,input.mirrorBounds);
          const casts=!!shadow&&batch.mesh.castShadow&&shadow.intersectsSphere(sphere);
          if(direct){
            directIDs.add(id);
            // Reuse the chunk + terrain/frustum decisions. This conservative
            // bound contains every scaled crown point, even on a long branch.
            if(eye.distanceToSquared(shape.center)<(shape.radius+FOREGROUND_BOUGHS.limit)**2)boughIDs.add(id);
            const diameter=viewport?projectedTreeDiameter(shape,camera,viewport,point):Infinity;
            // Only the profile test sees this weight. Protected trees and
            // the two near layers retain their unmodified full-size demand.
            pixels.set(id,diameter*(1-overhead*(1-entry.spanWeight)));
            const demand=crownDemand.get(batch.mesh);
            if(demand){demand.maxProjectedPixels=Math.max(diameter,demand.maxProjectedPixels);demand.visibleTrees++;}
            root.setFromMatrixPosition(world);
            if(eye.distanceTo(root)<=WORLD_STREAMING.detailRelease&&(!state||
              Math.hypot(state.player.x-root.x,state.player.z-root.z)<=WORLD_STREAMING.detailLoad))
              layers.add(id,shape,root,entry.radius*tree.scale*factor);
          }
          if(reflected)reflectionIDs.add(id);
          if(casts)shadowIDs.add(id);
          if(direct||reflected||casts){currentIDs.add(id);wantedIDs.add(id);continue;}
          sphere.radius=shape.radius+futureGuard;mirror.radius=sphere.radius;
          for(const view of future)if(view.intersectsSphere(sphere)||hasMirror&&view.intersectsSphere(mirror)){wantedIDs.add(id);break;}
        }
      }
      const {first,second,sectors}=layers.resolve(),fullIDs=new Set([...first,...second]);
      for(const id of [state?.selected,state?.forestry.active?.treeId])if(id&&directIDs.has(id))fullIDs.add(id);
      for(const entry of entries)if(fullIDs.has(entry.tree.id)){
        const demand=crownDemand.get(entry.batch.mesh);if(demand)demand.maxProjectedPixels=Infinity;
      }
      const idleCandidates=worldFixed&&state&&currentIDs.size<entries.length
        ? (compact:boolean)=>forestIdleCandidates(camera,state.player,cells,compact):undefined;
      return {currentIDs,wantedIDs,directIDs,boughIDs,shadowIDs,reflectionIDs,fullIDs,pixels,crownDemand,idleCandidates,
        stats:{sourceCount:entries.length,current:currentIDs.size,wanted:wantedIDs.size,forecastOnly:wantedIDs.size-currentIDs.size,
          direct:directIDs.size,reflection:reflectionIDs.size,shadow:shadowIDs.size,guard,cells:cells.size,visited,occluded,
          layers:{first:[...first],second:[...second],sectors}}};
    },
  };
}
export type ForestViewPlan=ReturnType<ReturnType<typeof createForestViewPlanner>['plan']>;
