import {FIT_BLANKS,FIT_SAW,LOG_MILLING} from '../content/wood-milling.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {travelAccess} from '../world/regions.ts';
import type {Collider} from '../world/layout.ts';
import {storageNear} from './carrying.ts';
import type {CarryHost} from './carrying.ts';
import {canInteract} from './gathering.ts';
import {inventoryTransaction,recognizedStack,stackKey,woodBatch} from './inventory.ts';
import type {InventoryStack,InventoryState,WoodSpec} from './inventory.ts';
import {ITEM_CATALOG} from './item-catalog.ts';
import {isStored,isAvailableMaterial} from './transport-location.ts';
import {moistureName,readWoodCondition} from './wood-condition.ts';

type Stock=InventoryStack & {wood:{spec:WoodSpec}};
function eligible(stack:InventoryStack):stack is Stock {
  return (stack.itemId==='wood'||stack.itemId==='branch')&&stack.quantity>0&&recognizedStack(stack)&&
    isStored(stack)&&isAvailableMaterial(stack)&&!stack.wood?.reserved&&stack.wood?.spec?.straightness==='straight';
}
function millable(stack:InventoryStack):stack is Stock {
  return eligible(stack)&&stack.itemId==='wood'&&stack.wood.spec.lengthMm>=LOG_MILLING.minLengthMm&&
    stack.wood.spec.thicknessMm>=LOG_MILLING.minDiameterMm;
}

/** A centred stack of boards inside the trimmed circular cross section. No joining offcuts. */
type Blank=typeof FIT_BLANKS[number];
function boards(spec:Pick<WoodSpec,'lengthMm'|'thicknessMm'>,blank:Blank){
  const {edgeTrim,endTrim,kerf,panelThickness}=FIT_SAW;
  const core=spec.thicknessMm-2*edgeTrim;
  if(core<blank.panelWidth)return 0;
  const height=Math.sqrt(core**2-blank.panelWidth**2);
  const layers=Math.floor((height+kerf)/(panelThickness+kerf));
  const rows=Math.floor((spec.lengthMm-2*endTrim+kerf)/(blank.panelLength+kerf));
  return layers*Math.max(0,rows);
}

/** Each example uses the same stock independently. No trial, remnant or sign is a camp reward. */
function estimate(stocks:Stock[],blank:Blank,choices:{length:number;diameter:number}[]){
  const {shortLength,kerf,stickWidth,legLength}=FIT_SAW;
  const perLeg=legLength/shortLength;
  const stickSlots=(spec:WoodSpec)=>spec.thicknessMm>=Math.hypot(stickWidth,stickWidth)?
    Math.floor((spec.lengthMm+kerf)/(shortLength+kerf)):0;
  let panels=0,slots=0,longSlots=0;
  for(const stock of stocks){
    const spec=stock.wood.spec;
    if(stock.itemId==='wood'){
      panels+=boards(spec,blank)*stock.quantity;
    }else{
      // One 40 × 40 section along a stick. Reserve two adjacent short slots for a long leg,
      // including a small trim allowance. Two separate short pieces never make a long leg.
      const perStick=stickSlots(spec);
      slots+=perStick*stock.quantity;
      longSlots+=Math.floor(perStick/perLeg)*stock.quantity;
    }
  }
  const sets=(boards:number,allSlots:number,legs:number)=>Math.min(Math.floor(boards/blank.panels),
    Math.floor(allSlots/(blank.shorts+perLeg*blank.legs)),blank.legs?Math.floor(legs/blank.legs):Infinity);
  // Show the trade-off before committing, without cloning the inventory per batch.
  const gain=stickSlots(LOG_MILLING.straightStock);
  const after=choices.map(choice=>sets(
    panels-boards({lengthMm:choice.length,thicknessMm:choice.diameter},blank),
    slots+gain*LOG_MILLING.pieces,longSlots+Math.floor(gain/perLeg)*LOG_MILLING.pieces));
  return {...blank,sets:sets(panels,slots,longSlots),after,missingPanels:Math.max(0,blank.panels-panels),
    missingLegs:Math.max(0,blank.legs-longSlots),
    missingShorts:Math.max(0,blank.shorts-(slots-Math.min(longSlots,blank.legs)*perLeg))};
}

export function woodMillingSnapshot(inventory:InventoryState){
  const stocks=inventory.stacks.filter(eligible);
  // Offer a smaller ordinary log first. Higher-grade and larger pieces can be kept for building.
  const choices=stocks.filter(millable).map(s=>({
    key:stackKey(s),quantity:s.quantity,quality:ITEM_CATALOG.qualities.get(s.qualityId)!.name,
    fine:s.qualityId==='fine',moisture:moistureName(readWoodCondition(s).moisture),
    diameter:s.wood.spec.thicknessMm,length:s.wood.spec.lengthMm,
  })).sort((a,b)=>Number(a.fine)-Number(b.fine)||a.diameter-b.diameter||a.length-b.length);
  return {revision:inventory.revision,choices,logCount:choices.reduce((n,s)=>n+s.quantity,0),
    estimates:FIT_BLANKS.map(blank=>estimate(stocks,blank,choices))};
}
export type WoodMillingSnapshot=ReturnType<typeof woodMillingSnapshot>;

/** Recheck location and identity, then replace exactly one log and its offcuts in one transaction. */
export function millStoredLog(host:CarryHost,key:string,revision:number,blockers:Collider[]){
  const rack=CAMP_PROPS.logs;
  if(host.selected!==rack.id||!storageNear(host.player)||
    !canInteract(host.player,rack,blockers.filter(b=>b.id!==rack.id),travelAccess(host)))return '先走到原木架旁再开料。';
  const inventory=host.inventory;
  if(!Number.isSafeInteger(revision+1))return '库存版本已用尽，未开料。';
  if(inventory.revision!==revision)return '架上的木料变了，请重新选一根。';
  const source=inventory.stacks.find(s=>millable(s)&&stackKey(s)===key);
  if(!source)return '这根原木还没入库，或尺寸和弯直不合适。';
  const {straightStock,pieces,fuel}=LOG_MILLING;
  const condition=readWoodCondition(source);
  const inventoryAfter=inventoryTransaction(inventory,[
    {...source,delta:-1},
    {itemId:'branch',qualityId:source.qualityId,wood:woodBatch({...straightStock}),woodCondition:condition,delta:pieces},
    {itemId:'scrap-fuel',qualityId:'ordinary',woodCondition:condition,delta:fuel},
  ],ITEM_CATALOG,revision);
  host.inventory=inventoryAfter;
  return `开了 1 根原木，${pieces} 根直料和 ${fuel} 份碎柴已分开放好。`;
}
