import {unpackStandPlan} from './stand-plan.ts';
import type {StandPlan,StandRoster} from './stand-plan.ts';

declare const __HOW_STAND_ASSET__:string;

/** Optional, overlapped with model loading. Never wait on this fetch for
 * the first frame, and never replace a forest that is already on screen. */
export function preloadStandPlan(trees:StandRoster,signal?:AbortSignal,
  url=typeof __HOW_STAND_ASSET__==='string'?import.meta.env.BASE_URL+__HOW_STAND_ASSET__:undefined){
  let ready:StandPlan|undefined;
  const stop=new AbortController();
  const cancel=()=>{stop.abort();signal?.removeEventListener('abort',cancel);ready=undefined;};
  async function load(path:string){
    try{
      const response=await fetch(path,{signal:stop.signal,priority:'low'});
      if(!response.ok||!response.body||stop.signal.aborted)return;
      const buffer=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      if(!stop.signal.aborted)ready=unpackStandPlan(buffer,trees);
    }catch{
      // A missing, stale, cancelled or invalid optional bake uses planStands.
    }
  }
  let settled:Promise<void>|undefined;
  if(url&&!signal?.aborted&&typeof DecompressionStream==='function'){
    signal?.addEventListener('abort',cancel,{once:true});
    settled=load(url);
  }
  return {
    take(){const plan=ready;cancel();return plan;},
    cancel,settled,
  };
}
