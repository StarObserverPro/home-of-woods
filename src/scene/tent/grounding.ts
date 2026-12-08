import * as THREE from 'three';
import { TENT_SHAPE as S, TENT_JOINERY as J } from '../../content/tent.ts';

/** Heights in the building's Y-up local frame. The world remains the only
 * terrain owner; the tent never flattens or invents a second ground surface. */
export type TentGround = (x: number, z: number) => number;

export function tentLocalGround(worldHeightAt: TentGround, placement: {
  x: number; y: number; z: number; scale: number; yaw?: number;
}): TentGround {
  const { x, y, z, scale, yaw = 0 } = placement;
  if (![x, y, z, scale, yaw].every(Number.isFinite) || scale <= 0) throw new Error('Invalid tent placement');
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (lx, lz) => {
    const height = (worldHeightAt(x + scale * (c * lx + s * lz), z + scale * (-s * lx + c * lz)) - y) / scale;
    if (!Number.isFinite(height)) throw new Error('Non-finite terrain height under tent');
    return height;
  };
}

export const tentHemHeight = (ground: TentGround | undefined, x: number, z: number) =>
  ground ? ground(x, z) + J.hemClearance : S.hemY;

/** Thin, closed groundsheet. Both faces sample the same visible terrain instead
 * of leaving a rigid rounded slab suspended at the old centre datum. */
export function tentGroundsheetGeometry(ground: TentGround) {
  const nx = S.widthSegments, nz = S.lengthSegments, count = (nx + 1) * (nz + 1);
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let layer = 0; layer < 2; layer++) for (let iz = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++) {
    const x = (ix / nx * 2 - 1) * S.halfWidth, z = (iz / nz * 2 - 1) * S.halfDepth;
    positions.push(x, ground(x, z) + J.sheetClearance + (layer === 0 ? J.sheetThickness : 0), z);
    uvs.push(ix / nx, iz / nz);
  }
  for (let layer = 0; layer < 2; layer++) for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const a = layer * count + iz * (nx + 1) + ix, b = a + 1, c = a + nx + 1, d = c + 1;
    if (layer === 0) indices.push(a, c, b, b, c, d);
    else indices.push(a, b, c, b, d, c);
  }
  const perimeter = [
    ...Array.from({ length: nx }, (_, i) => i),
    ...Array.from({ length: nz }, (_, i) => i * (nx + 1) + nx),
    ...Array.from({ length: nx }, (_, i) => nz * (nx + 1) + nx - i),
    ...Array.from({ length: nz }, (_, i) => (nz - i) * (nx + 1)),
  ];
  for (let i = 0; i < perimeter.length; i++) {
    const a = perimeter[i], b = perimeter[(i + 1) % perimeter.length];
    indices.push(a, b, a + count, b, b + count, a + count);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  geometry.computeBoundingBox(); geometry.computeBoundingSphere(); return geometry;
}
