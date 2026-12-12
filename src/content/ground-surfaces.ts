/** World units are shared with the terrain. These are artistic surface scales, not a physics model. */
export const GROUND_SURFACE = {
  seed: 73129,
  textureSize: 256,
  // Independent channels for earth, rock joints, meadow pigment and fallen leaf color.
  // Three fixed world triplanar fields share RGBA fetches, plus one route sample:
  // ten fetches for mixed ground, six for a pure stone material.
  patchSpan: 13.5,
  aggregateSpan: 2.8,
  coverSpan: 2.75,
  roadAlongSpan: 3.6,
  roadAcrossSpan: 1.4,
  // Width of the contested ground, not a color blend. The winning material
  // is cut out per fragment, with antialiasing at the pixel footprint only.
  verge: {
    drift: .30, scallop: .14, growth: .20, reach: .64,
    detailFade: [.025,.14],
    wornGrass:'#a6a050', troddenGrass:'#ab9a60', troddenGrassMix:.48,
    humus:'#795c3e', moss:'#657b41', looseSoil:'#a57c54',
  },
  soilRelief: .052,
  stoneRelief: .14,
  stoneWeatheringRelief: .085,
  screeRelief: .075,
  aggregateFade: [.09, .42],
  coverFade: [.018, .14],
  drySoilRoughness: [.82, .94],
  pathRoughness: .83,
  dryStoneRoughness: [.48, .89],
  wetStoneRoughness: [.27, .53],
  soilColor: '#9a7c56',
  grassColor: '#899e55',
  meadow: {cool:'#537c53',green:'#87a848',sun:'#bdba59',shade:'#536c45'},
  grit: {slate:'#7a7e78',quartz:'#d5be97',earth:'#966b4d'},
  litterColors: ['#655138','#95805a'],
  wetDarkening: .28,
  normalStrength: .72,
} as const;

export const GROUND_DEBUG_MODES = ['final', 'roughness', 'normal', 'relief', 'moisture', 'identity', 'off', 'contact', 'contact-off','detail-shadow-off','verge','albedo'] as const;
export type GroundDebugMode = typeof GROUND_DEBUG_MODES[number];
