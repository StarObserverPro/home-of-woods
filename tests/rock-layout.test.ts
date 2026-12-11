import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {ROCK_SCATTER} from '../src/content/rocks.ts';
import {CREEK_BRIDGE} from '../src/content/regions.ts';
import {MOVEMENT, PATH, START, WAYPOINTS, WORLD} from '../src/content/world.ts';
import {WOODCRAFT} from '../src/content/woodcraft.ts';
import {WORKBENCH, WORKBENCH_STOOL} from '../src/content/workshop.ts';
import {findUpgradeProfile, UPGRADE_PROFILES} from '../src/content/upgrades.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {BROOM, CAMP_LEAF_PATCHES} from '../src/content/broom.ts';
import {interactionAccess} from '../src/domain/interaction-access.ts';
import {createState} from '../src/domain/state.ts';
import {makeColliders, makeRocks, makeTrees} from '../src/world/layout.ts';
import {planCampRocks} from '../src/world/rock-layout.ts';
import type {RockPlacement} from '../src/world/rock-layout.ts';
import {heightAt, slopeAt} from '../src/world/surface.ts';
import {createTerrainRockBatches,seatTerrainRock} from '../src/scene/terrain-rocks.ts';
import {createRockGeometry} from '../src/scene/rock-geometry.ts';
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

test('new rock footprints leave workstation rails, table and operating positions clear', () => {
  const stoolStand = findUpgradeProfile(WORKBENCH_STOOL.id)!.stand;
  const workAreas = [
    {id: WOODCRAFT.id, x: WOODCRAFT.x, z: WOODCRAFT.z,
      halfX: WOODCRAFT.halfX + WOODCRAFT.railWidth, halfZ: WOODCRAFT.halfZ + WOODCRAFT.railWidth,
      stand: WOODCRAFT.stand},
    WORKBENCH,
  ];
  for (const seed of [ROCK_SCATTER.seed, 7, 734921]) {
    const added = planCampRocks(trees, seed).filter(p => p.colliderRadius === undefined);
    for (const stone of added) {
      for (const work of workAreas) {
        // Circle-to-box distance includes corner approaches and the actual wood-frame rails.
        const dx = Math.max(0, Math.abs(stone.x - work.x) - work.halfX);
        const dz = Math.max(0, Math.abs(stone.z - work.z) - work.halfZ);
        assert.ok(Math.hypot(dx, dz) >= stone.radius,
          `${stone.id} overlaps ${work.id}'s physical work area for seed ${seed}`);
        assert.ok(Math.hypot(stone.x - work.stand.x, stone.z - work.stand.z) >= stone.radius + .8,
          `${stone.id} occupies ${work.id}'s standing and approach space for seed ${seed}`);
      }
      assert.ok(Math.hypot(stone.x - WORKBENCH_STOOL.x, stone.z - WORKBENCH_STOOL.z) >= stone.radius + WORKBENCH_STOOL.radius,
        `${stone.id} overlaps the workbench stool for seed ${seed}`);
      assert.ok(Math.hypot(stone.x - stoolStand.x, stone.z - stoolStand.z) >= stone.radius + .8,
        `${stone.id} occupies the stool's approach for seed ${seed}`);
    }
  }
});

