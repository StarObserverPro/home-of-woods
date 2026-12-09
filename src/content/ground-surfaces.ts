/** World units are shared with the terrain. These are artistic surface scales, not a physics model. */
export const GROUND_SURFACE = {
  seed: 73129,
  textureSize: 256,
  // Four distinct structures: hand-pressed earth, rock joints, rooted clay blades, fallen leaves.
  // Three fixed world triplanar fields share RGBA fetches, plus one route sample:
  // ten fetches for mixed ground, six for a pure stone material.
  patchSpan: 13.5,
  aggregateSpan: 2.8,
  coverSpan: 2.75,
  roadAlongSpan: 3.6,
  roadAcrossSpan: 1.4,
  soilRelief: .052,
  compactedRelief: .014,
  stoneRelief: .14,
  stoneWeatheringRelief: .085,
  grassRelief: .032,
  litterRelief: .043,
  screeRelief: .075,
  aggregateFade: [.09, .42],
  coverFade: [.018, .14],
  drySoilRoughness: [.82, .94],
  compactedRoughness: [.75, .87],
  dryStoneRoughness: [.48, .89],
  wetStoneRoughness: [.27, .53],
  soilColor: '#9a7c56',
  grassColor: '#899e55',
  litterColors: ['#655138','#95805a'],
  wetDarkening: .28,
  normalStrength: .72,
} as const;

export const GROUND_DEBUG_MODES = ['final', 'roughness', 'normal', 'relief', 'moisture', 'identity', 'off', 'contact', 'contact-off'] as const;
export type GroundDebugMode = typeof GROUND_DEBUG_MODES[number];
