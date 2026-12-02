import type {ExpeditionPoint} from './forest-expedition.ts';
import {EXPEDITION_FRESH_FRUIT,EXPEDITION_FRESH_FUNGI} from './expedition-resources.ts';
import type {ExpeditionWoodSpec} from './expedition-resources.ts';

export const EXPEDITION_WORK_ITEMS = [
  ...EXPEDITION_FRESH_FRUIT,...EXPEDITION_FRESH_FUNGI,
  'dried-forest-fruit','dried-mushroom','forest-nut','nut-rations','tree-resin','forest-seed',
  'branch','scrap-fuel','wood','sap-can','sap-filled-can','forest-syrup',
] as const;
export type ExpeditionWorkItem = typeof EXPEDITION_WORK_ITEMS[number];
export type ExpeditionWorkStock = Partial<Record<ExpeditionWorkItem,number>>;
export type ExpeditionWorkBatch = {item:ExpeditionWorkItem;sourceId?:string;wood?:ExpeditionWoodSpec;groundYaw?:number};
export type ExpeditionStoredBatch = ExpeditionWorkBatch&{quantity:number};
export type ExpeditionWorkStation = 'fruit'|'fungi'|'nuts'|'kindling'|'sorting'|'timber'|'sap'|'sap-output';

export function isExpeditionWorkItem(itemId: string): itemId is ExpeditionWorkItem {
  return EXPEDITION_WORK_ITEMS.includes(itemId as ExpeditionWorkItem);
}

const fruitItems:ReadonlySet<string>=new Set([...EXPEDITION_FRESH_FRUIT,'dry-fruit','dried-forest-fruit']);
const fungusItems:ReadonlySet<string>=new Set([...EXPEDITION_FRESH_FUNGI,'dry-mushrooms','dried-mushroom']);
const stations:Readonly<Record<string,ExpeditionWorkStation|undefined>>={
  'prepare-nuts':'nuts','forest-nut':'nuts','nut-rations':'nuts',
  'split-kindling':'kindling',branch:'kindling','scrap-fuel':'kindling',
  'tree-resin':'sorting','forest-seed':'sorting',wood:'timber',
  'boil-sap':'sap','sap-can':'sap','sap-filled-can':'sap','forest-syrup':'sap-output',
};
export function expeditionWorkStation(id:string):ExpeditionWorkStation|null {
  if(fruitItems.has(id))return 'fruit';
  if(fungusItems.has(id))return 'fungi';
  return stations[id]??null;
}

export const EXPEDITION_SUPPLY_TABLE = {
  z:-1.8, top:1.26, halfWidth:1.375, halfDepth:.74,
  fruitX:.82, fruitZ:.15,
} as const;
export const EXPEDITION_SAP_STAND = {x:-2.58,z:.14,height:.54,deckX:.21,deckZ:.035,width:1.66,depth:1.18} as const;
export const EXPEDITION_PROCESSING_STANDS={
  fungi:{x:-.82,z:.15,height:EXPEDITION_SUPPLY_TABLE.top,halfWidth:.53,halfDepth:.48,standX:-.67,standZ:.94},
  nuts:{x:2.35,z:.08,height:.86,halfWidth:.59,halfDepth:.38,standX:2.36,standZ:.84},
  kindling:{x:-1.18,z:1.70,height:.53,halfWidth:.42,halfDepth:.42,standX:-1.08,standZ:2.36},
} as const;
export const EXPEDITION_TIMBER_CRADLE={x:2.53,z:2.96,halfWidth:1.32,halfDepth:.34,standX:2.55,standZ:3.76} as const;

const SUPPLY_FOOTPRINTS=[
  {x:0,z:0,halfWidth:EXPEDITION_SUPPLY_TABLE.halfWidth,halfDepth:EXPEDITION_SUPPLY_TABLE.halfDepth},
  {x:EXPEDITION_SAP_STAND.x+EXPEDITION_SAP_STAND.deckX,z:EXPEDITION_SAP_STAND.z+EXPEDITION_SAP_STAND.deckZ,
    halfWidth:EXPEDITION_SAP_STAND.width/2,halfDepth:EXPEDITION_SAP_STAND.depth/2},
  EXPEDITION_PROCESSING_STANDS.nuts,EXPEDITION_PROCESSING_STANDS.kindling,EXPEDITION_TIMBER_CRADLE,
];

export function expeditionSupplySurfaceAt(supply:ExpeditionPoint,point:ExpeditionPoint,clearance:number) {
  const x=point.x-supply.x, z=point.z-supply.z-EXPEDITION_SUPPLY_TABLE.z;
  return SUPPLY_FOOTPRINTS.some(surface=>Math.abs(x-surface.x)<=surface.halfWidth+clearance&&Math.abs(z-surface.z)<=surface.halfDepth+clearance);
}

/** Stand coordinates are relative to the supply table. */
export function expeditionSupplyWorkStand(supply: ExpeditionPoint, station: ExpeditionWorkStation): ExpeditionPoint {
  const tableZ=supply.z+EXPEDITION_SUPPLY_TABLE.z;
  if(station==='fruit')return {x:supply.x+.67,z:tableZ+.94};
  if(station==='sorting')return {x:supply.x,z:tableZ+.96};
  if(station==='sap-output')return {x:supply.x+EXPEDITION_SAP_STAND.x+.875,z:tableZ+EXPEDITION_SAP_STAND.z+.95};
  if(station==='sap')return {x:supply.x+EXPEDITION_SAP_STAND.x+.29,z:tableZ+EXPEDITION_SAP_STAND.z+.71};
  const site=station==='timber'?EXPEDITION_TIMBER_CRADLE:EXPEDITION_PROCESSING_STANDS[station];
  return {x:supply.x+site.standX,z:tableZ+site.standZ};
}

export const EXPEDITION_WORK_STAND_TOLERANCE = .05;
export const EXPEDITION_WORK_GROUND_REACH = .55;
export const EXPEDITION_DRIED_FRUIT_GRIP = {x:0,y:.066,z:.116} as const;

export function expeditionWorkGroundDistance(item:ExpeditionWorkItem) {
  if(item==='sap-can'||item==='sap-filled-can'||item==='forest-syrup')return EXPEDITION_WORK_GROUND_REACH;
  return item==='wood'?.48:.42;
}
