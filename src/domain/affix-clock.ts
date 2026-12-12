import type { AffixTriggerId } from '../content/affix-vfx-library.ts';
import { VISUAL_DAY_SECONDS } from '../content/scene-props.ts';
import { WORKSHOP_RULES } from '../content/workshop.ts';
import { calendarAt, LIFE_DAY_START_HOUR } from './local-clock.ts';

const dailyHours = { 'time.dawn': 6, 'time.noon': 12, 'time.dusk': 18, 'time.midnight': 0 } as const;
const firstSeason = { 'season.first-spring': 0, 'season.first-winter': 3 } as const;
const hourZero = calendarAt(0).hour;
const hourSeconds = VISUAL_DAY_SECONDS / 24;
const seasonLength = WORKSHOP_RULES.daysPerSeason;
const yearLength = seasonLength * 4;
export const clockTime = (day: number, hour: number) => (day * 24 + hour - hourZero) * hourSeconds;
const mod = (value: number, modulus: number) => (value % modulus + modulus) % modulus;

export function clockBoundary(id: AffixTriggerId, time: number, next: boolean) {
  const calendar = calendarAt(time);
  const day = calendar.day - 1;
  if (id in dailyHours) {
    const at = clockTime(day, dailyHours[id as keyof typeof dailyHours]);
    return next ? (at > time ? at : at + VISUAL_DAY_SECONDS) : (at <= time ? at : at - VISUAL_DAY_SECONDS);
  }
  if (id in firstSeason) {
    const seasonDay = firstSeason[id as keyof typeof firstSeason] * seasonLength;
    const at = clockTime(day - mod(day - seasonDay, yearLength), LIFE_DAY_START_HOUR);
    const year = yearLength * VISUAL_DAY_SECONDS;
    return next ? (at > time ? at : at + year) : (at <= time ? at : at - year);
  }
  return null;
}
