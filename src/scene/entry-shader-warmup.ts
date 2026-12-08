import * as THREE from 'three';

type DrawObject = THREE.Mesh | THREE.Points | THREE.Line | THREE.Sprite;
export type EntryShaderSelection = {
  root: THREE.Object3D;
  objects: readonly DrawObject[];
  stats: { candidates: number; visibleCandidates: number; selected: number; materials: number; mirrored: boolean };
};

/**
 * WebGLRenderer.compile traverses hidden and out-of-frustum meshes as well.
 * Give it the actual first-view draw objects, while targetScene still supplies
 * the real lights, fog and environment. No meshes are moved or cloned.
 */
export function selectEntryShaders(scene: THREE.Object3D, camera: THREE.Camera,
  options: { mirrorY?: number; exclude?: readonly THREE.Object3D[]; guard?: number } = {}): EntryShaderSelection {
  scene.updateMatrixWorld(true);
  camera.updateWorldMatrix(true, false);
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
  const sphere = new THREE.Sphere(), objects: DrawObject[] = [], materials = new Set<THREE.Material>();
  const mirrored = Number.isFinite(options.mirrorY), guard = Math.max(0, options.guard ?? .5);
  let candidates = 0, visibleCandidates = 0;
  scene.traverse(object => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line || object instanceof THREE.Sprite) candidates++;
  });
  scene.traverseVisible(object => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line || object instanceof THREE.Sprite)) return;
    visibleCandidates++;
    if (!object.layers.test(camera.layers)) return;
    for (let parent: THREE.Object3D | null = object; parent; parent = parent.parent)
      if (options.exclude?.includes(parent)) return;
    const usedMaterials = Array.isArray(object.material) ? object.material : [object.material];
    if (!usedMaterials.some(material => material.visible)) return;
    if (object instanceof THREE.InstancedMesh && object.count === 0) return;
    if (!(object instanceof THREE.Sprite) && object.geometry.drawRange.count === 0) return;
    if (object.frustumCulled) {
      if (object instanceof THREE.Sprite) sphere.set(new THREE.Vector3(), Math.SQRT1_2).applyMatrix4(object.matrixWorld);
      else {
        // Instanced and skinned meshes own aggregate/deformed bounds; a base
        // geometry sphere would miss distant instances or an animated body.
        if (object instanceof THREE.InstancedMesh || object instanceof THREE.SkinnedMesh) {
          if (object.boundingSphere === null) object.computeBoundingSphere();
          sphere.copy(object.boundingSphere!);
        } else {
          if (object.geometry.boundingSphere === null) object.geometry.computeBoundingSphere();
          sphere.copy(object.geometry.boundingSphere!);
        }
        sphere.applyMatrix4(object.matrixWorld);
      }
      sphere.radius += guard;
      if (mirrored) {
        if (sphere.center.y + sphere.radius < options.mirrorY!) return;
        sphere.center.y = 2 * options.mirrorY! - sphere.center.y;
      }
      if (!frustum.intersectsSphere(sphere)) return;
    }
    objects.push(object);
    usedMaterials.forEach(material => { if (material.visible) materials.add(material); });
  });
  const root = new THREE.Object3D();
  root.name = mirrored ? 'entry-reflection-programs' : 'entry-visible-programs';
  // Compile consumes a traversal only. Keep original object identity (skinning,
  // instancing and morph attributes) and original parents throughout the await.
  root.traverse = callback => { callback(root); objects.forEach(callback); };
  root.traverseVisible = root.traverse;
  return { root, objects, stats: { candidates, visibleCandidates, selected: objects.length, materials: materials.size, mirrored } };
}

export function entryViewSees(scene: THREE.Object3D, camera: THREE.Camera): boolean {
  return selectEntryShaders(scene, camera, { guard: 0 }).objects.length > 0;
}
