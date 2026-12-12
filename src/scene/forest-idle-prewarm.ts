import * as THREE from 'three';
import {OVERLOOK} from '../content/camera.ts';
import {FOREST_IDLE as I, FOREST_VIEW as V} from '../content/forest-detail.ts';
import {CAMERA} from '../content/world.ts';
import type {Tree} from '../world/layout.ts';
import {heightAt} from '../world/surface.ts';
import {updateNavigationForecast} from './camera-forecast.ts';
import type {FrameWorkQueue} from './frame-work-queue.ts';

type Cell={bounds:THREE.Box3;entries:readonly {tree:Tree;matrix:THREE.Matrix4;bounds:THREE.Sphere}[]};
export type IdleFrame={active:boolean;compact:boolean;elapsedMs:number;frameMs:number};
type Candidates=(compact:boolean)=>Generator<string|null>;

/** Only visited in a granted frame tail. Scan cells in the same orbit as a
 * modest pull-back, then an overlook. At altitude prioritise the return.
 * Nothing here changes current culling, draw tiers, camera or shadow demand. */
export function* forestIdleCandidates(camera:THREE.Camera,player:{x:number;z:number},cells:ReadonlyMap<string,Cell>,compact:boolean){
  if(!(camera instanceof THREE.PerspectiveCamera))return;
  const {x,z}=player,target={x,y:heightAt(x,z)+CAMERA.focusHeight,z};
  const m=camera.matrixWorld.elements,yaw=Math.atan2(m[8],m[10]);
  const pulled=Math.hypot(m[12]-x,m[13]-target.y,m[14]-z)>OVERLOOK.distance*.5;
  const first=pulled?{...CAMERA,yaw}:{yaw,distance:OVERLOOK.distance*.5,elevation:OVERLOOK.enterElevation,zoom:CAMERA.zoom};
  const alternative={yaw,distance:OVERLOOK.distance,elevation:OVERLOOK.maxElevation,zoom:CAMERA.zoom};
  const view=new THREE.PerspectiveCamera(),projection=new THREE.Matrix4(),sphere=new THREE.Sphere();
  for(const pose of [first,alternative]){
    // A speculative extent does not need a full terrain ray march. Current and
    // moving-camera forecasts still resolve terrain before choosing a tier.
    updateNavigationForecast(view,camera,pose,target,compact,false);
    const cone=new THREE.Frustum().setFromProjectionMatrix(projection.multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse),view.coordinateSystem,view.reversedDepth);
    yield null; // Projection work and rejected cells count against the slice.
    for(const cell of cells.values()){
      if(!cone.intersectsBox(cell.bounds)){yield null;continue;}
      for(const t of cell.entries)yield cone.intersectsSphere(sphere.copy(t.bounds).applyMatrix4(t.matrix))?t.tree.id:null;
    }
  }
}

/** Optional and synchronous. The host has already drawn this frame. No timer,
 * extra RAF, GPU upload or pending work can keep a paused scene alive. */
export function createForestIdlePrewarm(queue:FrameWorkQueue){
  let scan:ReturnType<Candidates>|undefined,settled=false,compact=false,backoff=false;
  let epoch=1,quiet=0,windowAge=0,spent=0,slices=0,overruns=0,cancelled=0,admitted=0,visited=0;
  function cancel(){
    if(scan)cancelled++;
    if(quiet||scan||settled)epoch++;
    quiet=0;scan=undefined;settled=false;
  }
  return {
    get epoch(){return epoch;},
    cancel,
    afterFrame(frame:IdleFrame,source:Candidates|undefined,room:number,prepare:(id:string)=>boolean){
      const {active,frameMs,elapsedMs}=frame;
      if(frameMs>0&&Number.isFinite(frameMs))windowAge+=frameMs;
      if(windowAge>=I.windowMs){windowAge=0;spent=0;backoff=false;}
      if(compact!==frame.compact){compact=frame.compact;cancel();}
      const headroom=Math.min(frameMs,1000/60)-elapsedMs-I.reserveMs;
      if(!active||!source||!(frameMs>0&&frameMs<=I.maxFrameMs&&elapsedMs>=0&&headroom>0)){
        cancel();return;
      }
      quiet=Math.min(quiet+1,I.quietFrames);
      if(quiet<I.quietFrames||settled||room<=0||backoff)return;
      const policy=compact?I.compact:I.desktop;
      const allowance=Math.min(headroom,policy.sliceMs,policy.windowBudgetMs-spent);
      if(allowance<I.minSliceMs)return;
      const ms=queue.tryIdleStep(allowance,hasTime=>{
        scan??=source(compact);
        let added=0;
        for(let n=0;n<policy.probes&&added<Math.min(room,V.prefetchStep)&&hasTime();n++){
          const candidate=scan.next();
          if(candidate.done){settled=true;scan=undefined;break;}
          visited++;
          if(candidate.value&&prepare(candidate.value)){added++;admitted++;}
        }
      });
      if(ms===undefined)return;
      spent+=ms;slices++;
      if(ms>allowance){overruns++;backoff=true;}
    },
    stats:()=>({quiet,settled,slices,visited,admitted,cancelled,overruns,backoff,windowSpentMs:spent}),
  };
}
