import { CREEK_FOAM } from '../content/creek-foam.ts';
import { riverX } from '../world/river.ts';
import { creekDropSweepIsWet } from './creek-wet-region.ts';
import { foamClusterCoordinates, foamClusterIdentity } from './creek-foam-shape.ts';

export type FoamPoint = { x: number; z: number };
export type FoamRock = { id: number; waterline: readonly FoamPoint[] };
export type FoamFlowPoint = FoamPoint & { width: number; distance: number };
export type FoamFlowPath = {
  rock: number; side: number; points: FoamFlowPoint[]; length: number;
  speed: number; life: number; period: number; phase: number; seed: number;
};

const hash = (n: number) => { const x = Math.sin(n * 127.1 + 91.7) * 43758.5453; return x - Math.floor(x); };
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const cross = (a: FoamPoint, b: FoamPoint, c: FoamPoint) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
const distance = (a: FoamPoint, b: FoamPoint) => Math.hypot(b.x - a.x, b.z - a.z);

function direction(z: number) {
  const dx = riverX(z + .6) - riverX(z - .6), length = Math.hypot(dx, 1.2);
  return { x: dx / length, z: 1.2 / length };
}

function closestOnSegment(p: FoamPoint, a: FoamPoint, b: FoamPoint) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = clamp01(((p.x - a.x) * dx + (p.z - a.z) * dz) / Math.max(1e-12, dx * dx + dz * dz));
  return { x: a.x + dx * t, z: a.z + dz * t };
}

/** Signed distance to the actual ordered waterline, including concave corners. */
export function foamRockClearance(p: FoamPoint, waterline: readonly FoamPoint[]) {
  let inside = false, shortest = Infinity, nearest = p;
  for (let i = 0; i < waterline.length; i++) {
    const a = waterline[i], b = waterline[(i + 1) % waterline.length];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
    const q = closestOnSegment(p, a, b), d = distance(p, q);
    if (d < shortest) { shortest = d; nearest = q; }
  }
  const sign = inside ? -1 : 1, denominator = Math.max(1e-9, shortest);
  return { distance: shortest * sign, nx: (p.x - nearest.x) / denominator * sign, nz: (p.z - nearest.z) / denominator * sign };
}

function segmentDistance(a: FoamPoint, b: FoamPoint, c: FoamPoint, d: FoamPoint) {
  if (cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0
    && Math.max(a.x, b.x) >= Math.min(c.x, d.x) && Math.max(c.x, d.x) >= Math.min(a.x, b.x)
    && Math.max(a.z, b.z) >= Math.min(c.z, d.z) && Math.max(c.z, d.z) >= Math.min(a.z, b.z)) return 0;
  return Math.min(distance(a, closestOnSegment(a, c, d)), distance(b, closestOnSegment(b, c, d)),
    distance(c, closestOnSegment(c, a, b)), distance(d, closestOnSegment(d, a, b)));
}

/** The complete swept width must fit; checking only a packet centre misses dry bars. */
export function foamSweepIsOpen(a: FoamPoint, b: FoamPoint, width: number, rocks: readonly FoamRock[]) {
  if (!creekDropSweepIsWet(a.x, a.z, b.x - a.x, b.z - a.z, width)) return false;
  const radius = width + CREEK_FOAM.clearance;
  for (const { waterline } of rocks) {
    if (foamRockClearance(a, waterline).distance < radius || foamRockClearance(b, waterline).distance < radius) return false;
    for (let i = 0; i < waterline.length; i++) {
      if (segmentDistance(a, b, waterline[i], waterline[(i + 1) % waterline.length]) < radius) return false;
    }
  }
  return true;
}

function radialContact(waterline: readonly FoamPoint[], center: FoamPoint, x: number, z: number) {
  let radius = Infinity;
  for (let i = 0; i < waterline.length; i++) {
    const a = waterline[i], b = waterline[(i + 1) % waterline.length], dx = b.x - a.x, dz = b.z - a.z;
    const denominator = x * dz - z * dx;
    if (Math.abs(denominator) < 1e-9) continue;
    const ax = a.x - center.x, az = a.z - center.z;
    const t = (ax * dz - az * dx) / denominator, u = (ax * z - az * x) / denominator;
    if (t > 0 && u >= -1e-7 && u <= 1 + 1e-7) radius = Math.min(radius, t);
  }
  return radius;
}

