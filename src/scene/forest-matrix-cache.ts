import * as THREE from 'three';
import {FRAME_WORK_BUDGET as F} from '../content/frame-budget.ts';
import {createForestIdlePrewarm,type IdleFrame} from './forest-idle-prewarm.ts';
import {FOREST_IDLE as I, FOREST_VIEW as V} from '../content/forest-detail.ts';
import {treeScaleFactor} from '../domain/forestry.ts';
import type {GameState} from '../domain/state.ts';
import {heightAt} from '../world/surface.ts';
import {chunkKey} from '../world/regions.ts';
import type {Tree} from '../world/layout.ts';
import type {FrameWorkQueue} from './frame-work-queue.ts';
import type {ForestViewPlan} from './forest-view-plan.ts';

type Entry={matrix:THREE.Matrix4;generation:number;growth:number;until:number;active:boolean;chunk:string;idleEpoch:number};
const key='forest:prepare-matrices';
/** A predicted matrix belongs to the CPU cache only. Only a real pass can
 * request a copy into an instance attribute. No absolute-time simulation here. */
export function createForestMatrixCache(trees:readonly Tree[],queue:FrameWorkQueue){
  const byId=new Map(trees.map(tree=>[tree.id,tree])),cache=new Map<string,Entry>(),pending=new Set<string>();
  const transform=new THREE.Object3D(),idle=createForestIdlePrewarm(queue);
  let source:ForestViewPlan['idleCandidates'],idleRoom=0,idleHits=0,idlePrepared=0,idleRetained=0;
  let clock=0,epoch=0,hits=0,prepared=0,expired=0,invalidations=0,peak=0,misses=0,cancelled=0;
  let latest:GameState|undefined,slots:GameState['forestry']['slots']|undefined;
  function ensure(id:string,active:boolean,idleEpoch=0){
    const tree=byId.get(id)!,state=latest!,life=state.forestry.slots[id];
    const generation=life?.generation??0,growth=Math.round(treeScaleFactor(life,state.time)*F.growthSteps);
    let entry=cache.get(id);
    if(!entry||entry.generation!==generation||entry.growth!==growth){
      if(entry)invalidations++;
      transform.position.set(tree.x,heightAt(tree.x,tree.z),tree.z);
      transform.rotation.set(0,tree.variant*Math.PI*2,0);transform.scale.setScalar(tree.scale*growth/F.growthSteps);
      transform.updateMatrix();
      entry={matrix:transform.matrix.clone(),generation,growth,until:0,active,idleEpoch,chunk:chunkKey(tree)};
      cache.set(id,entry);if(active)misses++;else if(!idleEpoch)prepared++;
    }else if(active&&!entry.active){
      hits++;if(entry.idleEpoch){idleHits++;entry.idleEpoch=0;}
    }
    entry.active=active;entry.until=clock+V.hotSeconds;
    return entry.matrix;
  }
  function prepareIdleMatrix(id:string){
    if(!latest||!byId.has(id))return false;
    const life=latest.forestry.slots[id],entry=cache.get(id);
    if(life?.status==='falling'||life?.status==='stump'||entry?.active||entry?.idleEpoch===idle.epoch)return false;
    // After a return, a candidate may still be hot. Keep that matrix in the
    // same quota instead of letting it expire immediately after the scan.
    if(entry){
      entry.idleEpoch=idle.epoch;entry.until=clock+V.hotSeconds;idleRetained++;
    }else{
      ensure(id,false,idle.epoch);idlePrepared++;peak=Math.max(peak,cache.size);
    }
    return true;
  }
  function reset(){
    idle.cancel();source=undefined;idleRoom=0;epoch++;queue.cancel(key);pending.clear();cache.clear();latest=undefined;slots=undefined;
  }
  return {
    update(plan:ForestViewPlan,state:GameState,dt:number,compact:boolean){
      if(slots!==state.forestry.slots){reset();slots=state.forestry.slots;}
      latest=state;clock+=Math.max(0,Math.min(.25,dt));
      source=plan.idleCandidates;
      const cold:string[]=[];
      let reserved=0;
      for(const [id,entry] of cache){
        if(plan.currentIDs.has(id))continue;
        const life=slots[id];
        if(life?.status==='stump'||life?.status==='falling'||(life?.generation??0)!==entry.generation){
          cache.delete(id);invalidations++;continue;
        }
        entry.active=false;
        if(plan.wantedIDs.has(id)){entry.until=clock+V.hotSeconds;continue;}
        // Keep a settled alternate view until input resumes. Previous forecasts
        // then age out like normal warm entries, still under the same cap.
        if(entry.idleEpoch===idle.epoch)entry.until=clock+V.hotSeconds;
        if(entry.until<=clock){cache.delete(id);expired++;continue;}
        if(entry.idleEpoch)reserved++;
        cold.push(id);
      }
      const limit=compact?V.compactHotMatrices:V.desktopHotMatrices;
      idleRoom=Math.min(limit-cold.length,(compact?I.compact:I.desktop).matrices-reserved);
      if(cold.length>limit){
        cold.sort((a,b)=>cache.get(a)!.until-cache.get(b)!.until);
        for(let i=0;i<cold.length-limit;i++){cache.delete(cold[i]);expired++;}
      }
      for(const id of pending)if(!plan.wantedIDs.has(id)||plan.currentIDs.has(id)){pending.delete(id);cancelled++;}
      for(const id of plan.currentIDs)ensure(id,true);
      for(const id of plan.wantedIDs)if(!cache.has(id))pending.add(id);
      if(!pending.size)queue.cancel(key);
      else if(!queue.has(key)){
        const generation=epoch;
        queue.enqueue({key,priority:F.priority.prefetch,step(){
          if(generation!==epoch||!latest)return true;
          let n=0;
          for(const id of pending){
            pending.delete(id);const life=latest.forestry.slots[id];
            if(life?.status!=='stump'&&life?.status!=='falling')ensure(id,false);
            if(++n===V.prefetchStep)break;
          }
          peak=Math.max(peak,cache.size);return !pending.size;
        }});
      }
      peak=Math.max(peak,cache.size);
    },
    afterFrame(frame:IdleFrame){
      idle.afterFrame(frame,source,idleRoom,prepareIdleMatrix);
    },
    get:(id:string)=>cache.get(id)?.matrix,
    stats(){
      const chunks=new Set<string>();let hot=0,idleMatrices=0;
      for(const entry of cache.values())if(!entry.active){hot++;if(entry.idleEpoch)idleMatrices++;chunks.add(entry.chunk);}
      return {matrices:cache.size,hot,hotChunks:chunks.size,hotHits:hits,misses,prepared,expired,invalidations,cancelled,
        idle:{...idle.stats(),prepared:idlePrepared,retained:idleRetained,hits:idleHits,matrices:idleMatrices},
        pending:pending.size,peak,bytes:cache.size*128,peakBytes:peak*128,epoch};
    },
    reset,
    dispose(){reset();byId.clear();},
  };
}
