import {CAMP_VISITOR} from '../content/characters.ts';
import {MERCHANT_BUY_RULES,MERCHANT_CAPACITY,MERCHANT_RARITY_MULTIPLIER,MERCHANT_STACK_BUY_RULES,merchantListings,merchantVisitAt} from '../content/merchant.ts';
import {ITEM_CATALOG,isStableId} from './item-catalog.ts';
import {inventoryTransaction,isRecord,recognizedStack,stackIdentity,stackKey} from './inventory.ts';
import type {InventoryDelta,InventoryStack} from './inventory.ts';
import {canonicalInstances} from './owned-items.ts';
import type {OwnedItem} from './owned-items.ts';
import {BLUEPRINT_SHEET,createBlueprintSheet} from './blueprint-copies.ts';
import type {GameState} from './state.ts';
import {gatheringBusy} from './gathering.ts';
import {ritualBusy} from './ritual.ts';
import {isAvailableMaterial,isStored} from './transport-location.ts';

export type MerchantReceipt = {
  visitIndex:number; at:number; soldIds:string[];
  soldStacks?:{itemId:string;quantity:number}[];
  purchases:{id:string;quantity:number}[]; coinsEarned:number; coinsSpent:number;
};
export type MerchantState = {
  coins:number; debt:number; nextSheet:number; welcomeClaimed:boolean;
  visitIndex:number; purchased:Record<string,number>;
  sold:Record<string,number>; cargoUsed:number; budgetSpent:number;
  receipts:MerchantReceipt[];
};
export const createMerchant=():MerchantState=>({
  coins:100,debt:0,nextSheet:1,welcomeClaimed:false,visitIndex:-1,
  purchased:{},sold:{},cargoUsed:0,budgetSpent:0,receipts:[],
});
const safeInt=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER)=>
  Number.isSafeInteger(v)&&(v as number)>=min&&(v as number)<=max;
const simulationTime=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const safeCounts=(x:unknown):x is Record<string,number> =>
  isRecord(x)&&Object.entries(x).every(([k,v])=>isStableId(k)&&safeInt(v));
export function validateMerchant(raw:unknown):MerchantState {
  if(!isRecord(raw))throw new Error('Invalid merchant ledger');
  const keys=['coins','debt','nextSheet','welcomeClaimed','visitIndex','purchased','sold','cargoUsed','budgetSpent','receipts'];
  if(Object.keys(raw).length!==keys.length||keys.some(key=>!Object.hasOwn(raw,key))||
    !safeInt(raw.coins)||!safeInt(raw.debt,0,MERCHANT_CAPACITY.creditLimit)||
    !safeInt(raw.nextSheet,1)||typeof raw.welcomeClaimed!=='boolean'||
    !safeInt(raw.visitIndex,-1)||!safeCounts(raw.purchased)||!safeCounts(raw.sold)||
    !safeInt(raw.cargoUsed,0,MERCHANT_CAPACITY.cargoUnits)||
    !safeInt(raw.budgetSpent,0,MERCHANT_CAPACITY.buyBudget)||
    !Array.isArray(raw.receipts)||raw.receipts.length>20)throw new Error('Invalid merchant economy state');
  for(const receipt of raw.receipts){
    if(!isRecord(receipt)||!safeInt(receipt.visitIndex)||!simulationTime(receipt.at)||
      !safeInt(receipt.coinsEarned)||!safeInt(receipt.coinsSpent)||
      !Array.isArray(receipt.soldIds)||!receipt.soldIds.every(isStableId)||
      (Object.hasOwn(receipt,'soldStacks')&&(!Array.isArray(receipt.soldStacks)||receipt.soldStacks.length>100||receipt.soldStacks.some((line:unknown)=>
        !isRecord(line)||!isStableId(line.itemId)||!safeInt(line.quantity,1,100))))||
      !Array.isArray(receipt.purchases)||!receipt.purchases.every((line:unknown)=>
        isRecord(line)&&isStableId(line.id)&&safeInt(line.quantity,1,100)))throw new Error('Invalid merchant receipt');
  }
  return structuredClone(raw) as MerchantState;
}
function currentLedger(host:GameState,index:number):MerchantState {
  const ledger=host.merchant;
  return ledger.visitIndex===index?ledger:{...ledger,visitIndex:index,purchased:{},sold:{},cargoUsed:0,budgetSpent:0};
}
type MerchantSaleTerms={demandId:string;remainingDemand:number;price:number;cargoUnits:number};
type MerchantSaleLine=MerchantSaleTerms&{quantity:number};
type MerchantSaleCapacity={cargoLeft:number;budgetLeft:number};
const saleCapacity=(ledger:MerchantState):MerchantSaleCapacity=>({
  cargoLeft:MERCHANT_CAPACITY.cargoUnits-ledger.cargoUsed,
  budgetLeft:MERCHANT_CAPACITY.buyBudget-ledger.budgetSpent,
});
const stackBuyRuleByItem=new Map(MERCHANT_STACK_BUY_RULES.flatMap(rule=>rule.itemIds.map(id=>[id,rule] as const)));

