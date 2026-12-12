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

/** Optional preparation consumes only unused time at the end of a drawn frame.
 * Matrix limits are a subset of FOREST_VIEW's hot cache, not extra capacity. */
export const FOREST_IDLE={
  quietFrames:6,maxFrameMs:22,reserveMs:2,minSliceMs:.1,windowMs:1800,
  desktop:{sliceMs:.6,windowBudgetMs:6,probes:48,matrices:96},
  compact:{sliceMs:.3,windowBudgetMs:3,probes:24,matrices:48},
} as const;
