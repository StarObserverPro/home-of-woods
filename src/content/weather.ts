import { CAMP_PROPS, VISUAL_DAY_SECONDS } from './scene-props.ts';
import { CABIN, TENT } from './world.ts';

export const WEATHER_KINDS = ['sunny', 'cloudy', 'rain', 'snow'] as const;
export const LOG_SHELTER_POSTS = [
  {x:-1.9,z:-1.45},{x:-1.9,z:1.45},{x:1.9,z:-1.45},{x:1.9,z:1.45},
] as const;
export type WeatherKind = typeof WEATHER_KINDS[number];
export const WEATHER_NAMES: Record<WeatherKind, string> = { sunny: '晴', cloudy: '阴', rain: '雨', snow: '雪' };
export const WEATHER_RULES = {
  hourSeconds: VISUAL_DAY_SECONDS / 24,
  initialMoisture: .2,
  freshMoisture: .42,
  distinctBatchDifference: .1,
  dryThreshold: .24,
  wetThreshold: .48,
  fineWorkThreshold: .2,
  fineWorkPenalty: 1.35,
} as const;

/** Sheltered footprints are shared by moisture rules and the visible roof adapter. */
export const WEATHER_SHELTERS = [
  { ...CAMP_PROPS.logs, halfX: 2.2, halfZ: 1.8 },
  { id: 'cabin', x: CABIN.x, z: CABIN.z + 1.4, halfX: 7.3, halfZ: 6.8 },
  { id: 'tent', ...TENT, halfX: 4.2, halfZ: 4.2 },
] as const;

/** Base chances per local day, in calendar order. Wind can overlap any sky.
 * Precipitation peaks (maximum chance 1/3) precede the long dry spell check.
 * Warmth is a game index, not a measured air temperature. */
export const VALLEY_CLIMATE = {
  seasons: [
    { precipitation: .30, overcast: .42, wind: .27, duration: 1 }, // spring
    { precipitation: .19, overcast: .23, wind: .19, duration: .60 }, // summer
    { precipitation: .28, overcast: .44, wind: .35, duration: 1 }, // autumn
    { precipitation: .32, overcast: .50, wind: .29, duration: 1 }, // winter
  ],
  mean: .30, amplitude: .68, variation: .46,
  cool: .25, cold: .09, freeze: -.06, warm: .62, windy: .55,
} as const;
