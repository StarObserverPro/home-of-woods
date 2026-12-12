import {PRESERVES,preserveRecipe,type PreserveId} from '../content/preserves.ts';
import {EXPEDITION_FRESH_FRUIT,EXPEDITION_FRESH_FUNGI} from '../content/expedition-resources.ts';
import {kitchenSide} from './kitchen-approach.ts';
import {HEARTH_RECIPES,hearthRecipe,hearthEquipment} from '../content/hearth-recipes.ts';
import type {HearthRecipe,HearthRecipeId} from '../content/hearth-recipes.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {MUSHROOM_DRYING} from '../content/processing.ts';
import {CAMP_VISITOR} from '../content/characters.ts';
import {FOOD_DRYER_ID,FOOD_GRAINS,FOOD_RULES,FOOD_SOUP_ITEM_ID,FOOD_PORRIDGE_ITEM_ID,FOOD_FLATBREAD_ITEM_ID,FOOD_GRILLED_MUSHROOMS_ITEM_ID,GRILLED_MUSHROOMS_NAME,GRILLED_MUSHROOMS_RECIPE,OAT_FLATBREAD_NAME,OAT_FLATBREAD_RECIPE,POT_MEAL_SERIES,potMealName,foodSackContents} from '../content/food.ts';
import {FIRE_TOP_SLOT} from '../content/upgrades.ts';
import type {FoodGrain,PotMealSeries} from '../content/food.ts';
import {calendarAt,lifeDayAt} from './local-clock.ts';
import {inventoryTransaction,recognizedStack,stackIdentity,isRecord} from './inventory.ts';
import type {InventoryDelta,InventoryStack,InventoryState} from './inventory.ts';
import {isAvailableMaterial} from './transport-location.ts';
import type {GameState} from './state.ts';
import {diningBowlReason,bowlMealCandidate} from './meal-vessels.ts';

export type PreserveJob={kind:PreserveId;startedAt:number;runToSeal?:true};
export type FoodJob = { side?:1|-1; startedAt:number; durationSeconds:number };
type CookingIngredients =
  | {series:HearthRecipeId;grain:null;fungus:null}
  | {series?:'mushroom-grain-soup';grain:FoodGrain;fungus:'mushroom'|'dried-mushroom'}
  | {series:'grain-porridge';grain:FoodGrain;fungus:null}
  | {series:typeof FOOD_FLATBREAD_ITEM_ID;grain:typeof OAT_FLATBREAD_RECIPE.itemId;fungus:null}
  | {series:typeof FOOD_GRILLED_MUSHROOMS_ITEM_ID;grain:null;fungus:typeof GRILLED_MUSHROOMS_RECIPE.itemId};
