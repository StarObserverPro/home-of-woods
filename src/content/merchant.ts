import {CAMP_VISITOR} from './characters.ts';
import {calendarAt} from '../domain/local-clock.ts';
import {VISUAL_DAY_SECONDS} from './scene-props.ts';
import {CRAFT_BLUEPRINTS,CAMP_EXTERIOR_BLUEPRINTS} from './workshop.ts';
import {EXPEDITION_FRESH_FRUIT,EXPEDITION_FRESH_FUNGI} from './expedition-resources.ts';

/** Temporary caravan rhythm; the separate calendar-design task owns the final cadence. */
export const MERCHANT_VISIT = {
  firstDay: 1, intervalDays: 14, stayDays: 2,
  arrivalSeconds: 12, departureSeconds: 26,
} as const;
export const MERCHANT_CAPACITY = { cargoUnits: 100, buyBudget: 800, creditLimit: 200 } as const;
/** Merchant stops beside the road; the covered cargo hold intentionally has no visible inventory. */
export const MERCHANT_SCENE = {
  parked: { x: CAMP_VISITOR.x, z: CAMP_VISITOR.z },
  wagon: { x: CAMP_VISITOR.x-1.55, z: CAMP_VISITOR.z-4.15 },
  approachLength: 11.8, turnLength: 6.35, exitLength: 7.4,
} as const;

export type MerchantCategory = 'food'|'material'|'blueprint'|'consumable'|'gift';
export type MerchantListing = {
  id: string; kind: 'stack'|'blueprint'; category: MerchantCategory;
  name: string; icon: string; price: number; stock: number;
  itemId?: string; blueprintId?: string; uses?: number|null; detail: string;
};

export function merchantVisitAt(time: number) {
  const {day,hour} = calendarAt(time);
  const elapsedDays = day - MERCHANT_VISIT.firstDay;
  const index = elapsedDays < 0 ? -1 : Math.floor(elapsedDays / MERCHANT_VISIT.intervalDays);
  // The world starts at 14:00, but calendar days end at midnight. Count
  // arrival from the session origin and departure from the actual last day.
  const within = time - index*MERCHANT_VISIT.intervalDays*VISUAL_DAY_SECONDS;
  const remaining = (MERCHANT_VISIT.stayDays - elapsedDays%MERCHANT_VISIT.intervalDays
    - hour/24)*VISUAL_DAY_SECONDS;
  const active = index >= 0 && within>=0 && elapsedDays%MERCHANT_VISIT.intervalDays < MERCHANT_VISIT.stayDays;
  const departing = active && remaining < MERCHANT_VISIT.departureSeconds;
  const travel = !active ? 0 : departing ? Math.max(0,remaining/MERCHANT_VISIT.departureSeconds) :
    Math.min(1,within/MERCHANT_VISIT.arrivalSeconds);
  return {active,index,travel,parked:active&&travel>=1,departing,day};
}

const fixed: readonly MerchantListing[] = [
  {id:'supply.food',kind:'stack',category:'food',name:'常备粮袋',icon:'🥖',price:200,stock:1,itemId:'trail-rations',detail:'每次来访都带一袋基础干粮。'},
  {id:'supply.canvas',kind:'stack',category:'material',name:'耐雨帆布',icon:'🧵',price:90,stock:2,itemId:'canvas-roll',detail:'帐篷改装所需的真实耗材。'},
  {id:'supply.hardware',kind:'stack',category:'material',name:'火塘五金',icon:'🔧',price:85,stock:2,itemId:'hardware-kit',detail:'烧烤网与烟罩制作所需的真实零件。'},
];
const consumables: readonly MerchantListing[] = [
  {id:'supply.soap',kind:'stack',category:'consumable',name:'手工皂',icon:'🧼',price:35,stock:2,itemId:'merchant-soap',detail:'澡堂用的消耗品，使用效果后续接线。'},
  {id:'supply.salt',kind:'stack',category:'consumable',name:'浴盐',icon:'🛁',price:40,stock:2,itemId:'bath-salt',detail:'舒适生活物资，暂不提供额外属性。'},
  {id:'supply.ink',kind:'stack',category:'consumable',name:'纸墨包',icon:'✒️',price:50,stock:2,itemId:'paper-ink',detail:'留纸条和绘图的生活物资，效果待开放。'},
  {id:'supply.spark',kind:'stack',category:'consumable',name:'小烟花',icon:'🎇',price:110,stock:1,itemId:'festival-spark',detail:'节日装饰物，当前只收藏，不触发烟火效果。'},
];
const namedBlueprint = (id:string, name:string, icon:string, price:number, uses:number|null, detail:string):MerchantListing =>
  ({id:'plan.'+id,kind:'blueprint',category:'blueprint',name,icon,price,stock:1,blueprintId:id,uses,detail});

