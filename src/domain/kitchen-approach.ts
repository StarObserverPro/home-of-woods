import {WORK_SHELF,preserveRecipe} from '../content/preserves.ts';
import {hearthRecipe} from '../content/hearth-recipes.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import type {GameState} from './state.ts';
import {movementFacing} from './movement.ts';
import {planNavigation} from './navigation.ts';
import {travelAccess} from '../world/regions.ts';
import type {Collider} from '../world/layout.ts';
import type {Point} from '../content/world.ts';

/** Keep the opening between the two uprights clear. Each side has an approach
 * outside the stone ring and a mirrored right-hand working area. */
export function kitchenStand(dryer:boolean,side:number){
  const station=dryer?CAMP_PROPS.dryer:CAMP_PROPS.fire;
  return {x:station.x,z:station.z+side*(dryer?1.82:2.112)};
}
export const shelfStand=()=>({x:CAMP_PROPS.dryer.x,z:CAMP_PROPS.dryer.z+WORK_SHELF.stand});
export function atShelfStand(player:Point){
  const s=shelfStand();
  return Math.hypot(s.x-player.x,s.z-player.z)<.09;
}
export function kitchenYaw(side:number,square:boolean){
  return (side===1?Math.PI:0)+(square?0:.38);
}
export function kitchenSide(player:Point,dryer:boolean){
  const station=dryer?CAMP_PROPS.dryer:CAMP_PROPS.fire;
  return player.z>=station.z?1:-1;
}
export function atKitchenStand(player:Point,dryer:boolean){
  const stand=kitchenStand(dryer,kitchenSide(player,dryer));
  return Math.hypot(player.x-stand.x,player.z-stand.z)<.09;
}

/** Transit is ordinary navigation. Only run the command at the destination,
 * with live inventory / fitting checks. Replacing the route abandons intent. */
export function createKitchenApproach(){
  let pending:{route:Point[];station:string;dryer:boolean;shelf:boolean;start:()=>string}|null=null;
  function begin(state:GameState,colliders:Collider[],start:()=>string,dryer=false,shelf=false){
    const station=dryer?CAMP_PROPS.dryer:CAMP_PROPS.fire;
    if(state.selected!==station.id||Math.hypot(state.player.x-station.x,state.player.z-station.z)>(dryer?3.2:3.9))
      return dryer?'先走近晾晒架。':'先走近火塘。';
    if(state.workshop.job||state.forestry.active||['performing','approaching'].includes(state.gathering.action?.phase??'')||
      ['performing','approaching'].includes(state.ritual?.phase??''))return '先完成当前动作。';
    pending=null;
    if(shelf?atShelfStand(state.player):atKitchenStand(state.player,dryer)){
      state.route=[];state.player.moving=false;
      return start();
    }
    const near=kitchenSide(state.player,dryer);
    for(const side of shelf?[1]:[near,-near]){
      const plan=planNavigation(state.player,shelf?shelfStand():kitchenStand(dryer,side),colliders,travelAccess(state));
      if(plan.status!=='reachable')continue;
      state.route=plan.route;
      pending={route:state.route,station:station.id,dryer,shelf,start};
      return shelf?'走到晾晒架前的操作板旁。':dryer?'走到架前挂菌子。':'走到火塘边准备食材。';
    }
    return shelf?'操作板前有东西挡着。':'两边都站不下，先挪开挡路的物件吧。';
  }
  function advance(state:GameState,interrupted:boolean,dt:number){
    const dryer=state.selected===CAMP_PROPS.dryer.id;
    const batch=dryer&&state.food.preserving;
    const shelf=batch&&atShelfStand(state.player)&&state.time-batch.startedAt<(preserveRecipe(batch.kind)?.work??0);
    const job=dryer?state.food.drying:state.selected===CAMP_PROPS.fire.id?state.food.cooking:null;
    if(!interrupted&&!state.route.length&&!state.player.moving&&!state.workshop.job&&!state.forestry.active&&
      (shelf||(job&&atKitchenStand(state.player,dryer)&&(!dryer||state.time-job.startedAt<3.2)))){
      const yaw=kitchenYaw(kitchenSide(state.player,dryer),dryer||hearthRecipe(state.food.cooking?.series)?.method==='smoker');
      state.player.facing=movementFacing(state.player.facing,{x:Math.sin(yaw),z:Math.cos(yaw)},dt,9);
    }
    if(!pending)return;
    if(interrupted||state.route!==pending.route||state.selected!==pending.station){pending=null;return;}
    if(state.route.length)return;
    const task=pending;pending=null;
    if(task.shelf?atShelfStand(state.player):atKitchenStand(state.player,task.dryer))return task.start();
  }
  return {begin,advance};
}
