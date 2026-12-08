import {WORLD} from '../content/world.ts';
import {terrainCellTriangles} from '../world/surface.ts';
import type {SurfaceVertex} from '../world/rim-triangles.ts';

type Point = {x: number; z: number};
type Bed = {triangle: readonly SurfaceVertex[]; x: number; z: number; y: number; dx: number; dz: number};
type Interpolate<T> = (a: T, b: T, amount: number) => T;
const beds = new Map<string, readonly Bed[]>();
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
const lerpPoint = (a: Point, b: Point, t: number): Point => ({x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t});

/** The rendering/contact triangles own the wet boundary, including their interior creases. */
function cellBeds(ix: number, iz: number) {
  const key = `${ix}:${iz}`, cached = beds.get(key); if (cached) return cached;
  const result = terrainCellTriangles(ix, iz).map(triangle => {
    const [a, b, c] = triangle, bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z;
    const denominator = bx * cz - bz * cx;
    return {triangle, x: a.x, z: a.z, y: a.y,
      dx: ((b.y - a.y) * cz - (c.y - a.y) * bz) / denominator,
      dz: (bx * (c.y - a.y) - cx * (b.y - a.y)) / denominator};
  });
  beds.set(key, result); return result;
}

const bedHeight = (bed: Bed, p: Point) => bed.y + bed.dx * (p.x - bed.x) + bed.dz * (p.z - bed.z);

function clip<T extends Point>(polygon: readonly T[], signed: (p: T) => number, interpolate: Interpolate<T>) {
  const output: T[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length], da = signed(a), db = signed(b);
    const insideA = da >= 0, insideB = db >= 0;
    if (insideA) output.push(a);
    if (insideA !== insideB) output.push(interpolate(a, b, da / (da - db)));
  }
  return output.filter((p, i) => {
    const previous = output[(i + output.length - 1) % output.length];
    return Math.hypot(p.x - previous.x, p.z - previous.z) > 1e-9;
  });
}

function visitBed<T extends Point>(polygon: readonly T[], interpolate: Interpolate<T>, visit: (fragment: T[], bed: Bed) => boolean) {
  const xs = polygon.map(p => p.x), zs = polygon.map(p => p.z), columns = (WORLD.maxX - WORLD.minX) / WORLD.step, rows = (WORLD.maxZ - WORLD.minZ) / WORLD.step;
  const minX = Math.max(0, Math.floor((Math.min(...xs) - WORLD.minX) / WORLD.step));
  const maxX = Math.min(columns - 1, Math.floor((Math.max(...xs) - WORLD.minX) / WORLD.step));
  const minZ = Math.max(0, Math.floor((Math.min(...zs) - WORLD.minZ) / WORLD.step));
  const maxZ = Math.min(rows - 1, Math.floor((Math.max(...zs) - WORLD.minZ) / WORLD.step));
  for (let iz = minZ; iz <= maxZ; iz++) for (let ix = minX; ix <= maxX; ix++) for (const bed of cellBeds(ix, iz)) {
    let fragment = [...polygon];
    const orientation = Math.sign(cross(bed.triangle[0], bed.triangle[1], bed.triangle[2]));
    for (let edge = 0; edge < 3 && fragment.length >= 3; edge++) {
      const a = bed.triangle[edge], b = bed.triangle[(edge + 1) % 3];
      fragment = clip(fragment, p => orientation * cross(a, b, p), interpolate);
    }
    if (fragment.length >= 3 && !visit(fragment, bed)) return false;
  }
  return true;
}

/** Clip every face against the real bed triangles, not just against wet source vertices. */
export function clipCreekFoam<T extends Point>(triangle: readonly T[], interpolate: Interpolate<T>, minimumDepth = .03) {
  const pieces: {vertices: T[]; depths: number[]; depthGradient: readonly [number, number]}[] = [];
  visitBed(triangle, interpolate, (fragment, bed) => {
    const wet = clip(fragment, p => WORLD.waterY - minimumDepth - bedHeight(bed, p), interpolate);
    if (wet.length >= 3) pieces.push({vertices: wet, depths: wet.map(p => WORLD.waterY - bedHeight(bed, p)), depthGradient: [-bed.dx, -bed.dz]});
    return true;
  });
  return pieces;
}

/** An enclosing rectangle checks the complete droplet sweep, including its body radius. */
export function creekDropSweepIsWet(x: number, z: number, dx: number, dz: number, radius: number, minimumDepth = .03) {
  const length = Math.hypot(dx, dz), tx = length > 1e-9 ? dx / length : 1, tz = length > 1e-9 ? dz / length : 0;
  const rectangle = [[-radius, -radius], [length + radius, -radius], [length + radius, radius], [-radius, radius]].map(([along, across]) =>
    ({x: x + tx * along - tz * across, z: z + tz * along + tx * across}));
  if (rectangle.some(p => p.x < WORLD.minX || p.x > WORLD.maxX || p.z < WORLD.minZ || p.z > WORLD.maxZ)) return false;
  return visitBed(rectangle, lerpPoint, (fragment, bed) => fragment.every(p => bedHeight(bed, p) <= WORLD.waterY - minimumDepth + 1e-8));
}

/** Lower the complete foot of an unchanged rock into its actual supporting faces. */
export function creekRockSupportY(triangles: readonly SurfaceVertex[][], originalY: number) {
  const heights = triangles.flatMap(triangle => triangle.map(p => p.y));
  const lower = Math.min(...heights), upper = Math.max(...heights), foot = lower + (upper - lower) * .12;
  const interpolate = (a: SurfaceVertex, b: SurfaceVertex, t: number): SurfaceVertex => ({...lerpPoint(a,b,t),y:a.y+(b.y-a.y)*t});
  let supportedY = originalY;
  for(const triangle of triangles){
    const underside = clip(triangle,p=>foot-p.y,interpolate);
    if(underside.length<3)continue;
    visitBed(underside,interpolate,(fragment,bed)=>{
      for(const point of fragment)supportedY=Math.min(supportedY,bedHeight(bed,point)-point.y-.035);
      return true;
    });
  }
  return supportedY;
}
