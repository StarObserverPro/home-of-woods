import * as THREE from 'three';
import type {Resources} from './resources.ts';

type Point = readonly [number, number, number];
type ProfilePoint = readonly [radius: number, height: number, paint?: string];
const TAU = Math.PI * 2;

function geometry(positions: number[], indices: number[]) {
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  result.setIndex(indices);
  result.computeVertexNormals();
  result.computeBoundingBox();
  return result;
}

/** Turn a section ordered from the base axis, around the wall, back to the inner floor axis. */
export function turnSapProfile(profile: readonly ProfilePoint[], sides = 24, depth = 1, closed = false) {
  const positions: number[] = [], indices: number[] = [], colors: number[] = [];
  const rings = profile.map(([radius, y, paint]) => {
    const color = new THREE.Color(paint ?? '#ffffff');
    const count = radius ? sides : 1;
    return Array.from({length: count}, (_, side) => {
      const a = side / sides * TAU, index = positions.length / 3;
      positions.push(radius * Math.cos(a), y, radius * Math.sin(a) * depth);
      const variation = 1 - .07 * (.5 + .5 * Math.sin(a * 4.1 + y * 19));
      colors.push(color.r * variation, color.g * variation, color.b * variation);
      return index;
    });
  });
  for (let row = 1; row < rings.length + Number(closed); row++) {
    const below = rings[row - 1], above = rings[row % rings.length];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const a = below[i % below.length], b = above[i % above.length];
      const c = above[j % above.length], d = below[j % below.length];
      if (b !== c) indices.push(a, b, c);
      if (a !== d) indices.push(a, c, d);
    }
  }
  const result = geometry(positions, indices);
  result.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return result;
}

/** Closed metal bend with optional open bore. The inner and outer skins share both annular rims. */
export function sweepSapTube(points: readonly Point[], radius: number, bore = 0, segments = 16, sides = 10) {
  const path = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
  const frames = path.computeFrenetFrames(segments, false);
  const positions: number[] = [], indices: number[] = [];
  const ringCount = segments + 1, inner = ringCount * sides;
  function skin(r: number, base: number, invert: boolean) {
    for (let row = 0; row < ringCount; row++) {
      const center = path.getPointAt(row / segments), n = frames.normals[row], b = frames.binormals[row];
      for (let i = 0; i < sides; i++) {
        const a = i / sides * TAU;
        const position = center.clone().addScaledVector(n, -r * Math.cos(a)).addScaledVector(b, r * Math.sin(a));
        positions.push(position.x, position.y, position.z);
        if (!row) continue;
        const j = (i + 1) % sides, now = base + row * sides, previous = now - sides;
        const u = previous + i, v = now + i, w = now + j, x = previous + j;
        indices.push(...(invert ? [u, x, v, v, x, w] : [u, v, x, v, w, x]));
      }
    }
  }
  skin(radius, 0, false);
  if (bore) skin(bore, inner, true);
  const end = segments * sides;
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    if (bore) {
      indices.push(i, j, inner + i, j, inner + j, inner + i);
      indices.push(end + i, inner + end + i, end + j, end + j, inner + end + i, inner + end + j);
    } else if (i > 0 && i < sides - 1) {
      indices.push(0, i, i + 1, end, end + i + 1, end + i);
    }
  }
  return geometry(positions, indices);
}

export function sapMesh<M extends THREE.Material>(parent: THREE.Object3D, name: string, shape: THREE.BufferGeometry, material: M, at: Point = [0, 0, 0]) {
  const mesh = new THREE.Mesh(shape, material);
  mesh.name = name;
  mesh.position.set(...at);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function sapAnchor(parent: THREE.Object3D, name: string, at: Point) {
  const anchor = new THREE.Object3D();
  anchor.name = name;
  anchor.position.set(...at);
  parent.add(anchor);
  return anchor;
}

const paintedFinishes = new WeakMap<Resources, Map<number, THREE.MeshStandardMaterial>>();
export function sapPaintedMetal(resources: Resources, roughness: number, metalness: number) {
  let finishes = paintedFinishes.get(resources);
  if (!finishes) paintedFinishes.set(resources, finishes = new Map());
  const key = roughness + metalness * 10;
  let material = finishes.get(key);
  if (!material) {
    material = resources.own(new THREE.MeshStandardMaterial({roughness, metalness, vertexColors: true}));
    finishes.set(key, material);
  }
  return material;
}
