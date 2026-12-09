import * as THREE from 'three';

/**
 * One closed, softly folded clay leaf for the existing litter instance batch.
 * Its footprint fits the original [-.6,.6] × [-1,1] template. The caller still
 * owns placement, ground support, host lifetime, material and resource disposal.
 */
export function createClayLitterGeometry() {
  const positions: number[] = [], indices: number[] = [];
  const sides = 5, sections = [[.15, .54], [.48, 1], [.84, .43]];
  const centre = (t: number) => new THREE.Vector3(
    Math.sin(t * Math.PI) * .035,
    .07 + .12 * t * t + Math.sin(t * Math.PI) * .055,
    2 * t - 1,
  );
  positions.push(...centre(0).toArray());
  for (const [t, spread] of sections) {
    const p = centre(t);
    const thickness = .065 + Math.sin(t * Math.PI) * .025;
    for (let side = 0; side < sides; side++) {
      const a = Math.PI / 10 + side * Math.PI * 2 / sides;
      positions.push(p.x + Math.cos(a) * .565 * spread,
        p.y + Math.sin(a) * thickness,
        p.z + Math.cos(a) * .025 * Math.sin(t * Math.PI));
    }
  }
  const tip = positions.length / 3;
  positions.push(...centre(1).toArray());
  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides;
    indices.push(0, 1 + next, 1 + side);
    for (let ring = 0; ring < sections.length - 1; ring++) {
      const a = 1 + ring * sides + side, b = 1 + ring * sides + next;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
    const last = 1 + (sections.length - 1) * sides;
    indices.push(last + side, last + next, tip);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'closed-clay-litter';
  return geometry;
}
