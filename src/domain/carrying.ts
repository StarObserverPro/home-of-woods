import {woodcraftItem,woodShape} from './woodcraft.ts';
import {harvestBatchId,harvestTreeId} from './harvest.ts';
import type {TimberTrip} from './timber-trip.ts';
import type {RegionalHost} from '../world/regions.ts';
import {travelAccess} from '../world/regions.ts';
import {CARRY_ITEMS,CARRY_PROFILES,CARRY_RULES,LOG_DRAG} from '../content/carrying.ts';
import {heavyLaborAllowed} from './food.ts';
import type {FoodState} from './food.ts';
import type {CarryMethod,CarryProfile} from '../content/carrying.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import type {Point} from '../content/world.ts';
import {ITEM_CATALOG} from './item-catalog.ts';
import type {ItemCatalog} from './item-catalog.ts';
import type {CarrySize} from '../content/carrying.ts';
import {inventoryTransaction,stackIdentity,stackKey,recognizedStack} from './inventory.ts';
import type {InventoryState,InventoryStack,StackIdentity} from './inventory.ts';
import {carryMethod,isCarried,isStored,isAvailableMaterial,transportLocation} from './transport-location.ts';
import type {TransportLocation} from './transport-location.ts';
import {canInteract} from './gathering.ts';
import {canStand,canWalkSegment,findPath} from './navigation.ts';
import type {Collider} from '../world/layout.ts';

