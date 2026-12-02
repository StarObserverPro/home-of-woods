import type {ExpeditionWorkBatch,ExpeditionWorkItem} from '../content/expedition-work.ts';
import type {ExpeditionPoint} from '../content/forest-expedition.ts';
import {EXPEDITION_RESOURCES} from '../content/expedition-resources.ts';
import {createBerryWorkItem} from './expedition-berry-work.ts';
import {createExpeditionGood,createExpeditionTimber,expeditionGoodVariantForSource} from './expedition-goods.ts';
import {createExpeditionProcessedGood,createGroundBerryPortion} from './expedition-processed-goods.ts';
import {createSapCan,createSyrupBottle} from './expedition-sap-work.ts';
import {placeExpeditionGroundSupport} from './expedition-ground-support.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';
import type {Resources} from './resources.ts';

export function expeditionWorkVariant(batch:ExpeditionWorkBatch) {
  if(batch.item==='branch'&&batch.wood?.straightness)return batch.wood.straightness;
  return batch.sourceId&&expeditionGoodVariantForSource(batch.sourceId);
}

export function createExpeditionWorkObject(resources:Resources,batch:ExpeditionWorkBatch,placement:'ground'|'hand'):ExpeditionWorkProp {
  const {item,wood}=batch;
  if(item==='serviceberry'||item==='dried-forest-fruit'){
    if(placement==='ground')return createGroundBerryPortion(resources,item);
    const root=createBerryWorkItem(resources,item,'hand');return {root,grip:root};
  }
  if(item==='sap-can'||item==='sap-filled-can')return createSapCan(resources,item==='sap-filled-can'?1:0);
  if(item==='forest-syrup')return createSyrupBottle(resources);
  if(item==='dried-mushroom'||item==='nut-rations'||item==='scrap-fuel')return createExpeditionProcessedGood(resources,item);
  const variant=expeditionWorkVariant(batch);
  if(item==='wood')return createExpeditionTimber(resources,placement,wood??EXPEDITION_RESOURCES['long-timber'].woodSpec!,variant);
  const prop=createExpeditionGood(resources,item,placement,variant);
  if(!prop)throw new Error(`缺少林产的实物模型 ${item}`);
  return prop;
}

/** A single shape per visible batch, shared by camp and forest drops. */
export function createExpeditionWorkDrop(resources:Resources,item:ExpeditionWorkItem,details?:Omit<ExpeditionWorkBatch,'item'>) {
  return createExpeditionWorkObject(resources,{item,...details},'ground').root;
}

/** Place both the actual floor item and the temporary transfer copy on the same terrain plane. */
export function placeExpeditionGroundObject(prop:ExpeditionWorkProp,batch:ExpeditionWorkBatch,point:ExpeditionPoint,groundAt:(x:number,z:number)=>number) {
  placeExpeditionGroundSupport(prop.root,point,batch.groundYaw??0,groundAt);
}