function ownedSale(item:OwnedItem,ledger:MerchantState){
  const rule=MERCHANT_BUY_RULES[item.definitionId as keyof typeof MERCHANT_BUY_RULES];
  if(item.location.kind!=='inventory'||item.definitionId===BLUEPRINT_SHEET||!rule||('status' in rule&&rule.status==='planned')||
    ITEM_CATALOG.ownedItems.get(item.definitionId)?.status!=='active')return null;
  const rarity=typeof item.rarityId==='string'?item.rarityId:'common';
  return {id:item.instanceId,name:rule.name,icon:rule.icon,rarity,definitionId:item.definitionId,
    demandId:item.definitionId,remainingDemand:Math.max(0,rule.perVisit-(ledger.sold[item.definitionId]??0)),
    price:Math.round(rule.basePrice*(MERCHANT_RARITY_MULTIPLIER[rarity]??1)),cargoUnits:rule.cargoUnits};
}

function stackSale(stack:InventoryStack,ledger:MerchantState){
  const rule=stackBuyRuleByItem.get(stack.itemId),item=ITEM_CATALOG.items.get(stack.itemId);
  if(!rule||item?.status!=='active'||!recognizedStack(stack)||stack.quantity<=0||
    !isStored(stack)||!isAvailableMaterial(stack)||stack.wood?.reserved)return null;
  return {key:stackKey(stack),itemId:stack.itemId,qualityId:stack.qualityId,name:item.name,quantity:stack.quantity,
    demandId:rule.id,remainingDemand:Math.max(0,rule.perVisit-(ledger.sold[rule.id]??0)),price:rule.unitPrice,cargoUnits:rule.cargoUnits};
}

export function merchantSnapshot(host:GameState) {
  const visit=merchantVisitAt(host.time),ledger=currentLedger(host,visit.index);
  const listings=merchantListings(host.seed,visit.index);
  return {
    ...visit,coins:ledger.coins,debt:ledger.debt,
    inventoryRevision:host.inventory.revision,
    ...saleCapacity(ledger),
    giftAvailable:visit.parked&&!ledger.welcomeClaimed,
    listings:listings.map(item=>({...item,remaining:Math.max(0,item.stock-(ledger.purchased[item.id]??0)),
      learned:item.kind==='blueprint'&&item.uses===null&&host.workshop.blueprints.includes(item.blueprintId??'')})),
    saleables:(host.inventory.instances??[]).map(item=>ownedSale(item,ledger)).filter(sale=>sale!==null),
    stackSaleables:host.inventory.stacks.map(stack=>stackSale(stack,ledger)).filter(sale=>sale!==null),
  };
}
export type MerchantBuyLine={id:string;quantity:number};
export type MerchantStackSellLine={key:string;quantity:number};
export type MerchantOrder={
  buy:MerchantBuyLine[];sellIds:string[];sellStacks?:MerchantStackSellLine[];
  expectedInventoryRevision?:number;welcome?:boolean;
};
export type MerchantTradeResult={ok:boolean;message:string};
const failed=(message:string):MerchantTradeResult=>({ok:false,message});