/** Stable stock for one visit. No refresh by opening a shop or changing game speed. */
export function merchantListings(seed:number,index:number):MerchantListing[] {
  if(index<0)return [];
  const tradeCraft=CRAFT_BLUEPRINTS.filter(plan=>plan.definitionId==='furniture.stump-seat');
  const craft=tradeCraft[index%tradeCraft.length];
  const exterior=CAMP_EXTERIOR_BLUEPRINTS.filter(plan=>!['blueprint.tent-ropes','blueprint.camp-fire-stones'].includes(plan.id));
  // A unit step visits every plan regardless of catalogue length. Opposite
  // slots cover both halves without aliasing when the plan count is even.
  const first=exterior[(index+seed)%exterior.length];
  const second=exterior[(index+seed+Math.ceil(exterior.length/2))%exterior.length];
  const extras=consumables.filter((_,i)=>(i+index)%consumables.length===0||(i+index)%consumables.length===2);
  return [
    ...fixed,
    namedBlueprint(craft.id,craft.name,'📜',220,null,'基础木作图纸；学会后永久可用。'),
    namedBlueprint(first.id,first.name,'📜',275,first.id.includes('smoker')?2:null,'外部改造图纸；复杂图纸会逐渐磨损。'),
    ...(second.id!==first.id?[namedBlueprint(second.id,second.name,'📜',280,second.id.includes('grill')?2:null,'从行商货箱中翻出的图纸。')]:[]),
    ...extras,
  ];
}

/** Values below are tuning candidates, not a universal resale price formula. */
export const MERCHANT_BUY_RULES = {
  'furniture.stump-seat': {name:'整木坐墩',icon:'🪵',basePrice:125,cargoUnits:10,perVisit:2},
  'furniture.chair': {name:'木椅',icon:'🪑',basePrice:240,cargoUnits:30,perVisit:2,status:'planned'},
  'furniture.table': {name:'木桌',icon:'🪑',basePrice:500,cargoUnits:80,perVisit:1,status:'planned'},
  'woodcarving.small': {name:'小木雕',icon:'🪺',basePrice:45,cargoUnits:2,perVisit:12,status:'planned'},
} as const;
export const MERCHANT_RARITY_MULTIPLIER:Record<string,number> = {common:1,uncommon:1.25,rare:1.65,epic:2.15,legendary:2.9};

export type MerchantStackBuyRule = {
  id:string; itemIds:readonly string[]; unitPrice:number; perVisit:number; cargoUnits:number;
};

/** Each group shares one visit allowance across species, qualities and batches. */
export const MERCHANT_STACK_BUY_RULES:readonly MerchantStackBuyRule[] = [
  {id:'forest.fresh-fungi',itemIds:EXPEDITION_FRESH_FUNGI,unitPrice:8,perVisit:6,cargoUnits:1},
  {id:'forest.fresh-fruit',itemIds:EXPEDITION_FRESH_FRUIT,unitPrice:5,perVisit:6,cargoUnits:1},
  {id:'forest.dried-fungi',itemIds:['dried-mushroom'],unitPrice:14,perVisit:6,cargoUnits:1},
  {id:'forest.dried-fruit',itemIds:['dried-forest-fruit'],unitPrice:9,perVisit:4,cargoUnits:1},
  {id:'forest.prepared-nuts',itemIds:['nut-rations'],unitPrice:12,perVisit:4,cargoUnits:1},
  {id:'forest.syrup',itemIds:['forest-syrup'],unitPrice:20,perVisit:2,cargoUnits:1},
  {id:'forest.resin',itemIds:['tree-resin'],unitPrice:10,perVisit:3,cargoUnits:1},
  {id:'forest.seed',itemIds:['forest-seed'],unitPrice:4,perVisit:4,cargoUnits:1},
];
