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
