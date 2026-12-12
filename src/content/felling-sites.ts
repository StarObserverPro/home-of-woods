import type { Point } from './world.ts';

// Late corrections keep the seeded permit roster and the surrounding groves stable.
// See docs/FORESTRY_SITES.md for the clearance and approach audit.
export const FELLING_SITE_ADJUSTMENTS: Readonly<Record<string, Point>> = {
  'camp-regeneration:camp-edge:21': {x:-13.78, z:5.84},
  'camp-regeneration:east-terrace:11': {x:38.26, z:53.28},
  'camp-regeneration:east-terrace:21': {x:47.87, z:51.49},
  'camp-regeneration:lower-edge:13': {x:-16.19, z:33.25},
  'camp-regeneration:lower-edge:3': {x:-30.67, z:29.67},
  'camp-regeneration:lower-edge:46': {x:-28.31, z:27.54},
  'camp-regeneration:west-terrace:1': {x:-2.86, z:21.1},
  'camp-regeneration:west-terrace:175': {x:-5.39, z:25.67},
  'camp-regeneration:west-terrace:69': {x:-1.73, z:30.33},
  'camp-regeneration:west-terrace:97': {x:-12.88, z:28.04},
  'tree-slot-15-6': {x:-72.33, z:23.97},
  'tree-slot-18-19': {x:49.55, z:43.3},
  'tree-slot-19-18': {x:33.01, z:53.18},
  'tree-slot-19-20': {x:53.57, z:58.52},
};

// Leave the original planting patches bare where the working route moved.
// Reopening even a small patch to new stones changes the downstream scatter.
export const FORMER_FELLING_PATCHES: Readonly<Record<string, Point>> = {
  'camp-regeneration:lower-edge:13': {x:-16.18, z:33.8},
  'camp-regeneration:west-terrace:97': {x:-12.2, z:28.17},
  'camp-regeneration:west-terrace:175': {x:-4.2, z:27.9},
};
