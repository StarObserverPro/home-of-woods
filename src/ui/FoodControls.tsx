import {ItemBrowser,ItemHeading,MaterialCounts,MenuAction} from './ItemBrowser.tsx';
import type {MaterialCount,MenuItem} from './ItemBrowser.tsx';
import {useState} from 'react';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {
  FOOD_FLATBREAD_ITEM_ID,FOOD_GRAIN_NAMES,FOOD_PORRIDGE_ITEM_ID,OAT_FLATBREAD_NAME,OAT_FLATBREAD_RECIPE,
  FOOD_GRILLED_MUSHROOMS_ITEM_ID,GRILLED_MUSHROOMS_NAME,GRILLED_MUSHROOMS_RECIPE,
} from '../content/food.ts';
import {MUSHROOM_DRYING} from '../content/processing.ts';
import type {FoodGrain} from '../content/food.ts';
import type {InteractionAccess} from '../domain/interaction-access.ts';
import type {WorkshopSnapshot} from '../domain/workshop.ts';
import type {foodSnapshot} from '../domain/food.ts';
import type {MealVesselsSnapshot} from '../domain/meal-vessels.ts';
import {itemIcon,rarityIcon} from './art-icons.ts';
import './food-controls.css';

type FoodView=ReturnType<typeof foodSnapshot>;
type FoodMenuItem=MenuItem&{
  action:string;run:()=>void;blocked?:boolean;bowlChoice?:boolean;
  ingredients?:readonly MaterialCount[];reason?:string;
};
const fireFoodTabs=[
  {id:'all',name:'全部',icon:'campfire'},
  {id:'eat',name:'用餐',icon:'wooden-bowl'},
  {id:'cook',name:'烹煮',icon:'soup-pot'},
  {id:'grill',name:'烤食',icon:'grill'},
] as const;
export function FoodControls({selected,view,workshop,access,disabled,mealPlaying=false,vessels,onApproach,onDry,onCook,onCookPorridge,onGrill,onGrillMushrooms,onWaitForCooking,onEat,onEatPorridge,onBread,onEatFlatbread,onEatGrilledMushrooms,onUnpack,onRead}:{
  selected:string|null;view:FoodView;workshop:WorkshopSnapshot;access:InteractionAccess|null;disabled:boolean;
  mealPlaying?:boolean;
  vessels?:MealVesselsSnapshot;
  onApproach:()=>void;onDry:()=>void;onCook:(grain:FoodGrain)=>void;onEat:(bowlId?:string)=>void;onBread:()=>void;onUnpack:()=>void;onRead:()=>void;
  onCookPorridge:(grain:FoodGrain)=>void;onEatPorridge:(bowlId?:string)=>void;onWaitForCooking:()=>void;
  onGrill:()=>void;onEatFlatbread:()=>void;onGrillMushrooms:()=>void;onEatGrilledMushrooms:()=>void;
}){
  const [chosenBowl,setChosenBowl]=useState('');
  const availableBowls=vessels?.bowls.filter(bowl=>bowl.available)??[];
  const selectedBowl=availableBowls.find(bowl=>bowl.instanceId===chosenBowl);
  const bowlId=selectedBowl?.instanceId;
  const bowlIcon=selectedBowl?rarityIcon('bowl',selectedBowl.rarityId):'wooden-bowl';
  const fire=selected===CAMP_PROPS.fire.id,dryer=selected===CAMP_PROPS.dryer.id;
  if(!fire&&!dryer)return null;
  if(access&&!access.near)return <button className="context-button" disabled={disabled} onClick={onApproach}>走近</button>;
  const c=view.counts;
  const mushroom=(c.mushroom??0)+(c['dried-mushroom']??0);
  const rackBuilt=(workshop.upgrades[CAMP_PROPS.dryer.id]?.level??0)>0;
  const locked=disabled||mealPlaying;
  const cookingPaused=workshop.speed===0&&!view.waitingForCooking;
  const grilling=view.cookingMethod==='grill';
  const grillingMushrooms=view.cookingSeries===FOOD_GRILLED_MUSHROOMS_ITEM_ID;
  const cookingSubject=grillingMushrooms?'鲜菌':view.cookingName;
  const waitLabel=grillingMushrooms?'等这份烤好':grilling?'等烤饼做好':'等这锅煮好';
  const mealStatus=view.nextDayReady?'今天已吃过正餐':'吃顿正餐，天亮后好干重活';
  const meals:FoodMenuItem[]=[
    {id:'soup',name:'菌菇汤',icon:'forest-soup',quantity:c['forest-soup']??0,category:'eat',
      action:'坐下吃',run:()=>onEat(bowlId),blocked:!(c['forest-soup']>0),bowlChoice:true,reason:view.cookingSeries==='mushroom-grain-soup'?undefined:'在「烹煮」里做汤'},
    {id:'porridge',name:'热粥',icon:itemIcon(FOOD_PORRIDGE_ITEM_ID),quantity:c[FOOD_PORRIDGE_ITEM_ID]??0,category:'eat',
      action:'坐下吃',run:()=>onEatPorridge(bowlId),blocked:!(c[FOOD_PORRIDGE_ITEM_ID]>0),bowlChoice:true,reason:view.cookingSeries===FOOD_PORRIDGE_ITEM_ID?undefined:'在「烹煮」里做粥'},
    {id:'bread',name:'黑面包',icon:'black-bread',quantity:c['food-black-bread']??0,category:'eat',
      action:'坐下吃',run:onBread,blocked:!(c['food-black-bread']>0),reason:'拆开粮袋可得'},
    {id:'read',name:'森林故事',icon:'read',category:'eat',action:'坐下阅读',run:onRead},
    {id:'sack',name:'粮袋',icon:'trail-rations',quantity:c['trail-rations']??0,category:'eat',
      action:'拆开',run:onUnpack,blocked:!(c['trail-rations']>0),reason:'可向行商购买'},
    {id:FOOD_FLATBREAD_ITEM_ID,name:OAT_FLATBREAD_NAME,icon:itemIcon(FOOD_FLATBREAD_ITEM_ID),
      quantity:c[FOOD_FLATBREAD_ITEM_ID]??0,category:'eat',action:'坐下吃',run:onEatFlatbread,blocked:!(c[FOOD_FLATBREAD_ITEM_ID]>0),reason:view.cookingSeries===FOOD_FLATBREAD_ITEM_ID?undefined:'在「烤食」里烤饼'},
    {id:FOOD_GRILLED_MUSHROOMS_ITEM_ID,name:GRILLED_MUSHROOMS_NAME,icon:itemIcon(FOOD_GRILLED_MUSHROOMS_ITEM_ID),
      quantity:c[FOOD_GRILLED_MUSHROOMS_ITEM_ID]??0,category:'eat',action:'坐下吃',run:onEatGrilledMushrooms,blocked:!(c[FOOD_GRILLED_MUSHROOMS_ITEM_ID]>0),reason:grillingMushrooms?undefined:'在「烤食」里烤鲜菌'},
    ...view.cookingOptions.map((option):FoodMenuItem=>{
      const porridge=option.series==='grain-porridge';
      const ingredients=[{name:FOOD_GRAIN_NAMES[option.grain],available:c[option.grain]??0,quantity:1}];
      if(!porridge)ingredients.push({name:'菌菇',available:mushroom,quantity:1});
      return {id:option.series+option.grain,name:option.name,icon:porridge?itemIcon(FOOD_PORRIDGE_ITEM_ID):'forest-soup',category:'cook',
        action:'煮一碗',run:()=>porridge?onCookPorridge(option.grain):onCook(option.grain),
        blocked:!option.canStart,ingredients,reason:option.reason};
    }),
    {id:'grill-oat-flatbread',name:view.grillOption.name,icon:'grill',category:'grill',action:'烤一张',run:onGrill,
      blocked:!view.grillOption.canStart,reason:view.grillOption.reason,
      ingredients:[{name:FOOD_GRAIN_NAMES[OAT_FLATBREAD_RECIPE.itemId],available:c[OAT_FLATBREAD_RECIPE.itemId]??0,quantity:OAT_FLATBREAD_RECIPE.quantity}]},
    {id:'grill-mushrooms',name:view.grilledMushroomsOption.name,icon:itemIcon(FOOD_GRILLED_MUSHROOMS_ITEM_ID),category:'grill',action:'烤一份',run:onGrillMushrooms,
      blocked:!view.grilledMushroomsOption.canStart,reason:view.grilledMushroomsOption.reason,
      ingredients:[{name:'普通鲜蘑菇',icon:'mushroom',available:c[GRILLED_MUSHROOMS_RECIPE.itemId]??0,quantity:GRILLED_MUSHROOMS_RECIPE.quantity}]},
  ];
  return <section aria-label="营地食物">
    {fire&&<>
      {cookingSubject&&view.cookingProgress!==null&&<div className="food-cooking" data-ui-grid="row">
        <div className="food-cooking-progress">
          <p role="status" data-ui-grid="notice">{cookingSubject}{cookingPaused?' · 沙漏已停':view.waitingForCooking?' · 做好后沙漏会停下':''}</p>
          <progress aria-label={grilling?'烤制进度':'烹煮进度'} value={view.cookingProgress} max={1}/>
        </div>
        {cookingPaused&&<MenuAction secondary disabled={locked} onClick={onWaitForCooking}>{waitLabel}</MenuAction>}
      </div>}
      <ItemBrowser label="火塘" items={meals} categories={fireFoodTabs} renderDetail={item=><>
        <ItemHeading name={item.name} icon={item.icon} subtitle={item.quantity===0?item.reason:item.action==='坐下吃'?mealStatus:undefined}/>
        {item.ingredients&&<>
          <MaterialCounts items={item.ingredients}/>
          {view.cookingProgress===null&&(item.reason?<p className="wood-reason">{item.reason}</p>:
            cookingPaused&&<p className="wood-note">做好后沙漏会停下</p>)}
        </>}
        {item.bowlChoice&&!item.blocked&&availableBowls.length>0&&<select aria-label="盛饭的碗" value={bowlId??''} onChange={e=>setChosenBowl(e.target.value)}><option value="">借用碗</option>{availableBowls.map(bowl=><option key={bowl.instanceId} value={bowl.instanceId}>{bowl.name} · {bowl.rarityName}</option>)}</select>}
        <MenuAction icon={item.id==='read'?'read':item.category==='cook'?'soup-pot':item.category==='grill'?'grill':item.bowlChoice&&!item.blocked?bowlIcon:item.action==='坐下吃'?'wooden-bowl':undefined}
          disabled={locked||item.blocked} onClick={item.run}>{item.action}</MenuAction>
      </>}/>
    </>}
    {dryer&&(!rackBuilt?<p className="wood-reason">先在「改造」里搭好晾晒架</p>:
      view.dryingProgress!==null?<progress aria-label="晾晒进度" value={view.dryingProgress} max={1}/>:<>
        <MaterialCounts items={[{name:'鲜蘑菇',available:c.mushroom??0,quantity:MUSHROOM_DRYING.inputs[0].quantity}]}/>
        <MenuAction disabled={disabled||!!view.dryingReason} onClick={onDry}>开始晾晒</MenuAction>
        {view.dryingReason&&<p className="wood-reason">{view.dryingReason}</p>}
      </>)}
  </section>;
}
