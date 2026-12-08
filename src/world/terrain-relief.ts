import { TERRAIN_RELIEF as RELIEF } from '../content/terrain-relief.ts';
import { CAMP_PROPS } from '../content/scene-props.ts';
import { CREEK_BRIDGE } from '../content/regions.ts';
import { GIANT, HOME, WORLD } from '../content/world.ts';

const smooth = (a: number, b: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function hash(x: number, z: number, seed: number) {
  let n = Math.imul(x, 0x1f123bb5) ^ Math.imul(z, 0x5f356495) ^ seed;
  n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d);
  n = Math.imul(n ^ n >>> 12, 0x297a2d39);
  return ((n ^ n >>> 15) >>> 0) / 4294967296;
}

/** Continuous signed value noise. The integer seed is independent of tree/asset loading order. */
export function terrainNoise(x: number, z: number, spacing: number, seed: number = RELIEF.seed) {
  const px = x / spacing, pz = z / spacing, ix = Math.floor(px), iz = Math.floor(pz);
  const u = smooth(0, 1, px - ix), v = smooth(0, 1, pz - iz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return ((a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v) * 2 - 1;
}

/** Flat installation footprints include a full cell of clearance before relief fades in. */
export function terrainReliefEnvelope(x: number, z: number) {
  let weight = smooth(RELIEF.camp.preservedRadius, RELIEF.camp.transitionEnd, Math.hypot(x - HOME.x, z - HOME.z));
  weight *= 1 - smooth(RELIEF.perimeter.fullReliefRadius, RELIEF.perimeter.preservedRadius, Math.max(Math.abs(x), Math.abs(z)));
  for (const p of Object.values(CAMP_PROPS)) {
    weight *= smooth(p.radius + 3, p.radius + 7, Math.hypot(x - p.x, z - p.z));
  }
  weight *= smooth(10, 16, Math.hypot(x - GIANT.x, z - GIANT.z));
  const bridgeX = Math.max(CREEK_BRIDGE.west.x - 5 - x, 0, x - CREEK_BRIDGE.east.x - 6);
  const bridgeZ = Math.max(0, Math.abs(z - CREEK_BRIDGE.west.z) - CREEK_BRIDGE.width / 2 - 3);
  weight *= smooth(0, 5, Math.hypot(bridgeX, bridgeZ));
  return weight;
}

export function terrainReliefAt(x: number, z: number, roadDistance: number, riverDistance: number, baseHeight: number, rockWeight: number) {
  const envelope = terrainReliefEnvelope(x, z)
    * smooth(RELIEF.road.compactedRadius, RELIEF.road.fullReliefRadius, roadDistance)
    * smooth(WORLD.riverHalfWidth + 1, WORLD.riverHalfWidth + 4, riverDistance)
    * smooth(WORLD.waterY + .35, WORLD.waterY + 2.4, baseHeight);
  if (!envelope) return 0;
  const spread = RELIEF.variation.minimum + (terrainNoise(x + 47, z - 83, RELIEF.variation.spacing, RELIEF.seed ^ 0x31d7) + 1) * .5 * RELIEF.variation.range;
  const mound = terrainNoise(x, z, RELIEF.soil.moundSpacing) * RELIEF.soil.moundHeight;
  const clod = terrainNoise(x + 19, z - 11, RELIEF.soil.clodSpacing, RELIEF.seed ^ 0x74ab) * RELIEF.soil.clodHeight;
  const ledge = terrainNoise(x - 31, z + 59, RELIEF.rock.ledgeSpacing, RELIEF.seed ^ 0x291f) * RELIEF.rock.ledgeHeight;
  // Geometry is continuous across the material boundary, including clipped cap vertices.
  return envelope * spread * ((mound + clod) * (1 - rockWeight) + (mound * .45 + ledge) * rockWeight);
}