export type CookingJob = FoodJob & CookingIngredients & {finishWhileStopped?:true};
export type FoodState = {
  /** Sunrise-based life days; late dinner still prepares the coming sunrise. */
  lastMealDay:number|null;
  /** Keep yesterday's meal when eating again today: today's permission must not disappear. */
  previousMealDay?:number|null;
  mealsEaten:number; sacksBought:number; drying:FoodJob|null; preserving?:PreserveJob; cooking:CookingJob|null;
};
export type MealCommitted={
  id:string;grain?:FoodGrain;mealSequence:number;at:number;day:number;itemId:string;kind:'soup'|'bread'|'flatbread'|'grilled-mushrooms';bowlId:string|null;
  curtain:null|{ownerId:string;potId:'camp-fire:pot';hookId:'camp-fire:hook';spoonTableId:string|null;durationSeconds:1.4};
};
export type MealConsumption={ok:boolean;message:string;committed?:MealCommitted};
export const createFoodState=():FoodState=>({lastMealDay:null,previousMealDay:null,mealsEaten:0,sacksBought:0,drying:null,cooking:null});
export function validateFoodState(raw:unknown,time:number):FoodState {
  if(!isRecord(raw))throw new Error('Invalid food state');
  if(Object.keys(raw).sort().join(',')!==['lastMealDay','mealsEaten','sacksBought','drying','cooking',...(Object.hasOwn(raw,'preserving')?['preserving']:[]),...(Object.hasOwn(raw,'previousMealDay')?['previousMealDay']:[])].sort().join(','))throw new Error('Unknown food state fields');
  const day=calendarAt(time).day;
  if(raw.lastMealDay!==null&&(!Number.isSafeInteger(raw.lastMealDay)||(raw.lastMealDay as number)<1||(raw.lastMealDay as number)>day))throw new Error('Invalid food meal day');
  if(raw.previousMealDay!==undefined&&raw.previousMealDay!==null&&(
    !Number.isSafeInteger(raw.previousMealDay)||(raw.previousMealDay as number)<1||
    raw.lastMealDay===null||(raw.previousMealDay as number)>=(raw.lastMealDay as number)))throw new Error('Invalid previous meal day');
  if(!Number.isSafeInteger(raw.mealsEaten)||(raw.mealsEaten as number)<0||!Number.isSafeInteger(raw.sacksBought)||(raw.sacksBought as number)<0)throw new Error('Invalid food counters');
  const validateJob=(value:unknown,cooking=false)=>{
    if(value===null)return;
    if(!isRecord(value)||typeof value.startedAt!=='number'||!Number.isFinite(value.startedAt)||value.startedAt<0||value.startedAt>time||
       typeof value.durationSeconds!=='number'||!Number.isFinite(value.durationSeconds)||value.durationSeconds<=0)throw new Error('Invalid food job');
    if(value.side!==undefined&&value.side!==1&&value.side!==-1)throw new Error('Invalid working side');
    if(Object.hasOwn(value,'finishWhileStopped')&&(!cooking||value.finishWhileStopped!==true))throw new Error('Invalid cooking wait');
    if(cooking){
      const series=value.series??'mushroom-grain-soup';
      const valid=hearthRecipe(series)?value.grain===null&&value.fungus===null:
        series===FOOD_GRILLED_MUSHROOMS_ITEM_ID?value.grain===null&&value.fungus===GRILLED_MUSHROOMS_RECIPE.itemId:
        series===FOOD_FLATBREAD_ITEM_ID?value.grain===OAT_FLATBREAD_RECIPE.itemId&&value.fungus===null:
          FOOD_GRAINS.includes(value.grain as FoodGrain)&&POT_MEAL_SERIES.includes(series as PotMealSeries)&&
            (series==='grain-porridge'?value.fungus===null:['mushroom','dried-mushroom'].includes(value.fungus as string));
      if(!valid)throw new Error('Invalid cooking ingredients');
    }
  };
  if(Object.hasOwn(raw,'preserving')){
    const batch=raw.preserving;
    if(!isRecord(batch)||!preserveRecipe(batch.kind)||typeof batch.startedAt!=='number'||
       !Number.isFinite(batch.startedAt)||batch.startedAt<0||batch.startedAt>time||
       (Object.hasOwn(batch,'runToSeal')&&batch.runToSeal!==true)||
       Object.keys(batch).some(key=>!['startedAt','kind','runToSeal'].includes(key)))throw Error('Invalid preserving job');
  }
  validateJob(raw.drying);validateJob(raw.cooking,true);
  return {...structuredClone(raw),previousMealDay:raw.previousMealDay??null} as FoodState;
}
type FoodClock = Pick<GameState,'food'|'clock'>;
export function cookingWaitDeadline(host:FoodClock):number|null{
  const job=host.food.cooking;
  return host.clock.speed===0&&job?.finishWhileStopped?job.startedAt+job.durationSeconds:null;
}
export function shelfDeadline(host:FoodClock){
  const batch=host.food.preserving,recipe=preserveRecipe(batch?.kind);
  if(!batch?.runToSeal||host.clock.speed!==0||!recipe)return null;
  return batch.startedAt+recipe.work;
}
export function resumeShelfWork(host:FoodClock&Pick<GameState,'time'>){
  const batch=host.food.preserving,recipe=preserveRecipe(batch?.kind);
  if(!batch||!recipe||host.clock.speed!==0||host.time>=batch.startedAt+recipe.work)return false;
  host.food={...host.food,preserving:{...batch,runToSeal:true}};
  return true;
}
export function waitForCooking(host:FoodClock):boolean{
  const job=host.food.cooking;
  if(!job||host.clock.speed!==0)return false;
  if(!job.finishWhileStopped)host.food={...host.food,cooking:{...job,finishWhileStopped:true}};
  return true;
}
export function stopWaitingForCooking(host:FoodClock):void{
  if(host.food.preserving?.runToSeal){
    const {kind,startedAt}=host.food.preserving;
    host.food={...host.food,preserving:{kind,startedAt}};
  }
  const job=host.food.cooking;
  if(!job?.finishWhileStopped)return;
  const {finishWhileStopped,...cooking}=job;
  host.food={...host.food,cooking};
}
export const heavyLaborAllowed=(food:FoodState,time:number)=>{
  const day=lifeDayAt(time);
  return day===1||food.lastMealDay===day-1||food.previousMealDay===day-1;
};
function recordMeal(food:FoodState,time:number):FoodState{
  const today=lifeDayAt(time);
  return {...food,
    previousMealDay:food.lastMealDay===today?(food.previousMealDay??null):food.lastMealDay,
    lastMealDay:today,mealsEaten:food.mealsEaten+1};
}
const available=(inv:InventoryState,id:string)=>inv.stacks.filter(s=>s.itemId===id&&s.quantity>0&&recognizedStack(s)&&isAvailableMaterial(s)&&!s.wood?.reserved);
const take=(inv:InventoryState,id:string,required:number):InventoryDelta[]|null=>{
  let left=required;const lines:InventoryDelta[]=[];
  for(const s of available(inv,id)){const count=Math.min(left,s.quantity);if(count){lines.push({...stackIdentity(s),delta:-count});left-=count;}if(!left)break;}
  return left?null:lines;
};
const near=(host:GameState,x:number,z:number,reach:number)=>Math.hypot(host.player.x-x,host.player.z-z)<=reach;
const busy=(h:GameState)=>!!h.workshop.job||!!h.forestry.active||
  (!!h.gathering.action&&['approaching','performing'].includes(h.gathering.action.phase))||
  (!!h.ritual&&['approaching','performing'].includes(h.ritual.phase));
