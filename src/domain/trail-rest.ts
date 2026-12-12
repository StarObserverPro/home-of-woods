import {TRAIL_BENDS, TRAIL_REST_LOG, TRAIL_RESTS} from '../content/trail-rest.ts';
import type {TrailRestId} from '../content/trail-rest.ts';
import {START} from '../content/world.ts';
import type {Collider} from '../world/layout.ts';
import {travelAccess} from '../world/regions.ts';
import {campExpeditionContext, nearCampForestTrail, openCampExpedition} from './camp-expedition.ts';
import type {ExpeditionContext, ForestExpeditionState} from './forest-expedition.ts';
import {gatheringBusy} from './gathering.ts';
import {canWalkSegment, findPath} from './navigation.ts';
import {ritualBusy} from './ritual.ts';
import type {GameState} from './state.ts';
import {isCarried} from './transport-location.ts';
import {workshopBusy} from './workshop.ts';

export function trailRestColliders(): Collider[] {
  const {halfLength,halfDepth,behindSeat} = TRAIL_REST_LOG;
  return TRAIL_RESTS.map(({id,seat,yaw}) => {
    const x = Math.sin(yaw), z = Math.cos(yaw);
    return {id:'trail-rest.'+id, x:seat.x-x*behindSeat, z:seat.z-z*behindSeat,
      halfX:Math.abs(z)*halfLength+Math.abs(x)*halfDepth, halfZ:Math.abs(x)*halfLength+Math.abs(z)*halfDepth};
  });
}

export function trailDepartureReason(state:GameState):string {
  if (state.expedition?.active) return '已在林地途中。';
  if (workshopBusy(state) || state.forestry.active || gatheringBusy(state.gathering) ||
      ritualBusy(state) || state.food.cooking) return '先完成手头的活，再进林地。';
  if (state.inventory.stacks.some(stack => isCarried(stack) && (stack.itemId==='wood' || stack.cutBatch))) return '先把手里的木料送到营地原木架。';
  return '';
}

export function trailRestAccess(state:GameState, id:TrailRestId) {
  const rest = TRAIL_RESTS.find(site => site.id===id);
  if (!rest) throw new Error('没有这处歇脚点。');
  const distance = Math.hypot(state.player.x-rest.stand.x,state.player.z-rest.stand.z);
  const near = distance<=TRAIL_REST_LOG.reach;
  const blocked = trailDepartureReason(state);
  const reason = blocked || (near ? '' : '先走到歇脚处。');
  return {rest,distance,near,canApproach:!blocked,available:!reason,reason};
}

function trailRoute(state:GameState, id:TrailRestId, colliders:Collider[], homebound:boolean) {
  const {rest,canApproach,near} = trailRestAccess(state,id);
  if (!canApproach || (homebound && !near)) return [];
  const access = travelAccess(state);
  const destination = homebound ? START : rest.stand;
  if (homebound || nearCampForestTrail(state.player)) {
    const route = [...TRAIL_BENDS[id]];
    if (homebound) route.reverse();
    route.push(destination);
    if (route.every((point,i) => canWalkSegment(i ? route[i-1] : state.player,point,colliders,access))) {
      return route.map(({x,z}) => ({x,z}));
    }
  }
  return findPath(state.player,destination,colliders,access);
}

export function trailRestRoute(state:GameState, id:TrailRestId, colliders:Collider[]) {
  return trailRoute(state,id,colliders,false);
}

export function trailCampRoute(state:GameState, id:TrailRestId, colliders:Collider[]) {
  return trailRoute(state,id,colliders,true);
}

/** Open the existing journey at this trail's entrance. The camp position stays
 * at the log. Only the app commits the chosen trip and its carried inventory. */
export function openTrailRest(state:GameState, id:TrailRestId, context?:ExpeditionContext):ForestExpeditionState {
  const {rest,available,reason} = trailRestAccess(state,id);
  if (!available) throw new Error(reason);
  const session = context ?? campExpeditionContext(state.inventory);
  const trip = openCampExpedition(state,session);
  const {x,z} = (session.catalog ?? session.maps)[rest.mapId].spawn;
  return {...trip, activeMapId:rest.mapId, player:{x,z}, positions:{...trip.positions,[rest.mapId]:{x,z}}};
}
