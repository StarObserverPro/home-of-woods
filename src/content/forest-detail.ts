/** CSS-pixel crown demand; both thresholds refer to the complete tree bounds. */
export const FOREST_CROWN_LOD = {
  coarseBelowPixels: 96,
  detailAbovePixels: 128,
} as const;

/** XZ distance from the actor. Retention never increases the draw radius. */
export const NEAR_DETAIL={draw:9,shadow:7.5,fade:1.5,eyeLimit:28} as const;

export const NEARBY_GRASS={
  cell:8,load:NEAR_DETAIL.draw,release:11,maxTufts:512,tipHeight:.46,minPixels:2.6,
} as const;

/** World units for membership, CSS pixels for silhouette changes. */
export const FOREST_VIEW = {
  sectorDegrees: 4, layerDepth: 2.5, guard: .65, forecastGuard: 5,
  profileBelow: 56, restoreAbove: 72, mirrorGuardNdc: .06,
  hotSeconds: 1.2, desktopHotMatrices: 240, compactHotMatrices: 112,
  prefetchStep: 8,
} as const;
