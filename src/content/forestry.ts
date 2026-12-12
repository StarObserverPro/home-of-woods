const impactSeconds = 1.7;
const sortSeconds = 2.6;

/** Candidate interaction parameters; the complete M1 economy/calendar is not frozen. */
export const FORESTRY = {
  harvestItemId: 'wood',
  harvestQualityId: 'ordinary',
  basePoints: 24,
  interactRange: 3.6,
  reachBeyondTrunk: 1.15,
  preferredStandOffset: 1.1,
  chopSeconds: 3.6,
  hits: 4,
  impactSeconds,
  sortSeconds,
  // Time from the final stroke until all three piles can be handled.
  fallSeconds: impactSeconds + sortSeconds,
  regrowDelay: 150,
  saplingSeconds: 300,
  dressedDiameterMm: 280,
  limb: {lengthMm:1200, thicknessMm:60, straightness:'straight'},
  pileOffsets: {logs:2.2, branches:4.75, scraps:6.6},
  crown: {
    small: {branches:1, scraps:2},
    spreading: {branches:2, scraps:2},
    large: {branches:2, scraps:3},
  },
} as const;
