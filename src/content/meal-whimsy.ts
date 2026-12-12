import {FOOD_SOUP_ITEM_ID,FOOD_PORRIDGE_ITEM_ID,FOOD_FLATBREAD_ITEM_ID} from './food.ts';

/** Small flourishes belong to the serving, independently of the bowl's F100. */
export const FIRST_MEAL_FLOURISHES=new Map([
  [FOOD_SOUP_ITEM_ID,{cap:true,warm:true,yawn:false}],
  [FOOD_PORRIDGE_ITEM_ID,{cap:false,warm:true,yawn:false}],
  [FOOD_FLATBREAD_ITEM_ID,{cap:false,warm:false,yawn:true}],
]);
export const AFTER_MEAL_WARMTH={seconds:16,steps:6,quietSteps:3,lifetime:.96,simultaneous:3} as const;
