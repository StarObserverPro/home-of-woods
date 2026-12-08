/** World units are shared with the terrain. These are artistic surface scales, not a physics model. */
export const GROUND_SURFACE = {
  seed: 73129,
  textureSize: 256,
  // Tile spans, not grain diameters; each packed field contains several warped wavelengths.
  // Soil relief, open rock joints, sparse mineral grains, broad structure share one mipmapped tile.
  patchSpan: 13.5,
  aggregateSpan: 2.8,
  grainSpan: .47,
  soilRelief: .085,
  compactedRelief: .026,
  stoneRelief: .14,
  stoneWeatheringRelief: .11,
  stoneGrainRelief: [.018, .07],
  grainRelief: .009,
  aggregateFade: [.09, .42],
  grainFade: [.008, .055],
  drySoilRoughness: [.72, .99],
  compactedRoughness: [.53, .87],
  dryStoneRoughness: [.48, .89],
  wetStoneRoughness: [.27, .53],
  wetDarkening: .28,
  normalStrength: .82,
} as const;

export const GROUND_DEBUG_MODES = ['final', 'roughness', 'normal', 'relief', 'moisture', 'identity', 'off'] as const;
export type GroundDebugMode = typeof GROUND_DEBUG_MODES[number];
