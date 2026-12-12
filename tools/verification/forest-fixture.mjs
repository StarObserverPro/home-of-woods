import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Only the frozen, sunny opening fixture is shared across the two save formats.
// Validate each format's own scheduling input before comparing all common data.
export function forestFixture(world) {
  assert.equal(world.time, 0);
  const { seed, autoStart, ...weather } = world.weather;
  const seeded = Object.hasOwn(world.weather, 'seed');
  assert.notEqual(seeded, Object.hasOwn(world.weather, 'autoStart'));
  if (seeded) assert.equal(seed, world.seed, 'Unexpected weather seed');
  else assert.equal(autoStart, 0, 'Unexpected weather cycle origin');
  assert.equal(weather.auto, false);
  assert.equal(weather.kind, 'sunny');
  const common = JSON.stringify({ ...world, weather });
  return {
    schedule: seeded ? { seed } : { autoStart },
    sha256: createHash('sha256').update(common).digest('hex'),
  };
}
