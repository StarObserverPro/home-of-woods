/** Bounded, broad foam rafts for the clay-scale creek, in world units/seconds. */
export const CREEK_FOAM = {
  pathsPerRock: 2,
  packetsPerPath: 4,
  arcSteps: 18,
  tailSteps: 42,
  tailStep: .085,
  shoulderWidth: .095,
  tailWidth: .17,
  clearance: .028,
  minPathLength: 1.25,
  minSpeed: .58,
  speedRange: .14,
  birthSeconds: .18,
  decay: 1.45,
  fadeStart: .76,
  pulseHalfWidth: .29,
  peakAlpha: .78,
} as const;

/** In transported packet coordinates: x spans the wet ribbon, y one pulse. */
export const CREEK_FOAM_CLUSTER = {
  edgeSoftness: .15,
  maximumFilterWidth: .36,
  unresolvedRadiusPixels: .45,
  resolvedRadiusPixels: 1.35,
  broadWarpAcross: .13,
  broadWarpAlong: .095,
  broadShear: .10,
  lateralFade: [.91, .99],
  longitudinalFade: [1.16, 1.36],
  // [centre x, centre y, radius x, radius y]. Two broad joined shoulders and
  // one smaller trailing/leading piece retain open water between the rafts.
  shapes: [
    [[-.18, .10, .62, .70], [.39, -.08, .41, .48], [-.31, -.99, .24, .22]],
    [[.10, -.05, .66, .62], [-.40, .45, .36, .40], [.44, .93, .23, .21]],
    [[-.10, -.18, .68, .57], [.32, .42, .42, .37], [-.46, .90, .24, .22]],
    [[.12, .08, .61, .70], [-.40, -.38, .35, .38], [.46, -.97, .24, .22]],
  ],
} as const;