/** Sales repay existing debt first. Only the ration part of a purchase can be financed. */
export function quoteMerchantPayment(ledger:Pick<MerchantState,'coins'|'debt'>,earned:number,spent:number,rationCost:number){
  const repayment=Math.min(ledger.debt,earned);
  const available=ledger.coins+earned-repayment;
  const credit=Math.max(0,spent-available);
  const debtAfter=ledger.debt-repayment+credit;
  const reason=!safeInt(available)?'铜币数额超出上限。':
    credit>rationCost?'铜币不足。粮袋之外的货物需要现付。':
    debtAfter>MERCHANT_CAPACITY.creditLimit?`购粮后会超过 ${MERCHANT_CAPACITY.creditLimit} 铜币赊账上限。先还一部分旧账。`:'';
  return {repayment,credit,debtAfter,coinsAfter:available+credit-spent,reason};
}

/** Preview and checkout use the same combined limits for instances and stack quantities. */
export function quoteMerchantSales(capacity:MerchantSaleCapacity,lines:readonly MerchantSaleLine[]){
  const demand=new Map<string,number>();
  let earned=0,cargo=0,demandExceeded=false;
  for(const line of lines){
    const count=(demand.get(line.demandId)??0)+line.quantity;
    demand.set(line.demandId,count);
    if(count>line.remainingDemand)demandExceeded=true;
    earned+=line.quantity*line.price;
    cargo+=line.quantity*line.cargoUnits;
  }
  const reason=demandExceeded?'同类货物超出本次收购数量。':
    cargo>capacity.cargoLeft?'货车空间不足。':earned>capacity.budgetLeft?'行商收购预算不足。':'';
  return {earned,cargo,demand,reason};
}

