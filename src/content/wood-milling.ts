/** Millimetres. One-way conversion of a delivered, straight log into general-purpose stock. */
export const LOG_MILLING = {
  minLengthMm:2600, minDiameterMm:180,
  straightStock:{lengthMm:1220,thicknessMm:60,straightness:'straight'},
  pieces:4, fuel:2,
} as const;

/** Rough blanks before the final crosscut. Checked against the whole-piece workshop's cut list. */
export const FIT_BLANKS = [
  {name:'换鞋凳',panelLength:900,panelWidth:110,panels:3,legs:0,shorts:6},
  {name:'备餐架 · 两副脚',panelLength:1300,panelWidth:97,panels:7,legs:4,shorts:4},
  {name:'备餐架 · 三副脚',panelLength:1300,panelWidth:97,panels:7,legs:6,shorts:6},
] as const;
export const FIT_SAW = {
  kerf:1, edgeTrim:12, endTrim:20, panelThickness:30, stickWidth:40, shortLength:400, legLength:800,
} as const;
