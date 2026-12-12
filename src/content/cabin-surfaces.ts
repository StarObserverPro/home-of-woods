/** Distances are scene units after the building's instance scale. These are
 * surface relief/texture intervals, never a substitute for chipped geometry. */
export const CABIN_SURFACES = {
  wood: {
    // Growth bands are pigment/structure variations, not routed tread grooves.
    // Preserve the broad log reading and keep cut boards quieter at eye level.
    growth: {
      log: { spacing: .145, contrast: .155, softness: .085, relief: .0055 },
      weathered: { spacing: .105, contrast: .110, softness: .100, relief: .0045 },
      sawn: { spacing: .108, contrast: .085, softness: .110, relief: .0012 },
      deck: { spacing: .118, contrast: .075, softness: .110, relief: .0010 },
    },
    fibreSpacing: .022,
    splitWidth: .013,
    splitRelief: .0035,
    roughness: { log: .85, weathered: .86, sawn: .80, deck: .79 },
  },
  stone: { relief: .014, roughness: .91 },
  /** A pattern narrower than a pixel is averaged out before normal shading. */
  filterStartPixels: 2.4,
  filterEndPixels: .8,
  maxNormalSlope: .36,
} as const;
