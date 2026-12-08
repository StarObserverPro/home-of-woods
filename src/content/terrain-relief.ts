/** World-space geometry, in game units. Fine grains belong to the surface material. */
export const TERRAIN_RELIEF = {
  version: 'close-ground-relief-1',
  seed: 0x517cc1b7,
  soil: { moundSpacing: 12, moundHeight: .58, clodSpacing: 4.6, clodHeight: .22 },
  rock: { ledgeSpacing: 7.5, ledgeHeight: .36, chipMin: .045, chipSpread: .15, chipMax: .48 },
  variation: { spacing: 24, minimum: .55, range: 1.15 },
  road: { compactedRadius: 4.3, fullReliefRadius: 8.5, facetTransitionEnd: 11 },
  camp: { preservedRadius: 22, transitionEnd: 30 },
  perimeter: { fullReliefRadius: 80, preservedRadius: 90 },
  slope: { facetStart: .58, facetEnd: 1.1, retainedPlaneWeight: .55 },
} as const;
