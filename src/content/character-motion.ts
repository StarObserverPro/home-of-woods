/** Shared presentation limits. Seconds are active scene seconds, never calendar speed. */
export const CHARACTER_MOTION = {
  idleEaseSeconds: .65,
  breathing: {periodMin: 4.2, periodSpread: 1.2, pitch: .008},
  sway: {periodMin: 8.4, periodSpread: 2.8, pitch: .006, roll: .012},
  glance: {period: 4.3, transition: .38, yaw: .065, pitch: .035},
  blink: {window: 5.2, close: .065, closed: .025, open: .115, doubleChance: .12, doubleDelay: .31},
  gesture: {window: 29, earliest: 5, spread: 16, duration: 3.1, settleAfterIdle: 1.2},
} as const;

/** Presentation fit for the admitted local worker, in anatomical body axes. */
export const J01_MOTION = {
  kneeForwardDot: .5,
  slope: {
    // J01 fit, radians. Limit extra boot tilt separately along and across travel.
    pitchLimit: .21, rollLimit: .125, ankleLimit: .27,
    pelvisRollShare: .24, pelvisPitchShare: .19,
    uphillLean: .48, downhillLean: .14, chestRollShare: .16,
    // Relative to leg length. Keep room to bend under load, especially on descent.
    descentDrop: .115, hipSetback: .085,
    supportFollow: .28,
  },
  work: {
    // J01 in world units & radians. Boots pivot around the toe when the shin folds.
    shinLimit: .58, heelLimit: .44, bracePitch: .34, pelvisBank: .32,
    crouchSetback: .28, seatLean: .39, armReserve: .022,
  },
  upperBody: {
    // Degrees, fitted against the actual shirt and body through the gait cycle.
    armSpace: {idle: 14, walk: 16, run: 16, blend: 3, swayRetention: .35},
    shoulderFollow: .18,
    shoulderTurnLimit: 6,
    walkHeadExtension: 7,
  },
  hands: {
    // Running needs more captured wrist swing to keep the thumb clear of the shirt.
    wristSwingRetention: {rest: .30, run: .50},
    wristSwingLimit: {rest: 22, run: 35},
    // Degrees added to the fitted mesh's already curved bind fingers.
    // The middle chain also carries the ring and little fingers.
    curl: {
      thumb: {rest: [3,3], run: [5,5]},
      index: {rest: [4,6], run: [18,24]},
      middle: {rest: [2,8], run: [16,28]},
    },
    thumbAdduction: {rest: 8, run: 13},
  },
} as const;
