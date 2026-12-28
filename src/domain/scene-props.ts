import {isStored} from './transport-location.ts';
import type {InventoryState} from './inventory.ts';
import {inventoryCount} from './inventory.ts';
import {VISUAL_DAY_SECONDS,CAMP_PROPS} from '../content/scene-props.ts';
import type {SceneAppearance} from '../content/scene-props.ts';
import {ALTAR_LAYOUT,oracleFor,LETTERS} from '../content/altar.ts';
export function logPresentation(inventory:InventoryState){
  const quantity=inventoryCount({...inventory,stacks:inventory.stacks.filter(isStored)},'wood');
  return {quantity,visible:Math.min(18,quantity),overflow:Math.max(0,quantity-18)};
}
export function daylightAt(hour:number){
  const altitude=Math.sin((hour-6)/24*Math.PI*2);
  const day=Math.max(0,Math.min(1,(altitude+.12)/.5));
  return {altitude,day,night:1-day,warm:Math.max(0,1-Math.abs(altitude-.12)*3)};
}
export function sceneAppearanceAt(time:number):SceneAppearance{
  const hour=(14+time/VISUAL_DAY_SECONDS*24)%24;
  return {hour,fire:daylightAt(hour).night>.5,altar:'ready',offering:'empty',reflections:true};
}
export function scenePropDetails(id:string|null,appearance:SceneAppearance,wood:number){
  if(id===CAMP_PROPS.fire.id)return {title:'营地篝火',tag:appearance.fire?'夜间营火':'白昼炭堆',detail:appearance.fire?'可以煮饭、烤食，或在火边读故事。吃过正餐，明早便有力气干重活。':'在火塘选饭菜，搭好锅架或烤架就能动手。吃过正餐，明早便有力气干重活。'};
  if(id===CAMP_PROPS.dryer.id)return {title:'蘑菇晾晒架',tag:'营地食材加工',detail:'备好中小料，按图纸搭起木架，就可以把鲜蘑菇挂上晾干。'};
  if(id===CAMP_PROPS.logs.id)return {title:'原木架',tag:'营地木料 · 已入库',detail:`架上有 ${wood} 根原木。在这里卸货、配料或开料。试算时用原木估算面板，直料留给脚和横档，不扣材料。`};
  if(id===CAMP_PROPS.altar.id)return {title:'林间祭坛',tag:'盖亚的种子',detail:'点种子合掌祈祷，或点供盘挑一份鲜菌。献上鲜菌，有时能得到暖木墩或稳木墩的图纸。卷轴上留着盖亚最近的回信。'};
  if(id===ALTAR_LAYOUT.basinId)return {title:'祭坛供盘',tag:'献一份鲜菌',detail:'挑一份随身带着或存进仓库的鲜菌。盖亚有时会送来木墩图纸。要是已经学过，供品照收。'};
  if(id===ALTAR_LAYOUT.oracle.id){
    const text=oracleFor(appearance.altar,appearance.offering,appearance.letter);
    return {title:text.title,tag:text.lines.join(' · '),detail:appearance.letter?LETTERS[appearance.letter].message:'合掌祈祷，读一封当季的来信。带上木碗或枝扫帚，也可以请盖亚为它添点灵气。'};
  }
  return null;
}