test('fixed camp maintenance and hauling positions remain clear of new decoration', () => {
  const logAccess = interactionAccess(createState(trees), CAMP_PROPS.logs.id)!;
  assert.ok(logAccess, 'use the actual side-loading interaction position, not the upgrade position');
  const anchors = [
    ...UPGRADE_PROFILES.map(profile => ({id: profile.id, point: profile.stand, radius: .8})),
    {id: 'log-transfer', point: logAccess.stand, radius: .8},
    ...CAMP_LEAF_PATCHES.flatMap(patch => [
      {id: patch.id + ':work-surface', point: patch.center, radius: BROOM.actionClearance},
      {id: patch.id + ':stand', point: patch.stand, radius: BROOM.actionClearance},
    ]),
  ];
  for (const seed of [ROCK_SCATTER.seed, 7, 734921]) {
    const added = planCampRocks(trees, seed).filter(p => p.colliderRadius === undefined);
    for (const stone of added) for (const anchor of anchors) assert.ok(
      Math.hypot(stone.x - anchor.point.x, stone.z - anchor.point.z) >= stone.radius + anchor.radius,
      `${stone.id} occupies ${anchor.id}'s working space for seed ${seed}`,
    );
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

test('submitted geometry stays grounded, fits collision bounds and obeys the explicit exposure cap', t => {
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
        if (point.y-ground > .025) visible.add(placement.id);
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
  // The close camp frame needs a readable local group; a count around the distant spawn is insufficient.
  const campShoulder = placements.filter(p => visible.has(p.id) && ['inset', 'chip'].includes(p.role) &&
    p.colliderRadius === undefined && Math.hypot(p.x + 30.2, p.z - 13) <= 3);
  assert.ok(campShoulder.some(p => p.radius >= .45), 'the close camp shoulder retains a visible main stone');
  assert.ok(campShoulder.filter(p => p.radius < .35).length >= 2, 'the close camp shoulder retains smaller companions');
});

test('lower-band faces and shallow caps stay supported across the detailed terrain creases', t => {
  const resources = new Resources(); t.after(() => resources.dispose());
  const dummy = new THREE.Object3D(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), point = new THREE.Vector3();
  // Real slope stones and inset stones previously escaped vertex/midpoint-only seating.
  const ids = ['rock-13','gorge-deposit-6-main','gorge-deposit-4-4','gorge-deposit-3-main','gorge-deposit-14-main'];
  for (const id of ids) {
    const p = byId.get(id)!; assert.ok(p, `regression stone ${id} exists in the actual plan`);
    const geometry = resources.own(createRockGeometry(p.kind,p.variant,p.radius < .28 ? 'far' : 'near'));
    seatTerrainRock(dummy,geometry,p,heightAt);
    const positions = geometry.getAttribute('position'), index = geometry.index, count = index?.count ?? positions.count;
    const bounds = geometry.boundingBox!, lower = bounds.min.y + (bounds.max.y - bounds.min.y) * .34;
    let visible = false;
    for (let i = 0; i < count; i += 3) {
      const vertices = [0,1,2].map(k => index ? index.getX(i+k) : i+k);
      a.fromBufferAttribute(positions,vertices[0]).applyMatrix4(dummy.matrix);
      b.fromBufferAttribute(positions,vertices[1]).applyMatrix4(dummy.matrix);
      c.fromBufferAttribute(positions,vertices[2]).applyMatrix4(dummy.matrix);
      // Eleven divisions probe between the cached six-division support samples.
      for (let u = 0; u <= 11; u++) for (let v = 0; v <= 11-u; v++) {
        const weights = [1-(u+v)/11,u/11,v/11];
        point.copy(a).multiplyScalar(weights[0]).addScaledVector(b,weights[1]).addScaledVector(c,weights[2]);
        const exposure = point.y-heightAt(point.x,point.z);
        visible ||= exposure > .025;
        const localY = vertices.reduce((sum,vertex,k) => sum+positions.getY(vertex)*weights[k],0);
        if (localY <= lower) assert.ok(exposure <= .005, `${id} exposes its lower-band face at ${point.x}, ${point.z}`);
        if (p.maxExposure !== undefined) assert.ok(exposure <= p.maxExposure+.005, `${id} exceeds its shallow cap inside a face`);
      }
    }
    assert.ok(visible, `${id} must remain visible after seating`);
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
  assert.equal(stones.castShadow,false,'small embedded stones must never double their terrain projection');
  assert.equal(stones.userData.nearStone,true);
  assert.ok(stones.userData.nearExposure.every((n:number)=>n>=0&&n<=.13001));
  assert.equal(stones.receiveShadow,true);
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
