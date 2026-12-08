import * as THREE from 'three';

/** A long river's enclosing sphere can intersect a close camera while every
 * water triangle is behind it. Keep conservative spatial bounds for demand
 * planning without changing the authoritative mesh, shoreline or draw order. */
export function createSurfaceViewDemand(meshes: readonly THREE.Mesh[], cellSize = 24) {
  const point = new THREE.Vector3(), triangle = new THREE.Box3();
  const entries = meshes.map(mesh => {
    const geometry = mesh.geometry, position = geometry.getAttribute('position'), index = geometry.index;
    const length = index?.count ?? position.count;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new THREE.Vector3());
    const axis: 'x' | 'y' | 'z' = size.x > size.y && size.x > size.z ? 'x' : size.y > size.z ? 'y' : 'z';
    const bounds = new Map<number, THREE.Box3>();
    for (let i = 0; i + 2 < length; i += 3) {
      triangle.makeEmpty();
      for (let j = 0; j < 3; j++) triangle.expandByPoint(point.fromBufferAttribute(position, index ? index.getX(i + j) : i + j));
      const key = Math.floor((triangle.min[axis] + triangle.max[axis]) / (2 * cellSize));
      const box = bounds.get(key);
      if (box) box.union(triangle); else bounds.set(key, triangle.clone());
    }
    return {mesh, bounds: [...bounds.values()]};
  });
  const projection = new THREE.Matrix4(), frustum = new THREE.Frustum(), box = new THREE.Box3();
  return {
    visibleFrom(camera: THREE.Camera, margin = .12) {
      camera.updateWorldMatrix(true, false);
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
      for (const {mesh, bounds} of entries) {
        let visible = true;
        for (let root: THREE.Object3D | null = mesh; root; root = root.parent) if (!root.visible) { visible = false; break; }
        if (!visible || !mesh.layers.test(camera.layers)) continue;
        mesh.updateWorldMatrix(true, false);
        for (const local of bounds) {
          // Padding covers the bounded vertex-wave displacement and edge drift.
          box.copy(local).applyMatrix4(mesh.matrixWorld).expandByScalar(margin);
          if (frustum.intersectsBox(box)) return true;
        }
      }
      return false;
    },
    bounds: entries.reduce((count, entry) => count + entry.bounds.length, 0),
  };
}
