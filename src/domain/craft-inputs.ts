import {craftProfile} from '../content/parametric-crafting.ts';
import {ITEM_CATALOG} from './item-catalog.ts';
import {recognizedStack,stackIdentity} from './inventory.ts';
import type {InventoryStack,InventoryDelta} from './inventory.ts';
import {isAvailableMaterial} from './transport-location.ts';
import type {GameState} from './state.ts';
import {readWoodCondition,isWeatherWood} from './wood-condition.ts';
import {WEATHER_RULES} from '../content/weather.ts';

/** Use small stock before structural timber. Within each line keep fine, straight and long pieces. */
function preferOrdinaryStock(a:InventoryStack,b:InventoryStack){
  const sa=a.wood?.spec,sb=b.wood?.spec;
  return Number(ITEM_CATALOG.items.get(a.itemId)?.resourceLine==='structure-wood')-
    Number(ITEM_CATALOG.items.get(b.itemId)?.resourceLine==='structure-wood')||
    (ITEM_CATALOG.qualities.get(a.qualityId)?.rank??0)-(ITEM_CATALOG.qualities.get(b.qualityId)?.rank??0)||
    Number(sa?.straightness==='straight')-Number(sb?.straightness==='straight')||
    (sa?.lengthMm??0)-(sb?.lengthMm??0)||(sa?.thicknessMm??0)-(sb?.thicknessMm??0);
}

function matchingStock(host:GameState,typeIds:readonly string[]){
  return host.inventory.stacks.filter(stack=>recognizedStack(stack)&&isAvailableMaterial(stack)&&
    !stack.wood?.reserved&&typeIds.includes(ITEM_CATALOG.items.get(stack.itemId)?.typeId??''));
}

/** Keep the original batches until the caller needs either their moisture or their debit identities. */
function selectCraftStock(host:GameState,blueprintId:string){
  const profile=craftProfile(blueprintId);if(!profile||profile.status!=='active')return null;
  const used=new Map<InventoryStack,number>();
  for(const input of profile.inputs){
    if(input.handling!=='consume')return null;
    let left=input.quantity;
    const candidates=matchingStock(host,input.typeIds).sort(preferOrdinaryStock);
    for(const stack of candidates){
      const reserved=used.get(stack)??0;
      const quantity=Math.min(left,stack.quantity-reserved);
      if(quantity>0){used.set(stack,reserved+quantity);left-=quantity;}
      if(!left)break;
    }
    if(left)return null;
  }
  return used;
}
export function craftMaterialDebits(host:GameState,blueprintId:string):InventoryDelta[]|null{
  const stock=selectCraftStock(host,blueprintId);
  return stock&&Array.from(stock,([stack,quantity])=>({...stackIdentity(stack),delta:-quantity}));
}
export function craftMaterialCosts(host:GameState,blueprintId:string){
  return (craftProfile(blueprintId)?.inputs??[]).map(input=>({
    name:input.typeIds.includes('wood.branch')?(input.typeIds.includes('wood.log')?'中小料或原木':'中小料'):'原木',quantity:input.quantity,
    available:matchingStock(host,input.typeIds).reduce((sum,stack)=>sum+stack.quantity,0),
  }));
}

/** Evaluate the same recipe-selected batches that the final transaction consumes. */
export function craftWoodMoisture(host:GameState,blueprintId:string):number{
  const stock=selectCraftStock(host,blueprintId);
  if(!stock)return WEATHER_RULES.initialMoisture;
  let total=0,weighted=0;
  for(const [stack,quantity] of stock){
    if(!isWeatherWood(stack))continue;
    total+=quantity;
    weighted+=readWoodCondition(stack).moisture*quantity;
  }
  return total?weighted/total:WEATHER_RULES.initialMoisture;
}
