import {clayGrassTuft} from './understory-clay-geometry.js';
export {groundCoverPatch} from '../world/ground-cover.ts';
// Keep the shared entry point while giving low cameras a closed, rounded blade.
export const grassTuft=clayGrassTuft;
// Coherent patches couple tuft size and broken road-edge coverage; no per-frame
// noise or new random stream changes the persistent trees or their lifecycles.
export const SHADE_THRESHOLD=.42;
// Elliptical canopy projection with a soft outer boundary; overlapping crowns accumulate.
export function canopyMask(x,z,crowns){let light=1;for(const c of crowns){const d=Math.hypot((x-c.x)/c.rx,(z-c.z)/c.rz);const t=Math.max(0,Math.min(1,(1-d)/.50));const coverage=t*t*(3-2*t)*.88;light*=1-coverage;}return 1-light;}
export function colonyField(x,z,shade){const edge=Math.max(0,Math.min(1,(shade-SHADE_THRESHOLD)/.40));const variation=.78+.15*Math.sin(x*2.2+z*.9)+.07*Math.cos(z*3-x);return edge*variation;}
