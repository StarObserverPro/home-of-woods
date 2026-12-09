import { IcosahedronGeometry, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import { cleanMesh, toGeometry } from './cabin/geometry-quality-kit/procedural-mesh.js';
import type { MeshData } from './cabin/geometry-quality-kit/procedural-mesh.js';

export type RockKind = 'field' | 'talus' | 'river';
export type RockQuality = 'near' | 'far' | 'horizon';

type Vec3 = [number, number, number];
type Cut = { normal: Vec3; distance: number; rounding: number };
type RockShape = { axes: Vec3; exponent: number; shoulder: number; creaseAngle: number; cuts: Cut[] };
type RockMesh = MeshData & {
  frame: 'y-up';
  shading: { mode: 'smooth'; angle: number };
  colors: number[][];
};

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const roundedMin = (a: number, b: number, width: number) => {
  const h = Math.max(0, width - Math.abs(a - b)) / width;
  return Math.min(a, b) - h * h * width * .25;
};

/** Planes define fracture faces; the blend width describes weathering at their rims. */
function cut(x: number, y: number, z: number, distance: number, rounding: number): Cut {
  const length = Math.hypot(x, y, z);
  return { normal: [x / length, y / length, z / length], distance, rounding };
}

function shapeFor(kind: RockKind, variant: number): RockShape {
  const p = variant - 1;
  if (kind === 'talus') return {
    axes: [1.04, .67, .79 + p * .055], exponent: 3.6, shoulder: .055, creaseAngle: 23,
    cuts: [
      cut(.12 + p * .08, 1, -.21, .49 + p * .025, .035),
      cut(-.08, -1, .1, .49, .04),
      cut(.84, .29, .43 + p * .09, .73, .045),
      cut(-.75, .39 + p * .07, -.62, .72, .035),
      cut(.19, -.12, -1, .66 - p * .035, .045),
    ],
  };
  if (kind === 'river') return {
    axes: [.98 + p * .035, .74, .81 - p * .035], exponent: 2.25, shoulder: .035, creaseAngle: 48,
    cuts: [
      cut(-.08, -1, .12, .57, .19),
      cut(.26, 1, -.17 + p * .07, .67, .17),
      cut(.89, .13, -.39, .86 - p * .035, .16),
      cut(-.42, .2, .91, .78, .15),
    ],
  };
  return {
    axes: [1.03, .85 + p * .035, .88 - p * .055], exponent: 2.8, shoulder: .075, creaseAngle: 31,
    cuts: [
      cut(.26 + p * .055, 1, -.15, .69, .075),
      cut(-.1, -1, .08, .58, .09),
      cut(.94, .27, .33 + p * .09, .83, .07),
      cut(-.71, .48, -.58, .77 - p * .045, .06),
      cut(-.28, .31, .92, .79, .09),
    ],
  };
}

/**
 * A single radial envelope owns the near and far silhouette. It combines a
 * squat block, one broad displaced shoulder, and oriented fracture planes.
 * No per-vertex randomness is used: subdivision cannot invent fresh spikes.
 */
function rockPoint(direction: Vec3, shape: RockShape, variant: number): Vec3 {
  const [x, y, z] = direction, phase = .61 + variant * 1.73;
  const { axes, exponent } = shape;
  let radius = 1 / Math.pow(
    Math.pow(Math.abs(x / axes[0]), exponent) +
    Math.pow(Math.abs(y / axes[1]), exponent) +
    Math.pow(Math.abs(z / axes[2]), exponent), 1 / exponent,
  );
  // Broad unequal shoulders survive at both resolutions; the quiet depression
  // below the shoulder reads as a weathered chip instead of a pyramidal apex.
  const shoulder = Math.sin(x * 2.2 + phase) * Math.cos(z * 1.8 - phase * .4);
  radius *= 1 + shape.shoulder * shoulder * (.55 + .45 * (1 - y * y));
  for (const plane of shape.cuts) {
    const dot = x * plane.normal[0] + y * plane.normal[1] + z * plane.normal[2];
    if (dot > .0001) radius = roundedMin(radius, plane.distance / dot, plane.rounding);
  }
  const lean = .045 * Math.sin(phase) * (y + .3);
  return [x * radius + lean, y * radius, z * radius + .025 * Math.cos(phase) * y];
}

function topology(detail: number): MeshData {
  const source = new IcosahedronGeometry(1, detail), positions = source.getAttribute('position');
  const mesh: MeshData = { verts: [], faces: [] };
  for (let i = 0; i < positions.count; i++) mesh.verts.push([positions.getX(i), positions.getY(i), positions.getZ(i)]);
  for (let i = 0; i < positions.count; i += 3) mesh.faces.push([i, i + 1, i + 2]);
  source.dispose();
  // Weld the sphere's duplicated triangle corners before deformation and
  // crease-aware normal emission. Nearby rocks still own separate geometry.
  return cleanMesh(mesh);
}

// These are only immutable CPU direction/topology templates, not GPU objects.
const templates = { near: topology(3), far: topology(1), horizon: topology(0) };

/**
 * Keep the 20 coarse edges that lose the most shoulder/rounding curvature.
 * Splitting both incident faces preserves a closed 120-triangle solid. Every
 * added direction comes from the near template, keeping the two silhouettes
 * tied to the same authored landmarks.
 */
function farTopology(shape: RockShape, variant: number, horizon = false): MeshData {
  const coarse = horizon ? templates.horizon : templates.far;
  const edgeKey = (a: number, b: number) => a < b ? `${a}:${b}` : `${b}:${a}`;
  const edges = new Map<string, { direction: number[]; error: number }>();
  for (const face of coarse.faces) for (let i = 0; i < 3; i++) {
    const ia = face[i], ib = face[(i + 1) % 3], key = edgeKey(ia, ib);
    if (edges.has(key)) continue;
    const a = coarse.verts[ia], b = coarse.verts[ib];
    const target = new Vector3(...a as Vec3).add(new Vector3(...b as Vec3)).normalize();
    let closest = templates.near.verts[0], alignment = -Infinity;
    for (const p of templates.near.verts) {
      const dot = target.x * p[0] + target.y * p[1] + target.z * p[2];
      if (dot > alignment) { alignment = dot; closest = p; }
    }
    const pa = new Vector3(...rockPoint(a as Vec3, shape, variant));
    const pb = new Vector3(...rockPoint(b as Vec3, shape, variant));
    const pm = new Vector3(...rockPoint(closest as Vec3, shape, variant));
    const edge = pb.clone().sub(pa), t = clamp(pm.clone().sub(pa).dot(edge) / edge.lengthSq(), 0, 1);
    const error = pm.distanceTo(pa.addScaledVector(edge, t));
    edges.set(key, { direction: closest, error });
  }
  const verts = coarse.verts.map(p => [...p]), splits = new Map<string, number>();
  for (const [key, edge] of [...edges].sort((a, b) => b[1].error - a[1].error).slice(0, horizon ? 10 : 20)) {
    splits.set(key, verts.length); verts.push([...edge.direction]);
  }
  const faces: number[][] = [];
  for (const f of coarse.faces) {
    const mids = f.map((v, i) => splits.get(edgeKey(v, f[(i + 1) % 3])));
    const count = mids.filter(v => v !== undefined).length;
    if (count === 0) { faces.push([...f]); continue; }
    if (count === 3) {
      const [a, b, c] = f, [ab, bc, ca] = mids as number[];
      faces.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]); continue;
    }
    // Rotate into one of two canonical arrangements, keeping winding.
    const start = count === 1 ? mids.findIndex(v => v !== undefined) :
      (mids.findIndex(v => v === undefined) + 1) % 3;
    const [a, b, c] = [f[start], f[(start + 1) % 3], f[(start + 2) % 3]];
    const ab = mids[start]!;
    if (count === 1) faces.push([a, ab, c], [ab, b, c]);
    else {
      const bc = mids[(start + 1) % 3]!;
      faces.push([b, bc, ab], [a, ab, c], [ab, bc, c]);
    }
  }
  return { verts, faces };
}

