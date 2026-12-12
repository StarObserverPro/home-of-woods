import {ALTAR_STAND,atAltar,isAltar,PRAYER_SECONDS,LETTERS} from '../content/altar.ts';
import {prayerLetter} from './altar.ts';
import {travelAccess} from '../world/regions.ts';
import type { GameState } from './state.ts';
import type { Collider } from '../world/layout.ts';
import { CAMP_PROPS } from '../content/scene-props.ts';
import { findPath } from './navigation.ts';
import { gatheringBusy } from './gathering.ts';
export type RitualAction = { kind: 'prayer'; phase: 'approaching' | 'performing' | 'completed' | 'cancelled'; startedAt: number | null };
export const ritualBusy = (state: Pick<GameState,'ritual'>) => state.ritual?.phase === 'approaching' || state.ritual?.phase === 'performing';
export function cancelRitual(state: GameState) {
  if (!ritualBusy(state)) return false;
  state.ritual = {...state.ritual!,phase:'cancelled'};state.route=[];return true;
}
export function beginRitual(state: GameState, blockers: Collider[], kind: 'prayer' | 'offering') {
  if (kind === 'offering') return {ok:false,message:'请在供盘里选一份鲜菌。'};
  if (state.workshop.job || state.forestry.active || gatheringBusy(state.gathering) || ritualBusy(state)) return {ok:false,message:'先完成或取消当前动作。'};
  if (!isAltar(state.selected)) return {ok:false,message:'先选中林间祭坛。'};
  const target=ALTAR_STAND;
  const near=atAltar(state.player);
  const route=near?[]:findPath(state.player,target,blockers,travelAccess(state));
  if(!near&&!route.length)return {ok:false,message:'暂时无法走到祭坛前。'};
  state.route=route;state.ritual={kind:'prayer',phase:'approaching',startedAt:null};
  return {ok:true,message:'走到祭坛前，合掌祈祷。'};
}
export function advanceRitual(state: GameState) {
  const a=state.ritual;if(!a||!ritualBusy(state))return null;
  if (!isAltar(state.selected) || state.forestry.active || gatheringBusy(state.gathering)) {cancelRitual(state);return null;}
  if(a.phase==='approaching'){
    if(state.route.length)return null;
    if(!atAltar(state.player)){cancelRitual(state);return '没能走到祭坛前。';}
    a.phase='performing';a.startedAt=state.time;state.player.facing=Math.atan2(CAMP_PROPS.altar.x-state.player.x,CAMP_PROPS.altar.z-state.player.z);state.player.moving=false;
  }
  if(!atAltar(state.player)){cancelRitual(state);return '你离开了祭坛。';}
  if(state.time-a.startedAt!>=PRAYER_SECONDS){
    a.phase='completed';
    const id=prayerLetter(state.time);
    state.workshop={...state.workshop,altarNote:{id,at:state.time}};
    return LETTERS[id].message;
  }
  return null;
}
