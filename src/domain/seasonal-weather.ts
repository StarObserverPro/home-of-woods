import { VALLEY_CLIMATE, WEATHER_RULES } from '../content/weather.ts';
import type { WeatherKind } from '../content/weather.ts';
import { WORKSHOP_RULES } from '../content/workshop.ts';
import { random } from '../world/layout.ts';
import { calendarAt } from './local-clock.ts';

const climate = VALLEY_CLIMATE;
const unit = (x: number) => Math.min(1, Math.max(0, x));
function smooth(x: number) {
  const t = unit(x);
  return t * t * (3 - 2 * t);
}

// Separate streams keep the cold spell independent of which showers were drawn.
const draw = (seed: number, day: number, stream: number) =>
  random(seed ^ Math.imul(day, 0x9e3779b1) ^ stream)();
const pressure = (seed: number, day: number) => draw(seed, day, 0x7138d4af);
const anomaly = (seed: number, day: number) => 2 * draw(seed, day, 0x42175bc3) - 1;

/** A unitless warmth index at local noon. Adjacent days share four of five inputs. */
export function noonWarmth(seed: number, day: number) {
  const length = WORKSHOP_RULES.daysPerSeason;
  const phase = ((day + .5) % (4 * length) / length - 1.5) * Math.PI / 2;
  const deviation = (anomaly(seed, day - 2) + 2 * anomaly(seed, day - 1) + 3 * anomaly(seed, day)
    + 2 * anomaly(seed, day + 1) + anomaly(seed, day + 2)) / 9;
  return climate.mean + climate.amplitude * Math.cos(phase) + climate.variation * deviation;
}

function hasPeak(seed: number, day: number, noon: number) {
  if (day < 1) return false;
  const rules = climate.seasons[calendarAt(noon).seasonIndex];
  const rank = pressure(seed, day);
  // A local maximum cannot occur two days in a row. Of three independent
  // draws P(center wins above cutoff) = (1 - cutoff³) / 3.
  return rank ** 3 > 1 - 3 * rules.precipitation
    && rank > pressure(seed, day - 1) && rank > pressure(seed, day + 1);
}

function hasFront(seed: number, day: number, noon: number) {
  if (hasPeak(seed, day, noon)) return true;
  // In an unusually dry stretch, admit one extra storm in a jittered slot.
  // The slots are 2–4 days apart and yield to ordinary peaks on either side.
  const slot = day + seed % 3;
  if (slot % 3 !== Math.floor(2 * draw(seed, Math.floor(slot / 3), 0x37fc59d5))) return false;
  return [-2, -1, 1, 2].every(offset =>
    !hasPeak(seed, day + offset, noon + offset * 24 * WEATHER_RULES.hourSeconds));
}

function dayPlan(seed: number, day: number, noon: number) {
  const rules = climate.seasons[calendarAt(noon).seasonIndex];
  const wet = hasFront(seed, day, noon);
  const roll = random(seed ^ Math.imul(day, 0x5bd1e995));
  const cloud = wet || roll() < rules.overcast;
  const center = 5 + roll() * 16;
  const half = wet ? (2.5 + roll() * 4.5) * rules.duration : 4 + roll() * 4;
  // Classify the entire front once, including its portion over midnight.
  const snow = wet && noonWarmth(seed, day - 2) <= climate.cool
    && noonWarmth(seed, day - 1) <= climate.cold
    && noonWarmth(seed, day) <= climate.freeze
    && noonWarmth(seed, day + 1) <= climate.cool;
  const wind = roll() < rules.wind;
  return {
    wet, snow, center, half, lead: 3 + roll() * 3, tail: 3 + roll() * 3,
    cloud: wet ? .96 : cloud ? .69 + roll() * .18 : .12,
    strength: .36 + roll() * .6, phase: roll() * Math.PI * 2,
    windCenter: wet ? center - 2 : 5 + roll() * 15,
    windHalf: 4 + roll() * 5, windPeak: wind ? .7 + .28 * roll() : wet ? .44 : .24,
  };
}

// Cache only immutable, derived inputs. Seeking, sleeping or loading never advances a PRNG.
function planWindow(seed: number, day: number, noon: number) {
  const plans = [-1, 0, 1].map(offset => {
    if (day + offset < 1) return null; // clear opening at 14:00 on the first day
    return dayPlan(seed, day + offset, noon + offset * 24 * WEATHER_RULES.hourSeconds);
  });
  return { seed, day, plans, warmth: [-1, 0, 1].map(offset => noonWarmth(seed, day + offset)) };
}
let cached: ReturnType<typeof planWindow> | undefined;

/** The same continuous sample drives the scene, HUD, ground and exposed stock. */
export function naturalWeatherAt(seed: number, time: number) {
  const date = calendarAt(time), day = date.day - 1;
  if (!cached || cached.day !== day || cached.seed !== seed) {
    cached = planWindow(seed, day, time + (12 - date.hour) * WEATHER_RULES.hourSeconds);
  }
  const { plans, warmth } = cached;
  const index = date.hour < 12 ? 0 : 1;
  const t = smooth((date.hour + 12) / 24 - index);
  const warmthNow = warmth[index] + (warmth[index + 1] - warmth[index]) * t;
  let cloud = .12, rain = 0, snowfall = 0, wind = .24;
  for (let i = 0; i < plans.length; i++) {
    const plan = plans[i];
    if (!plan) continue;
    const hour = date.hour - (i - 1) * 24;
    const delta = hour - plan.center, distance = Math.abs(delta);
    const cover = smooth(1 - (distance - plan.half) / (delta < 0 ? plan.lead : plan.tail));
    cloud = Math.max(cloud, .12 + (plan.cloud - .12) * cover);
    const gust = smooth((plan.windHalf - Math.abs(hour - plan.windCenter)) / 3);
    wind = Math.max(wind, .24 + (plan.windPeak - .24) * gust * (.93 + .07 * Math.sin(hour * 2 + plan.phase)));
    if (!plan.wet || distance >= plan.half) continue;
    const intensity = plan.strength * smooth((plan.half - distance) / 1.2)
      * (.86 + .14 * Math.sin(delta * 1.7 + plan.phase));
    if (plan.snow) snowfall = intensity;
    else rain = intensity;
  }
  const weather: WeatherKind = snowfall > 0 ? 'snow' : rain > 0 ? 'rain' : cloud >= .5 ? 'cloudy' : 'sunny';
  return { weather, cloud, wind, warmth: warmthNow, rain, snowfall, intensity: rain + snowfall };
}
