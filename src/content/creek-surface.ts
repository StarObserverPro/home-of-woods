/** Scene units, shared by CPU contacts and generated shader code. */
export const CREEK_SURFACE = {
  transverseSegments: 12,
  longitudinalSpacing: .48,
  // The existing two-unit strip approximates odd-z channel corners by up to .527.
  // This flat collar keeps even those original bank vertices at their exact height.
  shoreFadeStart: 3.1,
  shoreFadeEnd: 3.9,
  geometryFadeStart: 125,
  geometryFadeEnd: 150,
} as const;

/** Direction is in (across-channel, downstream arclength) coordinates. */
export const CREEK_WAVES = [
  {amplitude: .026, wavelength: 3.2, across: .28, downstream: .96, speed: 1.12, phase: .4, macro: true},
  {amplitude: .013, wavelength: 2.2, across: -.35, downstream: .937, speed: .86, phase: 2.1, macro: true},
  {amplitude: .006, wavelength: 1.65, across: .58, downstream: .815, speed: 1.26, phase: 4.7, macro: true},
  {amplitude: .0041, wavelength: .73, across: -.53, downstream: .848, speed: .94, phase: 1.3, macro: false},
  {amplitude: .0018, wavelength: .37, across: .66, downstream: .751, speed: 1.08, phase: 3.6, macro: false},
  {amplitude: .00075, wavelength: .19, across: -.81, downstream: .586, speed: .73, phase: 5.4, macro: false},
] as const;