/** Static streamlines transport a source pulse, not an independently scrolling texture. */
export function buildCreekFoamFlow(input: readonly FoamRock[]) {
  const rocks = input.filter(rock => rock.waterline.length >= 3), paths: FoamFlowPath[] = [];
  let rejectedSources = 0, shortenedPaths = 0;
  for (const rock of rocks) for (const side of [-1, 1]) {
    const center = rock.waterline.reduce((p, q) => ({ x: p.x + q.x / rock.waterline.length, z: p.z + q.z / rock.waterline.length }), { x: 0, z: 0 });
    const flow = direction(center.z), normal = { x: flow.z * side, z: -flow.x * side };
    const points: FoamFlowPoint[] = [];
    let valid = true;
    for (let j = 0; j <= CREEK_FOAM.arcSteps; j++) {
      const progress = j / CREEK_FOAM.arcSteps, angle = .80 + progress * 1.65;
      const nx = -flow.x * Math.cos(angle) + normal.x * Math.sin(angle), nz = -flow.z * Math.cos(angle) + normal.z * Math.sin(angle);
      const width = CREEK_FOAM.shoulderWidth + progress * .022;
      const contact = radialContact(rock.waterline, center, nx, nz);
      let radius = contact + width + CREEK_FOAM.clearance + .025;
      let point = { x: center.x + nx * radius, z: center.z + nz * radius };
      // A radial offset alone is insufficient at a steep/concave face.
      for (let attempt = 0; attempt < 10 && foamRockClearance(point, rock.waterline).distance < width + CREEK_FOAM.clearance + .025; attempt++) {
        radius += .022; point = { x: center.x + nx * radius, z: center.z + nz * radius };
      }
      const previous = points.at(-1) ?? point;
      if (!Number.isFinite(radius) || !foamSweepIsOpen(previous, point, width, rocks)) { valid = false; break; }
      points.push({ ...point, width, distance: (points.at(-1)?.distance ?? 0) + distance(previous, point) });
    }
    if (!valid) { rejectedSources++; continue; }
    const arcLength = points.at(-1)!.distance;
    for (let j = 1; j <= CREEK_FOAM.tailSteps; j++) {
      const previous = points.at(-1)!, before = points[points.length - 2], current = direction(previous.z);
      let vx = current.x, vz = current.z;
      const tangentLength = distance(previous, before), bend = Math.exp(-j / 5) * .7;
      vx = vx * (1 - bend) + (previous.x - before.x) / tangentLength * bend;
      vz = vz * (1 - bend) + (previous.z - before.z) / tangentLength * bend;
      for (const obstacle of rocks) {
        const wall = foamRockClearance(previous, obstacle.waterline);
        if (wall.distance > .7) continue;
        const strength = 1 - smooth((wall.distance - .15) / .55), inward = Math.min(0, vx * wall.nx + vz * wall.nz);
        vx += wall.nx * (-inward * strength + .15 * strength);
        vz += wall.nz * (-inward * strength + .15 * strength);
      }
      const width = Math.min(CREEK_FOAM.tailWidth, .117 + j * .0016);
      let next: FoamPoint | null = null;
      // Near a dry bar, turn a little toward an open downstream neighbour.
      for (const angle of [0, side * .25, -side * .25, side * .5, -side * .5, side * .8, -side * .8]) {
        const length = Math.hypot(vx, vz), dx = (vx * Math.cos(angle) - vz * Math.sin(angle)) / length, dz = (vx * Math.sin(angle) + vz * Math.cos(angle)) / length;
        if (dx * current.x + dz * current.z < .3) continue;
        const candidate = { x: previous.x + dx * CREEK_FOAM.tailStep, z: previous.z + dz * CREEK_FOAM.tailStep };
        if (foamSweepIsOpen(previous, candidate, width, rocks)) { next = candidate; break; }
      }
      if (!next) { shortenedPaths++; break; }
      points.push({ ...next, width, distance: previous.distance + distance(previous, next) });
    }
    const length = points.at(-1)!.distance;
    if (length < CREEK_FOAM.minPathLength || length - arcLength < .45) { rejectedSources++; continue; }
    const seed = hash(rock.id * 7 + side * 3 + 51), speed = CREEK_FOAM.minSpeed + seed * CREEK_FOAM.speedRange;
    const life = length / speed, period = life / CREEK_FOAM.packetsPerPath;
    paths.push({ rock: rock.id, side, points, length, speed, life, period, phase: seed * life, seed });
  }
  return { paths, rejectedSources, shortenedPaths };
}

export function foamPacketOpacity(age: number, life: number) {
  const progress = age / life;
  return CREEK_FOAM.peakAlpha * smooth(age / CREEK_FOAM.birthSeconds) * Math.exp(-progress * CREEK_FOAM.decay)
    * (1 - smooth((progress - CREEK_FOAM.fadeStart) / (1 - CREEK_FOAM.fadeStart)));
}

/** Same phase/age contract as the material; direct seeks need no warmup or catch-up. */
export function sampleFoamPacket(path: FoamFlowPath, seconds: number, slot: number) {
  const wrapped = seconds + path.phase - (slot + .5) * path.period;
  const age = ((wrapped % path.life) + path.life) % path.life, travelled = age * path.speed;
  let i = 1;
  while (i < path.points.length - 1 && path.points[i].distance < travelled) i++;
  const a = path.points[i - 1], b = path.points[i], t = (travelled - a.distance) / (b.distance - a.distance);
  const {pulse} = foamClusterCoordinates(seconds, age, path.phase, path.period);
  return { rock: path.rock, side: path.side, slot, age, progress: age / path.life,
    cluster: foamClusterIdentity(path.seed, pulse),
    x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t,
    width: a.width + (b.width - a.width) * t, opacity: foamPacketOpacity(age, path.life) };
}
