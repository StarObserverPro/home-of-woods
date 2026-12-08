import * as THREE from 'three';

/** A bounded, asymmetric broken boulder, retaining broad faces and a recessed underside. */
export function fieldRockGeometry() {
  const geometry = new THREE.IcosahedronGeometry(1, 1), position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const shoulder = 1 + .09 * Math.sin(x * 5.7 + z * 3.1) + .06 * Math.sin(y * 7.3 - z * 4.2);
    position.setXYZ(i, x * shoulder + y * .08, Math.max(-.62, y * shoulder), z * shoulder - x * .09);
  }
  geometry.computeVertexNormals(); geometry.computeBoundingSphere(); return geometry;
}

const up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3(), spin = new THREE.Quaternion();
/** Decorative stones share the contact sampler; an embedded base prevents a visible floating rim. */
export function placeFieldRock(object: THREE.Object3D, x: number, z: number, scale: number, yaw: number, heightAt: (x: number,z: number) => number) {
  const radius = Math.max(.25, scale * .45);
  normal.set(-(heightAt(x + radius,z) - heightAt(x - radius,z)) / (radius * 2), 1,
    -(heightAt(x,z + radius) - heightAt(x,z - radius)) / (radius * 2)).normalize();
  // Boulders follow their supporting slope without turning a steep face into a sideways spike.
  normal.lerp(up, .22).normalize();
  object.quaternion.setFromUnitVectors(up,normal).multiply(spin.setFromAxisAngle(up,yaw));
  object.position.set(x,heightAt(x,z) - scale * .12,z);
  object.scale.set(scale,scale * .65,scale * .82); object.updateMatrix();
}
