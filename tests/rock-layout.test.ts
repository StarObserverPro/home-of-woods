import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {ROCK_SCATTER} from '../src/content/rocks.ts';
import {CREEK_BRIDGE} from '../src/content/regions.ts';
import {MOVEMENT, PATH, START, WAYPOINTS, WORLD} from '../src/content/world.ts';
import {makeColliders, makeRocks, makeTrees} from '../src/world/layout.ts';
import {planCampRocks} from '../src/world/rock-layout.ts';
import type {RockPlacement} from '../src/world/rock-layout.ts';
import {heightAt, slopeAt} from '../src/world/surface.ts';
import {createTerrainRockBatches} from '../src/scene/terrain-rocks.ts';
import {Resources} from '../src/scene/resources.ts';
import {Models} from '../src/scene/models.ts';
import {createUnderstory} from '../src/scene/understory.js';

const trees = makeTrees();
const placements = planCampRocks(trees);
const byId = new Map(placements.map(p => [p.id, p]));
const epsilon = 1e-4; // Instance matrices are uploaded as float32 world transforms.

function eachRock(group: THREE.Group, visit: (mesh: THREE.InstancedMesh, matrix: THREE.Matrix4, p: RockPlacement) => void) {
  const matrix = new THREE.Matrix4();
  for (const object of group.children) {
    assert.ok(object instanceof THREE.InstancedMesh);
    const ids = object.userData.rockIds as string[];
    assert.equal(ids.length, object.count);
    for (let index = 0; index < object.count; index++) {
      object.getMatrixAt(index, matrix);
      visit(object, matrix, byId.get(ids[index])!);
    }
  }
}

test('camp rock plan is repeatable, independent of tree enumeration and preserves existing obstacle identities', () => {
  const treeSnapshot = JSON.stringify(trees), collisionSnapshot = JSON.stringify(makeColliders(trees));
  assert.deepEqual(planCampRocks(trees), placements);
  assert.deepEqual(planCampRocks([...trees].reverse()), placements);
  assert.equal(new Set(placements.map(p => p.id)).size, placements.length);
  const legacy = makeRocks();
  assert.equal(placements.filter(p => p.colliderRadius !== undefined).length, legacy.length);
  for (const old of legacy) {
    const current = byId.get(old.id)!;
    assert.ok(current);
    assert.equal(current.x, old.x); assert.equal(current.z, old.z);
    assert.equal(current.colliderRadius, old.scale * .85);
  }
  for (const seed of [7, 734921]) {
    const candidate = planCampRocks(trees, seed);
    assert.deepEqual(planCampRocks(trees, seed), candidate);
    assert.ok(candidate.length > legacy.length && candidate.length <= ROCK_SCATTER.maximumInstances);
    assert.notDeepEqual(candidate, placements);
  }
  assert.equal(JSON.stringify(trees), treeSnapshot, 'decoration does not regenerate tree or resource identities');
  assert.equal(JSON.stringify(makeColliders(trees)), collisionSnapshot, 'decoration never appends hidden movement blockers');
});

test('new stone footprints preserve the real trail and the bridge approach corridor', () => {
  const added = placements.filter(p => p.colliderRadius === undefined);
  // Sample actual curved-route segments, not only candidate-centre rejection values.
  for (let segment = 1; segment < PATH.length; segment++) {
    const a = PATH[segment - 1], b = PATH[segment], count = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / .2);
    for (let step = 0; step <= count; step++) {
      const t = step / count, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      for (const stone of added) assert.ok(Math.hypot(x - stone.x, z - stone.z) - stone.radius >= 2.7,
        `${stone.id} enters the clear walking strip`);
    }
  }
  for (let x = CREEK_BRIDGE.west.x - 3; x <= CREEK_BRIDGE.east.x + 3; x += .3) {
    for (const stone of added) assert.ok(Math.hypot(x - stone.x, CREEK_BRIDGE.west.z - stone.z) > stone.radius + MOVEMENT.radius,
      `${stone.id} enters the bridge approach`);
  }
});

test('tall non-colliding deposits occupy genuinely unwalkable ground across their whole disc', () => {
  const deposits = placements.filter(p => p.role === 'bank');
  assert.ok(deposits.length > 0, 'the layout includes true river and gorge deposits');
  for (const stone of deposits) for (let ring = 0; ring <= 6; ring++) for (let index = 0; index < 32; index++) {
    const angle = index / 32 * Math.PI * 2, radius = stone.radius * ring / 6;
    const x = stone.x + Math.cos(angle) * radius, z = stone.z + Math.sin(angle) * radius;
    assert.ok(heightAt(x, z) <= WORLD.waterY + .15 || slopeAt(x, z) > MOVEMENT.maxSlope,
      `${stone.id} is a pass-through tall obstacle on traversable terrain at ${x}, ${z}`);
  }
});