/**
 * Original, closed Y-up rock geometry. Horizontal radius is <= 1; the near
 * mesh reaches 1. Vertical bounds share the same -.65 / .75 reference at both
 * qualities. The caller owns scale, terrain seating, material and lifetime.
 * Near: 320, far: 120, exterior horizon: 40 triangles of the same rock.
 * Only non-traversable exterior scenery uses horizon quality.
 */
export function createRockGeometry(kind: RockKind, variant = 0, quality: RockQuality = 'near'): BufferGeometry {
  if (!['field', 'talus', 'river'].includes(kind)) throw new RangeError('Unknown rock kind');
  if (quality !== 'near' && quality !== 'far' && quality !== 'horizon') throw new RangeError('Unknown rock quality');
  if (!Number.isFinite(variant)) throw new RangeError('Rock variant must be finite');
  variant = ((Math.trunc(variant) % 3) + 3) % 3;
  const shape = shapeFor(kind, variant);
  // Both qualities use the near reference bounds, so switching tessellation
  // never changes scale or burial datum. Far vertices are a subset of near.
  const reference = templates.near.verts.map(v => rockPoint(v as Vec3, shape, variant));
  let radius = 0, minY = Infinity, maxY = -Infinity;
  for (const [x, y, z] of reference) {
    radius = Math.max(radius, Math.hypot(x, z)); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const source = quality === 'near' ? templates.near : farTopology(shape, variant, quality === 'horizon');
  const mesh: RockMesh = {
    verts: source.verts.map(v => {
      const p = rockPoint(v as Vec3, shape, variant);
      return [p[0] / radius, -.65 + (p[1] - minY) / (maxY - minY) * 1.4, p[2] / radius];
    }),
    faces: source.faces.map(f => [...f]),
    frame: 'y-up', shading: { mode: 'smooth', angle: shape.creaseAngle }, colors: [],
  };
  mesh.colors = mesh.verts.map(([x, y, z]) => {
    const grain = Math.sin(x * 4.7 + z * 3.1 + variant * 2.3) * Math.cos(y * 4.1 - z * 1.7) * .025;
    const buried = 1 - clamp((y + .52) / .7, 0, 1);
    const value = .97 + grain - buried * .09;
    // Very restrained earth tint follows burial height, not triangle IDs.
    return [value, value * (1 - buried * .012), value * (1 - buried * .032)];
  });
  const geometry = toGeometry(mesh);
  geometry.name = `weathered-rock-${kind}-${variant}-${quality}`;
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const bounds = geometry.boundingBox!, size = bounds.getSize(new Vector3());
  geometry.userData.rock = {
    kind, variant, quality, triangles: mesh.faces.length, smoothAngle: shape.creaseAngle,
    radius: 1, bounds: { min: bounds.min.toArray(), max: bounds.max.toArray(), size: size.toArray() },
    referenceY: [-.65, .75], fractureFaces: shape.cuts.length, seed: variant,
    contour: 'shared-radial-envelope', materialSlots: 1,
  };
  return geometry;
}
