import {CABIN, GIANT, PATH, TENT, CAMP_EXIT, WORLD} from '../content/world.ts';
import {CAMP_PROPS, DINING_SEAT} from '../content/scene-props.ts';
import {CAMP_VISITOR} from '../content/characters.ts';
import {CREEK_BRIDGE} from '../content/regions.ts';
import {FELLING_SITE_ADJUSTMENTS, FORMER_FELLING_PATCHES} from '../content/felling-sites.ts';
import {ROCK_SCATTER} from '../content/rocks.ts';
import {WOODCRAFT} from '../content/woodcraft.ts';
import {WORKBENCH, WORKBENCH_STOOL} from '../content/workshop.ts';
import {UPGRADE_PROFILES} from '../content/upgrades.ts';
import {BROOM, CAMP_LEAF_PATCHES} from '../content/broom.ts';
import {heightAt, pathDistance, riverX, slopeAt} from './surface.ts';
import {makeRocks, random} from './layout.ts';
import type {Tree} from './layout.ts';

export type RockHabitat = 'field' | 'talus' | 'river';
export type RockPlacement = {
  id: string; x: number; z: number; radius: number; height: number; aspect: number;
  yaw: number; kind: RockHabitat; variant: number; tint: number;
  role: 'boulder' | 'inset' | 'chip' | 'bank';
  /** Existing obstacle radius, or an explicit above-ground cap for traversable decoration. */
  colliderRadius?: number; maxExposure?: number;
};

/** Tall decoration is permitted only when its entire footprint is steep or submerged. */
export function rockFootprintImpassable(x: number, z: number, radius: number) {
  for (let i = -1; i < 12; i++) {
    const a = i * Math.PI / 6, r = i < 0 ? 0 : radius;
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    if (heightAt(px, pz) > WORLD.waterY + .12 && slopeAt(px, pz) < ROCK_SCATTER.steepSlope) return false;
  }
  return true;
}

