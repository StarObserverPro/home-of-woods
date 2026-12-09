import * as THREE from 'three';

type TubeOptions = {
  sides: number;
  flatten?: number;
  indent?: (angle: number, height: number) => number;
};

/** Rounded section rings stay on the authored woody path. Caps have their own
 * normals, and the duplicated UV seam shares the same surface normal. */
function tube(points: THREE.Vector3[], radii: number[], options: TubeOptions) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const sides = options.sides, stride = sides + 1;
  let distance = 0;
  const direction = points[1].clone().sub(points[0]).normalize();
  let across = Math.abs(direction.y) > .85 ? new THREE.Vector3(1, 0, 0)
    : new THREE.Vector3(-direction.z, 0, direction.x).normalize();
  for (let ring = 0; ring < points.length; ring++) {
    const centre = points[ring];
    if (ring) distance += centre.distanceTo(points[ring - 1]);
    const tangent = points[Math.min(ring + 1, points.length - 1)].clone()
      .sub(points[Math.max(ring - 1, 0)]).normalize();
    across.addScaledVector(tangent, -across.dot(tangent)).normalize();
    const rise = across.clone().cross(tangent).normalize();
    for (let side = 0; side <= sides; side++) {
      const angle = side / sides * Math.PI * 2;
      const radius = radii[ring] * (1 - (options.indent?.(angle, centre.y) ?? 0));
      const vertex = centre.clone().addScaledVector(across, Math.cos(angle) * radius)
        .addScaledVector(rise, Math.sin(angle) * radius * (options.flatten ?? 1));
      positions.push(...vertex.toArray());
      uvs.push(side / sides * Math.max(1, radii[0] * Math.PI * 2 / 1.8), distance / 2);
    }
  }
  for (let ring = 0; ring < points.length - 1; ring++) for (let side = 0; side < sides; side++) {
    const a = ring * stride + side, b = a + 1, c = a + stride, d = c + 1;
    indices.push(a, c, b, b, c, d);
  }
  for (const end of [0, points.length - 1]) {
    const cap = positions.length / 3, first = end * stride;
    for (let side = 0; side < sides; side++) {
      positions.push(...positions.slice((first + side) * 3, (first + side) * 3 + 3));
      uvs.push(.5 + Math.cos(side / sides * Math.PI * 2) * .5,
        .5 + Math.sin(side / sides * Math.PI * 2) * .5);
    }
    for (let side = 1; side < sides - 1; side++) {
      if (end === 0) indices.push(cap, cap + side, cap + side + 1);
      else indices.push(cap, cap + side + 1, cap + side);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal'), normal = new THREE.Vector3();
  for (let ring = 0; ring < points.length; ring++) {
    const a = ring * stride, b = a + sides;
    normal.fromBufferAttribute(normals, a).add(new THREE.Vector3().fromBufferAttribute(normals, b)).normalize();
    normals.setXYZ(a, normal.x, normal.y, normal.z);normals.setXYZ(b, normal.x, normal.y, normal.z);
  }
  return geometry;
}

/** The extra rings live only in the first few metres. Broad, shallow pinches
 * reduce the original radius rather than enlarging the collision envelope. */
export function clayTrunk(points: THREE.Vector3[], radii: number[], seed: number) {
  const sections: THREE.Vector3[] = [], widths: number[] = [];
  const heights = [.45, 1.05, 1.55, 2.7, 4.1, 5.7];
  for (let ring = 0; ring < points.length - 1; ring++) {
    const a = points[ring], b = points[ring + 1];
    sections.push(a);widths.push(radii[ring]);
    for (const height of heights) if (height > a.y + 1e-4 && height < b.y - 1e-4) {
      const t = (height - a.y) / (b.y - a.y);
      sections.push(a.clone().lerp(b, t));widths.push(THREE.MathUtils.lerp(radii[ring], radii[ring + 1], t));
    }
  }
  sections.push(points.at(-1)!);widths.push(radii.at(-1)!);
  const phase = (seed % 997) * .031;
  return tube(sections, widths, {sides: 12, indent: (angle, y) => {
    const envelope = THREE.MathUtils.smoothstep(y, -.15, .45) * (1 - THREE.MathUtils.smoothstep(y, 3.8, 6.8));
    const crease = .5 + .5 * Math.cos(angle * 5 + phase + .22 * Math.sin(y * .73 + phase));
    return .055 * crease * crease * envelope;
  }});
}

/** A root is broad across its path and gently flattened vertically, while its
 * first ring remains embedded in the stem and its last ring stays buried. */
export function clayRoot(points: THREE.Vector3[], radii: number[]) {
  return tube(points, radii, {sides: 8, flatten: .72});
}

/** A short collar in a real low branch preserves both ends and its original
 * centreline. There are no unattached decorative twigs or additional draws. */
export function clayLowBranch(points: THREE.Vector3[], radii: number[]) {
  const collar = points[0].clone().lerp(points[1], .22);
  const width = THREE.MathUtils.lerp(radii[0], radii[1], .22);
  return tube([points[0], collar, ...points.slice(1)], [radii[0], width, ...radii.slice(1)], {sides: 6});
}
