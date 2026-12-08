import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {groundDetailData} from '../src/scene/ground-detail-texture.ts';
import {createClayLitterGeometry} from '../src/scene/clay-floor-geometry.ts';

test('soft ground keeps the admitted rock field unchanged for default and alternate inputs', () => {
  // G is also consumed by the independent close-rock and rock-contact work.
  // These digests were taken from the actual PR #73 base, before the clay edit.
  for (const [size, seed, expected] of [
    [256, 73129, 'c877fef8b3af368773fad853e7282d9ba4b767cabd437b3b3e57a283e1e27391'],
    [128, 9817, 'cef1f3d28e0c72b445f03321b55486d302ce30c20696c814cc7ba697a6db3ce4'],
  ] as const) {
    const data = groundDetailData(size, seed);
    const stone = Uint8Array.from({length: size * size}, (_, i) => data[i * 4 + 1]);
    assert.equal(createHash('sha256').update(stone).digest('hex'), expected);
  }
});

test('clay litter has a closed, outward, finite shell inside the existing footprint', t => {
  const geometry = createClayLitterGeometry();
  t.after(() => geometry.dispose());
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  const indices = geometry.index!;
  assert.ok(indices.count / 3 <= 30, 'near litter stays within its shared understory budget');
  const bounds = geometry.boundingBox!;
  assert.ok(bounds.min.x >= -.6 && bounds.max.x <= .6);
  assert.ok(bounds.min.z >= -1 && bounds.max.z <= 1);
  assert.ok(bounds.max.y - bounds.min.y > .12 && bounds.max.y <= .3, 'the leaf has restrained physical thickness');
  const edges = new Map<string, {count: number; direction: number}>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), cross = new THREE.Vector3();
  let volume = 0;
  for (let i = 0; i < position.count; i++) {
    a.fromBufferAttribute(position, i); b.fromBufferAttribute(normal, i);
    assert.ok([...a.toArray(), ...b.toArray()].every(Number.isFinite));
    assert.ok(Math.abs(b.length() - 1) < 1e-5);
  }
  for (let i = 0; i < indices.count; i += 3) {
    const ids = [indices.getX(i), indices.getX(i + 1), indices.getX(i + 2)];
    a.fromBufferAttribute(position, ids[0]); b.fromBufferAttribute(position, ids[1]); c.fromBufferAttribute(position, ids[2]);
    cross.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a));
    assert.ok(cross.lengthSq() > 1e-12, 'no zero-area cap or side triangles');
    volume += a.dot(cross.crossVectors(b, c)) / 6;
    for (let edge = 0; edge < 3; edge++) {
      const from = ids[edge], to = ids[(edge + 1) % 3], key = `${Math.min(from, to)}:${Math.max(from, to)}`;
      const record = edges.get(key) ?? {count: 0, direction: 0};
      record.count++; record.direction += from < to ? 1 : -1; edges.set(key, record);
    }
  }
  assert.ok(volume > 0, 'the closed shell faces outward');
  for (const edge of edges.values()) {
    assert.equal(edge.count, 2, 'each edge has two incident triangles');
    assert.equal(edge.direction, 0, 'adjacent triangles have matching outward winding');
  }
});
