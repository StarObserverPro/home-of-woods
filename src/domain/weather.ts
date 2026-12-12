import { WEATHER_KINDS, WEATHER_NAMES, WEATHER_RULES, VALLEY_CLIMATE, WEATHER_SHELTERS } from '../content/weather.ts';
import type { WeatherKind } from '../content/weather.ts';
import { WORLD_SEED } from '../content/world.ts';
import { naturalWeatherAt } from './seasonal-weather.ts';
import type { GameState } from './state.ts';
import { isAvailableMaterial, transportLocation } from './transport-location.ts';
import { isWeatherWood, readWoodCondition, fineWorkMultiplier, moistureName } from './wood-condition.ts';
import type { WoodCondition } from './wood-condition.ts';
export { fineWorkMultiplier, moistureName } from './wood-condition.ts';

export type WeatherState = {
  // kind and intensity are the inspection override. Natural weather is derived.
  kind: WeatherKind; intensity: number; auto: boolean; seed: number;
  updatedAt: number; wetness: number; puddles: number; snow: number;
};

export function createWeather(time = 0, seed: number = WORLD_SEED): WeatherState {
  return { kind: 'sunny', intensity: .8, auto: true, seed, updatedAt: time, wetness: 0, puddles: 0, snow: 0 };
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const toward = (value: number, target: number, rate: number, seconds: number) => target + (value - target) * Math.exp(-rate * seconds);
function valuesAt(weather: WeatherState, time: number) {
  const natural = naturalWeatherAt(weather.seed, time);
  if (weather.auto) return natural;
  const { kind, intensity } = weather;
  return {
    weather: kind, intensity, wind: natural.wind,
    warmth: kind === 'snow' ? VALLEY_CLIMATE.freeze : VALLEY_CLIMATE.warm,
    cloud: kind === 'sunny' ? .12 : kind === 'cloudy' ? .83 : .96,
    rain: kind === 'rain' ? intensity : 0, snowfall: kind === 'snow' ? intensity : 0,
  };
}

type Conditions = ReturnType<typeof valuesAt>;
function meltRate(values: Conditions) {
  if (values.weather === 'snow') return 0;
  const thaw = clamp((values.warmth - VALLEY_CLIMATE.freeze) / (VALLEY_CLIMATE.warm - VALLEY_CLIMATE.freeze));
  return values.rain > 0 ? .45 : (values.weather === 'sunny' ? 1 : .45) * (.035 + .965 * thaw);
}

export function weatherConditions(host: Pick<GameState, 'weather' | 'time'>) {
  const weather = host.weather ?? createWeather(host.time);
  return { ...valuesAt(weather, host.time), wetness: weather.wetness, puddles: weather.puddles, snow: weather.snow };
}

export function weatherSheltered(point: { x: number; z: number }): boolean {
  return WEATHER_SHELTERS.some(shelter => Math.abs(point.x - shelter.x) <= shelter.halfX && Math.abs(point.z - shelter.z) <= shelter.halfZ);
}

function advanceCondition(condition: WoodCondition, exposed: boolean, weather: Conditions, seconds: number, warm: number): WoodCondition {
  const melt = Math.min(condition.snow, warm * seconds / 2200);
  const raining = exposed && weather.rain > 0;
  const target = raining ? .55 + weather.rain * .35 : weather.weather === 'sunny' ? .1 : .17;
  const rate = raining ? weather.rain / 2200 : 1 / (exposed && weather.weather === 'sunny' ? 5500 : 11000);
  return {
    snow: clamp(condition.snow + (exposed ? weather.snowfall * seconds / 2000 : 0) - melt),
    moisture: clamp(toward(condition.moisture, target, rate, seconds) + melt * .3),
  };
}

function settleStep(host: GameState, weather: WeatherState, seconds: number) {
  const values = valuesAt(weather, weather.updatedAt + seconds * .5);
  const scaled = seconds * 3600 / WEATHER_RULES.hourSeconds;
  const warm = meltRate(values);
  const melt = Math.min(weather.snow, warm * scaled / 2800);
  weather.snow = clamp(weather.snow + values.snowfall * scaled / 2400 - melt);
  weather.wetness = clamp(toward(weather.wetness, values.rain > 0 ? .6 + values.rain * .4 : 0,
    values.rain > 0 ? 1 / 650 : 1 / (values.weather === 'sunny' ? 2200 : 5500), scaled) + melt * 1.8);
  weather.puddles = clamp(toward(weather.puddles, Math.max(0, (weather.wetness - .45) / .55), 1 / 500, scaled));
  for (const stack of host.inventory.stacks) {
    if (!isWeatherWood(stack)) continue;
    const location = transportLocation(stack);
    const exposed = location?.kind === 'ground' ? !weatherSheltered(location) : location?.kind === 'carried' ? !weatherSheltered(host.player) : false;
    stack.woodCondition = advanceCondition(readWoodCondition(stack), exposed, values, scaled, warm);
  }
  for (const piece of host.woodcraft.pieces) {
    piece.source.woodCondition = advanceCondition(readWoodCondition(piece.source), !weatherSheltered(piece.position), values, scaled, warm);
  }
  weather.updatedAt += seconds;
}

/** Consume the existing world clock, including sleeps, at stable one-second boundaries. */
export function advanceWeather(host: GameState, flush = false): void {
  const weather = host.weather ??= createWeather(host.time);
  if (!Number.isFinite(host.time) || host.time < weather.updatedAt) return;
  while (host.time - weather.updatedAt >= 1 - 1e-8) settleStep(host, weather, 1);
  if (flush && host.time > weather.updatedAt) settleStep(host, weather, host.time - weather.updatedAt);
}

export function setWeather(host: GameState, kind: WeatherKind): boolean {
  if (!WEATHER_KINDS.includes(kind)) return false;
  advanceWeather(host, true);
  host.weather!.auto = false;
  host.weather!.kind = kind;
  return true;
}

export function setWeatherIntensity(host: GameState, intensity: number): boolean {
  if (!Number.isFinite(intensity) || intensity < 0 || intensity > 1) return false;
  advanceWeather(host, true);
  if (host.weather!.auto) setWeatherAutomatic(host, false);
  host.weather!.intensity = intensity;
  return true;
}

export function setWeatherAutomatic(host: GameState, enabled: boolean): void {
  advanceWeather(host, true);
  const weather = host.weather!;
  if (!enabled && weather.auto) {
    const current = valuesAt(weather, host.time);
    weather.kind = current.weather;
    if (current.intensity > 0) weather.intensity = current.intensity;
  }
  weather.auto = enabled;
}

export function weatherSnapshot(host: GameState) {
  const current = weatherConditions(host);
  const woods = host.inventory.stacks.filter(isWeatherWood).map((stack, index) => {
    const location = transportLocation(stack);
    const exposure = location?.kind === 'ground' ? !weatherSheltered(location) : location?.kind === 'carried' ? !weatherSheltered(host.player) : false;
    const condition = readWoodCondition(stack);
    return { id: `stock-${index}`, name: stack.itemId === 'wood' ? '原木' : stack.itemId === 'branch' ? '中小料' : '碎柴',
      exposure: exposure ? 'open' as const : 'sheltered' as const, ...condition, quantity: stack.quantity,
      available: isAvailableMaterial(stack) && !stack.wood?.reserved, fineWorkMultiplier: fineWorkMultiplier(condition.moisture) };
  });
  for (const piece of host.woodcraft.pieces) {
    const condition = readWoodCondition(piece.source);
    woods.push({ id: piece.id, name: '木料堆', exposure: weatherSheltered(piece.position) ? 'sheltered' : 'open', ...condition,
      quantity: 1, available: false, fineWorkMultiplier: fineWorkMultiplier(condition.moisture) });
  }
  const usable = woods.filter(wood => wood.available), quantity = usable.reduce((sum, wood) => sum + wood.quantity, 0);
  const moisture = quantity ? usable.reduce((sum, wood) => sum + wood.moisture * wood.quantity, 0) / quantity : WEATHER_RULES.initialMoisture;
  const feel = current.warmth <= VALLEY_CLIMATE.cold ? '寒冷' : current.warmth <= VALLEY_CLIMATE.cool ? '微凉'
    : current.warmth >= VALLEY_CLIMATE.warm ? '暖和' : '温和';
  return { ...current, name: WEATHER_NAMES[current.weather], feel, windy: current.wind >= VALLEY_CLIMATE.windy,
    auto: host.weather?.auto ?? true, time: host.time,
    woods, fineWorkMultiplier: fineWorkMultiplier(moisture) };
}
export type WeatherSnapshot = ReturnType<typeof weatherSnapshot>;

export function validateWeather(raw: unknown, time: number): WeatherState {
  if (raw === undefined) return createWeather(time);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid weather state');
  const value = raw as WeatherState;
  const expected = ['kind', 'intensity', 'auto', 'seed', 'updatedAt', 'wetness', 'puddles', 'snow'];
  if (Object.keys(value).length !== expected.length || !expected.every(key => Object.hasOwn(value, key))) throw new Error('Unknown weather fields');
  if (!WEATHER_KINDS.includes(value.kind) || typeof value.auto !== 'boolean') throw new Error('Invalid weather kind');
  if (![value.intensity, value.wetness, value.puddles, value.snow].every(number => Number.isFinite(number) && number >= 0 && number <= 1)) throw new Error('Invalid weather amount');
  if (!Number.isInteger(value.seed) || value.seed < 0 || value.seed > 0xffffffff) throw new Error('Invalid weather seed');
  if (!Number.isFinite(value.updatedAt) || value.updatedAt < 0 || value.updatedAt > time + 1e-7) throw new Error('Invalid weather clock');
  return structuredClone(value);
}
