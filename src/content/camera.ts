/** Navigation camera only; authored action, inspection and cabin rigs keep their own framing. */
export const OVERLOOK = {
  distance: 110,
  minManualDistance: 5,
  maxElevation: Math.PI * 35 / 180,
  enterElevation: .38,
  enterZoom: .70,
  yawRate: .65,
  elevationRate: .35,
  logZoomRate: .55,
  maxQueuedYaw: Math.PI / 2,
  returnTargetSpeed: 30,
  distanceRate: 30,
  /** Only an intentional pull back / panorama ascent reveals new terrain. */
  revealRateScale: .9,
  targetEpsilon: .02,
  maxDelta: .1,
  forecastSeconds: [.1, .25, .5],
  elevationStep: .16,
} as const;

/** Eye-sized terrain clearance, independent of how far the player zooms out. */
export const CAMERA_CLEARANCE = .35;

/** Visible forest reveal around the actor; dimensions are world units at the
 * actor's depth. It changes coverage, never the camera pose or tree shadows. */
export const CAMERA_TREE_REVEAL = {
  width: 1.25,
  height: 2.2,
  core: .9,
  rim: 1.35,
  coverage: .08,
  // A level eye sees a nearby trunk as a wall. Clear that foreground beyond
  // the body window, then restore its material gradually before six units.
  nearClear: 3,
  nearFull: 6,
  depthBefore: .35,
  depthBehind: .15,
} as const;
