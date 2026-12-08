/** Distances are scene units after the building's instance scale. These are
 * surface relief/texture intervals, never a substitute for chipped geometry. */
export const CABIN_SURFACES = {
  wood: {
    ringSpacing: .072,
    fibreSpacing: .022,
    splitWidth: .013,
    relief: .006,
    splitRelief: .011,
    roughness: { log: .85, weathered: .86, sawn: .80, deck: .79 },
  },
  stone: { relief: .014, roughness: .91 },
  /** A pattern narrower than a pixel is averaged out before normal shading. */
  filterStartPixels: 2.4,
  filterEndPixels: .8,
  maxNormalSlope: .36,
} as const;