export function tradeFoodSack(host:GameState):string{
  if(busy(host))return '先完成当前动作。';
  if(host.selected!==CAMP_VISITOR.id||!near(host,CAMP_VISITOR.x,CAMP_VISITOR.z,3))return '先走到行商身边。';
  if(!Number.isSafeInteger(host.food.sacksBought+1))return '粮袋编号已用尽。';
  const debit=take(host.inventory,'mushroom',FOOD_RULES.foodSackCostMushrooms);
  if(!debit)return '需要 2 份鲜蘑菇换一袋混合干粮。';
  const contents=foodSackContents(host.seed,host.food.sacksBought+1);
  const inventory=inventoryTransaction(host.inventory,[...debit,...contents.map(i=>({itemId:i.itemId,qualityId:'ordinary',delta:i.quantity}))]);
  host.inventory=inventory;host.food={...host.food,sacksBought:host.food.sacksBought+1};
  const labels:Record<string,string>={'food-beans':'豆','food-oats':'燕麦','food-rice':'米','food-black-bread':'黑面包','food-salt':'盐','food-spice':'香料'};
  return '换得一麻袋混合干粮，一次拆包入库：'+contents.map(i=>labels[i.itemId]+' '+i.quantity).join(' · ')+'。';
}
/** Open an actual merchant ration bag through the existing inventory transaction. */
export function unpackFoodSack(host:GameState):string{
  if(busy(host))return '先完成当前动作。';
  const debit=take(host.inventory,'trail-rations',1);
  if(!debit)return '没有待拆的粮袋。';
  if(!Number.isSafeInteger(host.food.sacksBought+1))return '粮袋编号已用尽。';
  const contents=foodSackContents(host.seed,host.food.sacksBought+1);
  const inventory=inventoryTransaction(host.inventory,[...debit,...contents.map(i=>({itemId:i.itemId,qualityId:'ordinary',delta:i.quantity}))]);
  host.inventory=inventory;host.food={...host.food,sacksBought:host.food.sacksBought+1};
  return '粮袋已拆开，谷物、黑面包和调味品收入营地库存。';
}
const shelfSources={fungi:EXPEDITION_FRESH_FUNGI,fruit:EXPEDITION_FRESH_FRUIT,'food-salt':['food-salt']} as const;
function shelfPlan(host:GameState,kind:PreserveId){
  const debits:InventoryDelta[]=[];
  const fail=(reason:string)=>({reason,debits:[] as InventoryDelta[]});
  if(host.selected!==FOOD_DRYER_ID||!near(host,CAMP_PROPS.dryer.x,CAMP_PROPS.dryer.z,3.2))return fail('先走近晾晒架。');
  if(busy(host))return fail('先完成当前动作。');
  if(!((host.workshop.upgrades[FOOD_DRYER_ID]?.level??0)>0))return fail('先搭好晾晒架。');
  if(host.food.preserving)return fail('操作板上已有一批食材。');
  const recipe=preserveRecipe(kind);
  if(!recipe)return fail('没有这种加工方式。');
  for(const [group,label,quantity] of recipe.inputs){
    let left:number=quantity;
    for(const id of shelfSources[group]){
      const count=Math.min(left,available(host.inventory,id).reduce((n,s)=>n+s.quantity,0));
      if(count)debits.push(...take(host.inventory,id,count)!);
      left-=count;
      if(!left)break;
    }
    if(left)return fail('还差 '+left+' 份'+label+'。');
  }
  return {reason:'',debits};
}
export function startPreserving(host:GameState,kind:PreserveId){
  const recipe=preserveRecipe(kind);
  if(!recipe)return '没有这种加工方式。';
  const plan=shelfPlan(host,kind);
  if(plan.reason)return plan.reason;
  const inventory=inventoryTransaction(host.inventory,plan.debits);
  const preserving:PreserveJob={kind,startedAt:host.time,...(host.clock.speed===0?{runToSeal:true as const}:{})};
  Object.assign(host,{inventory,food:{...host.food,preserving}});
  return kind==='salt'?'鲜菌放进盐盆了。':'正在把鲜果装进陶罐。';
}
export function dryingReason(host:GameState):string{
  if(host.selected!==FOOD_DRYER_ID||!near(host,CAMP_PROPS.dryer.x,CAMP_PROPS.dryer.z,3.2))return '先走近晾晒架。';
  if(busy(host))return '先完成当前动作。';
  if((host.workshop.upgrades[FOOD_DRYER_ID]?.level??0)<1)return '先使用基础图纸搭好蘑菇晾晒架。';
  if(host.food.drying)return '晾晒架上已有蘑菇。';
  if(!take(host.inventory,MUSHROOM_DRYING.inputs[0].itemId,MUSHROOM_DRYING.inputs[0].quantity))return '晾晒需要 2 份随身或已入库的鲜蘑菇，地上的蘑菇要先拿起。';
  return '';
}
export function startDryMushrooms(host:GameState):string{
  const reason=dryingReason(host);if(reason)return reason;
  const debit=take(host.inventory,MUSHROOM_DRYING.inputs[0].itemId,MUSHROOM_DRYING.inputs[0].quantity)!;
  const inventory=inventoryTransaction(host.inventory,debit);
  host.inventory=inventory;host.food={...host.food,drying:{side:kitchenSide(host.player,true),startedAt:host.time,durationSeconds:MUSHROOM_DRYING.durationSeconds}};
  return '已把两份鲜蘑菇挂上晾晒架。';
}
function hearthCookingReason(host:GameState):string{
  if(host.selected!==CAMP_PROPS.fire.id||!near(host,CAMP_PROPS.fire.x,CAMP_PROPS.fire.z,3.9))return '先走近火塘。';
  if(busy(host))return '先完成当前动作。';
  const job=host.food.cooking;
  if(!job)return '';
  const recipe=hearthRecipe(job.series);
  if(recipe)return recipe.name+'还没做好。';
  if(job.series===FOOD_GRILLED_MUSHROOMS_ITEM_ID)return '烤网上还有一份鲜菌。';
  if(job.series===FOOD_FLATBREAD_ITEM_ID)return '烤网正在烤上一张饼。';
  return '汤锅正在煮上一份食物。';
}
export function potCookingReason(host:GameState,series:PotMealSeries,grain:FoodGrain):string{
  if(!POT_MEAL_SERIES.includes(series))return '暂不支持这种正餐。';
  if(!FOOD_GRAINS.includes(grain))return '暂不支持这种主食。';
  const reason=hearthCookingReason(host);if(reason)return reason;
  if(!(host.workshop.upgrades['camp-fire:pot']?.level>=1)||host.workshop.mounted[FIRE_TOP_SLOT]!=='camp-fire:hook')return '先装好悬锅吊钩和基础汤锅。';
  if(series==='mushroom-grain-soup'&&!take(host.inventory,'mushroom',1)&&!take(host.inventory,'dried-mushroom',1))return '需要一份鲜蘑菇或干蘑菇。';
  if(!take(host.inventory,grain,1))return '还缺少相应的行商主食。';
  return '';
}
function grillCookingReason(host:GameState,recipe:typeof OAT_FLATBREAD_RECIPE|typeof GRILLED_MUSHROOMS_RECIPE):string{
  const reason=hearthCookingReason(host);if(reason)return reason;
  if((host.workshop.upgrades['camp-fire:grill']?.level??0)<1)return '先在火塘改造页制作烤网。图纸可以在工作台的「餐厨」学习。';
  if(host.workshop.mounted[FIRE_TOP_SLOT]!=='camp-fire:grill')return '先在火塘改造页装上烤网。';
  const {itemId,quantity}=recipe;
  if(take(host.inventory,itemId,quantity))return '';
  return itemId===OAT_FLATBREAD_RECIPE.itemId?`需要 ${quantity} 份燕麦。`:
    `需要 ${quantity} 份普通鲜蘑菇。可以去营地附近或斑荫横岭的菌圈采集。`;
}
/** Pot and grill jobs commit their ingredients into the same cooking slot. */
function commitCooking(host:GameState,ingredients:CookingIngredients,deltas:InventoryDelta[],seconds:number=FOOD_RULES.cookSeconds):void{
  const inventory=inventoryTransaction(host.inventory,deltas);
  const cooking:CookingJob={...ingredients,side:kitchenSide(host.player,false),startedAt:host.time,durationSeconds:seconds,
    ...(host.clock.speed===0?{finishWhileStopped:true as const}:{})};
  Object.assign(host,{inventory,food:{...host.food,cooking}});
}
function batchPlan(host:GameState,recipe:HearthRecipe):{reason:string;debits:InventoryDelta[]}{
  const reason=hearthCookingReason(host);
  const debits:InventoryDelta[]=[];
  if(reason)return {reason,debits};
  const fitting=recipe.method==='pot'?'camp-fire:pot':'camp-fire:smoker';
  const top=recipe.method==='pot'?'camp-fire:hook':fitting;
  if(host.workshop.mounted[FIRE_TOP_SLOT]!==top||!(host.workshop.upgrades[fitting]?.level>=1)||!(host.workshop.upgrades[top]?.level>=1))
    return {reason:'先装好'+hearthEquipment(recipe.method)+'。',debits};
  for(const [itemId,label,quantity] of recipe.inputs){
    const lines=take(host.inventory,itemId,quantity);
    if(!lines)return {reason:'需要 '+quantity+' 份'+label+'。',debits:[]};
    debits.push(...lines);
  }
  return {debits,reason:''};
}
export function startHearthRecipe(host:GameState,id:HearthRecipeId):string{
  const recipe=hearthRecipe(id);
  if(!recipe)return '没有这道食物。';
  const {reason,debits}=batchPlan(host,recipe);
  if(reason)return reason;
  commitCooking(host,{series:recipe.id,grain:null,fungus:null},debits,recipe.seconds);
  return recipe.name+'已放进'+hearthEquipment(recipe.method)+'。';
}
function startPotMeal(host:GameState,series:PotMealSeries,grain:FoodGrain):string{
  const reason=potCookingReason(host,series,grain);if(reason)return reason;
  const fungus=take(host.inventory,'mushroom',1)?'mushroom':take(host.inventory,'dried-mushroom',1)?'dried-mushroom':null;
  const deltas=[...take(host.inventory,grain,1)!,...(series==='mushroom-grain-soup'?take(host.inventory,fungus!,1)!:[])];
  commitCooking(host,series==='grain-porridge'?{series,grain,fungus:null}:{series,grain,fungus:fungus!},deltas);
  return `${series==='grain-porridge'?'粥':'汤'}已下锅，过一会儿就可以盛出来。`;
}
export const startMushroomSoup=(host:GameState,grain:FoodGrain)=>startPotMeal(host,'mushroom-grain-soup',grain);
export const startGrainPorridge=(host:GameState,grain:FoodGrain)=>startPotMeal(host,'grain-porridge',grain);
export function startOatFlatbread(host:GameState):string{
  const reason=grillCookingReason(host,OAT_FLATBREAD_RECIPE);if(reason)return reason;
  const {itemId,quantity}=OAT_FLATBREAD_RECIPE;
  commitCooking(host,{series:FOOD_FLATBREAD_ITEM_ID,grain:itemId,fungus:null},take(host.inventory,itemId,quantity)!);
  return '燕麦饼已放上烤网，等一会儿就能吃。';
}
export function startGrilledMushrooms(host:GameState):string{
  const reason=grillCookingReason(host,GRILLED_MUSHROOMS_RECIPE);if(reason)return reason;
  const {itemId,quantity}=GRILLED_MUSHROOMS_RECIPE;
  commitCooking(host,{series:FOOD_GRILLED_MUSHROOMS_ITEM_ID,grain:null,fungus:itemId},take(host.inventory,itemId,quantity)!);
  return '鲜蘑菇已放上烤网，等一会儿就能吃。';
}
export function isGrillMeal(series:CookingJob['series']):series is typeof FOOD_FLATBREAD_ITEM_ID|typeof FOOD_GRILLED_MUSHROOMS_ITEM_ID{
  return series===FOOD_FLATBREAD_ITEM_ID||series===FOOD_GRILLED_MUSHROOMS_ITEM_ID;
}
export function cookingMethod(series:CookingJob['series']){
  return hearthRecipe(series)?.method??(isGrillMeal(series)?'grill' as const:'pot' as const);
}
function cookingName(job:CookingJob):string{
  if(job.grain===null&&job.fungus===null)return hearthRecipe(job.series)!.name;
  if(job.series===FOOD_GRILLED_MUSHROOMS_ITEM_ID)return GRILLED_MUSHROOMS_NAME;
  if(job.series===FOOD_FLATBREAD_ITEM_ID)return OAT_FLATBREAD_NAME;
  return potMealName(job.series??'mushroom-grain-soup',job.grain);
}
function cookingOutput(job:CookingJob):InventoryDelta{
  const serving={qualityId:'ordinary',delta:1};
  if(job.grain===null&&job.fungus===null)return {...serving,itemId:job.series};
  if(job.series===FOOD_FLATBREAD_ITEM_ID)return {...serving,itemId:FOOD_FLATBREAD_ITEM_ID};
  if(job.series===FOOD_GRILLED_MUSHROOMS_ITEM_ID)return {...serving,itemId:FOOD_GRILLED_MUSHROOMS_ITEM_ID};
  if(job.series==='grain-porridge')return {...serving,itemId:FOOD_PORRIDGE_ITEM_ID,food:{series:job.series,grain:job.grain}};
  return {...serving,itemId:FOOD_SOUP_ITEM_ID,food:{series:'mushroom-grain-soup',grain:job.grain,fungus:job.fungus}};
}
export function advanceFood(host:GameState):string|null{
  const {drying,cooking,preserving}=host.food;
  const recipe=preserveRecipe(preserving?.kind);
  const sealed=!!(preserving&&recipe&&host.time>=preserving.startedAt+recipe.work);
  const done=!!(sealed&&preserving&&recipe&&host.time>=preserving.startedAt+recipe.work+recipe.rest);
  const stopped=sealed&&preserving?.runToSeal;
  if(stopped&&preserving)host.food={...host.food,preserving:{kind:preserving.kind,startedAt:preserving.startedAt}};
  const dryDone=!!drying&&host.time>=drying.startedAt+drying.durationSeconds;
  const cookDone=!!cooking&&host.time>=cooking.startedAt+cooking.durationSeconds;
  if(!dryDone&&!cookDone&&!done)return stopped?'罐盖已经盖好。让时间继续，果子就会慢慢发酵。':null;
  const deltas:InventoryDelta[]=[];
  if(done&&recipe)deltas.push({itemId:recipe.out,qualityId:'ordinary',delta:1});
  if(dryDone)deltas.push({itemId:MUSHROOM_DRYING.outputs[0].itemId,qualityId:'ordinary',delta:MUSHROOM_DRYING.outputs[0].quantity});
  if(cookDone&&cooking)deltas.push(cookingOutput(cooking));
  const inventory=inventoryTransaction(host.inventory,deltas);
  host.inventory=inventory;host.food={...host.food,drying:dryDone?null:drying,cooking:cookDone?null:cooking};
  const messages:string[]=[];
  if(done&&recipe){
    delete host.food.preserving;
    messages.push(recipe.name+'收好了。'+(recipe.id==='salt'?'可以去火塘煮盐菌米粥。':'去火塘旁倒一杯吧。'));
  }
  if(dryDone)messages.push('蘑菇晒成干货，已经收入仓库。');
  if(!cookDone||!cooking)return messages.join('');
  const name=cookingName(cooking),finished=hearthRecipe(cooking.series)?'做好了':isGrillMeal(cooking.series)?'出炉了':'煮好了';
  return messages.join('')+name+finished+'，可以在火塘旁享用。';
}
const MEALS=new Map<string,{kind:MealCommitted['kind'];message:string}>([
  ...HEARTH_RECIPES.map(({id,form,name}):[string,{kind:MealCommitted['kind'];message:string}]=>[
    id,{kind:form==='drink'?'soup':form,message:form==='drink'?'喝完了热果饮，还可以再吃一顿正餐。':
      '吃完了'+name+'，下次日出可以做重活。'}]),
  ['berry-culture',{kind:'soup',message:'喝完一杯林果酿，还可以再吃一顿正餐。'}],
  [FOOD_SOUP_ITEM_ID,{kind:'soup',message:'喝完了热汤，下次日出后可以从容地做重体力活。'}],
  [FOOD_PORRIDGE_ITEM_ID,{kind:'soup',message:'吃完了一碗热粥，下次日出后可以从容地做重体力活。'}],
  ['food-black-bread',{kind:'bread',message:'吃了一份扎实的黑面包，下次日出后可以正常干重体力活。'}],
  [FOOD_FLATBREAD_ITEM_ID,{kind:'flatbread',message:'吃完了一张燕麦烤饼，下次日出后可以正常干重体力活。'}],
  [FOOD_GRILLED_MUSHROOMS_ITEM_ID,{kind:'grilled-mushrooms',message:'吃完了一份烤鲜菌，下次日出后可以正常干重体力活。'}],
]);
/** Food, chosen vessel history and a one-shot scene pulse share one successful commit. */
export function consumeMeal(host:GameState,itemId:string,bowlId?:string):MealConsumption{
  const fail=(message:string):MealConsumption=>({ok:false,message});
  const meal=MEALS.get(itemId);if(!meal)return fail('这件物品不能作为正餐。');
  if(host.selected!==CAMP_PROPS.fire.id||!near(host,CAMP_PROPS.fire.x,CAMP_PROPS.fire.z,3.9))return fail('先回到火塘旁用餐。');
  if(busy(host))return fail('先完成当前动作。');
  if(bowlId!==undefined){const reason=diningBowlReason(host,bowlId,itemId);if(reason)return fail(reason);}
  const item:InventoryStack|undefined=available(host.inventory,itemId)[0];
  if(!item)return fail(itemId==='food-black-bread'?'没有可以吃的黑面包。':'还没有做好的正餐。');
  const drink=itemId==='berry-culture'||hearthRecipe(itemId)?.form==='drink';
  const mealSequence=host.food.mealsEaten+(drink?0:1);
  if(!Number.isSafeInteger(mealSequence))return fail('用餐计数已用尽。');
  let inventory=inventoryTransaction(host.inventory,[{...stackIdentity(item),delta:-1}]);
  let curtain:MealCommitted['curtain']=null;
  if(bowlId!==undefined){const candidate=bowlMealCandidate(host,inventory,bowlId,mealSequence);inventory=candidate.inventory;curtain=candidate.curtain;}
  const food=drink?host.food:recordMeal(host.food,host.time);
  Object.assign(host,{inventory,food});
  const grain=(item.food as {grain?:FoodGrain}|undefined)?.grain;
  const committed:MealCommitted={...(grain&&FOOD_GRAINS.includes(grain)?{grain}:{}),id:drink?`drink-${host.seed}-${inventory.revision}`:`meal-${host.seed}-${mealSequence}`,mealSequence,at:host.time,day:lifeDayAt(host.time),
    itemId,kind:meal.kind,bowlId:bowlId??null,curtain};
  return {ok:true,message:meal.message,committed};
}
export const eatMushroomSoup=(host:GameState)=>consumeMeal(host,FOOD_SOUP_ITEM_ID).message;
export const eatGrainPorridge=(host:GameState)=>consumeMeal(host,FOOD_PORRIDGE_ITEM_ID).message;
/** Emergency staple meal remains available without any new vessel requirement. */
export const eatBlackBread=(host:GameState)=>consumeMeal(host,'food-black-bread').message;
export function foodSnapshot(host:GameState){
  const count=(id:string)=>available(host.inventory,id).reduce((n,s)=>n+s.quantity,0);
  const today=lifeDayAt(host.time);
  const cooking=host.food.cooking;
  const batch=host.food.preserving,recipe=preserveRecipe(batch?.kind),age=batch?host.time-batch.startedAt:0;
  const working=!!recipe&&age<recipe.work;
  const stage=recipe?(working?recipe.work:recipe.rest):0;
  const elapsed=recipe&&!working?age-recipe.work:age;
  const flatbreadReason=grillCookingReason(host,OAT_FLATBREAD_RECIPE);
  const grilledMushroomsReason=grillCookingReason(host,GRILLED_MUSHROOMS_RECIPE);
  const progress=(j:FoodJob|null)=>j?Math.min(1,Math.max(0,(host.time-j.startedAt)/j.durationSeconds)):null;
  return {today,heavyWork:heavyLaborAllowed(host.food,host.time),nextDayReady:host.food.lastMealDay===today,
    preserveOptions:PRESERVES.map(option=>({recipe:option,reason:shelfPlan(host,option.id).reason,
      ingredients:option.inputs.map(([group,name,quantity])=>({name,quantity,
        available:shelfSources[group].reduce((n,id)=>n+count(id),0)}))})),
    preserve:recipe?{kind:recipe.id,working,remaining:Math.max(0,Math.ceil(stage-elapsed)),
      progress:stage?Math.min(1,elapsed/stage):1,waiting:shelfDeadline(host)!==null}:null,
    hearthOptions:HEARTH_RECIPES.map(recipe=>({recipe,reason:batchPlan(host,recipe).reason})),
    counts:Object.fromEntries(['berry-culture',...HEARTH_RECIPES.flatMap(recipe=>[recipe.id,...recipe.inputs.map(i=>i[0])]),'trail-rations','mushroom','dried-mushroom','food-beans','food-oats','food-rice','food-black-bread','food-salt','food-spice',FOOD_SOUP_ITEM_ID,FOOD_PORRIDGE_ITEM_ID,FOOD_FLATBREAD_ITEM_ID,FOOD_GRILLED_MUSHROOMS_ITEM_ID].map(id=>[id,count(id)])) as Record<string,number>,
    cookingOptions:POT_MEAL_SERIES.flatMap(series=>FOOD_GRAINS.map(grain=>{const reason=potCookingReason(host,series,grain);return {series,grain,name:potMealName(series,grain),canStart:!reason,reason};})),
    grillOption:{name:OAT_FLATBREAD_NAME,canStart:!flatbreadReason,reason:flatbreadReason},
    grilledMushroomsOption:{name:GRILLED_MUSHROOMS_NAME,canStart:!grilledMushroomsReason,reason:grilledMushroomsReason},
    cookingName:cooking?cookingName(cooking):null,
    cookingSeries:cooking?(cooking.series??'mushroom-grain-soup'):null,
    cookingMethod:cooking?cookingMethod(cooking.series):null,
    waitingForCooking:cookingWaitDeadline(host)!==null,
    dryingReason:dryingReason(host),dryingProgress:progress(host.food.drying),cookingProgress:progress(cooking),sacksBought:host.food.sacksBought,mealsEaten:host.food.mealsEaten};
}
