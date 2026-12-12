import {LOG_MILLING} from './wood-milling.ts';
export type ProcessingMaterial = { itemId: string; quantity: number | null };
export type ProcessingDefinition = {
  processingId: string; name: string; status: 'planned' | 'configured';
  inputs: readonly ProcessingMaterial[]; outputs: readonly ProcessingMaterial[];
  station: string; durationSeconds: number | null;
};
/** Shared recipe contract for the first runnable processing job. */
export const MUSHROOM_DRYING = { processingId: 'dry-mushrooms', name: '晾制蘑菇', status: 'configured', inputs: [{ itemId: 'mushroom', quantity: 2 }], outputs: [{ itemId: 'dried-mushroom', quantity: 1 }], station: '营地晾晒架', durationSeconds: 100 } as const satisfies ProcessingDefinition;
// Other planned jobs keep their unresolved parameters until designed.
export const PROCESSING: readonly ProcessingDefinition[] = [
  { processingId: 'sort-branches', name: '整理枝料', status: 'planned', inputs: [{ itemId: 'branch', quantity: null }], outputs: [{ itemId: 'small-wood', quantity: null }], station: '工作台', durationSeconds: null },
  MUSHROOM_DRYING,
  { processingId:'mill-log', name:'原木开料', status:'configured', station:'营地原木架', durationSeconds:0,
    inputs:[{itemId:'wood',quantity:1}],
    outputs:[{itemId:'branch',quantity:LOG_MILLING.pieces},{itemId:'scrap-fuel',quantity:LOG_MILLING.fuel}] },
];
