/** Navigation camera only; authored action, inspection and cabin rigs keep their own framing. */
export const OVERLOOK = {
  distance: 110,
  minManualDistance: 5,
  maxElevation: 1.15,
  enterElevation: .38,
  enterZoom: .70,
  yawRate: .65,
  elevationRate: .35,
  logZoomRate: .55,
  maxQueuedYaw: Math.PI / 2,
  returnTargetSpeed: 30,
  distanceRate: 30,
  targetEpsilon: .02,
  maxDelta: .1,
  forecastSeconds: [.1, .25, .5],
  elevationStep: .16,
} as const;

/** Visible forest reveal around the actor; dimensions are world units at the
 * actor's depth. It changes coverage, never the camera pose or tree shadows. */
export const CAMERA_TREE_REVEAL = {
  width: 1.25,
  height: 2.2,
  core: .9,
  rim: 1.35,
  coverage: .08,
  nearClear: 1,
  nearFull: 3,
  depthBefore: .35,
  depthBehind: .15,
} as const;
