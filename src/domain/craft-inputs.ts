import {craftProfile} from '../content/parametric-crafting.ts';
import {ITEM_CATALOG} from './item-catalog.ts';
import {recognizedStack,stackIdentity,stackKey} from './inventory.ts';
import type {InventoryStack,InventoryDelta} from './inventory.ts';
import {isAvailableMaterial} from './transport-location.ts';
import type {GameState} from './state.ts';
import {readWoodCondition,isWeatherWood} from './wood-condition.ts';
import {WEATHER_RULES} from '../content/weather.ts';

/** Keep straight stock for fitted pieces when a general recipe accepts curved or shorter wood. */
function preferOrdinaryStock(a:InventoryStack,b:InventoryStack){
  const sa=a.wood?.spec,sb=b.wood?.spec;
  return Number(a.qualityId==='fine')-Number(b.qualityId==='fine')||
    Number(sa?.straightness==='straight')-Number(sb?.straightness==='straight')||
    (sa?.lengthMm??0)-(sb?.lengthMm??0)||(sa?.thicknessMm??0)-(sb?.thicknessMm??0);
}

/** Resolve the registered recipe, preserving batch metadata and transport restrictions. */
export function craftMaterialDebits(host:GameState,blueprintId:string):InventoryDelta[]|null{
  const profile=craftProfile(blueprintId);if(!profile||profile.status!=='active')return null;
  const used=new Map<InventoryStack,number>(),debits:InventoryDelta[]=[];
  for(const input of profile.inputs){
    if(input.handling!=='consume')return null;
    let left=input.quantity;
    const candidates=host.inventory.stacks.filter(stack=>recognizedStack(stack)&&isAvailableMaterial(stack)&&
      !stack.wood?.reserved&&input.typeIds.includes(ITEM_CATALOG.items.get(stack.itemId)?.typeId??''));
    if(input.typeIds.length===1&&['wood.branch','wood.log'].includes(input.typeIds[0]))candidates.sort(preferOrdinaryStock);
    for(const stack of candidates){
      const quantity=Math.min(left,stack.quantity-(used.get(stack)??0));
      if(quantity>0){debits.push({...stackIdentity(stack),delta:-quantity});used.set(stack,(used.get(stack)??0)+quantity);left-=quantity;}
      if(!left)break;
    }
    if(left)return null;
  }
  return debits;
}
export function craftMaterialCosts(host:GameState,blueprintId:string){
  return (craftProfile(blueprintId)?.inputs??[]).map(input=>({
    name:input.typeIds.includes('wood.branch')?(input.typeIds.includes('wood.log')?'中小料或原木':'中小料'):'原木',quantity:input.quantity,
    available:host.inventory.stacks.filter(stack=>recognizedStack(stack)&&isAvailableMaterial(stack)&&!stack.wood?.reserved&&input.typeIds.includes(ITEM_CATALOG.items.get(stack.itemId)?.typeId??'')).reduce((sum,stack)=>sum+stack.quantity,0),
  }));
}

/** Evaluate the same recipe-selected batches that the final transaction consumes. */
export function craftWoodMoisture(host:GameState,blueprintId:string):number{
  const debits=craftMaterialDebits(host,blueprintId);
  if(!debits)return WEATHER_RULES.initialMoisture;
  let total=0,weighted=0;
  for(const debit of debits){
    if(!isWeatherWood(debit))continue;
    const stack=host.inventory.stacks.find(item=>stackKey(item)===stackKey(debit));
    if(!stack)continue;
    total-=debit.delta;
    weighted-=readWoodCondition(stack).moisture*debit.delta;
  }
  return total?weighted/total:WEATHER_RULES.initialMoisture;
}
