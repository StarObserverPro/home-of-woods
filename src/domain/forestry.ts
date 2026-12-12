import {pendingHarvest} from './harvest.ts';
import {draggingLog} from './carrying.ts';
import {regionAt,regionName,regionOpen} from '../world/regions.ts';
import {WORLD_STREAMING} from '../content/regions.ts';
import type {RegionalHost} from '../world/regions.ts';
import {travelAccess} from '../world/regions.ts';
import {crownYield, fellInventory, pilesReachable} from './felling-products.ts';
import {heavyLaborAllowed} from './food.ts';
import type {FoodState} from './food.ts';
import {LOG_HARVEST_LENGTH_MM} from '../content/wood-uses.ts';
import {CAMP_WOODLAND_DIMENSIONS} from '../content/camp-woodland.ts';
export {volumePoints} from '../world/tree-dimensions.ts';
import {volumePoints,treeFootRadius,treeTrunkRadius} from '../world/tree-dimensions.ts';
import {fellingFootwork} from '../world/felling-footwork.ts';
import {fellingSpaceIsClear} from '../world/tree-felling-space.ts';
import {FORESTRY, FORESTRY_TIMING, forestryBeat, forestryDuration, type ForestryStage} from '../content/forestry.ts';
import type {Point} from '../content/world.ts';
import type {Tree,Collider} from '../world/layout.ts';
import { woodBatch, inventoryTypeCount } from './inventory.ts';
import { ITEM_CATALOG } from './item-catalog.ts';
import type { ItemCatalog } from './item-catalog.ts';
import type { InventoryState, WoodBatch } from './inventory.ts';

