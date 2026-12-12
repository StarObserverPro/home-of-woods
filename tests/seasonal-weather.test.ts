import test from 'node:test';
import assert from 'node:assert/strict';
import { VISUAL_DAY_SECONDS as day } from '../src/content/scene-props.ts';
import { VALLEY_CLIMATE as climate, WEATHER_RULES } from '../src/content/weather.ts';
import { WORKSHOP_RULES } from '../src/content/workshop.ts';
import { TENT, WORLD_SEED } from '../src/content/world.ts';
import { advanceToEveningStop, nextEveningTime, sleepUntilSunrise } from '../src/domain/day-cycle.ts';
import { inventoryTransaction } from '../src/domain/inventory.ts';
import { calendarAt } from '../src/domain/local-clock.ts';
import { naturalWeatherAt } from '../src/domain/seasonal-weather.ts';
import { createSaveContext } from '../src/domain/save-context.ts';
import { createStarterState } from '../src/domain/state.ts';
import { advanceWeather, setWeather, setWeatherAutomatic, validateWeather, weatherConditions, weatherSnapshot } from '../src/domain/weather.ts';
import { transferWood } from '../src/domain/woodcraft.ts';
import { prepareWorldSave, serializeWorldSave } from '../src/domain/world-save.ts';

const hour = WEATHER_RULES.hourSeconds;
const year = day * WORKSHOP_RULES.daysPerSeason * 4;
const seeds = [0, 157, 7049, WORLD_SEED, 0xffffffff];

test('seasonal skies favour sun, allow dry wind, and bring snow only after sustained cooling', () => {
  const seasons = climate.seasons.map(() => ({ total: 0, sunny: 0, rain: 0, snow: 0, dryWind: 0 }));
  let crossings = 0;
  for (const seed of seeds) {
    let previous = naturalWeatherAt(seed, 0), lastStart = 0;
    assert.equal(previous.weather, 'sunny');
    for (let time = hour / 2; time < 12 * year; time += hour / 2) {
      const current = naturalWeatherAt(seed, time);
      const stats = seasons[calendarAt(time).seasonIndex];
      stats.total++;
      if (current.weather === 'sunny') stats.sunny++;
      if (current.wind >= climate.windy && current.intensity === 0) stats.dryWind++;
      if (current.rain) stats.rain++;
      if (current.snowfall) stats.snow++;
      assert.ok(current.wind >= 0 && current.wind <= 1 && current.cloud >= 0 && current.cloud <= 1);
      assert.ok(current.intensity >= 0 && current.intensity <= 1 && !(current.rain && current.snowfall));
      assert.ok(Math.abs(current.cloud - previous.cloud) < .35, 'no jump from blue sky to overcast');
      if (current.intensity && !previous.intensity) {
        assert.equal(previous.weather, 'cloudy');
        assert.ok(!lastStart || time - lastStart >= day, 'no back-to-back showers');
        lastStart = time;
        if (current.snowfall) {
          assert.ok(naturalWeatherAt(seed, time - 2 * day).warmth < climate.warm);
          assert.ok(naturalWeatherAt(seed, time - day).warmth <= climate.cool);
        }
      }
      assert.ok(time - lastStart < 10 * day, 'no multi-season drought');
      if (!current.intensity && previous.intensity) assert.equal(current.weather, 'cloudy');
      if (current.intensity && previous.intensity) {
        assert.equal(current.weather, previous.weather);
        if (calendarAt(time).day !== calendarAt(time - hour / 2).day) crossings++;
      }
      previous = current;
    }
  }
  for (const stats of seasons) assert.ok(stats.sunny > stats.total / 2 && stats.dryWind > 0);
  const [spring, summer, autumn, winter] = seasons;
  assert.equal(summer.snow, 0);
  assert.ok(winter.snow > spring.snow + autumn.snow && winter.snow > winter.rain);
  assert.ok(summer.rain > 0 && summer.rain < spring.rain && summer.rain < autumn.rain);
  assert.ok(crossings > 0);
});

