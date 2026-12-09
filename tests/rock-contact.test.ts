import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Resources} from '../src/scene/resources.ts';
import {createRockContactAtlas} from '../src/scene/rock-contact.ts';

function stone(owner: Resources, geometry: THREE.BufferGeometry, count = 1) {
  const mesh = owner.own(new THREE.InstancedMesh(geometry, owner.own(new THREE.MeshBasicMaterial()), count));
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, matrix.makeTranslation(i * 3, 0, 0));
  return mesh;
}

test('relative half-float contact heights retain centimetre accuracy on an elevated slope', t => {
  const owner = new Resources(); t.after(() => owner.dispose());
  const mesh = stone(owner, owner.own(new THREE.IcosahedronGeometry(1, 1)));
  mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(1200, 5000, -680));
  const heightAt = (x: number, z: number) => 5000 + .17 + (x - 1200) * .31 - (z + 680) * .19;
  const atlas = createRockContactAtlas(owner, [{mesh, heightAt}]), binding = atlas.getBinding(mesh)!;
  assert.equal(atlas.stats().accepted, 1);
  assert.equal(atlas.texture.type, THREE.HalfFloatType);
  assert.equal(atlas.texture.minFilter, THREE.LinearFilter);
  assert.equal(atlas.texture.generateMipmaps, false);
  for (let iz = 0; iz < 9; iz++) for (let ix = 0; ix < 9; ix++) {
    const x = 1199.2 + ix * .2, z = -680.8 + iz * .2;
    const sampled = binding.sample(0, x, z);
    assert.notEqual(sampled, null);
    assert.ok(Math.abs(sampled! - heightAt(x, z)) < .001, 'absolute altitude must not consume the half-float precision');
  }
  assert.ok(Array.from(atlas.texture.image.data as Uint16Array).every(n => Math.abs(THREE.DataUtils.fromHalfFloat(n)) < 2));
});

test('a terrain crease selects a finer local tile and survives independent dense contact samples', t => {
  const owner = new Resources(); t.after(() => owner.dispose());
  const mesh = stone(owner, owner.own(new THREE.BoxGeometry(2, .4, 2)));
  const heightAt = (x: number, z: number) => Math.abs(x - .137) * 1.1 + z * .025;
  const atlas = createRockContactAtlas(owner, [{mesh, heightAt}]), binding = atlas.getBinding(mesh)!;
  assert.equal(atlas.stats().accepted, 1);
  const resolution = Math.round(binding.tile.getZ(0) * atlas.size[0] + 1);
  assert.ok(resolution > 5, 'the crease must not silently keep the coarse tile');
  let maximumError = 0, checked = 0;
  for (let ix = 0; ix <= 171; ix++) for (let iz = 0; iz <= 12; iz++) {
    const x = -1 + ix / 171 * 2, z = -.97 + iz / 12 * 1.94, exact = heightAt(x, z);
    if (.2 - exact < -.04 || .2 - exact > .32) continue;
    maximumError = Math.max(maximumError, Math.abs(binding.sample(0, x, z)! - exact)); checked++;
  }
  assert.ok(checked > 100);
  assert.ok(maximumError <= .02, `independent crease error ${maximumError}`);
});

test('unsupported cliff and airborne contacts disable tint instead of extending a false ground band', t => {
  const owner = new Resources(); t.after(() => owner.dispose());
  const geometry = owner.own(new THREE.BoxGeometry(2, .4, 2));
  const cliff = stone(owner, geometry), airborne = stone(owner, geometry);
  const atlas = createRockContactAtlas(owner, [
    {mesh: cliff, heightAt: (x: number) => x < 1 / 3 + .0001 ? 0 : -10},
    {mesh: airborne, heightAt: () => -10},
  ]);
  assert.equal(atlas.stats().accepted, 0);
  assert.equal(atlas.stats().rejected.accuracy, 1);
  assert.equal(atlas.stats().rejected['no-contact'], 1);
  assert.ok(atlas.stats().guardProbes > 0, 'above-band probes guard against falsely raised dirt');
  for (const mesh of [cliff, airborne]) {
    const binding = atlas.getBinding(mesh)!;
    assert.equal(binding.tile.getZ(0), -1);
    assert.ok(Array.from(binding.bounds.array).every(Number.isFinite));
    assert.equal(binding.sample(0, 0, 0), null);
  }
});

test('visible-prefix remapping preserves immutable source rows and atlas disposal releases each owned resource once', () => {
  const owner = new Resources(), original = owner.own(new THREE.IcosahedronGeometry(.4, 1));
  const mesh = stone(owner, original, 3), matrices = Array.from(mesh.instanceMatrix.array);
  const atlas = createRockContactAtlas(owner, [{mesh, heightAt: (x: number) => x * .01}]);
  const binding = atlas.getBinding(mesh)!, bounds = Array.from(binding.bounds.array), tiles = Array.from(binding.tile.array);
  assert.notEqual(mesh.geometry, original);
  assert.equal(original.hasAttribute('rockContactBounds'), false, 'a cached prototype must not acquire instance-specific attributes');
  binding.reorder([2, 0, 1]);
  assert.deepEqual(Array.from(binding.bounds.array.slice(0, 4)), bounds.slice(8, 12));
  assert.deepEqual(Array.from(binding.tile.array.slice(4, 8)), tiles.slice(0, 4));
  binding.reorder([1, 2, 0]);
  assert.deepEqual(Array.from(binding.bounds.array.slice(0, 4)), bounds.slice(4, 8), 'source identity survives earlier compaction');
  const version = binding.bounds.version; binding.reorder([1, 2, 0]);
  assert.equal(binding.bounds.version, version, 'an unchanged visible prefix does not upload again');
  binding.reset();
  assert.deepEqual(Array.from(binding.bounds.array), bounds);
  assert.deepEqual(Array.from(binding.tile.array), tiles);
  assert.deepEqual(Array.from(mesh.instanceMatrix.array), matrices, 'contact remapping does not move gameplay stones');
  let textureDisposals = 0, cloneDisposals = 0, originalDisposals = 0;
  atlas.texture.addEventListener('dispose', () => textureDisposals++);
  binding.geometry.addEventListener('dispose', () => cloneDisposals++);
  original.addEventListener('dispose', () => originalDisposals++);
  atlas.dispose(); atlas.dispose();
  assert.equal(mesh.geometry, original);
  assert.equal(originalDisposals, 0);
  owner.dispose(); owner.dispose();
  assert.deepEqual([textureDisposals, cloneDisposals, originalDisposals], [1, 1, 1]);
  assert.equal(atlas.stats().disposed, true);
});
