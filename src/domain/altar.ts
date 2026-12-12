import {atAltar,isAltar,LETTERS,PRAYER_SECONDS} from '../content/altar.ts';
import type {AltarActivity,AltarDisplay,LetterId} from '../content/altar.ts';
import type {SceneAppearance} from '../content/scene-props.ts';
import type {GameState} from './state.ts';
import {ITEM_CATALOG} from './item-catalog.ts';
import {isAvailableMaterial,isCarried} from './transport-location.ts';
import {exactKeys,isRecord,recognizedStack,stackKey} from './inventory.ts';
import type {InventoryStack,InventoryState} from './inventory.ts';
import {calendarAt} from './local-clock.ts';
import {BROOM} from '../content/broom.ts';

const fresh=(s:InventoryStack)=>s.quantity>0&&isAvailableMaterial(s)&&!s.wood?.reserved&&
  ITEM_CATALOG.items.get(s.itemId)?.typeId==='fungus.fresh'&&recognizedStack(s);
export function offeringStack(inventory:InventoryState,key?:string){
  return inventory.stacks.find(s=>fresh(s)&&(key===undefined||stackKey(s)===key));
}
export function offeringChoices(inventory:InventoryState){
  return inventory.stacks.filter(fresh).map(s=>({
    key:stackKey(s),itemId:s.itemId,name:ITEM_CATALOG.items.get(s.itemId)!.name,
    quality:ITEM_CATALOG.qualities.get(s.qualityId)!.name,
    location:isCarried(s)?'随身':'仓库',quantity:s.quantity,
  }));
}
export function validateShrineNote(value:unknown,time:number){
  if(!isRecord(value))throw new Error('Invalid altar response');
  exactKeys(value,['at','id']);
  if(typeof value.at!=='number'||!Number.isFinite(value.at)||value.at<0||value.at>time||
    typeof value.id!=='string'||!Object.hasOwn(LETTERS,value.id))throw new Error('Invalid altar letter or timestamp');
}
export function prayerLetter(time:number):LetterId{
  return (['spring','summer','autumn','winter'] as const)[calendarAt(time).seasonIndex];
}
/** One read-only projection for the paper, the physical dish and the controls.
 * Only a committed note can start the closing beat. No timer or render callback pays out. */
export function altarAppearance(state:GameState):Pick<SceneAppearance,'altar'|'offering'>&AltarDisplay{
  const job=state.workshop.job,prayer=state.ritual;
  const focused=isAltar(state.selected)&&atAltar(state.player);
  const note=state.workshop.altarNote;
  let activity:AltarActivity|undefined;
  if(job?.kind==='offering'){
    const kind=!job.oracle?'offer':job.oracle.riteId===BROOM.oracleRiteId?'broom':'bowl';
    activity={kind,phase:job.phase,progress:job.startedAt===null?0:Math.min(1,(state.time-job.startedAt)/job.durationSeconds),
      fungus:offeringStack(state.inventory,job.offeringKey)?.itemId};
  }else if(prayer?.phase==='performing'||prayer?.phase==='approaching'){
    activity={kind:'pray',phase:prayer.phase==='performing'?'working':'approaching',
      progress:prayer.startedAt===null?0:Math.min(1,(state.time-prayer.startedAt)/PRAYER_SECONDS)};
  }else if(note&&state.time-note.at<2.4){
    const kind=note.id==='broom'||note.id==='bowl'?note.id:['spring','summer','autumn','winter'].includes(note.id)?'pray':'offer';
    activity={kind,phase:'answered',progress:(state.time-note.at)/2.4};
  }
  const working=activity?.phase==='working';
  // Outside the shrine keep the existing scene/lighting snapshot unchanged.
  return {...(focused?{focused:true}:{}),activity,letter:working?undefined:note?.id,
    altar:working?'answering':activity?.phase==='answered'?'resting':'ready',
    offering:working&&activity?.kind!=='pray'?'forest':'empty'};
}
