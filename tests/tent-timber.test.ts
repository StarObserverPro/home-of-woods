import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Resources } from '../src/scene/resources.ts';
import { createTentTimber, tentTimberMaterial } from '../src/scene/tent/timber.ts';
import { auditMeshData } from '../src/scene/cabin/geometry-quality-kit/mesh-topology-audit.js';

test('seeded pole and stake lofts stay closed, outward and attached at both supplied endpoints', () => {
  for (const detail of ['full', 'low'] as const) for (const kind of ['pole', 'stake'] as const) for (const seed of [7, 101, 405, 'rear-ridge']) {
    const from: [number, number, number] = [-2.7, -.1, 2.54];
    const to: [number, number, number] = kind === 'stake' ? [-2.83, .57, 2.48] : [0, 3.94, 2.54];
    const timber = createTentTimber({ from, to, radius: .08, seed, kind, detail });
    assert.equal(auditMeshData(timber.design).ok, true, `${detail}:${kind}:${seed} must be a single watertight solid`);
    assert.ok(timber.sectionAt(0).center.distanceTo(new THREE.Vector3(...from)) < 1e-12);
    assert.ok(timber.sectionAt(1).center.distanceTo(new THREE.Vector3(...to)) < 1e-12);
    const positions = timber.geometry.getAttribute('position'), normals = timber.geometry.getAttribute('normal');
    for (let i = 0; i < positions.count; i++) {
      assert.ok([positions.getX(i), positions.getY(i), positions.getZ(i)].every(Number.isFinite));
      assert.ok(Math.abs(new THREE.Vector3().fromBufferAttribute(normals, i).length() - 1) < 1e-6);
    }
    assert.ok(positions.count / 3 <= (detail === 'low' ? 144 : 320), 'each detail level respects its per-piece budget');
    timber.geometry.dispose();
  }
});

test('a rope seat lies on the actual loft triangles and a stake neck retains the cord below its head', () => {
  for (const detail of ['full', 'low'] as const) {
  const timber = createTentTimber({ from: [2, -.15, -1], to: [2.14, .59, -1.08], radius: .09, seed: 'peg-ne', kind: 'stake', detail });
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), mesh = new THREE.Mesh(timber.geometry, material);
  mesh.updateMatrixWorld(true);
  for (const t of [.365, timber.tieT, .925]) for (const angle of [.11, 1.7, 3.2, 5.9]) {
    const surface = timber.surfaceAt(t, angle), center = timber.sectionAt(t).center;
    const outward = surface.clone().sub(center).normalize();
    const hit = new THREE.Raycaster(surface.clone().addScaledVector(outward, .3), outward.clone().negate()).intersectObject(mesh)[0];
    assert.ok(hit && hit.point.distanceTo(surface) < 1e-6, `surfaceAt(${t}, ${angle}) must touch the emitted mesh`);
    assert.ok(Math.abs(timber.surfaceAt(t, angle, .015).distanceTo(surface) - .015) < 1e-12);
  }
  const centerAtNeck = timber.sectionAt(timber.tieT).center;
  const neck = timber.surfaceAt(timber.tieT, 0).distanceTo(centerAtNeck);
  const head = timber.surfaceAt(.94, 0).distanceTo(timber.sectionAt(.94).center);
  assert.ok(neck < head * .8, 'the tied line is captured below a wider hammer head');
  const aimed = timber.toward(timber.tieT, [10, 4, -1]);
  assert.ok(aimed.x > centerAtNeck.x, 'the outward seat is selected from the direction of the other line endpoint');
  timber.geometry.dispose(); material.dispose();
  }
});

test('wood form and grain are seed-stable, and grain follows a rotated part instead of world axes', () => {
  const a = createTentTimber({ from: [0, 0, 0], to: [0, 5, 0], radius: .08, seed: 'ridge' });
  const repeat = createTentTimber({ from: [0, 0, 0], to: [0, 5, 0], radius: .08, seed: 'ridge' });
  const rotated = createTentTimber({ from: [1, 2, 3], to: [4, 6, 3], radius: .08, seed: 'ridge' });
  const alternate = createTentTimber({ from: [0, 0, 0], to: [0, 5, 0], radius: .08, seed: 'upright' });
  assert.deepEqual(a.geometry.getAttribute('position').array, repeat.geometry.getAttribute('position').array);
  assert.notDeepEqual(a.geometry.getAttribute('position').array, alternate.geometry.getAttribute('position').array);
  for (const name of ['woodCoord', 'woodTone', 'color', 'tentWoodLocal', 'tentWoodKnot'])
    assert.deepEqual(a.geometry.getAttribute(name).array, rotated.geometry.getAttribute(name).array, `${name} belongs to the part`);
  const midpoint = a.sectionAt(.5).center;
  assert.ok(Math.hypot(midpoint.x, midpoint.z) > .006, 'a long pole has a readable growth bend');
  for (const timber of [a, repeat, rotated, alternate]) timber.geometry.dispose();
});

test('near-view poles have a readable bounded bend while the room retains its quieter silhouette', () => {
  for (const seed of ['tent:foot:-1:-1', 'tent:foot:1:1', 'tent:ridge', 101]) {
    const radius = .08, spec = { from: [0, 0, 0] as const, to: [0, 5, 0] as const, radius, seed };
    const full = createTentTimber(spec), low = createTentTimber({ ...spec, detail: 'low' });
    const middle = full.sectionAt(.5).center, quiet = low.sectionAt(.5).center;
    const offset = Math.hypot(middle.x, middle.z) / radius;
    assert.ok(offset >= .8 && offset <= 1.3, `near pole offset ${offset} must remain visible but restrained`);
    assert.ok(Math.hypot(quiet.x, quiet.z) < Math.hypot(middle.x, middle.z));
    assert.equal(full.geometry.userData.timber.triangles, 280, 'shape refinement does not add triangles');
    assert.equal(low.geometry.userData.timber.triangles, 128);
    full.geometry.dispose(); low.geometry.dispose();
  }
});

test('the shared timber material has no image allocation and its owner releases it once', () => {
  const owner = new Resources(), material = tentTimberMaterial(owner);
  assert.equal(tentTimberMaterial(owner), material);
  assert.equal(material.userData.proceduralWood, true);
  assert.equal(material.vertexColors, true);
  assert.equal(material.map, null); assert.equal(material.normalMap, null);
  let disposed = 0; material.addEventListener('dispose', () => disposed++);
  owner.dispose(); owner.dispose();
  assert.equal(disposed, 1); assert.equal(owner.stats().extras, 0);
  assert.throws(() => tentTimberMaterial(owner), /destroyed/);
});
