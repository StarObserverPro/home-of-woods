import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createSurfaceViewDemand} from '../src/scene/surface-view-demand.ts';

function cameraAt(x: number, z: number, targetX: number, targetZ: number) {
  const camera = new THREE.PerspectiveCamera(40, 1.5, .1, 2000);
  camera.position.set(x, 2, z); camera.lookAt(targetX, 0, targetZ); camera.updateMatrixWorld();
  return camera;
}

test('long water bounds reject a close view facing away despite its enclosing sphere', () => {
  const geometry = new THREE.PlaneGeometry(6, 1000, 1, 100).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry), demand = createSurfaceViewDemand([mesh]);
  const camera = cameraAt(10, 0, 30, 0);
  geometry.computeBoundingSphere(); mesh.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  assert.equal(frustum.intersectsObject(mesh), true, 'the old all-river sphere is a false positive');
  assert.equal(demand.visibleFrom(camera), false, 'no river section occupies this view');
  camera.lookAt(0, 0, 0);
  assert.equal(demand.visibleFrom(camera), true, 'turning toward the actual water restores demand immediately');
  geometry.dispose();
});

test('water bounds preserve crossing triangles, transformed reaches and narrow view edges', () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-4, 0, -120, 4, 0, 120, 4, 0, -120], 3));
  const mesh = new THREE.Mesh(geometry), parent = new THREE.Group(); parent.add(mesh);
  parent.position.set(60, 0, -20); parent.rotation.y = .6;
  const demand = createSurfaceViewDemand([mesh]);
  const camera = cameraAt(60, -10, 60, -20);
  assert.equal(demand.visibleFrom(camera), true, 'triangles crossing many bins retain their full extents');
  parent.visible = false;
  assert.equal(demand.visibleFrom(camera), false, 'hidden parents do not create reflection demand');
  parent.visible = true; mesh.layers.set(2);
  assert.equal(demand.visibleFrom(camera), false);
  camera.layers.enable(2);
  assert.equal(demand.visibleFrom(camera), true);
  parent.position.x += 5000;
  assert.equal(demand.visibleFrom(camera), false, 'world transform changes refresh bounds without reconstruction');
  geometry.dispose();
});
