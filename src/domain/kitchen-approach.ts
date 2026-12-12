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
  return {x:station.x,z:station.z+side*(dryer?1.82:2.14)};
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
  let pending:{route:Point[];station:string;dryer:boolean;start:()=>string}|null=null;
  function begin(state:GameState,colliders:Collider[],start:()=>string,dryer=false){
    const station=dryer?CAMP_PROPS.dryer:CAMP_PROPS.fire;
    if(state.selected!==station.id||Math.hypot(state.player.x-station.x,state.player.z-station.z)>(dryer?3.2:3.9))
      return dryer?'先走近晾晒架。':'先走近火塘。';
    if(state.workshop.job||state.forestry.active||['performing','approaching'].includes(state.gathering.action?.phase??'')||
      ['performing','approaching'].includes(state.ritual?.phase??''))return '先完成当前动作。';
    pending=null;
    if(atKitchenStand(state.player,dryer)){
      state.route=[];state.player.moving=false;
      return start();
    }
    const near=kitchenSide(state.player,dryer);
    for(const side of [near,-near]){
      const plan=planNavigation(state.player,kitchenStand(dryer,side),colliders,travelAccess(state));
      if(plan.status!=='reachable')continue;
      state.route=plan.route;
      pending={route:state.route,station:station.id,dryer,start};
      return dryer?'走到架前挂菌子。':'走到火塘边准备食材。';
    }
    return '两边都站不下，先挪开挡路的物件吧。';
  }
  function advance(state:GameState,interrupted:boolean,dt:number){
    const dryer=state.selected===CAMP_PROPS.dryer.id;
    const job=dryer?state.food.drying:state.selected===CAMP_PROPS.fire.id?state.food.cooking:null;
    if(!interrupted&&job&&!state.route.length&&!state.player.moving&&atKitchenStand(state.player,dryer)&&
      !state.workshop.job&&!state.forestry.active&&(!dryer||state.time-job.startedAt<3.2)){
      state.player.facing=movementFacing(state.player.facing,{x:0,z:-kitchenSide(state.player,dryer)},dt,9);
    }
    if(!pending)return;
    if(interrupted||state.route!==pending.route||state.selected!==pending.station){pending=null;return;}
    if(state.route.length)return;
    const task=pending;pending=null;
    if(atKitchenStand(state.player,task.dryer))return task.start();
  }
  return {begin,advance};
}
