import assert from 'node:assert/strict';
import test from 'node:test';
import { forestFixture } from '../tools/verification/forest-fixture.mjs';

test('paired views validate both frozen weather schedules and retain all physical state', () => {
  const world = {time: 0, seed: 104729, player: {x: 1}, weather: {kind: 'sunny', auto: false, wetness: 0}};
  const sample = fields => forestFixture({...world, weather: {...world.weather, ...fields}});
  const current = sample({seed: world.seed});
  assert.equal(current.sha256, sample({autoStart: 0}).sha256);
  for (const invalid of [{}, {autoStart: 1}, {seed: 5}, {seed: world.seed, autoStart: 0},
    {autoStart: 0, auto: true}, {seed: world.seed, kind: 'rain'}]) assert.throws(() => sample(invalid));
  assert.notEqual(current.sha256, sample({autoStart: 0, wetness: .1}).sha256);
  world.player.x++;
  assert.notEqual(current.sha256, sample({seed: world.seed}).sha256);
});
