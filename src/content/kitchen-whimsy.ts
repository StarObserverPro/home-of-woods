/** Workbench-only additions. They do not occupy either of the merchant's rotating stock slots. */
export const POT_LID='camp-fire:pot-lid', GRILL_SPRING='camp-fire:grill-spring';
export const KITCHEN_FITTINGS = [
  {targetId:POT_LID,support:'camp-fire:pot',wood:2,name:'双扇木锅盖',description:'菌汤快好时，两扇盖子会放出一朵云。下雨时锅盖打拍子，煮粥时备餐边桌上的木勺也会跟着动。'},
  {targetId:GRILL_SPRING,support:'camp-fire:grill',wood:1,name:'翻饼弹片',description:'从烤网边框弯出一枚弹片，配上木柄。燕麦饼烤到一半，自己翻个面。'},
  {targetId:'camp-fire:shadow-stage',support:'camp-fire:support',wood:2,name:'火边皮影戏',description:'锅架边装一幅卷幕。趁火亮着坐到火塘边读书，每翻一页换一出戏。'},
] as const;

/** Shared downbeats in fractions of one cook, in world time. The short pair leads into a held beat. */
export const RAIN_BEATS=[.19,.305,.42,.478,.65] as const;
