import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { selectEntryShaders } from '../src/scene/entry-shader-warmup.ts';

test('entry compilation follows visible parents, camera layers and aggregate instance bounds without reparenting', () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, .1, 100);
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const front = new THREE.Mesh(geometry, material); front.position.z = -5;
  const behind = front.clone(); behind.position.z = 5;
  const hidden = new THREE.Group(), hiddenChild = front.clone(); hidden.visible = false; hidden.add(hiddenChild);
  const otherLayer = front.clone(); otherLayer.layers.set(1);
  const empty = new THREE.InstancedMesh(geometry, material, 1); empty.count = 0;
  const instances = new THREE.InstancedMesh(geometry, material, 1);
  instances.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, -10));
  scene.add(front, behind, hidden, otherLayer, empty, instances);
  const children = [...scene.children], selected = selectEntryShaders(scene, camera);
  assert.deepEqual(selected.objects, [front, instances]);
  const compiled: THREE.Object3D[] = []; selected.root.traverse(object => compiled.push(object));
  assert.deepEqual(compiled, [selected.root, front, instances]);
  assert.deepEqual(scene.children, children); assert.equal(front.parent, scene); assert.equal(hiddenChild.parent, hidden);
  assert.equal(selected.stats.materials, 1);
  geometry.dispose(); material.dispose();
});

test('reflection warmup includes mirrored scenery and excludes the mirror itself and submerged objects', () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 1, .1, 100);
  camera.position.set(0, 5, 10); camera.lookAt(0, 0, 0);
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const tree = new THREE.Mesh(geometry, material); tree.position.set(0, 5, -5);
  const underwater = tree.clone(); underwater.position.y = -5;
  const water = tree.clone(); water.position.set(0, 0, 0);
  scene.add(tree, underwater, water);
  const selected = selectEntryShaders(scene, camera, { mirrorY: 0, exclude: [water], guard: 0 });
  assert.ok(selected.objects.includes(tree));
  assert.ok(!selected.objects.includes(underwater));
  assert.ok(!selected.objects.includes(water));
  assert.equal(tree.parent, scene);
  geometry.dispose(); material.dispose();
});
