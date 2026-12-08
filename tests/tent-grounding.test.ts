import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TENT_JOINERY as J, TENT_SCALE, TENT_SHAPE as S } from '../src/content/tent.ts';
import { TENT_ROOM, TENT_PORTAL } from '../src/content/tent-room.ts';
import { MOVEMENT, TENT } from '../src/content/world.ts';
import { heightAt } from '../src/world/surface.ts';
import { Resources } from '../src/scene/resources.ts';
import { createTentExterior } from '../src/scene/tent/exterior.ts';
import { tentLocalGround } from '../src/scene/tent/grounding.ts';
import type { TentGround } from '../src/scene/tent/grounding.ts';
import { tentCatenary } from '../src/scene/tent/rigging.ts';

type Point = readonly [number, number, number];
const slope: TentGround = (x, z) => .07 * x - .045 * z;
const campGround = () => tentLocalGround(heightAt, { ...TENT, y: heightAt(TENT.x, TENT.z), scale: TENT_SCALE });
function mesh(root: THREE.Object3D, name: string) {
  const found = root.getObjectByName(name); assert.ok(found instanceof THREE.Mesh, `missing actual mesh: ${name}`); return found;
}
function vertices(part: THREE.Mesh) {
  const positions = part.geometry.getAttribute('position');
  return Array.from({ length: positions.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(positions, i));
}
function containsVertex(part: THREE.Mesh, expected: Point, tolerance = 6e-7) {
  const point = new THREE.Vector3(...expected);
  assert.ok(vertices(part).some(vertex => vertex.distanceTo(point) < tolerance), `${part.name} is missing the attachment datum ${expected}`);
}
function surfaceDistance(part: THREE.Mesh, point: THREE.Vector3) {
  const positions = part.geometry.getAttribute('position'), index = part.geometry.index;
  const count = index?.count ?? positions.count, triangle = new THREE.Triangle(), closest = new THREE.Vector3();
  let distance = Infinity;
  for (let i = 0; i < count; i += 3) {
    triangle.a.fromBufferAttribute(positions, index ? index.getX(i) : i);
    triangle.b.fromBufferAttribute(positions, index ? index.getX(i + 1) : i + 1);
    triangle.c.fromBufferAttribute(positions, index ? index.getX(i + 2) : i + 2);
    triangle.closestPointToPoint(point, closest); distance = Math.min(distance, point.distanceTo(closest));
  }
  return distance;
}
function cornerVertices(tent: ReturnType<typeof createTentExterior>) {
  return [tent.panels.left, tent.panels.right].flatMap(part => vertices(part)
    .filter(point => Math.abs(Math.abs(point.x) - S.halfWidth) < 1e-6 && Math.abs(Math.abs(point.z) - S.halfDepth) < 1e-6));
}

test('tent-local terrain conversion matches Three.js placement for actual terrain, scale and yaw', () => {
  for (const yaw of [0, .61, -1.3]) {
    const placement = { ...TENT, y: heightAt(TENT.x, TENT.z) + .13, scale: TENT_SCALE, yaw };
    const localHeight = tentLocalGround(heightAt, placement);
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(placement.x, placement.y, placement.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3().setScalar(placement.scale));
    for (const [x, z] of [[-S.halfWidth, -S.halfDepth], [S.halfWidth, S.halfDepth], [-J.stakeX, J.stakeZ], [0, J.rearStakeZ], [1.3, -.4]]) {
      const world = new THREE.Vector3(x, localHeight(x, z), z).applyMatrix4(matrix);
      assert.ok(Math.abs(world.y - heightAt(world.x, world.z)) < 1e-12, 'terrain height must survive the actual render transform');
    }
  }
});

test('all four emitted cloth corners follow both a slope and the real camp ground', () => {
  for (const ground of [slope, campGround()]) {
    const r = new Resources(), tent = createTentExterior(r, { groundAt: ground });
    try {
      const corners = cornerVertices(tent); assert.equal(corners.length, 4);
      for (const point of corners) {
        // .022 is the physical sewn-hem tube radius; this is measured from
        // the rendered canvas endpoint, independently of stats().corners.
        const bottomGap = point.y - .022 - ground(point.x, point.z);
        assert.ok(Math.abs(bottomGap - .004) < 2e-7, `corner gap ${bottomGap} is no longer grounded`);
      }
      assert.ok(Math.max(...corners.map(point => point.y)) - Math.min(...corners.map(point => point.y)) > .10,
        'the four feet cannot be repaired by a single vertical building offset');
      const reported = tent.stats().corners;
      for (const corner of reported) {
        assert.ok(corners.some(point => point.distanceTo(new THREE.Vector3(...corner.point)) < 2e-7));
        assert.ok(Math.abs(corner.hemBottomGap! - .004) < 1e-10);
      }
    } finally { r.dispose(); }
  }
});

test('both timber frames actually enter the ground at the same four support datums', () => {
  const ground = campGround(), r = new Resources(), tent = createTentExterior(r, { groundAt: ground });
  try {
    for (const name of ['tent:fixed-timber-frame', 'tent:reinforced-timber-frame']) {
      const part = mesh(tent.group, name), points = vertices(part);
      for (const foot of tent.structure.feet) {
        assert.ok(Math.abs(ground(foot.point[0], foot.point[2]) - foot.point[1] - J.footEmbed) < 1e-12);
        containsVertex(part, foot.point);
        const nearby = points.filter(point => point.distanceTo(new THREE.Vector3(...foot.point)) < .24);
        const gaps = nearby.map(point => point.y - ground(point.x, point.z));
        assert.ok(Math.min(...gaps) < -.04, 'visible timber geometry must extend into soil');
        const above = new THREE.Vector3(...foot.point).lerp(new THREE.Vector3(...foot.top), .14 / (foot.top[1] - foot.point[1]));
        const ray = new THREE.Raycaster(above.clone().add(new THREE.Vector3(0, 0, .3)), new THREE.Vector3(0, 0, -1), 0, .6);
        assert.ok(ray.intersectObject(part).some(hit => hit.point.y - ground(hit.point.x, hit.point.z) > .04),
          'actual lower-pole triangles continue above their buried foot');
      }
    }
    for (const stake of tent.structure.stakes) {
      const part = mesh(tent.group, stake.id === 'tent:rear-peg' ? 'tent:rear-wooden-peg' : 'tent:four-profiled-corner-pegs');
      containsVertex(part, stake.tip as Point); containsVertex(part, stake.head as Point);
      const embed = ground(stake.tip[0], stake.tip[2]) - stake.tip[1];
      assert.ok(Math.abs(embed - J.stakeEmbed) < .015, 'leaning stakes retain substantial embed at their real tip coordinates');
      assert.ok(stake.head[1] - ground(stake.head[0], stake.head[2]) > .35);
    }
  } finally { r.dispose(); }
});

test('the sloped groundsheet has terrain-owned thickness, closed edges and positive volume', () => {
  const r = new Resources(), tent = createTentExterior(r, { groundAt: slope });
  try {
    const part = mesh(tent.group, 'groundsheet'), geometry = part.geometry, p = geometry.getAttribute('position'), index = geometry.index!;
    const edges = new Map<string, number>(); let volume = 0, upper = 0, lower = 0;
    for (let i = 0; i < p.count; i++) {
      const gap = p.getY(i) - slope(p.getX(i), p.getZ(i));
      if (Math.abs(gap - J.sheetClearance) < 1e-7) lower++;
      else { assert.ok(Math.abs(gap - J.sheetClearance - J.sheetThickness) < 1e-7); upper++; }
    }
    assert.equal(upper, lower); assert.ok(upper > 100);
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const [a, b, c] = ids.map(id => new THREE.Vector3().fromBufferAttribute(p, id));
      assert.ok(b.clone().sub(a).cross(c.clone().sub(a)).length() > 1e-8, 'the cloth sheet has no collapsed triangle');
      volume += a.dot(b.clone().cross(c)) / 6;
      for (let j = 0; j < 3; j++) {
        const key = [ids[j], ids[(j + 1) % 3]].sort((a, b) => a - b).join(':'); edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    assert.ok([...edges.values()].every(count => count === 2), 'every top, lower and edge strip is joined');
    assert.ok(Math.abs(volume - S.halfWidth * 2 * S.halfDepth * 2 * J.sheetThickness) < 1e-6);
  } finally { r.dispose(); }
});

test('visible groundsheet triangles stay above the actual terrain between vertices', () => {
  const ground = campGround(), r = new Resources(), tent = createTentExterior(r, { groundAt: ground });
  try {
    const geometry = mesh(tent.group, 'groundsheet').geometry, p = geometry.getAttribute('position'), index = geometry.index!;
    let samples = 0;
    for (let i = 0; i < index.count; i += 3) {
      const vertices = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(p, index.getX(i + j)));
      if (!vertices.every(point => Math.abs(point.y - ground(point.x, point.z) - J.sheetClearance - J.sheetThickness) < 1e-6)) continue;
      for (const weights of [[1 / 3, 1 / 3, 1 / 3], [.6, .2, .2], [.2, .6, .2], [.2, .2, .6]]) {
        const point = new THREE.Vector3(); vertices.forEach((vertex, j) => point.addScaledVector(vertex, weights[j]));
        const gap = point.y - ground(point.x, point.z);
        assert.ok(gap > 0 && gap < .03, `visible floor/terrain clearance is ${gap}`); samples++;
      }
    }
    assert.ok(samples > 1000, 'check interior triangle samples, not only anchored grid vertices');
  } finally { r.dispose(); }
});

test('rendered guy ropes meet the pegged seats, follow the catenary and clear terrain and entry travel', () => {
  const ground = campGround(), r = new Resources(), tent = createTentExterior(r, { groundAt: ground });
  try {
    tent.setStructure({ poles: true, ropes: true });
    const localPortal = [TENT_PORTAL.approach, TENT_PORTAL.landing, TENT_PORTAL.threshold]
      .map(point => new THREE.Vector2((point.x - TENT.x) / TENT_SCALE, (point.z - TENT.z) / TENT_SCALE));
    const pathDistance = (point: THREE.Vector3) => Math.min(...[0, 1].map(i => {
      const a = localPortal[i], delta = localPortal[i + 1].clone().sub(a), flat = new THREE.Vector2(point.x, point.z);
      const t = THREE.MathUtils.clamp(flat.clone().sub(a).dot(delta) / delta.lengthSq(), 0, 1);
      return flat.distanceTo(a.clone().addScaledVector(delta, t));
    }));
    for (const record of tent.structure.ropes) {
      const isRear = record.id === 'tent:rear-guy';
      const rope = mesh(tent.group, isRear ? 'tent:ridge-guy-lines' : 'tent:tensioned-corner-guys');
      containsVertex(rope, record.start as Point); containsVertex(rope, record.end as Point);
      const profile = tentCatenary(record.start as Point, record.end as Point, { tensionRatio: J.guyTensionRatio });
      for (let i = 0; i <= 128; i++) {
        const point = profile.curve.getPoint(i / 128);
        assert.ok(point.y - J.ropeRadius - ground(point.x, point.z) > .20);
        assert.ok(pathDistance(point) > MOVEMENT.radius / TENT_SCALE + J.ropeRadius,
          'a guy rope crosses the actor capsule along the actual approach/landing/threshold route');
      }
      const peg = mesh(tent.group, isRear ? 'tent:rear-wooden-peg' : 'tent:four-profiled-corner-pegs');
      const seatDistance = surfaceDistance(peg, new THREE.Vector3(...record.end));
      assert.ok(seatDistance > J.ropeRadius * .65 && seatDistance <= J.ropeRadius,
        `rope seat floats away from or sinks into its profiled timber: ${seatDistance}`);
      assert.ok(profile.maxSag > 0 && profile.maxSag < .04);
      assert.ok(Math.abs(profile.length - record.length) < 1e-12);
    }
    for (const name of ['tent:ridge-guy-lines', 'tent:tensioned-corner-guys']) {
      for (const point of vertices(mesh(tent.group, name))) {
        assert.ok(point.y - ground(point.x, point.z) > .20, 'the emitted rope surface also clears soil');
        assert.ok(pathDistance(point) > MOVEMENT.radius / TENT_SCALE, 'the emitted rope surface also clears the walk-in route');
      }
    }
  } finally { r.dispose(); }
});

test('pole upgrades replace the base frame and corner rigging appears only with the rope upgrade', () => {
  const r = new Resources(), tent = createTentExterior(r, { groundAt: slope });
  try {
    const base = tent.group.getObjectByName('tent:base-frame')!, reinforced = tent.group.getObjectByName('tent:reinforced-frame')!;
    const guys = tent.group.getObjectByName('tent:corner-rigging')!;
    for (const poles of [false, true, false]) for (const ropes of [false, true, false]) {
      tent.setStructure({ poles, ropes });
      assert.equal(base.visible, !poles); assert.equal(reinforced.visible, poles); assert.equal(guys.visible, ropes);
      const visible = new Set<string>(); tent.group.traverseVisible(object => visible.add(object.name));
      assert.equal(visible.has('tent:fixed-timber-frame'), !poles);
      assert.equal(visible.has('tent:reinforced-timber-frame'), poles);
      assert.equal(visible.has('tent:tensioned-corner-guys'), ropes);
      assert.equal(visible.has('tent:four-profiled-corner-pegs'), ropes);
      assert.ok(visible.has('tent:ridge-guy-lines') && visible.has('tent:rear-wooden-peg'));
      assert.equal(tent.stats().structure.ropes.length, ropes ? 5 : 1);
    }
  } finally { r.dispose(); }
});

test('wind leaves ground corners and structural rope endpoints pinned', () => {
  const r = new Resources(), tent = createTentExterior(r, { groundAt: slope });
  try {
    tent.setStructure({ poles: true, ropes: true });
    const before = cornerVertices(tent).map(point => point.toArray());
    const lines = ['tent:ridge-guy-lines', 'tent:tensioned-corner-guys'].map(name => mesh(tent.group, name));
    const ropeBefore = lines.map(part => Float32Array.from(part.geometry.getAttribute('position').array));
    const roofBefore = Float32Array.from(tent.panels.left.geometry.getAttribute('position').array);
    for (const time of [.5, 2, 7, 13]) {
      tent.update({ time, delta: .2, reducedMotion: false, windStrength: 1 });
      assert.deepEqual(cornerVertices(tent).map(point => point.toArray()), before);
      lines.forEach((part, i) => assert.deepEqual(Float32Array.from(part.geometry.getAttribute('position').array), ropeBefore[i]));
    }
    assert.notDeepEqual(Float32Array.from(tent.panels.left.geometry.getAttribute('position').array), roofBefore, 'the test really advanced the wind');
  } finally { r.dispose(); }
});

test('the default interior keeps its established floor and furnishing datums', () => {
  const r = new Resources(), tent = createTentExterior(r);
  try {
    tent.group.updateMatrixWorld(true);
    const floor = mesh(tent.group, 'groundsheet'), bounds = new THREE.Box3().setFromObject(floor);
    assert.ok(Math.abs(bounds.max.y - S.floorY) < 1e-7);
    assert.ok(Math.abs(bounds.max.y * TENT_SCALE - TENT_ROOM.floorY) < 1e-7);
    assert.deepEqual(tent.furnishings.position.toArray(), [0, 0, 0]);
    assert.ok(cornerVertices(tent).every(point => Math.abs(point.y - S.hemY) < 1e-7));
    assert.equal(tent.group.getObjectByName('tent:corner-rigging'), undefined);
    assert.equal(tent.group.getObjectByName('tent:reinforced-frame'), undefined);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 1.2, 5), new THREE.Vector3(0, 0, -1));
    assert.equal(ray.intersectObject(tent.panels.front).length, 0);
    assert.ok(ray.intersectObject(tent.panels.back).length > 0);
  } finally { r.dispose(); }
});
