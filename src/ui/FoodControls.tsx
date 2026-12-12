import type {PreserveId} from '../content/preserves.ts';
import {hearthRecipe} from '../content/hearth-recipes.ts';
import type {HearthRecipeId} from '../content/hearth-recipes.ts';
import {ItemBrowser,ItemHeading,MaterialCounts,MenuAction} from './ItemBrowser.tsx';
import type {MaterialCount,MenuItem} from './ItemBrowser.tsx';
import {useEffect,useState} from 'react';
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
import {itemIcon} from './art-icons.ts';
import './food-controls.css';

type FoodView=ReturnType<typeof foodSnapshot>;
type FoodMenuItem=MenuItem&{
  action:string;run:()=>void;blocked?:boolean;bowlChoice?:boolean;
  ingredients?:readonly MaterialCount[];reason?:string;stoppedHint?:string;
};
const fireFoodTabs=[
  {id:'all',name:'全部',icon:'campfire'},
  {id:'eat',name:'用餐',icon:'wooden-bowl'},
  {id:'cook',name:'烹煮',icon:'soup-pot'},
  {id:'grill',name:'烤食',icon:'grill'},
] as const;
export function FoodControls({selected,view,workshop,access,disabled,mealPlaying=false,vessels,onApproach,onDry,onPreserve,onResumePreserving,onDrinkCulture,onPrepare,onServe,onCook,onCookPorridge,onGrill,onGrillMushrooms,onWaitForCooking,onEat,onEatPorridge,onBread,onEatFlatbread,onEatGrilledMushrooms,onUnpack,onRead}:{
  selected:string|null;view:FoodView;workshop:WorkshopSnapshot;access:InteractionAccess|null;disabled:boolean;
  mealPlaying?:boolean;
  vessels?:MealVesselsSnapshot;
  onPreserve:(kind:PreserveId)=>void;onResumePreserving:()=>void;onDrinkCulture:()=>void;
  onPrepare:(id:HearthRecipeId)=>void;onServe:(id:HearthRecipeId,bowl?:string)=>void;
  onApproach:()=>void;onDry:()=>void;onCook:(grain:FoodGrain)=>void;onEat:(bowlId?:string)=>void;onBread:()=>void;onUnpack:()=>void;onRead:()=>void;
  onCookPorridge:(grain:FoodGrain)=>void;onEatPorridge:(bowlId?:string)=>void;onWaitForCooking:()=>void;
  onGrill:()=>void;onEatFlatbread:()=>void;onGrillMushrooms:()=>void;onEatGrilledMushrooms:()=>void;
}){
  const [browseWhileCooking,setBrowseWhileCooking]=useState(false);
  useEffect(()=>setBrowseWhileCooking(false),[view.cookingSeries]);
  const [chosenBowl,setChosenBowl]=useState('');
  const availableBowls=vessels?.bowls.filter(bowl=>bowl.available)??[];
  const bowlId=availableBowls.some(bowl=>bowl.instanceId===chosenBowl)?chosenBowl:undefined;
  const fire=selected===CAMP_PROPS.fire.id,dryer=selected===CAMP_PROPS.dryer.id;
  if(!fire&&!dryer)return null;
  if(access&&!access.near)return <button className="context-button" disabled={disabled} onClick={onApproach}>走近</button>;
  const c=view.counts;
  const mushroom=(c.mushroom??0)+(c['dried-mushroom']??0);
  const rackBuilt=(workshop.upgrades[CAMP_PROPS.dryer.id]?.level??0)>0;
  const locked=disabled||mealPlaying;
  const cookingPaused=workshop.speed===0&&!view.waitingForCooking;
  const dish=hearthRecipe(view.cookingSeries);
  const grilling=view.cookingMethod==='grill'||view.cookingMethod==='smoker';
  const grillingMushrooms=view.cookingSeries===FOOD_GRILLED_MUSHROOMS_ITEM_ID;
  const cookingSubject=grillingMushrooms?'鲜菌':view.cookingName;
  const cookingVerb=dish?.verb??(grilling?'烤':'煮');
  const waitLabel=dish?'等这份做好':grillingMushrooms?'等这份烤好':grilling?'等烤饼做好':'等这锅煮好';
  const mealStatus=mealPlaying?'正在用餐':view.nextDayReady?'下次日出可做重活':'正餐为下次日出补充体力';
  const meals:FoodMenuItem[]=[
    {id:'soup',name:'菌菇汤',icon:'forest-soup',quantity:c['forest-soup']??0,category:'eat',
      action:'坐下吃',run:()=>onEat(bowlId),blocked:!(c['forest-soup']>0),bowlChoice:true},
    {id:'porridge',name:'热粥',icon:itemIcon(FOOD_PORRIDGE_ITEM_ID),quantity:c[FOOD_PORRIDGE_ITEM_ID]??0,category:'eat',
      action:'坐下吃',run:()=>onEatPorridge(bowlId),blocked:!(c[FOOD_PORRIDGE_ITEM_ID]>0),bowlChoice:true},
    {id:'bread',name:'黑面包',icon:'black-bread',quantity:c['food-black-bread']??0,category:'eat',
      action:'坐下吃',run:onBread,blocked:!(c['food-black-bread']>0)},
    {id:'read',name:'森林故事',icon:'read',category:'eat',action:'坐下阅读',run:onRead},
    {id:'berry-culture',name:'林果酿',icon:itemIcon('berry-culture'),category:'eat',quantity:c['berry-culture']??0,
      action:'坐下喝',run:onDrinkCulture,blocked:!(c['berry-culture']>0)},
    {id:'sack',name:'粮袋',icon:'trail-rations',quantity:c['trail-rations']??0,category:'eat',
      action:'拆开',run:onUnpack,blocked:!(c['trail-rations']>0)},
    {id:FOOD_FLATBREAD_ITEM_ID,name:OAT_FLATBREAD_NAME,icon:itemIcon(FOOD_FLATBREAD_ITEM_ID),
      quantity:c[FOOD_FLATBREAD_ITEM_ID]??0,category:'eat',action:'坐下吃',run:onEatFlatbread,blocked:!(c[FOOD_FLATBREAD_ITEM_ID]>0)},
    {id:FOOD_GRILLED_MUSHROOMS_ITEM_ID,name:GRILLED_MUSHROOMS_NAME,icon:itemIcon(FOOD_GRILLED_MUSHROOMS_ITEM_ID),
      quantity:c[FOOD_GRILLED_MUSHROOMS_ITEM_ID]??0,category:'eat',action:'坐下吃',run:onEatGrilledMushrooms,blocked:!(c[FOOD_GRILLED_MUSHROOMS_ITEM_ID]>0)},
    ...view.hearthOptions.map(({recipe}):FoodMenuItem=>({
      id:'serve-'+recipe.id,name:recipe.name,icon:itemIcon(recipe.id),quantity:c[recipe.id]??0,category:'eat',
      action:recipe.form==='drink'?'坐下喝':'坐下吃',blocked:!c[recipe.id],bowlChoice:recipe.form==='soup',
      run:()=>onServe(recipe.id,recipe.form==='soup'?bowlId:undefined),
    })),
    ...view.cookingOptions.map((option):FoodMenuItem=>{
      const porridge=option.series==='grain-porridge';
      const ingredients=[{name:FOOD_GRAIN_NAMES[option.grain],available:c[option.grain]??0,quantity:1}];
      if(!porridge)ingredients.push({name:'菌菇',available:mushroom,quantity:1});
      return {id:option.series+option.grain,name:option.name,icon:porridge?itemIcon(FOOD_PORRIDGE_ITEM_ID):'forest-soup',category:'cook',
        action:'煮一碗',run:()=>porridge?onCookPorridge(option.grain):onCook(option.grain),
        blocked:!option.canStart,ingredients,reason:option.reason,stoppedHint:'煮好这一锅后，沙漏会停下。'};
    }),
    {id:'grill-oat-flatbread',name:view.grillOption.name,icon:'grill',category:'grill',action:'烤一张',run:onGrill,
      blocked:!view.grillOption.canStart,reason:view.grillOption.reason,stoppedHint:'烤饼做好后，沙漏会停下。',
      ingredients:[{name:FOOD_GRAIN_NAMES[OAT_FLATBREAD_RECIPE.itemId],available:c[OAT_FLATBREAD_RECIPE.itemId]??0,quantity:OAT_FLATBREAD_RECIPE.quantity}]},
    {id:'grill-mushrooms',name:view.grilledMushroomsOption.name,icon:itemIcon(FOOD_GRILLED_MUSHROOMS_ITEM_ID),category:'grill',action:'烤一份',run:onGrillMushrooms,
      blocked:!view.grilledMushroomsOption.canStart,reason:view.grilledMushroomsOption.reason,stoppedHint:'鲜菌烤好后，沙漏会停下。',
      ingredients:[{name:'普通鲜蘑菇',icon:'mushroom',available:c[GRILLED_MUSHROOMS_RECIPE.itemId]??0,quantity:GRILLED_MUSHROOMS_RECIPE.quantity}]},
    ...view.hearthOptions.map(({recipe,reason}):FoodMenuItem=>({
      id:'cook-'+recipe.id,name:recipe.name,icon:itemIcon(recipe.id),category:recipe.method==='smoker'?'grill':'cook',
      action:recipe.verb+(recipe.form==='drink'?'一杯':'一份'),blocked:!!reason,reason,
      run:()=>onPrepare(recipe.id),stoppedHint:'做好后沙漏会停下。',
      ingredients:recipe.inputs.map(([id,name,quantity])=>({name,quantity,available:c[id]??0,icon:itemIcon(id)??undefined})),
    })),
  ];
  const batch=view.preserve;
  const stopped=workshop.speed===0&&!batch?.waiting&&!view.waitingForCooking;
  const rack:FoodMenuItem[]=[
    {id:'dry',name:'晾晒蘑菇',icon:'drying-rack',ingredients:[{name:'菌菇',available:c.mushroom??0,quantity:MUSHROOM_DRYING.inputs[0].quantity}],
      action:'开始晾晒',run:onDry,reason:view.dryingReason,blocked:view.dryingProgress!==null},
    ...view.preserveOptions.map(({recipe,reason,ingredients})=>({
      id:recipe.id,name:recipe.label,icon:itemIcon(recipe.out),reason,stoppedHint:recipe.note,
      ingredients:recipe.id==='ferment'?ingredients.map(entry=>({...entry,icon:itemIcon('forest-berry')??undefined})):ingredients,
      action:recipe.id==='salt'?'搓盐':'装罐',run:()=>onPreserve(recipe.id),
    })),
  ];
  return <section aria-label="营地食物" data-drying-active={dryer&&batch?.working?true:undefined}>
    {fire&&<>
      {cookingSubject&&view.cookingProgress!==null&&<div className="food-cooking" data-ui-grid="row">
        <div className="food-cooking-progress">
          <p role="status" data-ui-grid="notice">{cookingPaused?`沙漏已停，${cookingSubject}还没${cookingVerb}好。`:
            `${cookingSubject}正在${cookingVerb}${view.waitingForCooking?`，${cookingVerb}好后沙漏会停下。`:'。'}`}</p>
          <progress aria-label={grilling?'烤制进度':'烹煮进度'} value={view.cookingProgress} max={1}/>
        </div>
        {!cookingPaused&&<MenuAction secondary onClick={()=>setBrowseWhileCooking(open=>!open)}>{browseWhileCooking?'看火候':'看菜单'}</MenuAction>}
        {cookingPaused&&<MenuAction secondary disabled={locked} onClick={onWaitForCooking}>{waitLabel}</MenuAction>}
      </div>}
      <div hidden={!!cookingSubject&&!cookingPaused&&!browseWhileCooking}>
      <ItemBrowser label="火塘" items={meals} categories={fireFoodTabs} renderDetail={item=><>
        <ItemHeading name={item.name} icon={item.icon} subtitle={item.action==='坐下吃'?mealStatus:item.action==='坐下喝'?'饮品不计作正餐':undefined}/>
        {item.ingredients&&<>
          <MaterialCounts items={item.ingredients}/>
          {item.reason?<p className="wood-reason">{item.reason}</p>:
            cookingPaused&&item.stoppedHint&&<p className="wood-reason">{item.stoppedHint}</p>}
        </>}
        {item.bowlChoice&&availableBowls.length>0&&<select aria-label="盛饭的碗" value={bowlId??''} onChange={e=>setChosenBowl(e.target.value)}><option value="">借用碗</option>{availableBowls.map(bowl=><option key={bowl.instanceId} value={bowl.instanceId}>{bowl.name}</option>)}</select>}
        <MenuAction disabled={locked||item.blocked} onClick={item.run}>{item.action}</MenuAction>
      </>}/>
      </div>
    </>}
    {dryer&&<>
      {view.dryingProgress!==null&&<progress aria-label="晾晒进度" value={view.dryingProgress} max={1}/>}
      {batch&&<div className="food-cooking" data-ui-grid="row"><div className="food-cooking-progress">
        <p role="status" data-ui-grid="notice">{batch.working?(batch.kind==='salt'?'搓盐':'装罐'):
          '已封罐，可离开'} · 还需 {batch.remaining} 秒{stopped&&!batch.working?'，收起面板后点「继续时间」':''}</p>
        <progress aria-label="加工进度" value={batch.progress} max={1}/>
      </div>
        {batch.working&&stopped&&<MenuAction secondary disabled={locked} onClick={onResumePreserving}>
          {batch.kind==='salt'?'继续搓盐':'继续装罐'}
        </MenuAction>}
      </div>}
      {!rackBuilt?<p className="wood-reason">先在改造页搭好晾晒架</p>:!batch?.working&&
        <ItemBrowser label="晾晒架" items={rack} renderDetail={item=><>
          <ItemHeading name={item.name} icon={item.icon}/>
          {item.ingredients&&<MaterialCounts items={item.ingredients}/>}
          {(item.reason||item.stoppedHint)&&<p className="wood-reason">{item.reason||item.stoppedHint}</p>}
          <MenuAction disabled={locked||item.blocked||!!item.reason} onClick={item.run}>{item.action}</MenuAction>
        </>}/>}
    </>}
  </section>;
}