test('crossing midnight, season and year boundaries never rerolls the envelope', () => {
  const delta = hour / 10000;
  for (const seed of seeds) {
    for (let time = (24 - calendarAt(0).hour) * hour; time < 3 * year; time += day) {
      const left = naturalWeatherAt(seed, time - delta);
      const right = naturalWeatherAt(seed, time + delta);
      for (const key of ['warmth', 'cloud', 'rain', 'snowfall', 'wind'] as const)
        assert.ok(Math.abs(left[key] - right[key]) < .001, key);
      naturalWeatherAt(seed ^ 1, time + year);
      assert.deepEqual(naturalWeatherAt(seed, time - delta), left);
    }
  }
});

test('a new weather seed changes the sky without moving the valley, inspection returns to the same schedule', () => {
  const a = createStarterState(undefined, seeds[1]), b = createStarterState(undefined, seeds[2]);
  assert.equal(a.seed, b.seed);
  const samples = (seed: number) => Array.from({length: year / day}, (_, i) => naturalWeatherAt(seed, i * day).weather);
  assert.notDeepEqual(samples(a.weather!.seed), samples(b.weather!.seed));
  a.time = year + 4 * day;
  advanceWeather(a);
  const expected = weatherConditions(a);
  setWeather(a, expected.weather === 'snow' ? 'rain' : 'snow');
  assert.notEqual(weatherConditions(a).weather, expected.weather);
  setWeatherAutomatic(a, true);
  assert.deepEqual(weatherConditions(a), expected);
  for (const seed of [-1, .5, 2 ** 32, NaN]) assert.throws(() => validateWeather({...a.weather, seed}, a.time));
});

test('a wet night gives the same ground, snow and stock after sleep, 12×, fine steps and a mid-storm reload', async () => {
  const world = createStarterState(undefined, 1032);
  world.inventory = inventoryTransaction(world.inventory, [{itemId:'wood',qualityId:'ordinary',delta:4}]);
  transferWood(world, 'one');
  Object.assign(world.player, TENT);
  let eve = nextEveningTime(0);
  while (eve < 2 * year && naturalWeatherAt(world.weather!.seed, eve + 4 * hour).snowfall < .2) eve += day;
  assert.ok(eve < 2 * year, 'find an overnight snow event');
  world.time = eve;
  advanceWeather(world);
  const sleeper = structuredClone(world), fast = structuredClone(world);
  sleepUntilSunrise(sleeper);
  assert.equal(sleeper.dayCycle.nightsSlept, 1);
  advanceWeather(sleeper);
  fast.clock = {speed: 12};
  advanceToEveningStop(fast, (sleeper.time - eve) / 12);
  advanceWeather(fast);
  while (world.time < eve + 4 * hour) {world.time++; advanceWeather(world);}
  const mid = weatherSnapshot(world);
  assert.ok(mid.snowfall > 0 && mid.snow > 0);
  assert.ok(mid.woods.some(w => w.exposure === 'open' && w.snow > 0));
  assert.ok(mid.woods.every(w => w.exposure !== 'sheltered' || w.snow === 0));
  const context = createSaveContext();
  const loaded = await prepareWorldSave(await serializeWorldSave(world, context, {sequence:1, savedAt:1}), context);
  assert.equal(loaded.decision, 'restored');
  if (loaded.decision !== 'restored') throw Error(loaded.diagnostics.join());
  assert.deepEqual(weatherSnapshot(loaded.value), mid);
  while (world.time < sleeper.time) {world.time++; advanceWeather(world);}
  loaded.value.time = sleeper.time;
  advanceWeather(loaded.value);
  for (const other of [sleeper, fast, loaded.value]) assert.deepEqual(weatherSnapshot(other), weatherSnapshot(world));
});
