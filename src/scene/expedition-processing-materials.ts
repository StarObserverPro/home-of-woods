import {EXPEDITION_FRESH_FRUIT,EXPEDITION_FRESH_FUNGI} from '../content/expedition-resources.ts';
import type {ExpeditionWorkBatch} from '../content/expedition-work.ts';
import type {ExpeditionAction} from '../domain/forest-expedition.ts';
import {isRecord} from '../domain/inventory.ts';
import type {ExpeditionWorkPose} from './expedition-work-pose.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';

export const DRYING_INPUTS = {
  fruit: EXPEDITION_FRESH_FRUIT,
  fungi: EXPEDITION_FRESH_FUNGI,
} as const;
export type DryingSpecies = typeof DRYING_INPUTS[keyof typeof DRYING_INPUTS][number];
export type ProcessingAction = Extract<ExpeditionAction,{kind:'process'}>;
export type ProcessingBatch = Pick<ExpeditionWorkBatch,'sourceId'|'wood'> & {itemId:string;quantity:number};
export type ProcessingStep = {pose:ExpeditionWorkPose;hand:ExpeditionWorkProp|null;heldName:string|null;finish?:()=>void};

export function processingInputs(action: ProcessingAction):ProcessingBatch[] {
  return action.deltas.filter(delta=>delta.delta<0).map(({itemId,expeditionOrigin,wood,delta})=>({
    itemId,sourceId:isRecord(expeditionOrigin)&&typeof expeditionOrigin.sourceId==='string'?expeditionOrigin.sourceId:undefined,
    wood:wood?.spec??undefined,quantity:-delta,
  }));
}

/** A visual slot represents one unit of the actual stack, including its source and wood shape. */
export function portionBatches(batches: readonly ProcessingBatch[],limit: number) {
  const portions: ProcessingBatch[]=[];
  for(const batch of batches){
    const count=Math.min(batch.quantity,limit-portions.length);
    for(let i=0;i<count;i++)portions.push({...batch,quantity:1});
    if(portions.length>=limit)break;
  }
  return portions;
}