test('submitted geometry stays grounded, fits collision bounds and keeps dry traversable decoration below the ankle', t => {
  const resources = new Resources(); t.after(() => resources.dispose());
  const batch = createTerrainRockBatches(resources, placements, heightAt);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), point = new THREE.Vector3();
  const visible = new Set<string>(); let triangles = 0;
  eachRock(batch.group, (mesh, matrix, placement) => {
    assert.ok(matrix.determinant() > 0, 'no hidden or mirrored instance transforms');
    const positions = mesh.geometry.getAttribute('position'), bounds = mesh.geometry.boundingBox!;
    const lower = bounds.min.y + (bounds.max.y - bounds.min.y) * .34;
    triangles += positions.count / 3;
    for (let index = 0; index < positions.count; index++) {
      point.fromBufferAttribute(positions, index).applyMatrix4(matrix);
      const exposure = point.y - heightAt(point.x, point.z);
      if (exposure > .025) visible.add(placement.id);
      if (positions.getY(index) <= lower) assert.ok(exposure <= -.017 + epsilon, `${placement.id} has a floating lower hull`);
      if (placement.colliderRadius !== undefined) assert.ok(
        Math.hypot(point.x - placement.x, point.z - placement.z) <= placement.colliderRadius + epsilon,
        `${placement.id} protrudes past its authoritative obstacle`,
      );
    }
    if (placement.maxExposure === undefined) return;
    // A terrain triangle boundary may lie between rock vertices. Inspect face interiors as well.
    for (let index = 0; index < positions.count; index += 3) {
      a.fromBufferAttribute(positions, index).applyMatrix4(matrix);
      b.fromBufferAttribute(positions, index + 1).applyMatrix4(matrix);
      c.fromBufferAttribute(positions, index + 2).applyMatrix4(matrix);
      for (const [wa, wb, wc] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [.5, .5, 0], [0, .5, .5], [.5, 0, .5], [1 / 3, 1 / 3, 1 / 3]]) {
        point.copy(a).multiplyScalar(wa).addScaledVector(b, wb).addScaledVector(c, wc);
        const ground = heightAt(point.x, point.z);
        if (ground > WORLD.waterY + .15 && slopeAt(point.x, point.z) <= MOVEMENT.maxSlope) assert.ok(
          point.y - ground <= placement.maxExposure + epsilon,
          `${placement.id} is higher than its walking-surface cap`,
        );
      }
    }
  });
  assert.equal(visible.size, placements.length, 'the density increase is visible geometry rather than buried instances');
  assert.ok(triangles <= ROCK_SCATTER.maximumTriangles);
  assert.ok(batch.group.children.length <= ROCK_SCATTER.variants * 3 * 2, 'shared family/variant/quality batches');
  for (const location of [START, WAYPOINTS.find(p => p.id === 'lookout')!, WAYPOINTS.find(p => p.id === 'creek')!]) {
    assert.ok(placements.filter(p => visible.has(p.id) && Math.hypot(p.x - location.x, p.z - location.z) < 10).length >= 3,
      `a near walking view at ${location.x}, ${location.z} still lacks visible stones`);
  }
});

test('all shared rock GPU objects are owned and disposed exactly once', () => {
  const resources = new Resources();
  const first = createTerrainRockBatches(resources, placements, heightAt);
  const second = createTerrainRockBatches(resources, placements, heightAt);
  const objects = new Set<THREE.BufferGeometry | THREE.Material | THREE.InstancedMesh>();
  for (const group of [first.group, second.group]) for (const object of group.children) {
    assert.ok(object instanceof THREE.InstancedMesh);
    objects.add(object); objects.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) objects.add(material);
  }
  const disposal = new Map([...objects].map(object => [object, 0]));
  for (const object of objects) object.addEventListener('dispose', () => disposal.set(object, disposal.get(object)! + 1));
  resources.dispose(); resources.dispose();
  for (const [object, count] of disposal) assert.equal(count, 1, `${object.type} must have one resource owner`);
  assert.equal(resources.stats().extras, 0); assert.equal(resources.stats().geometries, 0);
});

test('existing understory stones use the same terrain-contact rule after replacing their geometry', t => {
  const resources = new Resources(); t.after(() => resources.dispose());
  const forest = new Models(resources).createForest(trees);
  const understory = createUnderstory(resources, trees, forest.selections);
  const stones = understory.group.getObjectByName('understory-stone') as THREE.InstancedMesh;
  assert.ok(stones && stones.count > 0);
  const positions = stones.geometry.getAttribute('position'), matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  stones.geometry.computeBoundingBox();
  const bounds = stones.geometry.boundingBox!, lower = bounds.min.y + (bounds.max.y - bounds.min.y) * .34;
  for (let instance = 0; instance < stones.count; instance++) {
    stones.getMatrixAt(instance, matrix);
    for (let index = 0; index < positions.count; index++) {
      point.fromBufferAttribute(positions, index).applyMatrix4(matrix);
      const exposure = point.y - heightAt(point.x, point.z);
      assert.ok(exposure <= .13 + epsilon, 'unblocked understory stones remain small enough to step over');
      if (positions.getY(index) <= lower) assert.ok(exposure <= -.017 + epsilon, 'downhill stone edge is embedded');
    }
  }
});