export type TreeStatus='standing'|'chopping'|'falling'|'stump'|'sapling';
export type TreeLife={
  slotId:string; individualId:string; generation:number; status:TreeStatus;
  felledAt:number|null; regrowAt:number|null; bornAt:number|null; maturesAt:number|null;
  fallDirection:Point; actionId:string|null;
};
export type FellingPrompt='notch'|'saw';
export type ChopAction={side?:number;guidance?:FellingPrompt|'done';id:string;treeId:string;individualId:string;year:number;cost:number;yield:number;reward:{itemId:string;qualityId:string;wood?:WoodBatch};startedAt:number;committedAt:number|null;phase:'chopping'|'falling'|'sorting'};
export type ForestryState={
  ledger:{year:number;base:number;used:number;reserved:number};
  slots:Record<string,TreeLife>; active:ChopAction|null; nextAction:number; completedActions:string[];
};
export type ForestryHost=RegionalHost&{time:number;player:Point&{facing:number;moving:boolean};route:Point[];selected:string|null;forestry:ForestryState;inventory:InventoryState;food?:FoodState};
export type FellingPreview={direction:Point;retreat:Point;stand:Point;reach:number;index:number;count:number;atStand:boolean};
export type ForestrySnapshot={
  wood:number;points:{year:number;available:number;used:number;reserved:number};
  active:{treeId:string;prompt:FellingPrompt|null;phase:ChopAction['phase'];stage:ForestryStage;stepLabel:string;progress:number;hits:number;totalHits:number}|null;
  selectedTree:{id:string;individualId:string;status:TreeStatus;statusLabel:string;distance:number;near:boolean;canChop:boolean;canApproach:boolean;plan:FellingPreview|null;cost:number;yield:number;branches:number;scraps:number;batchId:string|null;reason:string;progress:number}|null;
};
const clamp=(v:number)=>Math.max(0,Math.min(1,v));
export const canFellTree = (tree: Tree|undefined): tree is Tree => tree?.role === 'managed' && !tree.retained;
export const availablePoints=(state:ForestryState)=>state.ledger.base-state.ledger.used-state.ledger.reserved;
export const chopRange=(tree:Tree)=>Math.min(FORESTRY.interactRange,(tree.regeneration?treeTrunkRadius(tree):treeFootRadius(tree))+FORESTRY.reachBeyondTrunk);
export const initialTreeLife = (t: Tree): TreeLife => ({
  slotId:t.id,individualId:t.individualId,generation:t.generation,status:'standing',felledAt:null,regrowAt:null,
  bornAt:null,maturesAt:null,fallDirection:{x:0,z:1},actionId:null,
});
export function createForestry(trees:Tree[]):ForestryState{
  const slots:Record<string,TreeLife>={};
  for(const t of trees)if(t.role!=='scenery')slots[t.id]=initialTreeLife(t);
  return {ledger:{year:1,base:FORESTRY.basePoints,used:0,reserved:0},slots,active:null,nextAction:1,completedActions:[]};
}
export function treeScaleFactor(life:TreeLife|undefined,now:number){
  if(life?.status!=='sapling')return 1;
  return .22+.78*clamp((now-(life.bornAt??now))/FORESTRY.saplingSeconds);
}
export function chopReason(host:ForestryHost,tree:Tree|undefined,preview?:FellingPreview|null):string{
  if(!tree)return '请先选一棵经营树。';
  if(tree.role==='landmark')return '巨木是永久保护的地标，不能砍伐。';
  if(tree.retained)return tree.regeneration?'这株更新树留在林地里继续长。':'这株树是保留木，供林地生长和采集。';
  if(tree.role!=='managed')return '远景林木暂不开放经营。';
  const life=host.forestry.slots[tree.id];
  if(!life)return '这棵树没有有效的个体记录。';
  if(host.forestry.active?.phase==='sorting')return '正在去枝、截段和归堆。';
  if(life.status==='stump')return '树位保留，等待原位补生。';
  if(life.status==='sapling')return '幼树尚未成材，请让它继续生长。';
  if(host.forestry.active)return host.forestry.active.phase==='falling'?'树正在倒下，请稍候。':'正在采伐，可取消或移动离开。';
  if(life.status!=='standing')return '这棵树当前无法砍伐。';
  const region=tree.regionId??regionAt(tree.x,tree.z)??'home-woodland',pending=pendingHarvest(host.inventory,region);
  if(!regionOpen(region,travelAccess(host)))return '先修好跨溪木桥，再到东岸采伐。';
  if(pending)return `${regionName(region)}还有 ${pending} 根原木未入库，先把这一批搬回营地。`;
  if(draggingLog(host.inventory))return '先放下原木，腾出双手再挥斧。';
  if(host.food&&!heavyLaborAllowed(host.food,host.time))return '昨天没有吃饱，今天先采集、散步或做些轻活吧。';
  if(preview===null)return '树冠或退路受阻，暂时没有合适的倒向。';
  if(preview&&!preview.atStand)return '先走到标好的位置。';
  if(Math.hypot(host.player.x-tree.x,host.player.z-tree.z)>chopRange(tree))return '先走近树干，再开始砍伐。';
  if(availablePoints(host.forestry)<volumePoints(tree))return '本年度可用体量点数不足。';
  return '';
}
export function forestryPrompt(host:Pick<ForestryHost,'forestry'|'time'>):FellingPrompt|null {
  const a=host.forestry.active;
  if(!a||a.phase!=='chopping'||!a.guidance||a.guidance==='done')return null;
  return host.time+1e-8>=a.startedAt+FORESTRY_TIMING[a.guidance].start?a.guidance:null;
}

