import {CHARACTER} from './characters.ts';
import type {VillagerModel} from './characters.ts';
import {CAMP_PROPS} from './scene-props.ts';
import {TENT} from './world.ts';

// Relative to the current J01 scene. The short rig has a 0.89-wide head
// before scaling. Fit the whole actor (including equipment) from the soles.
export const SHORT_VISITORS={
  merchant:{scale:CHARACTER.worldScale*.62},
  neighbour:{scale:CHARACTER.worldScale*.60,walkingSpeed:1.16},
  // Distance from left contact to the next left contact in visitor.glb units.
  stride:.81,
} as const;

// Size to the skull, excluding ears. Keep the four appearances tied to
// repeatable destinations and walking rhythms even after a save/reload.
export const PASSERS_BY={
  'villager-j01':    {scale:1.44,pace:1.24,stop:{x:-30,z:3},look:CAMP_PROPS.logs},
  'villager-j01-02': {scale:1.48,pace:1.35,stop:{x:-35,z:6},look:CAMP_PROPS.fire},
  'villager-j02':    {scale:1.43,pace:1.17,stop:{x:-37,z:3},look:TENT},
  'villager-j02-02': {scale:1.46,pace:1.30,stop:{x:-31,z:8},look:CAMP_PROPS.dryer},
} as const satisfies Record<VillagerModel,{scale:number;pace:number;stop:{x:number;z:number};look:{x:number;z:number}}>;