const ramp=(n:number,soft:number,hard:number)=>Math.max(0,Math.min(1,(n-soft)/(hard-soft)));
export const CARRY_BULK_LIMIT_REASON='手里放不下了，先打捆、放下或回营存放。';
/** Optional registries let a mounted module use the same load/speed rules for its items. */
export function carryingLoad(stacks:readonly InventoryStack[], profile:CarryProfile=CARRY_PROFILES.hands, terrainEffort=1, registry?:{sizes:Readonly<Record<string,CarrySize>>;catalog:ItemCatalog}) {
  if(!Number.isFinite(terrainEffort)||terrainEffort<=0)throw new Error('Invalid transport effort');
  let weight=profile.tare,bulk=0,unknown=false,unsupported=false,bundled=false;
  for(const s of stacks){
    if(!Number.isSafeInteger(s.quantity)||s.quantity<0)throw new Error('Invalid carrying quantity');
    const size=(registry?.sizes??CARRY_ITEMS)[s.itemId];
    if(!size||!recognizedStack(s,registry?.catalog??ITEM_CATALOG)){unknown=true;continue;}
    unsupported ||= profile.excludes.includes(s.itemId);
    weight+=s.quantity*size.weight;
    const factor=profile.bundle?size.bundleFactor:1;
    bulk+=s.quantity*size.bulk*factor;
    bundled ||= factor<1&&s.quantity>0;
  }
  const effort=weight*profile.effortFactor*terrainEffort;
  const severity=Math.max(ramp(effort,profile.comfortWeight,profile.effortLimit),ramp(bulk,profile.comfortBulk,profile.bulkLimit));
  const handling=profile.bundle&&!bundled?1:profile.handling;
  const speed=unknown?CARRY_RULES.minSpeed:Math.max(CARRY_RULES.minSpeed,handling*(1-(1-CARRY_RULES.minSpeed)*severity));
  const reason=unknown?'这件物品的搬运规格尚未登记。':unsupported?'这种携具放不下这类长木料。':weight>profile.weightLimit+1e-8?'太重了，先放下一些材料。':bulk>profile.bulkLimit+1e-8?CARRY_BULK_LIMIT_REASON:'';
  return {weight,bulk,effort,speed,reason,weightLimit:profile.weightLimit,bulkLimit:profile.bulkLimit};
}
export const carriedStacks=(inventory:InventoryState)=>inventory.stacks.filter(isCarried);
export const draggingLog=(inventory:InventoryState)=>inventory.stacks.some(s=>s.itemId==='wood'&&isCarried(s));
/** Signed grade along the step. A downhill skid still needs braking. */
export function currentLoad(inventory:InventoryState,grade=0){
  const load=carryingLoad(carriedStacks(inventory),CARRY_PROFILES[carryMethod(inventory.carryMode)]);
  if(load.reason||!draggingLog(inventory))return load;
  const resistance=Math.abs(grade)*(grade>0?LOG_DRAG.uphill:LOG_DRAG.braking);
  return {...load,speed:Math.max(CARRY_RULES.minSpeed,LOG_DRAG.levelSpeed-resistance)};
}
export function carryAdditionReason(inventory:InventoryState,item:StackIdentity,quantity:number){
  if(!Number.isSafeInteger(quantity)||quantity<=0)return '搬运数量无效。';
  return carryingLoad([...carriedStacks(inventory),{...item,quantity}],CARRY_PROFILES[carryMethod(inventory.carryMode)]).reason;
}
export function atLocation(item:StackIdentity,location?:TransportLocation):StackIdentity{
  const result=stackIdentity(item);delete result.transport;
  if(location)result.transport=structuredClone(location);
  else {
    // Delivery completes either kind of timber obligation.
    delete result.harvest;
    delete result.cutBatch;
    delete result.cutTree;
    delete result.expeditionHarvest;
  }
  if(item.woodCondition)result.woodCondition=structuredClone(item.woodCondition);
  return result;
}
export function awardCarried(inventory:InventoryState,item:StackIdentity,quantity:number){
  const reason=carryAdditionReason(inventory,item,quantity);if(reason)throw new Error(reason);
  return inventoryTransaction(inventory,[{...atLocation(item,{kind:'carried'}),delta:quantity}]);
}
export function awardGround(inventory:InventoryState,item:StackIdentity,quantity:number,point:Point){
  return inventoryTransaction(inventory,[{...atLocation(item,{kind:'ground',x:point.x,z:point.z}),delta:quantity}]);
}
export const groundId=(stack:StackIdentity)=>`haul:${stackKey(stack)}`;
export const groundStacks=(inventory:InventoryState)=>inventory.stacks.filter(s=>transportLocation(s)?.kind==='ground');
export function groundItem(inventory:InventoryState,id:string|null){return id?groundStacks(inventory).find(s=>groundId(s)===id):undefined;}
export const storageNear=(point:Point)=>Math.hypot(point.x-CAMP_PROPS.logs.x,point.z-CAMP_PROPS.logs.z)<=CARRY_RULES.storageReach;
export type CarryHost=RegionalHost&{inventory:InventoryState;player:Point&{facing?:number};selected:string|null;route:Point[];food?:FoodState;time?:number;forestry?:{active:{id:string}|null}};
export type CarryIntent={kind:'take'|'withdraw'|'drop';key:string;quantity?:number|'max'}|{kind:'store';key?:string}|{kind:'method';method:CarryMethod};
/** Put a log beside the player's boots with both ends supported on reachable ground. */
function dropPoint(host:CarryHost,item:InventoryStack,blockers:Collider[]){
  const {x,z,facing=0}=host.player;
  if(item.itemId==='wood'){
    const access=travelAccess(host),half=woodShape(item).length/2;
    const offsets=[{x:0,z:.9},{x:0,z:-.9},{x:half+.65,z:0},{x:-half-.65,z:0}];
    const ahead=(p:Point)=>p.x*Math.sin(facing)+p.z*Math.cos(facing);
    for(const offset of offsets.sort((a,b)=>ahead(a)-ahead(b))){
      const p={x:x+offset.x,z:z+offset.z};
      if(canInteract(host.player,p,blockers,access)&&
         canWalkSegment({x:p.x-half,z:p.z},{x:p.x+half,z:p.z},blockers,access))return p;
    }
  }
  return {x,z};
}
/** No mutations until every delta, capacity and distance check has succeeded. */
export function changeCarrying(host:CarryHost,intent:CarryIntent,blockers:Collider[]):string{
  const inventory=host.inventory;
  if(intent.kind==='method'){
    const method=carryMethod(intent.method),load=carryingLoad(carriedStacks(inventory),CARRY_PROFILES[method]);
    if(load.reason)return load.reason;
    if(!Number.isSafeInteger(inventory.revision+1))return '库存版本已用尽。';
    host.inventory={...inventory,revision:inventory.revision+1,carryMode:method};
    return method==='bundle'?'已把随身枝料整理成束，重量没有减少。':'已改为双手散拿。';
  }
  if(intent.kind==='store'){
    if(!storageNear(host.player)||!canInteract(host.player,CAMP_PROPS.logs,blockers.filter(c=>c.id!==CAMP_PROPS.logs.id),travelAccess(host)))return '先走近原木架，再把随身材料存入营地。';
    const carried=carriedStacks(inventory).filter(s=>intent.key===undefined||stackKey(s)===intent.key);if(!carried.length)return '手里没有需要存放的材料。';
    host.inventory=inventoryTransaction(inventory,carried.flatMap(s=>[{...s,delta:-s.quantity},{...atLocation(s),delta:s.quantity}]));
    return intent.key===undefined?'随身材料已全部存入营地。':`${ITEM_CATALOG.items.get(carried[0].itemId)?.name??'材料'}已存入营地。`;
  }
  const item=inventory.stacks.find(s=>stackKey(s)===intent.key);
  if(!item||!recognizedStack(item)||item.wood?.reserved)return '这份材料已经变化或暂不能搬动。';
  if(host.forestry?.active&&harvestBatchId(item)===host.forestry.active.id)return '等这一批木料分好堆再搬。';
  let quantity=intent.quantity==='max'?item.quantity:intent.quantity??1;
  if(intent.quantity==='max'&&intent.kind!=='drop'){
    let low=0,high=item.quantity;
    while(low<high){const mid=Math.ceil((low+high)/2);if(carryAdditionReason(inventory,item,mid))high=mid-1;else low=mid;}
    quantity=low;
    if(!quantity)return carryAdditionReason(inventory,item,1)||'已经拿满了。';
  }
  if(!Number.isSafeInteger(quantity)||quantity<=0||quantity>item.quantity)return '搬运数量已变化，请重新选择。';
  if(intent.kind!=='drop'&&item.itemId==='wood'&&host.food&&host.time!==undefined&&!heavyLaborAllowed(host.food,host.time))return '昨天没有吃饱，今天只能搬轻料，先留原木在这里。';
  let location:TransportLocation;
  if(intent.kind==='drop'){
    if(!isCarried(item))return '只能放下随身材料。';
    if(!canStand(host.player,blockers,undefined,travelAccess(host)))return '这里不能放下材料，请先走到空地。';
    location={kind:'ground',...dropPoint(host,item,blockers)};
  }else{
    if(intent.kind==='withdraw'){
      if(!isStored(item))return '这份材料不在营地。';
      if(!storageNear(host.player)||!canInteract(host.player,CAMP_PROPS.logs,blockers.filter(c=>c.id!==CAMP_PROPS.logs.id),travelAccess(host)))return '先走近原木架，再取出材料。';
    }else{
      const p=transportLocation(item);
      if(p?.kind!=='ground')return '这份材料不在地上。';
      if(Math.hypot(p.x-host.player.x,p.z-host.player.z)>CARRY_RULES.pickupReach||!canInteract(host.player,p,blockers,travelAccess(host)))return '先走近这堆材料，隔着障碍不能拿取。';
    }
    const reason=carryAdditionReason(inventory,item,quantity);if(reason)return reason;
    location={kind:'carried'};
  }
  host.inventory=inventoryTransaction(inventory,[{...item,delta:-quantity},{...atLocation(item,location),delta:quantity}]);
  if(host.selected?.startsWith('haul:')&&!groundItem(host.inventory,host.selected))host.selected=null;
  if(item.itemId==='wood'&&intent.kind!=='drop')return '已拿起牵绳，原木在身后拖行。';
  return intent.kind==='drop'?'材料已放在脚边，稍后可以回来拿。':`已拿起 ${quantity} 份${ITEM_CATALOG.items.get(item.itemId)!.name}。`;
}
/** Recheck the line of reach on arrival. A near but occluded pile is not a free pickup. */
export function approachLoad(state:CarryHost,target:Point,blockers:Collider[],unloading:boolean,log=false){
  const rack=CAMP_PROPS.logs;
  const access=travelAccess(state);
  const clear=unloading?blockers.filter(c=>c.id!==rack.id):blockers;
  const inReach=unloading?storageNear(state.player):Math.hypot(state.player.x-target.x,state.player.z-target.z)<=CARRY_RULES.pickupReach;
  const reachable=inReach&&canInteract(state.player,target,clear,access);
  // The stack is laid along X. Stand beside it, not on the cut ends.
  const onLog=(p:Point)=>log&&Math.abs(p.z-target.z)<.6&&Math.abs(p.x-target.x)<1.65;
  if(reachable&&!onLog(state.player))return 'ready';
  const angle=Math.atan2(state.player.z-target.z,state.player.x-target.x);
  const radius=unloading?rack.radius+.95:1.12;
  const stands=unloading?[{x:rack.x-1.15,z:rack.z+radius},{x:rack.x+1.15,z:rack.z-radius}]:[];
  if(log){
    const side=state.player.z>=target.z?radius:-radius;
    stands.push({x:target.x,z:target.z+side},{x:target.x,z:target.z-side});
  }
  for(const offset of [0,1,-1,2,-2,3,-3,4,-4,5,-5,6]){
    const a=angle+offset*Math.PI/6;
    stands.push({x:target.x+radius*Math.cos(a),z:target.z+radius*Math.sin(a)});
  }
  if(!unloading&&!log)stands.push({x:target.x,z:target.z});
  for(const p of stands){
    if(onLog(p)||!canStand(p,blockers,undefined,access)||!canInteract(p,target,clear,access))continue;
    const route=findPath(state.player,p,blockers,access);
    if(route.length){state.route=route;return 'walking';}
  }
  return reachable?'ready':'blocked';
}

