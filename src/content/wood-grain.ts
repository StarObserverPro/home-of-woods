/** Object-local wood surfaces. Relief is in scene units. */
export const WOOD_GRAIN = {
  distanceFadeStart: 28,
  distanceFadeEnd: 48,
  maxNormalSlope: .42,
} as const;

// Order is part of the vertex attribute contract. A saw cut carries pigment
// rings only. A split follows the fibres and keeps the long torn grooves.
export const WOOD_FINISHES = {
  cut:       { frequency: 7, contrast: .16, roughness: -.08, relief: 0 },
  worked:    { frequency: 6, contrast: .13, roughness: -.10, relief: .0012 },
  sawn:      { frequency: 6, contrast: .17, roughness: -.01, relief: .0028 },
  weathered: { frequency: 8, contrast: .28, roughness:  .06, relief: .009 },
  bark:      { frequency: 9, contrast: .31, roughness:  .13, relief: .016 },
  split:     { frequency: 7, contrast: .27, roughness:  .09, relief: .010 },
  charred:   { frequency: 7, contrast: .40, roughness:  .14, relief: .014 },
  tread:     { frequency: 7, contrast: .21, roughness:  .03, relief: .004 },
} as const;

export type WoodFinish = keyof typeof WOOD_FINISHES;
