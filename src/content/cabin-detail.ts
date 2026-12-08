/** Local building units; the exterior instance applies CABIN_EXTERIOR.scale once. */
export const CABIN_DETAIL = {
  seed: 19710429,
  tessellation: {
    maxTriangles: 18000,
    logSides: 12, shortLogLength: 3, shortLogStations: 6, longLogStations: 8,
    flatTimberStations: 5, shapedTimberStations: 6,
  },
  foundation: {
    halfWidth: 4.6, halfDepth: 3.4, top: .56, course: .275,
    stoneDepth: .48, joint: .022, embed: .07,
  },
  logs: {
    cornerTailX: 4.53, cornerTailZ: 3.48,
    sideInnerX: 3.79, frontInnerZ: 2.75,
    coursePitch: .45, firstCenter: 1,
  },
  stairs: {
    centerX: -.6, width: 2.2, innerZ: 3.35, outerZ: 5.35,
    count: 4, rise: .155, going: .5, treadThickness: .075,
    boardGap: .008, nosing: .022, stringerWidth: .17,
    stringerOffsets: [-.79, .79] as readonly number[],
  },
  timber: { bevel: .014, edgeWear: .008, cup: .0015 },
  // Exposed board wear uses the existing length stations. Values are inward
  // losses in local units; the lower bearing faces remain unchanged.
  timberWear: {
    'stair-tread': {
      faceWear: .010, edgeRound: .018, edgeRecession: .024,
      endRetreat: .026, cornerLoss: .030, cornerChance: .34,
    },
    'roof-board': {
      faceWear: .030, edgeRound: .025, edgeRecession: .055,
      endRetreat: .045, cornerLoss: .055, cornerChance: .20,
    },
  },
} as const;