/** A cue accepts a single explicit input. The clock can skip frames, never a cue. */
export function confirmFelling(host:ForestryHost,stage:FellingPrompt):boolean {
  const a=host.forestry.active;
  if(!a||(stage!=='notch'&&stage!=='saw')||forestryPrompt(host)!==stage)return false;
  a.startedAt=Math.max(a.startedAt,host.time-FORESTRY_TIMING[stage].start);
  a.guidance=stage==='notch'?'saw':'done';
  return true;
}
export function startChop(host:ForestryHost,tree:Tree|undefined,blockers?:Collider[],guided=false):{ok:boolean;message:string}{
  if(guided&&!blockers)return {ok:false,message:'先检查倒向和退路。'};
  const reason=chopReason(host,tree);if(reason||!tree)return{ok:false,message:reason};
  const state=host.forestry,life=state.slots[tree.id],cost=volumePoints(tree);
  const dx=tree.x-host.player.x,dz=tree.z-host.player.z,length=Math.hypot(dx,dz);
  if(length<.001)return {ok:false,message:'到树干旁站稳，再选倒向。'};
  const direction={x:dx/length,z:dz/length},access=travelAccess(host);
  if(blockers&&!fellingSpaceIsClear(tree,host.player,blockers,access))
    return {ok:false,message:'这个倒向靠近障碍或水岸，请换一侧站稳再砍。'};
  if(blockers&&!pilesReachable(tree,host.player,direction,blockers,access))
    return {ok:false,message:'这个倒向没有通往料堆的路，请换一侧再砍。'};
  const walk=blockers?fellingFootwork(tree,direction,host.player,blockers,access):null;
  if(blockers&&!walk)return {ok:false,message:'绕树或退开的路被挡住了，请换个倒向。'};
  const id=`chop-${state.nextAction++}-${life.individualId}`;
  const diameter = tree.regeneration ? 2 * treeTrunkRadius(tree) * 1000 / CAMP_WOODLAND_DIMENSIONS.worldUnitsPerMetre
    : (tree.kind==='pine'?500:560)*tree.scale;
  // Dress oversized butt sections to a common working diameter. Smaller poles keep their full size.
  const thicknessMm=cost>1?Math.min(Math.round(diameter),FORESTRY.dressedDiameterMm):Math.round(diameter);
  state.active={...(guided?{guidance:'notch' as const}:{}),...(walk?{side:walk.side}:{}),id,treeId:tree.id,individualId:life.individualId,year:state.ledger.year,cost,yield:cost,reward:{itemId:FORESTRY.harvestItemId,qualityId:FORESTRY.harvestQualityId,wood:woodBatch({lengthMm:LOG_HARVEST_LENGTH_MM,thicknessMm,straightness:'straight'})},startedAt:host.time,committedAt:null,phase:'chopping'};
  state.ledger.reserved+=cost;life.status='chopping';life.actionId=id;life.fallDirection=direction;
  host.route=[];host.player.moving=false;host.player.facing=Math.atan2(dx,dz);
  return{ok:true,message:'倒向已定，先抬头看一眼树冠。'};
}
export function cancelChop(host:ForestryHost,message='已取消采伐，预留点数已释放。'):{ok:boolean;message:string}{
  const state=host.forestry,a=state.active;if(!a||a.phase!=='chopping')return{ok:false,message:''};
  const life=state.slots[a.treeId];
  state.ledger.reserved=Math.max(0,state.ledger.reserved-a.cost);
  if(life?.individualId===a.individualId&&life.status==='chopping'){life.status='standing';life.actionId=null;}
  state.active=null;return{ok:true,message};
}
/** All due transitions run on GameState.time. Rendering callbacks never settle resources. */
export function advanceForestry(host:ForestryHost,trees:ReadonlyMap<string,Tree>,checkSite?:(tree:Tree)=>boolean):string|null{
  const state=host.forestry,a=state.active;
  let message:string|null=null;
  const prompt=forestryPrompt(host);
  if(a&&prompt){
    // High clock speeds may cross a boundary by a fraction of a step.
    a.startedAt=Math.max(a.startedAt,host.time-FORESTRY_TIMING[prompt].start);
    return prompt==='notch'?'点树干上的标记，确认落斧处。':'点锯口，开始运锯。';
  }
  if(a?.phase==='chopping'&&host.time>=a.startedAt+FORESTRY.chopSeconds){
    const tree=trees.get(a.treeId),life=state.slots[a.treeId];
    const valid=canFellTree(tree)&&!draggingLog(host.inventory)&&life?.status==='chopping'&&life.individualId===a.individualId&&life.actionId===a.id&&state.ledger.year===a.year&&state.ledger.reserved>=a.cost&&Math.hypot(host.player.x-tree.x,host.player.z-tree.z)<=chopRange(tree);
    if(!valid)return cancelChop(host,'目标或距离已经变化，采伐已取消并释放预留。').message;
    if(checkSite&&!checkSite(tree))return cancelChop(host,'倒向或退路受阻，已停工并退还点数。').message;
    if(!state.completedActions.includes(a.id)){
      // Validate inventory first. No point/tree changes survive a failed award.
      host.inventory=fellInventory(host.inventory,tree,a,life.fallDirection);
      state.ledger.reserved-=a.cost;state.ledger.used+=a.cost;state.completedActions.push(a.id);
      life.status='falling';life.felledAt=a.startedAt+FORESTRY.chopSeconds;life.regrowAt=life.felledAt+FORESTRY.fallSeconds+FORESTRY.regrowDelay;
    }
    a.phase='falling';a.committedAt=life.felledAt;
    message='树开始倒了。';
  }
  if(a?.phase==='falling'&&host.time>=a.committedAt!+FORESTRY.impactSeconds){
    const life=state.slots[a.treeId];
    if(life?.individualId===a.individualId)life.status='stump';
    a.phase='sorting';
    message='等树干落稳，再去枝截段。';
  }
  if(a?.phase==='sorting'&&host.time>=a.committedAt!+FORESTRY.fallSeconds){
    state.active=null;
    message='原木、中小料和碎柴已分堆。细枝叶留在林地里。';
  }
  for(const life of Object.values(state.slots)){
    const tree=trees.get(life.slotId);
    if(tree&&Math.hypot(tree.x-host.player.x,tree.z-host.player.z)>WORLD_STREAMING.simulation)continue;
    if(life.status==='stump'&&life.regrowAt!==null&&host.time>=life.regrowAt){
      life.generation++;life.individualId=`${life.slotId}:g${life.generation}`;life.status='sapling';life.bornAt=life.regrowAt;life.maturesAt=life.bornAt+FORESTRY.saplingSeconds;life.actionId=null;life.felledAt=null;life.regrowAt=null;
      message='一棵幼树在原来的树位冒出了新叶。';
    }
    if(life.status==='sapling'&&life.maturesAt!==null&&host.time>=life.maturesAt){life.status='standing';message='山坡上的幼树已经成材。';}
  }
  return message;
}
export function forestrySnapshot(host:ForestryHost,trees:ReadonlyMap<string,Tree>,catalog:ItemCatalog=ITEM_CATALOG,preview?:FellingPreview|null):ForestrySnapshot{
  const s=host.forestry,a=s.active,t=host.selected?trees.get(host.selected):undefined,life=t?s.slots[t.id]:undefined;
  const elapsed=a?host.time-a.startedAt:0;
  const beat=forestryBeat(elapsed),progress=clamp(elapsed/forestryDuration);
  const hits=Math.min(FORESTRY.hits,Math.floor(clamp((elapsed-FORESTRY_TIMING.notch.start)/FORESTRY_TIMING.notch.seconds)*FORESTRY.hits+.42));
  const prompt=forestryPrompt(host);
  const stepLabel=prompt?(prompt==='notch'?'确认落斧处':'确认锯口'):beat.count>1?beat.label+' '+(beat.stroke+1)+'/'+beat.count:beat.label;
  const statusLabel:Record<TreeStatus,string>={standing:'成熟树',chopping:'正在挥斧',falling:'正在倒下',stump:'树桩 · 等待补生',sapling:'幼树 · 生长中'};
  const standing=!a&&canFellTree(t)&&life?.status==='standing';
  const plan=standing?preview??null:null;
  const checking=standing&&preview!==undefined;
  const reason=chopReason(host,t,checking?plan:undefined);
  const cost=canFellTree(t)?volumePoints(t):0;
  const crown=canFellTree(t)?crownYield(t,cost):{branches:0,scraps:0};
  const label=!t||!life?'':a?.treeId===t.id?stepLabel:t.role==='landmark'?'永久保护地标':
    life.status==='standing'?(t.retained?'保留木 · 采集林':t.regeneration?'小径木 · 可申请采伐':statusLabel.standing):statusLabel[life.status];
  return{wood:inventoryTypeCount(host.inventory,'wood.log',catalog),points:{year:s.ledger.year,available:availablePoints(s),used:s.ledger.used,reserved:s.ledger.reserved},active:a?{treeId:a.treeId,prompt,phase:a.phase,stage:beat.stage,stepLabel,progress,hits,totalHits:FORESTRY.hits}:null,
    selectedTree:t&&life?{id:t.id,individualId:life.individualId,status:life.status,statusLabel:label,distance:Math.hypot(host.player.x-t.x,host.player.z-t.z),near:checking?!!plan?.atStand:Math.hypot(host.player.x-t.x,host.player.z-t.z)<=chopRange(t),canChop:!reason,canApproach:standing&&(!checking||!!plan),plan,cost,yield:cost,...crown,batchId:life.actionId,reason,progress:a?.treeId===t.id?progress:0}:null};
}
export function forestryColliders(base:Collider[],trees:ReadonlyMap<string,Tree>,state:ForestryState,now:number):Collider[]{
  return base.map(c=>{
    const t=trees.get(c.id),life=state.slots[c.id];
    if(!t||!life||!('radius'in c))return c;
    return life.status==='sapling'?{...c,radius:c.radius*treeScaleFactor(life,now)}:c;
  });
}