/** Staged buy/sell order is validated entirely before a single world-state assignment. */
export function exchangeMerchant(host:GameState,order:MerchantOrder):MerchantTradeResult {
  if(host.selected!==CAMP_VISITOR.id||
    Math.hypot(host.player.x-CAMP_VISITOR.x,host.player.z-CAMP_VISITOR.z)>3)return failed('走近货车后再交易。');
  const visit=merchantVisitAt(host.time);
  if(!visit.parked)return failed('行商尚未停稳，或已经离开。');
  if(host.workshop.job||host.forestry.active||gatheringBusy(host.gathering)||ritualBusy(host))return failed('先完成手上的动作。');
  const stackLines=order.sellStacks===undefined?[]:order.sellStacks;
  if(!Array.isArray(order.buy)||!Array.isArray(order.sellIds)||!Array.isArray(stackLines)||
    order.buy.length>30||order.sellIds.length+stackLines.length>100||
    order.buy.some(line=>!line||!isStableId(line.id)||!safeInt(line.quantity,1,100))||
    order.sellIds.some(id=>!isStableId(id))||
    stackLines.some(line=>!line||typeof line.key!=='string'||!line.key||!safeInt(line.quantity,1,100))||
    new Set(order.buy.map(x=>x.id)).size!==order.buy.length||
    new Set(order.sellIds).size!==order.sellIds.length||new Set(stackLines.map(line=>line.key)).size!==stackLines.length)return failed('交易清单无效。');
  if((stackLines.length||order.expectedInventoryRevision!==undefined)&&order.expectedInventoryRevision!==host.inventory.revision)
    return failed('货单已变化，请重新选择。');
  const ledger=currentLedger(host,visit.index),listingById=new Map(merchantListings(host.seed,visit.index).map(item=>[item.id,item]));
  const saleLines:MerchantSaleLine[]=[];
  const soldStacks:NonNullable<MerchantReceipt['soldStacks']>=[];
  const sold={...ledger.sold},purchased={...ledger.purchased};
  let coinsSpent=0,rationCost=0,nextSheet=ledger.nextSheet;
  const addedSheets:OwnedItem[]=[];
  const deltas:InventoryDelta[]=[];
  let addedPermanent:string[]=[];
  for(const id of order.sellIds){
    const item=host.inventory.instances?.find(i=>i.instanceId===id);
    const sale=item&&ownedSale(item,ledger);
    if(!sale)return failed('只能出售已收回仓库的可交易成品。');
    saleLines.push({...sale,quantity:1});
  }
  if(stackLines.length){
    const stackByKey=new Map(host.inventory.stacks.map(stack=>[stackKey(stack),stack]));
    for(const line of stackLines){
      const stack=stackByKey.get(line.key),sale=stack&&stackSale(stack,ledger);
      if(!stack||!sale||line.quantity>sale.quantity)return failed('可售库存已变化。请先把货物存进营地仓库，再重新选取。');
      saleLines.push({...sale,quantity:line.quantity});
      soldStacks.push({itemId:sale.itemId,quantity:line.quantity});
      deltas.push({...stackIdentity(stack),delta:-line.quantity});
    }
  }
  const sales=quoteMerchantSales(saleCapacity(ledger),saleLines);
  if(sales.reason)return failed(sales.reason);
  const coinsEarned=sales.earned;
  for(const [id,quantity] of sales.demand)sold[id]=(sold[id]??0)+quantity;
  for(const line of order.buy){
    const listing=listingById.get(line.id);
    if(!listing)return failed('这件货物不在本次货单中。');
    if((purchased[line.id]??0)+line.quantity>listing.stock)return failed('这件货物没有那么多库存。');
    if(listing.kind==='blueprint'&&line.quantity!==1)return failed('图纸每次只能购买一张。');
    if(listing.kind==='blueprint'&&host.workshop.blueprints.includes(listing.blueprintId??''))return failed('已经掌握这张图纸。');
    const cost=listing.price*line.quantity;
    coinsSpent+=cost;
    if(!safeInt(coinsSpent))return failed('交易数额过大。');
    if(listing.id==='supply.food')rationCost+=cost;
    purchased[line.id]=(purchased[line.id]??0)+line.quantity;
    if(listing.kind==='stack'){
      if(!listing.itemId||ITEM_CATALOG.items.get(listing.itemId)?.status!=='active')return failed('商品尚未开放。');
      deltas.push({itemId:listing.itemId,qualityId:'ordinary',delta:line.quantity});
    }else if(listing.blueprintId){
      if(listing.uses===null){addedPermanent.push(listing.blueprintId);}
      else {
        if(!safeInt(nextSheet+1)||!safeInt(listing.uses,1,100))return failed('图纸编号或使用次数无效。');
        addedSheets.push(createBlueprintSheet(host.seed,nextSheet++,listing.blueprintId,listing.uses!,host.time));
      }
    }
  }
  const claim=order.welcome===true;
  if(claim&&ledger.welcomeClaimed)return failed('见面礼已经领取过了。');
  if(claim){deltas.push({itemId:'trail-rations',qualityId:'ordinary',delta:1});
    if(!host.workshop.blueprints.includes('blueprint.stump-cozy'))addedPermanent.push('blueprint.stump-cozy');
  }
  if(!claim&&!order.buy.length&&!saleLines.length)return failed('先选几件货物。');
  const payment=quoteMerchantPayment(ledger,coinsEarned,coinsSpent,rationCost);
  if(payment.reason)return failed(payment.reason);
  let inventory;
  try{inventory=inventoryTransaction(host.inventory,deltas);}
  catch{return failed('交易物资未能入库，本次未扣款。');}
  const sellIds=new Set(order.sellIds);
  inventory.instances=canonicalInstances([...(inventory.instances??[]).filter(i=>!sellIds.has(i.instanceId)),...addedSheets]);
  const newLedger:MerchantState={
    ...ledger,coins:payment.coinsAfter,debt:payment.debtAfter,
    nextSheet,welcomeClaimed:ledger.welcomeClaimed||claim,purchased,sold,cargoUsed:ledger.cargoUsed+sales.cargo,
    budgetSpent:ledger.budgetSpent+coinsEarned,
    receipts:[...ledger.receipts,{visitIndex:visit.index,at:host.time,
      soldIds:[...order.sellIds],...(soldStacks.length?{soldStacks}:{}),purchases:order.buy.map(x=>({...x})),
      coinsEarned,coinsSpent}].slice(-20),
  };
  if(!safeInt(newLedger.coins))return failed('交易余额无效。');
  host.inventory=inventory;host.merchant=newLedger;
  host.workshop={...host.workshop,blueprints:[...new Set([...host.workshop.blueprints,...addedPermanent])]};
  const repayment=payment.repayment?` · 已还旧账 ${payment.repayment}`:'';
  const debt=newLedger.debt?` · 当前欠款 ${newLedger.debt}`:'';
  return {ok:true,message:`${claim?'收下见面礼 · ':''}交易完成，余额 ${newLedger.coins} 铜币${repayment}${debt}`};
}

export type MerchantSnapshot=ReturnType<typeof merchantSnapshot>;
