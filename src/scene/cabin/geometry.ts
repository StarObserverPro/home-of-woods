import * as THREE from 'three';
import { CABIN_DETAIL } from '../../content/cabin-detail.ts';

export type CabinAxis = 'x' | 'y' | 'z';
export type CabinSize = readonly [number, number, number];
export type CabinTimberWear = keyof typeof CABIN_DETAIL.timberWear;
type Point = [number, number, number];
export type CabinTimberOptions = {
  seed: string | number;
  axis?: CabinAxis;
  bevel?: number;
  edgeWear?: number;
  cup?: number;
  bow?: number;
  flatTop?: boolean;
  wearProfile?: CabinTimberWear;
};

export function cabinSeed(value: string | number): number {
  const text = String(value);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export function cabinRandom(seed: number, salt = 0): number {
  let n = Math.imul(seed ^ Math.imul(salt + 1, 374761393), 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const axes: CabinAxis[] = ['x', 'y', 'z'];
function dimensions(size: CabinSize, requested?: CabinAxis) {
  if (!size.every(n => Number.isFinite(n) && n > 0)) throw new Error('Cabin member dimensions must be positive and finite');
  const a = requested ? axes.indexOf(requested) : size.indexOf(Math.max(...size));
  return { a, b: (a + 1) % 3, c: (a + 2) % 3, length: size[a] };
}

function mapped(a: number, b: number, c: number, axis: number): Point {
  const p: Point = [0, 0, 0];
  p[axis] = a; p[(axis + 1) % 3] = b; p[(axis + 2) % 3] = c;
  return p;
}

/** Separate strip vertices keep the hewn facets and small bevels from melting together. */
function closedSweep(rings: Point[][], smoothAlong = false): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [];
  const smoothNormals: { start: number; values: THREE.Vector3[] }[] = [];
  const triangle = (a: Point, b: Point, c: Point, ua = 0, ub = 1, uc = 1) => {
    positions.push(...a, ...b, ...c); uvs.push(ua, 0, ub, 0, uc, 1);
  };
  const sides = rings[0].length;
  const stripNormal = (r: number, s: number) => {
    const next = (s + 1) % sides, lo = Math.max(1, r - 1), hi = Math.min(rings.length - 2, r + 1);
    const side = new THREE.Vector3(...rings[r][next]).sub(new THREE.Vector3(...rings[r][s]));
    const along = new THREE.Vector3(...rings[hi][s]).add(new THREE.Vector3(...rings[hi][next]))
      .sub(new THREE.Vector3(...rings[lo][s])).sub(new THREE.Vector3(...rings[lo][next]));
    return side.cross(along).normalize();
  };
  for (let r = 0; r < rings.length - 1; r++) for (let s = 0; s < sides; s++) {
    const next = (s + 1) % sides;
    const start = positions.length / 3;
    triangle(rings[r][s], rings[r][next], rings[r + 1][next]);
    triangle(rings[r][s], rings[r + 1][next], rings[r + 1][s]);
    if (smoothAlong && r > 0 && r < rings.length - 2) {
      const n0 = stripNormal(r, s), n1 = stripNormal(r + 1, s);
      smoothNormals.push({ start, values: [n0, n0, n1, n0, n1, n1] });
    }
  }
  for (const [r, reverse] of [[0, true], [rings.length - 1, false]] as const) {
    const ring = rings[r], center: Point = [0, 0, 0];
    for (const p of ring) for (let i = 0; i < 3; i++) center[i] += p[i] / sides;
    for (let s = 0; s < sides; s++) {
      const next = (s + 1) % sides;
      if (reverse) triangle(center, ring[next], ring[s]);
      else triangle(center, ring[s], ring[next]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal');
  for (const { start, values } of smoothNormals) values.forEach((n, i) => normal.setXYZ(start + i, n.x, n.y, n.z));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

function clippedRectangle(b: number, c: number, bevel: number): [number, number][] {
  return [
    [-b + bevel, -c], [0, -c], [b - bevel, -c], [b, -c + bevel],
    [b, 0], [b, c - bevel], [b - bevel, c], [0, c],
    [-b + bevel, c], [-b, c - bevel], [-b, 0], [-b, -c + bevel],
  ];
}

/** Sawn boards and trim: a real small chamfer, restrained edge loss, and a shallow cup. */
export function createCabinTimberGeometry(size: CabinSize, options: CabinTimberOptions): THREE.BufferGeometry {
  const { a, b, c, length } = dimensions(size, options.axis), seed = cabinSeed(options.seed);
  if (options.wearProfile && a !== 0) throw new Error('Exposed cabin board wear requires the local x length axis');
  const thin = Math.min(size[b], size[c]);
  const bevel = Math.min(options.bevel ?? .014, thin * .16, length * .08);
  const wear = Math.min(options.edgeWear ?? .008, thin * .065);
  const cup = Math.min(options.cup ?? .0015, thin * .025);
  const tessellation = CABIN_DETAIL.tessellation;
  const exposed = options.wearProfile ? CABIN_DETAIL.timberWear[options.wearProfile] : null;
  const tread = options.wearProfile === 'stair-tread';
  const wornSide = tread ? 1 : cabinRandom(seed, 71) > .5 ? 1 : -1;
  const wornAt = .32 + cabinRandom(seed, 72) * .36;
  const faceWear = exposed ? Math.min(exposed.faceWear, thin * .16) * (.68 + cabinRandom(seed, 73) * .32) : 0;
  const edgeRound = exposed ? Math.min(exposed.edgeRound, thin * .26) * (.68 + cabinRandom(seed, 74) * .32) : 0;
  const edgeRecession = exposed ? Math.min(exposed.edgeRecession, size[c] * .14) * (.62 + cabinRandom(seed, 75) * .38) : 0;
  const damagedCorner = !!exposed && cabinRandom(seed, 76) < exposed.cornerChance;
  const cornerEnd = cabinRandom(seed, 77) > .5 ? 1 : 0;
  const count = (options.flatTop ? tessellation.flatTimberStations : tessellation.shapedTimberStations) - 3;
  const end = Math.min(.075, bevel / length);
  const stations = [0, end, ...Array.from({ length: count - 1 }, (_, i) => (i + 1) / count), 1 - end, 1];
  // A tread has one interior station: move that existing ring to the wear
  // centre instead of adding a strip or repeating a dip at every board centre.
  if (exposed && tread) stations[2] = wornAt;
  const sorted = [...new Set(stations)].sort((u, v) => u - v);
  const corner = Math.floor(cabinRandom(seed, 1) * 4), scarAt = .12 + cabinRandom(seed, 2) * .72;
  const keepCup = b === 1 && (cup > 0 && !options.flatTop || !!exposed);
  // Keep the original corner identity when dropping flat-face midpoints.
  // Only the upper midpoint contributes to the shallow cup on horizontal boards.
  const profile = clippedRectangle(size[b] / 2, size[c] / 2, bevel)
    .map(([u, v], index) => ({ u, v, index }))
    .filter(({ index }) => index % 3 !== 1 || keepCup && index === 4);
  const measuredWear = { upperLoss: 0, edgeRetreat: 0, endRetreat: 0 };
  const rings = sorted.map((t, row) => profile.map(({ u, v, index: j }) => {
    const endInset = row === 0 || row === sorted.length - 1 ? bevel * .56 : 0;
    const slow = Math.sin(t * Math.PI) * (.35 + .65 * Math.sin(t * 3.1 + cabinRandom(seed, 3) * 6.28) ** 2);
    const edge = j % 3 !== 1;
    const nick = edge && Math.floor(j / 3) === corner
      ? wear * Math.max(0, 1 - Math.abs(t - scarAt) / .15) : 0;
    let ub = u - Math.sign(u) * (endInset + slow * wear * .24 + nick);
    let vc = v - Math.sign(v) * (endInset + slow * wear * .19 + nick * .65);
    const bow = options.bow ?? 0;
    if (!options.flatTop && bow && row > 0 && row < sorted.length - 1) {
      const bend = Math.sin(t * Math.PI);
      ub += bow * bend;
      vc += bow * .28 * Math.sin(t * Math.PI * 2);
    }
    // Flat top preserves the contact datum of floor boards and stair treads.
    if (b === 1) {
      if (options.flatTop && row > 0 && row < sorted.length - 1 && Math.abs(Math.abs(u) - size[b] / 2) < 1e-8) ub = u;
      if (u > 0 && j % 3 === 1 && !options.flatTop) ub -= cup * Math.sin(t * Math.PI);
    }
    if (c === 1 && options.flatTop && row > 0 && row < sorted.length - 1 && Math.abs(Math.abs(v) - size[c] / 2) < 1e-8) vc = v;
    let along = (t - .5) * length;
    if (exposed && u > 0) {
      const originalAlong = along, originalUpper = ub, originalSide = vc;
      const upper = Math.min(1, u / (size[b] / 2));
      const cross = v / (size[c] / 2), edgeSide = Math.sign(v);
      const front = edgeSide === wornSide;
      const rise = t <= wornAt ? t / wornAt : (1 - t) / (1 - wornAt);
      const hollow = Math.sin(Math.max(0, rise) * Math.PI / 2);
      const broad = Math.sin(t * Math.PI) * (.70 + .30 * Math.sin(t * 2.6 + cabinRandom(seed, 78) * 6.28) ** 2);
      // Leave a tread's rear top edge at the authored walking datum. Its centre
      // and rounded front lip can wear down while every lower bearing stays put.
      if (j === 4) ub -= faceWear * hollow;
      else if (!tread) ub -= faceWear * broad * (.35 + .45 * (cross * wornSide + 1) / 2);
      else if (front) ub -= faceWear * hollow * .28;

      if (edgeSide && (front || !tread)) {
        const sideStrength = front ? 1 : .34 + cabinRandom(seed, 79) * .20;
        const loss = edgeRecession * (tread ? hollow : broad) * sideStrength;
        vc -= edgeSide * loss * upper;
        // Move the two existing vertices of the exposed upper chamfer apart.
        // This makes a broad worn nose, with no rounded-box subdivisions.
        if (j === 3 || j === 5) vc -= edgeSide * edgeRound * hollow * sideStrength;
        if (j === 2 || j === 6) ub -= edgeRound * hollow * sideStrength;
      }

      const leftEnd = Math.max(0, 1 - t / .24), rightEnd = Math.max(0, 1 - (1 - t) / .24);
      const cutAcross = .52 + .36 * (cross * (cabinRandom(seed, 80) > .5 ? 1 : -1) + 1) / 2;
      along += exposed.endRetreat * upper * cutAcross *
        (leftEnd * (.55 + cabinRandom(seed, 81) * .45) - rightEnd * (.55 + cabinRandom(seed, 82) * .45));
      if (damagedCorner && front) {
        const nearEnd = cornerEnd ? rightEnd : leftEnd;
        // One short missing upper corner. The adjacent end-bevel ring carries
        // the same retreat, so the cap cannot fold over the next cross section.
        const loss = Math.min(exposed.cornerLoss, size[c] * .20) * nearEnd * upper;
        along += (cornerEnd ? -1 : 1) * loss;
        vc -= edgeSide * loss * .65;
        ub -= loss * .18;
      }
      measuredWear.upperLoss = Math.max(measuredWear.upperLoss, originalUpper - ub);
      measuredWear.edgeRetreat = Math.max(measuredWear.edgeRetreat, Math.abs(originalSide - vc));
      measuredWear.endRetreat = Math.max(measuredWear.endRetreat, Math.abs(originalAlong - along));
    }
    return mapped(along, ub, vc, a);
  }));
  const geometry = closedSweep(rings, !!exposed);
  geometry.userData.cabinGeometry = {
    type: 'sawn', axis: axes[a], seed, bevel, edgeWear: wear, cup, stations: sorted.length, sides: profile.length,
    ...(exposed ? { wearProfile: options.wearProfile, faceWear, edgeRound, edgeRecession, damagedCorner, cornerEnd, wornSide, wornAt, measuredWear } : {}),
  };
  return geometry;
}

/** Broad log facets, flattened bedding faces, and slow changes in girth; no fine crack geometry. */
export function createCabinLogGeometry(size: CabinSize, options: Pick<CabinTimberOptions, 'seed' | 'axis'>): THREE.BufferGeometry {
  const { a, b, c, length } = dimensions(size, options.axis), seed = cabinSeed(options.seed);
  const tessellation = CABIN_DETAIL.tessellation;
  const count = (length < tessellation.shortLogLength ? tessellation.shortLogStations : tessellation.longLogStations) - 3;
  const sides = tessellation.logSides;
  const endBevel = Math.min(.025, Math.min(size[b], size[c]) * .05);
  const stations = [0, endBevel / length, ...Array.from({ length: count - 1 }, (_, i) => (i + 1) / count), 1 - endBevel / length, 1];
  const slim = .92 + cabinRandom(seed, 1) * .015, broad = .98 + cabinRandom(seed, 2) * .015;
  const reversed = cabinRandom(seed, 5) > .5;
  const girthA = reversed ? broad : slim, girthB = reversed ? slim : broad;
  const swellingAt = .2 + cabinRandom(seed, 3) * .6;
  const asymmetric = cabinRandom(seed, 6) < .30, bulgeSide = cabinRandom(seed, 7) > .5 ? 1 : -1;
  const rings = stations.map((t, row) => Array.from({ length: sides }, (_, j) => {
    const angle = (j + .5) * Math.PI * 2 / sides;
    const envelope = Math.sin(t * Math.PI);
    const swelling = .023 * envelope * Math.exp(-(((t - swellingAt) / .25) ** 2));
    const girth = Math.min(.995, girthA * (1 - t) + girthB * t + swelling);
    const endLoss = row === 0 || row === stations.length - 1 ? endBevel : 0;
    let u = Math.cos(angle) * size[b] / 2;
    let v = Math.sin(angle) * size[c] / 2;
    // Horizontal top/bottom beds meet the same course datum. The exposed flanks keep their volume.
    if (b === 1) u = Math.max(-.88, Math.min(.88, Math.cos(angle))) * size[b] / 1.76;
    if (c === 1) v = Math.max(-.88, Math.min(.88, Math.sin(angle))) * size[c] / 1.76;
    const bend = envelope * Math.min(.014, length * .002) * (cabinRandom(seed, 4) - .5);
    const shape = (value: number, coordinate: number) => {
      const half = size[coordinate] / 2;
      // Keep both horizontal bedding planes fixed while the exposed flank changes in girth.
      // This preserves a continuous joint instead of opening larger gaps between courses.
      if (coordinate === 1) {
        const bed = Math.abs(value) >= half - 1e-8;
        return value * (bed ? 1 : 1 - (1 - girth) * .30) - Math.sign(value) * endLoss;
      }
      const oneSided = asymmetric && Math.sign(value) === bulgeSide
        ? bulgeSide * half * .035 * envelope * Math.exp(-(((t - swellingAt) / .25) ** 2)) : 0;
      return Math.max(-half, Math.min(half, value * girth - Math.sign(value) * endLoss + bend + oneSided));
    };
    const ub = shape(u, b), vc = shape(v, c);
    return mapped((t - .5) * length, ub, vc, a);
  }));
  const geometry = closedSweep(rings, true);
  geometry.userData.cabinGeometry = { type: 'hewn-log', axis: axes[a], seed, stations: stations.length, sides, asymmetric };
  return geometry;
}

/** A bedded fieldstone has load-bearing top/bottom faces and irregular split flanks. */
export function createCabinStoneGeometry(size: CabinSize, seedInput: string | number): THREE.BufferGeometry {
  const { a, b, c } = dimensions(size, 'y'), seed = cabinSeed(seedInput);
  const bevel = Math.min(size[1] * .20, size[0] * .12, size[2] * .12);
  const profile = clippedRectangle(size[b] / 2, size[c] / 2, Math.min(size[b], size[c]) * .18)
    .filter((_, index) => index % 3 !== 1);
  const heights = [-size[1] / 2, -size[1] / 2 + bevel, size[1] / 2 - bevel, size[1] / 2];
  const rings = heights.map((y, row) => profile.map(([u, v], j) => {
    const bed = row === 0 || row === 3;
    const inU = .025 + cabinRandom(seed, j * 2 + 1) * .09;
    const inV = .025 + cabinRandom(seed, j * 2 + 2) * .09;
    const bedInset = bed ? bevel * (.55 + cabinRandom(seed, 60 + row * 12 + j) * .4) : 0;
    return mapped(y, u * (1 - inU) - Math.sign(u) * bedInset, v * (1 - inV) - Math.sign(v) * bedInset, a);
  }));
  const geometry = closedSweep(rings);
  geometry.userData.cabinGeometry = { type: 'bedded-fieldstone', seed, bevel };
  return geometry;
}

/** The cut stringer profile is a closed solid. Its sawtooth top follows every tread underside. */
export function createCabinStringerGeometry(width: number, contour: readonly (readonly [number, number])[]): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  contour.forEach(([z, y], i) => i ? shape.lineTo(-z, y) : shape.moveTo(-z, y));
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, steps: 1, curveSegments: 1 });
  geometry.rotateY(Math.PI / 2).translate(-width / 2, 0, 0);
  geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}
