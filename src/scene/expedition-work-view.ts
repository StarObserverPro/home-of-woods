import type {ExpeditionStoredBatch,ExpeditionWorkBatch,ExpeditionWorkItem,ExpeditionWorkStock} from '../content/expedition-work.ts';
import type {ExpeditionPoint} from '../content/forest-expedition.ts';
import type {ExpeditionAction} from '../domain/forest-expedition.ts';

/** An already committed inventory transfer, sampled by the existing expedition clock. */
export type ExpeditionWorkTransfer = ExpeditionWorkBatch&{
  kind:'store'|'withdraw'|'drop'|'take';
  point?:ExpeditionPoint;
  groundKey?:string;
  quantity?:number;
  progress:number;
};

export type ExpeditionWorkView = {
  time:number;
  action:ExpeditionAction|null;
  progress:number|null;
  transfer:ExpeditionWorkTransfer|null;
  held:ExpeditionWorkItem|null;
  heldBatch?:ExpeditionWorkBatch;
  stored:ExpeditionWorkStock;
  storedBatches?:readonly ExpeditionStoredBatch[];
  sapCanIssued:boolean;
};
