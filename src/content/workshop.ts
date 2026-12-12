import {KITCHEN_FITTINGS} from './kitchen-whimsy.ts';
import {HOUSING_BLUEPRINTS} from './housing.ts';
import {WORKSHOP_SERIES_BLUEPRINTS,WORKBENCH_BRACING_BLUEPRINT} from './workshop-series.ts';
import {BROOM_BLUEPRINTS} from './broom.ts';
import {MEAL_VESSEL_BLUEPRINTS} from './meal-vessels.ts';
import {FIRE_COOKWARE_TARGETS} from './food.ts';
export {HOUSING_BLUEPRINTS} from './housing.ts';
/** Prototype costs and durations; not the final economy. */
export const WORKBENCH = {id:'camp-workbench', x:-44, z:12.6, halfX:1.7, halfZ:.7, tier:1, stand:{x:-44,z:14.4}} as const;
export const WORKBENCH_STOOL = {id:'camp-workbench-stool',x:-47,z:12.8,radius:.6,tier:1} as const;
export const WORKSHOP_RULES = {offeringSeconds:1.8,craftSeconds:3,seatRadius:.65,maxPlacementSlope:.22,daysPerSeason:7} as const;
export const CRAFT_BLUEPRINTS = [
  {id:'blueprint.stump-cozy',kind:'craft',name:'暖木墩',definitionId:'furniture.stump-seat',description:'圆润的原木坐墩，适合围着篝火坐一会儿。',source:'向行商交换，或在祭坛供奉蘑菇。',targetLabel:'工作台 · 制作家具',traitId:'comfort',traitName:'舒适',value:2},
  {id:'blueprint.stump-sturdy',kind:'craft',name:'稳木墩',definitionId:'furniture.stump-seat',description:'同样的原木轮廓，保留更厚实的支撑。',source:'向行商交换，或在祭坛供奉蘑菇。',targetLabel:'工作台 · 制作家具',traitId:'stability',traitName:'稳固',value:2},
  ...HOUSING_BLUEPRINTS,
  ...BROOM_BLUEPRINTS,...MEAL_VESSEL_BLUEPRINTS,
] as const;
export const CABIN_REPAIR_BLUEPRINT = {
  id:'blueprint.cabin-repair',kind:'upgrade',name:'木屋修缮·第一阶段',
  description:'补好两处屋顶缺口，加固门边支撑。整屋翻修还需后续图纸。',
  source:'营地自带的旧屋修缮图纸。',targetLabel:'旧木屋 · 屋顶补板与入口加固',targetId:'cabin',
} as const;
const exteriorPlan=(id:string,name:string,description:string,targetId:string,targetLabel:string,starter=false)=>({
  id,kind:'upgrade' as const,name,description,targetId,targetLabel,
  source:(FIRE_COOKWARE_TARGETS as readonly string[]).includes(targetId)?'可在营地工作台的「餐厨」学习。林间行商也可能出售同一张图纸。':starter?'营地旧物箱中留存的基础装配图纸。':'林间行商常备的外部改造图纸，可用一份木料交换。',
});
/** A blueprint learns a fitting method; physical materials are consumed only when installing. */
export const CAMP_EXTERIOR_BLUEPRINTS=[
  exteriorPlan('blueprint.tent-canvas','苔绿色换帐布','帆布卷需先从行商处另行换取，再改装帐篷布面。','tent:canvas','帐篷 · 布面'),
  exteriorPlan('blueprint.tent-ropes','四角绷绳与木桩','把侧绷绳和木桩加装在现有帐篷外。','tent:ropes','帐篷 · 绳与桩',true),
  exteriorPlan('blueprint.tent-poles','外露加固撑杆','在帐篷正反两侧加装支撑。','tent:poles','帐篷 · 外撑'),
  exteriorPlan('blueprint.tent-chimes','帐门风铃','给帐篷入口添一串短木铃。','tent:chimes','帐篷 · 挂饰'),
  exteriorPlan('blueprint.cabin-roof','屋脊与檐口包边','木屋基础修缮后再收整屋顶轮廓。','cabin:roof','木屋 · 屋面'),
  exteriorPlan('blueprint.cabin-windows','外开木窗板','木屋基础修缮后加装外窗板。','cabin:windows','木屋 · 窗'),
  exteriorPlan('blueprint.cabin-entry','门前遮雨檐','木屋基础修缮后增设入口遮雨结构。','cabin:entry','木屋 · 门与外廊'),
  exteriorPlan('blueprint.camp-drying-rack','蘑菇晾晒架','用中小料搭个木架，挂起采来的蘑菇。','camp-drying-rack','营地 · 食材晾晒',true),
  exteriorPlan('blueprint.camp-fire-stones','重垒挡风石圈','重新堆好现有火塘散石，不增加新石材。','camp-fire:stones','篝火 · 火塘',true),
  exteriorPlan('blueprint.camp-fire-support','双柱横梁锅架','火塘外围立柱与横梁，是烹饪上部接口的前提。','camp-fire:support','篝火 · 支架'),
  exteriorPlan('blueprint.camp-fire-hook','悬锅吊钩','留出吊锅位置，锅具以后另行制作。','camp-fire:hook','篝火 · 可换上部件'),
  exteriorPlan('blueprint.camp-fire-pot','基础悬挂汤锅','在悬锅吊钩上安装简易金属汤锅，制作菌菇汤。','camp-fire:pot','篝火 · 汤锅'),
  exteriorPlan('blueprint.camp-fire-grill','可收起的烧烤网','到行商货单购买火塘五金包，再把烤网挂到现有锅架上。','camp-fire:grill','篝火 · 可换上部件'),
  exteriorPlan('blueprint.camp-fire-smoker','焖烤烟罩','从行商换五金包，再做可拆的带烟口罩。','camp-fire:smoker','篝火 · 可换上部件'),
] as const;
// Kept with the repair drawings. No change to the merchant's rotating stock.
export const CABIN_EAVES_BLUEPRINTS=[
  exteriorPlan('blueprint.cabin-vane','屋脊报风鸡','修好木屋后，在屋脊装一只迎风转向的木公鸡。','cabin:vane','木屋 · 屋脊',true),
  exteriorPlan('blueprint.cabin-rain-chain','屋檐接雨槽','修好木屋后，在右檐挂起木盏，把雨水引到门旁的木盆里。','cabin:rain-chain','木屋 · 檐下',true),
] as const;
export const KITCHEN_FITTING_BLUEPRINTS=KITCHEN_FITTINGS.map(fitting=>({
  ...fitting,id:'blueprint.'+fitting.targetId.replace(':','-'),kind:'upgrade' as const,
  targetLabel:'篝火 · 火塘附件',source:'在工作台的「餐厨」学习，再到火塘旁安装。',
}));
export const BRIDGE_BLUEPRINT={id:'blueprint.creek-bridge',kind:'upgrade',name:'跨溪木桥图纸',description:'用原木做桥梁，用中小料加固栏杆，接通溪流两岸。',source:'营地旧物箱中的基础桥梁图纸。',targetLabel:'溪谷 · 修建木桥',targetId:'creek-bridge'} as const;
export const BLUEPRINTS = [...CRAFT_BLUEPRINTS,...WORKSHOP_SERIES_BLUEPRINTS,WORKBENCH_BRACING_BLUEPRINT,CABIN_REPAIR_BLUEPRINT,...CAMP_EXTERIOR_BLUEPRINTS,...KITCHEN_FITTING_BLUEPRINTS,...CABIN_EAVES_BLUEPRINTS,BRIDGE_BLUEPRINT] as const;
export const STARTER_BLUEPRINTS = [CABIN_REPAIR_BLUEPRINT.id,...CABIN_EAVES_BLUEPRINTS.map(p=>p.id),'blueprint.tent-ropes','blueprint.camp-fire-stones','blueprint.camp-drying-rack',BRIDGE_BLUEPRINT.id] as const;
export const SEAT_DEFINITION = 'furniture.stump-seat';
export const findBlueprint = (id:string) => BLUEPRINTS.find(b=>b.id===id);
export const findCraftBlueprint = (id:string) => CRAFT_BLUEPRINTS.find(b=>b.id===id);
export const traitLabel = (id:string) => ({comfort:'舒适',stability:'稳固'}[id] ?? id);
