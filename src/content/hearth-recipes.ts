/** One fixed batch per recipe. Variable-grain soup and porridge retain their batch metadata. */
export const HEARTH_RECIPES = [
  {id:'bean-stew',name:'菌菇炖豆',icon:'豆',method:'pot',verb:'炖',status:'炖豆中',form:'soup',seconds:11,
    inputs:[['food-beans','杂豆',1],['dried-mushroom','干蘑菇',1],['food-salt','盐',1]]},
  {id:'fruit-oats',name:'果干燕麦粥',icon:'粥',method:'pot',verb:'煨',status:'煨粥中',form:'soup',seconds:9,
    inputs:[['food-oats','燕麦',1],['dried-forest-fruit','林果干',1]]},
  {id:'berry-brew',name:'桦糖热果饮',icon:'饮',method:'pot',verb:'煮',status:'煮果饮',form:'drink',seconds:7,
    inputs:[['dried-forest-fruit','林果干',1],['forest-syrup','树液糖浆',1]]},
  {id:'nut-bake',name:'焖烤坚果饼',icon:'饼',method:'smoker',verb:'焖烤',status:'焖烤中',form:'flatbread',seconds:10,
    inputs:[['food-oats','燕麦',1],['nut-rations','坚果储粮',1]]},
  {id:'smoked-caps',name:'香料熏菌',icon:'菇',method:'smoker',verb:'熏',status:'熏菌中',form:'grilled-mushrooms',seconds:12,
    inputs:[['mushroom','普通鲜蘑菇',2],['food-spice','干香料',1]]},
  {id:'salted-rice',name:'盐菌米粥',icon:'粥',method:'pot',verb:'煨',status:'煨粥中',form:'soup',seconds:9,
    inputs:[['salted-caps','盐渍菌',1],['food-rice','米',1]]},
] as const;
export type HearthRecipe = typeof HEARTH_RECIPES[number];
export type HearthRecipeId = HearthRecipe['id'];
export function hearthRecipe(id:unknown){return HEARTH_RECIPES.find(recipe=>recipe.id===id);}
export const hearthEquipment=(method:HearthRecipe['method'])=>method==='pot'?'悬挂汤锅':'焖烤烟罩';
