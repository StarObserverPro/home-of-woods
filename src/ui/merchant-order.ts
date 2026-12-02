import type {MerchantSnapshot} from '../domain/merchant.ts';
import {quoteMerchantPayment,quoteMerchantSales} from '../domain/merchant.ts';

/** Read-only bill preview; the existing domain transaction still validates and commits. */
export function merchantOrderSummary(view:MerchantSnapshot,buy:Record<string,number>,sell:string[],sellStacks:Record<string,number>={}) {
  const buyLines=view.listings.filter(p=>(buy[p.id]??0)>0);
  const sellLines=view.saleables.filter(p=>sell.includes(p.id));
  const selectedStacks=Object.entries(sellStacks).filter(([,quantity])=>quantity!==0);
  const stackLines=view.stackSaleables.filter(p=>sellStacks[p.key]>0).map(p=>({...p,available:p.quantity,quantity:sellStacks[p.key]}));
  const spend=buyLines.reduce((n,p)=>n+p.price*buy[p.id],0);
  const {earned:earn,cargo,reason:saleReason}=quoteMerchantSales(view,[...sellLines.map(p=>({...p,quantity:1})),...stackLines]);
  const rationCost=buyLines.filter(p=>p.id==='supply.food').reduce((n,p)=>n+p.price*buy[p.id],0);
  const payment=quoteMerchantPayment(view,earn,spend,rationCost);
  const stale=buyLines.some(p=>p.learned||buy[p.id]>p.remaining)||sellLines.length!==sell.length||
    Object.entries(buy).some(([id,n])=>n>0&&!view.listings.some(p=>p.id===id))||
    stackLines.length!==selectedStacks.length||selectedStacks.some(([,quantity])=>!Number.isSafeInteger(quantity)||quantity<1||quantity>100)||
    stackLines.some(p=>p.quantity>p.available);
  const reason=stale?'货单已变化，请重新选择':saleReason||payment.reason;
  const count=buyLines.reduce((n,p)=>n+buy[p.id],0)+sellLines.length+stackLines.reduce((n,p)=>n+p.quantity,0);
  return {buyLines,sellLines,stackLines,spend,earn,cargo,...payment,count,reason};
}