export function approachGround(host:CarryHost,id:string,blockers:Collider[]){
  const item=groundItem(host.inventory,id),p=item&&transportLocation(item);
  if(!item||p?.kind!=='ground')return '这堆材料已经移走。';
  if(host.forestry?.active&&harvestBatchId(item)===host.forestry.active.id)return '等这一批木料分好堆再搬。';
  host.selected=id;host.route=[];
  const step=approachLoad(host,p,blockers,false,item.itemId==='wood');
  if(step==='ready')return '已走近，选择拿取的数量。';
  return step==='walking'?'正在走近地上的材料。':'这堆材料暂时没有可达的拿取位置。';
}
type TimberCounts={wood:number;branch:number;scrap:number};
type TimberLot=TimberCounts & {batchId:string;treeId:string;distance:number};
const counts=():TimberCounts=>({wood:0,branch:0,scrap:0});
/** The rack and each unsettled harvest are views over the same stacks. */
export function timberStocks(host:CarryHost){
  const stock=counts(),byBatch=new Map<string,TimberLot>();
  for(const stack of host.inventory.stacks){
    const key=stack.itemId==='wood'?'wood':stack.itemId==='branch'||stack.itemId==='small-wood'?'branch':stack.itemId==='scrap-fuel'?'scrap':null;
    if(!key)continue;
    const location=transportLocation(stack);
    if(!location){stock[key]+=stack.quantity;continue;}
    const batchId=harvestBatchId(stack),treeId=harvestTreeId(stack);
    if(!batchId||!treeId||batchId===host.forestry?.active?.id)continue;
    const lot=byBatch.get(batchId)??{...counts(),batchId,treeId,distance:Infinity};
    lot[key]+=stack.quantity;
    lot.distance=Math.min(lot.distance,location.kind==='ground'?Math.hypot(location.x-host.player.x,location.z-host.player.z):0);
    byBatch.set(batchId,lot);
  }
  return {stock,lots:[...byBatch.values()].sort((a,b)=>a.distance-b.distance)};
}
export function carryingSnapshot(host:CarryHost,trip:TimberTrip|null=null){
  const {stock,lots}=timberStocks(host);
  const lot=trip&&lots.find(item=>item.batchId===trip.batchId);
  const haul=trip?{batchId:trip.batchId,label:trip.label,phase:trip.phase,remaining:lot?lot.wood+lot.branch+lot.scrap:0}:null;
  const load=currentLoad(host.inventory),items=carriedStacks(host.inventory);
  const describe=(s:InventoryStack)=>({key:stackKey(s),movableWood:woodcraftItem(s.itemId)&&isAvailableMaterial(s)&&!s.wood?.reserved,batchId:harvestBatchId(s),itemId:s.itemId,name:ITEM_CATALOG.items.get(s.itemId)?.name??s.itemId,quantity:s.quantity});
  const ground=groundStacks(host.inventory).filter(s=>!host.forestry?.active||harvestBatchId(s)!==host.forestry.active.id).map(s=>{
    const p=transportLocation(s)! as {kind:'ground';x:number;z:number};
    const distance=Math.hypot(host.player.x-p.x,host.player.z-p.z);
    return {...describe(s),id:groundId(s),distance,near:distance<=CARRY_RULES.pickupReach,takeReason:s.itemId==='wood'&&host.food&&host.time!==undefined&&!heavyLaborAllowed(host.food,host.time)?'昨天没有吃饱，今天只适合搬轻料。':carryAdditionReason(host.inventory,s,1)};
  }).sort((a,b)=>a.distance-b.distance);
  const visual=items.some(s=>s.itemId==='wood')?'drag-log':items.some(s=>['branch','small-wood','scrap-fuel'].includes(s.itemId))?'wood-bundle':items.length?'backpack':null;
  return {...load,stock,lots,haul,method:carryMethod(host.inventory.carryMode),items:items.map(describe),ground,storageNear:storageNear(host.player),visual};
}
export type CarryingSnapshot=ReturnType<typeof carryingSnapshot>;
