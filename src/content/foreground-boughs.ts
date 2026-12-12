import {CAMERA_TREE_REVEAL as reveal} from './camera.ts';

/** World distances refer to the final eye, never to the trunk or player. */
export const FOREGROUND_BOUGHS={
  clear:.65,full:1.35,soften:reveal.nearClear,limit:reveal.nearFull,
  zoomOut:18,stop:28,
  sectors:8,tiers:3,desktop:3,compact:2,
  // Sprite widths in world units, largest to smallest. The root is 18px
  // from the left edge of a 128px cell. Scale depends on the parent crown.
  widths:[1.72,1.32,1.03],maxHeightFraction:.61,
  rootU:18/128,tile:128,columns:12,rows:9,
  bodyWidth:reveal.width,bodyHeight:reveal.height,restOpacity:.13,
} as const;