/** A single fixed-seed plan; camera movement never creates or relocates a stone. */
export function planCampRocks(trees: readonly Pick<Tree, 'x' | 'z' | 'scale'>[] = [], seed: number = ROCK_SCATTER.seed): RockPlacement[] {
  const rng = random(seed), legacy = makeRocks(), result: RockPlacement[] = [];
  for (const [i, rock] of legacy.entries()) {
    const kind = heightAt(rock.x, rock.z) < WORLD.waterY + 3 ? 'river' : slopeAt(rock.x, rock.z) > .55 ? 'talus' : 'field';
    result.push({id: rock.id, x: rock.x, z: rock.z, radius: rock.scale * .85, colliderRadius: rock.scale * .85,
      height: rock.scale * .92, aspect: .84 + (i % 3) * .055, yaw: rock.rotation, kind,
      variant: i % ROCK_SCATTER.variants, tint: .94 + (i % 5) * .025, role: 'boulder'});
  }
  // Preserve both parts of each relocated clearing on the authored map.
  // Match by position so callers only supplying footprints get the same plan.
  const clearings = [...trees];
  for (const [id, previous] of Object.entries(FORMER_FELLING_PATCHES)) {
    const current = FELLING_SITE_ADJUSTMENTS[id];
    const tree = trees.find(t => t.x === current.x && t.z === current.z);
    if (tree) clearings.push({...previous, scale:tree.scale});
  }
  const circles = [
    ...Object.values(CAMP_PROPS).map(p => ({x: p.x, z: p.z, radius: p.radius + (p.id === CAMP_PROPS.logs.id ? 2.4 : 1.25)})),
    {...CAMP_VISITOR, radius: 1.9}, {...CAMP_EXIT, radius: 2.1}, {...DINING_SEAT, radius: 1.8},
    ...UPGRADE_PROFILES.map(p => ({...p.stand, radius: 1})),
    ...CAMP_LEAF_PATCHES.flatMap(p => [{...p.center, radius: BROOM.actionClearance}, {...p.stand, radius: BROOM.actionClearance}]),
    {...WORKBENCH_STOOL, radius: WORKBENCH_STOOL.radius + .35},
    {...GIANT, radius: 3.9}, ...legacy.map(p => ({...p, radius: p.scale * .85 + .3})),
  ];
  const clear = (x: number, z: number, radius: number, bank = false) => {
    if (x < WORLD.minX + 3 || x > WORLD.maxX - 3 || z < WORLD.minZ + 3 || z > WORLD.maxZ - 3) return false;
    if (pathDistance(x, z) < ROCK_SCATTER.pathClearance + radius) return false;
    if (Math.abs(x - CABIN.x) < 8.6 + radius && Math.abs(z - (CABIN.z + 1.4)) < 8.2 + radius) return false;
    if (Math.abs(x - TENT.x) < 6.1 + radius && Math.abs(z - TENT.z) < 6.1 + radius) return false;
    if (Math.abs(x - WOODCRAFT.x) < WOODCRAFT.halfX + WOODCRAFT.railWidth + .6 + radius && Math.abs(z - WOODCRAFT.z) < WOODCRAFT.halfZ + WOODCRAFT.railWidth + .6 + radius) return false;
    if (Math.abs(x - WORKBENCH.x) < WORKBENCH.halfX + .45 + radius && Math.abs(z - WORKBENCH.z) < WORKBENCH.halfZ + .45 + radius) return false;
    if (x > CREEK_BRIDGE.west.x - 4 - radius && x < CREEK_BRIDGE.east.x + 4 + radius && Math.abs(z - CREEK_BRIDGE.west.z) < 4.1 + radius) return false;
    if (circles.some(p => Math.hypot(x - p.x, z - p.z) < p.radius + radius)) return false;
    if (clearings.some(p => Math.hypot(x - p.x, z - p.z) < p.scale * .6 + radius + .35)) return false;
    if (result.some(p => Math.hypot(x - p.x, z - p.z) < (p.radius + radius) * .94)) return false;
    if (!bank && (heightAt(x, z) < WORLD.waterY + .4 || slopeAt(x, z) > .95)) return false;
    return true;
  };
  const add = (id: string, x: number, z: number, radius: number, kind: RockHabitat, yaw: number, bank = false) => {
    if (result.length >= ROCK_SCATTER.maximumInstances || !clear(x, z, radius, bank)) return;
    const chip = radius < .24, tall = bank && rockFootprintImpassable(x, z, radius * 1.12);
    // Small dry stones are embedded in the ground, never shin-high pass-through obstacles.
    result.push({id, x, z, radius, height: radius * (kind === 'river' ? 1.05 : kind === 'talus' ? .72 : .88),
      aspect: .66 + rng() * .28, yaw, kind, variant: Math.floor(rng() * ROCK_SCATTER.variants),
      tint: .91 + rng() * .15, role: tall ? 'bank' : chip ? 'chip' : 'inset',
      ...(!tall ? {maxExposure: chip ? ROCK_SCATTER.chipHeight : ROCK_SCATTER.insetHeight} : {}),
    });
  };
  const cluster = (id: string, x: number, z: number, kind: RockHabitat, direction: number, bank = false, primary = .62) => {
    add(id + '-main', x, z, primary, kind, direction + (rng() - .5) * .55, bank);
    const count = 3 + Math.floor(rng() * 4);
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2, distance = primary + .3 + Math.pow(rng(), .7) * 2.2;
      const along = Math.cos(a) * distance, across = Math.sin(a) * distance * .65;
      const px = x + Math.sin(direction) * along + Math.cos(direction) * across;
      const pz = z + Math.cos(direction) * along - Math.sin(direction) * across;
      const radius = .10 + Math.pow(rng(), 1.5) * (bank ? .55 : .36);
      add(id + '-' + i, px, pz, radius, kind, direction + (rng() - .5) * 1.1, bank);
    }
  };

  // Small weathered groups at the grassy edges; work areas and the central route stay open.
  ROCK_SCATTER.campPockets.forEach(([x, z], i) => cluster('camp-inset-' + i, x, z, 'field', .3 + i * 1.9, false, .48 + rng() * .18));

  // Arc-length sampling follows the actual curved trail; variable gaps and skipped sides avoid a stone fence.
  let untilNext = 2 + rng() * 3, station = 0;
  for (let i = 1; i < PATH.length; i++) {
    const a = PATH[i - 1], b = PATH[i], dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    while (untilNext < length) {
      const t = untilNext / length, side = rng() < .5 ? -1 : 1, offset = 3.8 + rng() * 2.8;
      const x = a.x + dx * t - dz / length * side * offset, z = a.z + dz * t + dx / length * side * offset;
      cluster('path-inset-' + station++, x, z, slopeAt(x, z) > .42 ? 'talus' : 'field', Math.atan2(dx, dz), false, .45 + rng() * .38);
      untilNext += 5.5 + rng() * 7;
    }
    untilNext -= length;
  }

  // Sparse forest patches retain open ground between clusters instead of uniform white noise.
  for (let row = 0; row < 10; row++) for (let col = 0; col < 10; col++) {
    const x = -78 + col * 15 + rng() * 9, z = -72 + row * 14 + rng() * 9;
    if (rng() > .40 || pathDistance(x, z) < 7 || heightAt(x, z) < WORLD.waterY + 4) continue;
    cluster(`forest-inset-${row}-${col}`, x, z, slopeAt(x, z) > .48 ? 'talus' : 'field', rng() * Math.PI * 2, false, .42 + rng() * .35);
  }

  // Fluvial bars and the foot of the gorge share the real river/terrain, not a second height field.
  let bank = 0;
  for (let z = -18; z < 115; z += 5.5 + rng() * 6.5) for (const side of [-1, 1]) {
    const pz = z + (rng() - .5) * 3, x = riverX(pz) + side * (5.1 + rng() * 10);
    if (heightAt(x, pz) > WORLD.waterY + 7.5) continue;
    const kind = heightAt(x, pz) < WORLD.waterY + 2.5 ? 'river' : 'talus';
    const tangent = Math.atan2(riverX(pz + 1) - riverX(pz - 1), 2);
    cluster('gorge-deposit-' + bank++, x, pz, kind, tangent + (kind === 'talus' ? Math.PI / 2 : 0), true, .75 + rng() * .80);
  }
  // Keep this small camp composition after random deposits: editing an operating
  // clearance must not shuffle the rest of the valley just to restore its foreground.
  ROCK_SCATTER.campShoulder.forEach(([x, z, radius], i) => add('camp-shoulder-' + i, x, z, radius, 'field', .6 + i * 1.4));
  return result;
}
