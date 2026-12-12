import {unpackStandPlan} from './stand-plan.ts';
import {unpackMountains} from './mountain-bake.ts';
import type {StandRoster} from './stand-plan.ts';

declare const __HOW_TRAIL_ASSETS__:Partial<Record<import('../content/forest-expedition.ts').ExpeditionId,string>>;
declare const __HOW_TRAIL_LIGHT__:typeof __HOW_TRAIL_ASSETS__;
declare const __HOW_STAND_ASSET__:string;
declare const __HOW_RIDGE_ASSET__:string;

/** Optional, overlapped with model loading. Never wait on this fetch for
 * the first frame, and never replace a forest that is already on screen. */
export function preloadStandPlan(trees:StandRoster,signal?:AbortSignal,
  url=typeof __HOW_STAND_ASSET__==='string'?import.meta.env.BASE_URL+__HOW_STAND_ASSET__:undefined){
  return preloadBake(url,signal,buffer=>unpackStandPlan(buffer,trees));
}

export function preloadMountains(signal?:AbortSignal,
  url=typeof __HOW_RIDGE_ASSET__==='string'?import.meta.env.BASE_URL+__HOW_RIDGE_ASSET__:undefined){
  return preloadBake(url,signal,unpackMountains,batch=>batch.forEach(g=>g.dispose()));
}

export function preloadTrailNavigation(id:import('../content/forest-expedition.ts').ExpeditionId,signal?:AbortSignal){
  const file=typeof __HOW_TRAIL_ASSETS__==='object'?__HOW_TRAIL_ASSETS__[id]:undefined;
  return preloadBake(file?import.meta.env.BASE_URL+file:undefined,signal,bytes=>bytes);
}

export function preloadTrailLight(id:import('../content/forest-expedition.ts').ExpeditionId,signal?:AbortSignal){
  const file=typeof __HOW_TRAIL_LIGHT__==='object'?__HOW_TRAIL_LIGHT__[id]:undefined;
  return preloadBake(file?import.meta.env.BASE_URL+file:undefined,signal,bytes=>bytes);
}

function preloadBake<T>(url:string|undefined,signal:AbortSignal|undefined,decode:(buffer:ArrayBuffer)=>T|undefined,
  release?:(result:T)=>void){
  let ready:T|undefined;
  const stop=new AbortController();
  const cancel=()=>{stop.abort();signal?.removeEventListener('abort',cancel);if(ready!==undefined)release?.(ready);ready=undefined;};
  async function load(path:string){
    try{
      const response=await fetch(path,{signal:stop.signal,priority:'low'});
      if(!response.ok||!response.body||stop.signal.aborted)return;
      const buffer=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      if(!stop.signal.aborted)ready=decode(buffer);
    }catch{
      // A missing, stale, cancelled or invalid optional bake uses the procedural fallback.
    }
  }
  let settled:Promise<void>|undefined;
  if(url&&!signal?.aborted&&typeof DecompressionStream==='function'){
    signal?.addEventListener('abort',cancel,{once:true});
    settled=load(url);
  }
  return {
    take(){const result=ready;ready=undefined;cancel();return result;},
    cancel,settled,
  };
}
