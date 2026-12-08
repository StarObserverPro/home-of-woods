import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { tentCatenary, tentCatenaryGeometry } from '../src/scene/tent/rigging.ts';

test('unequal-height ties meet both anchors and sag only in their vertical plane', () => {
  const a = [1, 3.91, -2.7] as const, b = [-.35, .23, -4.26] as const;
  const line = tentCatenary(a, b, { tensionRatio: 18, segments: 32 });
  assert.deepEqual(line.points[0].toArray(), a);
  assert.deepEqual(line.points.at(-1)!.toArray(), b);
  const horizontal = new THREE.Vector3(b[0] - a[0], 0, b[2] - a[2]);
  const from = new THREE.Vector3(...a), delta = new THREE.Vector3(...b).sub(from);
  for (let i = 1; i < line.points.length - 1; i++) {
    const point = line.points[i], t = i / (line.points.length - 1), chord = from.clone().addScaledVector(delta, t);
    assert.ok(Math.abs((point.x - a[0]) * horizontal.z - (point.z - a[2]) * horizontal.x) < 1e-12);
    assert.ok(point.y < chord.y, 'gravity bows every interior point below its chord');
    assert.ok(chord.y - point.y <= line.maxSag + 1e-12);
    const previous = line.points[i - 1], next = line.points[i + 1];
    assert.ok(next.y - 2 * point.y + previous.y > 0, 'catenary curvature remains upward throughout the loaded span');
  }
  assert.ok(line.maxSag > .02 && line.maxSag < .04);
  assert.ok(line.length > line.chordLength && line.length < line.chordLength * 1.001);
});

test('the static curve satisfies a uniform-weight rope force balance', () => {
  const line = tentCatenary([-.8, 2.1, -.6], [1.6, .6, 1.2], { tensionRatio: 2.5 });
  // A loaded rope obeys y'' / sqrt(1 + y'^2) = w/H, independent of x.
  // Check finite differences of positions rather than restating the formula.
  const step = 1e-4, dx = line.horizontalSpan * step;
  for (const t of [.1, .3, .5, .7, .9]) {
    const left = line.curve.getPoint(t - step).y, middle = line.curve.getPoint(t).y, right = line.curve.getPoint(t + step).y;
    const slope = (right - left) / (2 * dx), curvature = (right - 2 * middle + left) / (dx * dx);
    assert.ok(Math.abs(curvature / Math.hypot(1, slope) * line.tensionLength - 1) < 3e-6);
  }
  let measured = 0;
  for (let i = 1; i <= 4000; i++) measured += line.curve.getPoint(i / 4000).distanceTo(line.curve.getPoint((i - 1) / 4000));
  assert.ok(Math.abs(measured - line.length) < 1e-8, 'reported length agrees with independent fine sampling');
});

test('more tension reduces sag and horizontal ties are symmetric', () => {
  const loose = tentCatenary([0, .08, 0], [1.1, .08, 0], { tensionRatio: 8 });
  const taut = tentCatenary([0, .08, 0], [1.1, .08, 0], { tensionRatio: 24 });
  assert.ok(loose.maxSag > taut.maxSag * 2.99 && loose.maxSag < taut.maxSag * 3.01);
  assert.ok(taut.maxSag > .005 && taut.maxSag < .006);
  assert.ok(taut.length < loose.length);
  for (let i = 0; i < taut.points.length; i++) {
    assert.ok(Math.abs(taut.points[i].y - taut.points[taut.points.length - i - 1].y) < 1e-12);
    assert.ok(taut.points[i].y > .016, 'a correctly raised low tie leaves room for its rope radius');
  }
});

test('swapping anchors and uniformly scaling the tie preserve its shape', () => {
  const a = [0, 3.9, -2.7] as const, b = [.7, .25, -4.3] as const;
  const forward = tentCatenary(a, b), reverse = tentCatenary(b, a);
  const scaled = tentCatenary([0, 7.8, -5.4], [1.4, .5, -8.6]);
  for (let i = 0; i < forward.points.length; i++) {
    assert.ok(forward.points[i].distanceTo(reverse.points[reverse.points.length - 1 - i]) < 1e-12);
    assert.ok(forward.points[i].clone().multiplyScalar(2).distanceTo(scaled.points[i]) < 1e-12);
  }
  assert.equal(scaled.maxSag, forward.maxSag * 2);
  assert.equal(scaled.length, forward.length * 2);
});

test('vertical, coincident, extremely short and nearly straight ties stay finite', () => {
  for (const [a, b, ratio] of [
    [[2, 1, 3], [2, 4, 3], 12],
    [[2, 1, 3], [2, 1, 3], 12],
    [[0, 0, 0], [1e-8, 2e-8, 0], 12],
    [[0, 3.9, 0], [1.6, .2, 0], 1e10],
    [[0, 1000, 0], [1e-6, 0, 1e-6], 18],
  ] as const) {
    const line = tentCatenary(a, b, { tensionRatio: ratio });
    assert.deepEqual(line.points[0].toArray(), a); assert.deepEqual(line.points.at(-1)!.toArray(), b);
    assert.ok([...line.points.flatMap(point => point.toArray()), line.length, line.maxSag, line.tensionLength].every(Number.isFinite));
    for (let i = 0; i <= 10; i++) assert.ok(line.curve.getTangent(i / 10).toArray().every(Number.isFinite));
  }
  const vertical = tentCatenary([2, 1, 3], [2, 4, 3]);
  assert.equal(vertical.mode, 'straight'); assert.equal(vertical.maxSag, 0); assert.equal(vertical.length, 3);
  assert.equal(tentCatenaryGeometry([2, 1, 3], [2, 1, 3], .016).getAttribute('position').count, 0);
});

test('rope geometry ends remain centered on the anchors with finite normals and closed caps', () => {
  const a = [0, 3.9, -2.7] as const, b = [.2, .25, -4.3] as const;
  const geometry = tentCatenaryGeometry(a, b, .016, { segments: 16, radialSegments: 6, tensionRatio: 18 });
  const positions = geometry.getAttribute('position'), normals = geometry.getAttribute('normal');
  for (const [ring, expected] of [[0, a], [16, b]] as const) {
    const center = new THREE.Vector3();
    for (let j = 0; j < 6; j++) center.add(new THREE.Vector3().fromBufferAttribute(positions, ring * 7 + j));
    assert.ok(center.divideScalar(6).distanceTo(new THREE.Vector3(...expected)) < 2e-7);
  }
  const edges = new Map<string, number>();
  const key = (i: number) => [positions.getX(i), positions.getY(i), positions.getZ(i)].map(value => value.toFixed(6)).join(',');
  for (let i = 0; i < positions.count; i++) {
    assert.ok([positions.getX(i), positions.getY(i), positions.getZ(i)].every(Number.isFinite));
    assert.ok(Math.abs(new THREE.Vector3().fromBufferAttribute(normals, i).length() - 1) < 1e-6);
  }
  for (let i = 0; i < geometry.index!.count; i += 3) {
    const ids = [geometry.index!.getX(i), geometry.index!.getX(i + 1), geometry.index!.getX(i + 2)];
    for (let j = 0; j < 3; j++) {
      const edge = [key(ids[j]), key(ids[(j + 1) % 3])].sort().join('|'); edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  assert.ok([...edges.values()].every(count => count === 2));
  geometry.dispose();
});
