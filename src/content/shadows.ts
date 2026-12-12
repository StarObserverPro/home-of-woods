/** Shared perceptual rules. Scene adapters supply geometry/state, never private shadow tuning. */
export const SHADOW_PROFILES = {
  version: 'shared-shadow-rules-v1',
  outdoor: {
    mapSize: 2048,
    span: 128,
    lightDistance: 180,
    near: 1,
    far: 360,
    normalBiasTexels: .55,
    depthBiasTexels: -.35,
    // Embedded stone/soil receivers need a tighter contact offset than foliage.
    groundReceiverBiasScale: .32,
    solidSoftness: .095,
    // Stylised standing-tree coverage by root-relative world height, not receiver distance.
    treeHeightFade: {start:3,end:18,minimumCoverage:.3},
    canopy: {
      // Broad crown transmittance only. The single near map retains fine solid shadows.
      size: [192, 48, 192] as const,
      strength: .38,
      maximumShade: .65,
      coreRatio: .48,
      baseSoftness: .28,
      angularSpread: .035,
      maximumSoftness: 4,
      minimumSunY: .12,
      refreshSeconds: .35,
      angularThreshold: .007,
      fallbackRefreshSeconds: 8,
      fallbackAngularThreshold: .035,
      boundaryCells: 2,
    },
  },
  character: {
    maxFeet: 8, // J01, merchant, neighbour and at most one passing villager.
    radiusX: .13,
    radiusZ: .22,
    maxStrength: .28,
    fullContactHeight: .015,
    liftedEnd: .25,
    spread: .45,
    receiverThickness: .10,
  },
  interior: {
    mapSize: 1024,
    span: 20,
    lightDistance: 24,
    near: .2,
    far: 48,
    normalBiasTexels: .55,
    depthBiasTexels: -.35,
    solidSoftness: .06,
  },
} as const;
