import {LOG_DRAG, LOG_MOVE_SECONDS} from '../content/carrying.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import type {Point} from '../content/world.ts';
import type {Collider} from '../world/layout.ts';
import {carriedStacks, carryAdditionReason, changeCarrying, groundStacks, approachLoad, timberStocks} from './carrying.ts';
import type {CarryIntent} from './carrying.ts';
import {harvestBatchId} from './harvest.ts';
import {stackKey} from './inventory.ts';
import type {InventoryStack, InventoryState} from './inventory.ts';
import type {GameState} from './state.ts';
import {carryMethod, transportLocation} from './transport-location.ts';

/** Only a walking intent. After pausing or loading, rebuild from the actual ground + carried stacks. */
export type TimberTrip = {
  batchId:string; treeId:string; phase:'collect'|'return'|'unload'; label:string;
  handling:number; bundledHere:boolean;
};
type Present = (before:InventoryState,after:InventoryState,intent:CarryIntent,point:Point)=>void;
export function beginTimberTrip(state:GameState,batchId:string):TimberTrip|null {
  const lot=timberStocks(state).lots.find(lot=>lot.batchId===batchId);
  if(!lot||state.forestry.active)return null;
  state.selected=null;
  state.route=[];
  state.player.moving=false;
  const loaded=carriedStacks(state.inventory).length>0;
  return {batchId,treeId:lot.treeId,phase:loaded?'return':'collect',label:loaded?'先把手里的东西送回木架':'去收木料',handling:0,bundledHere:false};
}

const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
const rack=CAMP_PROPS.logs;
const landing=(item:InventoryStack)=>{
  const location=transportLocation(item);
  if(location?.kind!=='ground')throw Error('这堆木料已经搬走。');
  return location;
};
/** Called by the existing fixed-step loop. A null result means the job continues.
 * Every move is an ordinary validated transaction. The scene never grants goods. */
export function advanceTimberTrip(state:GameState,trip:TimberTrip,dt:number,colliders:()=>Collider[],present:Present):string|null {
  if(trip.handling>0){trip.handling=Math.max(0,trip.handling-dt);return null;}
  if(state.route.length)return null;
  const blockers=colliders();
  const commit=(intent:CarryIntent)=>{
    const before=state.inventory;
    const result=changeCarrying(state,intent,blockers);
    if(before===state.inventory)throw Error(result);
    if(intent.kind!=='method')present(before,state.inventory,intent,state.player);
  };
  const own=(item:InventoryStack)=>harvestBatchId(item)===trip.batchId;
  const carried=carriedStacks(state.inventory);
  const logs=carried.some(s=>s.itemId==='wood');
  const piles=groundStacks(state.inventory).filter(own);
  const collectingLight=!logs&&carried.every(own)&&piles.some(s=>s.itemId!=='wood');
  try{
    if(collectingLight&&(!piles.some(s=>s.itemId==='wood')||carried.length)&&carryMethod(state.inventory.carryMode)==='hands'){
      commit({kind:'method',method:'bundle'});trip.bundledHere=true;
    }
    const next=carried.every(own)&&!logs?piles
      .filter(s=>!carryAdditionReason(state.inventory,s,1))
      .sort((a,b)=>Number(b.itemId==='wood')-Number(a.itemId==='wood')||
        distance(state.player,landing(a))-distance(state.player,landing(b)))[0]:undefined;
    if(next){
      const large=next.itemId==='wood',target=landing(next);
      trip.phase='collect';
      trip.label=large?'去系原木':next.itemId==='branch'?'去捆中小料':'去拢碎柴';
      const step=approachLoad(state,target,blockers,false,large);
      if(step==='blocked')return '到不了这堆木料，收运已暂停。';
      if(step==='walking')return null;
      state.player.facing=Math.atan2(target.x-state.player.x,target.z-state.player.z);
      commit({kind:'take',key:stackKey(next),quantity:'max'});
      trip.label=large?'系紧牵绳':next.itemId==='branch'?'扎好中小料':'收好碎柴';
      trip.handling=large?LOG_MOVE_SECONDS.raise:LOG_DRAG.lightHandlingSeconds;
      return null;
    }
    if(carried.length){
      trip.phase='return';
      trip.label=logs?'拖回原木架':carried.every(own)?'把料捆送回木架':'先送回随身物品';
      const step=approachLoad(state,rack,blockers,true);
      if(step==='blocked')return '木架前没有通路，收运已暂停，东西还在手上。';
      if(step==='walking')return null;
      state.player.facing=Math.atan2(rack.x-state.player.x,rack.z-state.player.z);
      commit({kind:'store'});
      trip.phase='unload';trip.label=logs?'原木上架':'分开码放';
      trip.handling=logs?LOG_MOVE_SECONDS.rack:LOG_DRAG.lightHandlingSeconds;
      if(trip.bundledHere){commit({kind:'method',method:'hands'});trip.bundledHere=false;}
      return null;
    }
    if(piles.length)return carryAdditionReason(state.inventory,piles[0],1)||'木料暂时无法搬动。';
    state.selected=rack.id;
    return '这批木料已分好架。原木可以留着修屋，也可以开成直料。';
  }catch(error){
    return error instanceof Error?error.message:'收运已暂停，木料留在原处。';
  }
}
