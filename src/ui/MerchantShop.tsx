import {useEffect,useState} from 'react';
import type {MerchantOrder,MerchantSnapshot} from '../domain/merchant.ts';
import {GameIcon} from './GameIcon.tsx';
import {itemIcon,ownedIcon} from './art-icons.ts';
import {merchantOrderSummary} from './merchant-order.ts';
import {IconTabs,ItemBrowser,ItemHeading,ItemNotes,MenuAction,QuantityControl} from './ItemBrowser.tsx';
import type {MenuItem} from './ItemBrowser.tsx';
import {VisitorStory} from './VisitorStory.tsx';

type ShopItem=MenuItem&{
  listing?:MerchantSnapshot['listings'][number];
  sale?:MerchantSnapshot['saleables'][number];
  stackSale?:MerchantSnapshot['stackSaleables'][number];
};
const categories=[{id:'all',name:'全部',icon:'inventory'},{id:'food',name:'食物',icon:'trail-rations'},{id:'material',name:'材料',icon:'canvas-roll'},{id:'blueprint',name:'图纸',icon:'blueprint'},{id:'consumable',name:'日用',icon:'merchant-soap'}] as const;
export function MerchantShop({view,disabled,onCheckout}:{view:MerchantSnapshot;disabled:boolean;onCheckout:(order:MerchantOrder)=>boolean}){
  const [mode,setMode]=useState('buy'),[buy,setBuy]=useState<Record<string,number>>({}),[sell,setSell]=useState<string[]>([]);
  const [sellStacks,setSellStacks]=useState<Record<string,number>>({});
  useEffect(()=>{setBuy({});setSell([]);setSellStacks({});},[view.index]);
  const bill=merchantOrderSummary(view,buy,sell,sellStacks);
  const buyItems:ShopItem[]=view.listings.map(item=>({id:`buy:${item.id}`,name:item.name,icon:item.kind==='blueprint'?'blueprint':itemIcon(item.itemId??''),category:item.category,listing:item,quantity:buy[item.id]||undefined,badge:item.learned?'✓':item.remaining===0?'售罄':undefined}));
  const sellItems:ShopItem[]=[
    ...view.saleables.map(item=>({id:`sell:${item.id}`,name:item.name,icon:ownedIcon(item.definitionId,item.rarity),sale:item,badge:sell.includes(item.id)?'待售':undefined})),
    ...view.stackSaleables.map(item=>({id:`sell-stack:${item.key}`,name:item.name,icon:itemIcon(item.itemId),stackSale:item,quantity:sellStacks[item.key]||undefined})),
  ];
  const items=mode==='buy'?buyItems:mode==='sell'?sellItems:[...buyItems.filter(item=>buy[item.listing!.id]>0),
    ...sellItems.filter(item=>item.sale?sell.includes(item.sale.id):!!sellStacks[item.stackSale!.key])];
  function quantity(id:string,value:number){const item=view.listings.find(p=>p.id===id);if(!item||item.learned||disabled)return;setBuy(v=>({...v,[id]:Math.max(0,Math.min(item.remaining,value))}));}
  function checkout(order:MerchantOrder){
    if(!disabled&&onCheckout({...order,expectedInventoryRevision:view.inventoryRevision})){
      setBuy({});setSell([]);setSellStacks({});
    }
  }
  return <VisitorStory key={`${view.day}:${view.index}`} day={view.day} visitIndex={view.index} disabled={disabled}>
    <section className="wood-shop" aria-label="行商货箱">
    <div className="wood-shop-tools"><span className="wood-coins"><GameIcon name="copper-coins" size={27}/><strong>{view.coins}</strong></span><IconTabs label="交易模式" tabs={[{id:'buy',name:'买入'},{id:'sell',name:'卖出'},{id:'bill',name:`货单 ${bill.count}`}]} value={mode} onChange={setMode}/>{view.giftAvailable&&<button className="wood-gift" disabled={disabled} onClick={()=>checkout({buy:[],sellIds:[],welcome:true})} aria-label="领取见面礼"><GameIcon name="trail-rations" size={27}/><span>见面礼</span></button>}</div>
    <ItemBrowser key={`${mode}:${view.index}`} label={mode==='buy'?'商店货单':mode==='sell'?'可售货物':'待结算货单'} items={items} categories={mode==='buy'?categories:undefined} empty={mode==='sell'?'把可收购的林产或成品存进营地仓库':mode==='bill'?'货单为空':'本次没有这类货物'} renderDetail={item=>{
      const {listing,sale,stackSale}=item,price=(listing??sale??stackSale)!.price;
      const detail=listing?.detail??(stackSale?'收购额度由同组林产共用。':'成品收回仓库后可以出售。');
      return <><ItemHeading name={item.name} icon={item.icon} subtitle={<><GameIcon name="copper-coins" size={18}/>{price} / {stackSale?'份':'件'}</>}/><ItemNotes text={`${detail} 行商收购余额 ${view.budgetLeft}，货车余量 ${view.cargoLeft}。未还粮款 ${view.debt}，卖货所得先还粮款。`}>
        {listing?<><p className="wood-note">{listing.learned?'已掌握':typeof listing.uses==='number'?`可制作 ${listing.uses} 次 · 余 ${listing.remaining}`:`余 ${listing.remaining} 件`}</p><QuantityControl min={0} value={buy[listing.id]??0} max={disabled||listing.learned?0:listing.remaining} onChange={value=>quantity(listing.id,value)}/></>:
          sale?<><p className="wood-note">占 {sale.cargoUnits} 格 · 同类还收 {sale.remainingDemand}</p><div className="wood-actions"><MenuAction icon="trade" disabled={disabled||!sell.includes(sale.id)&&sale.remainingDemand<=0} onClick={()=>setSell(v=>v.includes(sale.id)?v.filter(id=>id!==sale.id):[...v,sale.id])}>{sell.includes(sale.id)?'移出货单':'加入待售'}</MenuAction></div></>:
          stackSale&&<><p className="wood-note">仓库 {stackSale.quantity} 份 · 同类还收 {stackSale.remainingDemand} 份</p>
            <QuantityControl min={0} value={sellStacks[stackSale.key]??0} max={disabled?0:Math.min(stackSale.quantity,stackSale.remainingDemand)}
              onChange={value=>{if(!disabled)setSellStacks(previous=>({...previous,[stackSale.key]:value}));}}/></>}
      </ItemNotes></>;
    }}/>
    <footer className="wood-checkout"><div><span>买 {bill.spend} · 卖 {bill.earn}</span><strong>结算后 {bill.coinsAfter} 铜币</strong>{bill.repayment>0&&<small>还粮款 {bill.repayment}</small>}{bill.credit>0&&<small>赊账 {bill.credit} · 总欠 {bill.debtAfter}</small>}</div><MenuAction icon="trade" disabled={disabled||!bill.count||!!bill.reason} onClick={()=>checkout({buy:bill.buyLines.map(item=>({id:item.id,quantity:buy[item.id]})),sellIds:sell,sellStacks:bill.stackLines.map(({key,quantity})=>({key,quantity}))})}>结算 {bill.count||''}</MenuAction></footer>
    {bill.reason&&<p className="wood-reason" role="status">{bill.reason}</p>}
    </section>
  </VisitorStory>;
}
