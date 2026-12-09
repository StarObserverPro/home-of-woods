import * as THREE from 'three';
import type {Resources} from './resources.ts';

type HeightSampler = (x: number, z: number) => number;
type Bounds = [number, number, number, number];
type Probe = [number, number, number, number]; // world x, z, surface y, rock y - surface y

export type RockContactEntry = {
  mesh: THREE.InstancedMesh;
  heightAt: HeightSampler;
  /** Freeze these source rows before a streamed mesh compacts its visible prefix. */
  count?: number;
};

export type RockContactOptions = {
  resolutions?: readonly number[];
  maxError?: number;
  /** Only the largest tile may use this fallback tolerance. */
  fallbackError?: number;
  /** Must include the highest material contact band that consumes this atlas. */
  contactHeight?: number;
  validationSpacing?: number;
  maxTextureSize?: number;
};

type Tile = {
  bounds: Bounds;
  baseY: number;
  resolution: number;
  data: Uint16Array;
  error: number;
  relaxed: boolean;
  reason: 'accepted' | 'no-contact' | 'accuracy' | 'invalid';
  source: number;
  x: number;
  y: number;
};

export type RockContactBinding = {
  mesh: THREE.InstancedMesh;
  /** Already cloned once; add any companion per-instance attributes to this geometry. */
  geometry: THREE.BufferGeometry;
  sourceCount: number;
  bounds: THREE.InstancedBufferAttribute;
  tile: THREE.InstancedBufferAttribute;
  /** sourceIndices are immutable source identities, not the previous draw-slot numbers. */
  reorder(sourceIndices: ArrayLike<number>, count?: number): void;
  copy(sourceIndex: number, targetIndex: number): void;
  reset(): void;
  /** CPU counterpart of the one filtered R16F lookup, in world height. */
  sample(sourceIndex: number, x: number, z: number): number | null;
};

const defaults = {
  resolutions: [5, 9, 17, 33, 65] as readonly number[],
  maxError: .015,
  fallbackError: .02,
  contactHeight: .32,
  validationSpacing: .10,
  maxTextureSize: 2048,
};
const finite = (values: ArrayLike<number>) => Array.from(values).every(Number.isFinite);
const half = THREE.DataUtils.toHalfFloat, unhalf = THREE.DataUtils.fromHalfFloat;

/** Shared local probes, not per-instance geometry. World spacing chooses the subdivision. */
const probeCache = new WeakMap<THREE.BufferGeometry, Map<number, Float32Array>>();
function localProbes(geometry: THREE.BufferGeometry, divisions: number) {
  let cache = probeCache.get(geometry);
  if (!cache) {cache = new Map(); probeCache.set(geometry, cache);}
  const previous = cache.get(divisions); if (previous) return previous;
  const positions = geometry.getAttribute('position'), indices = geometry.index;
  const points: number[] = [], seen = new Set<string>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  const add = (p: THREE.Vector3) => {
    const key = `${p.x.toFixed(7)}:${p.y.toFixed(7)}:${p.z.toFixed(7)}`;
    if (!seen.has(key)) {seen.add(key); points.push(p.x, p.y, p.z);}
  };
  for (let i = 0; i < (indices?.count ?? positions.count); i += 3) {
    a.fromBufferAttribute(positions, indices ? indices.getX(i) : i);
    b.fromBufferAttribute(positions, indices ? indices.getX(i + 1) : i + 1);
    c.fromBufferAttribute(positions, indices ? indices.getX(i + 2) : i + 2);
    for (let j = 0; j <= divisions; j++) for (let k = 0; k <= divisions - j; k++) {
      p.copy(a).multiplyScalar(1 - (j + k) / divisions).addScaledVector(b, j / divisions).addScaledVector(c, k / divisions); add(p);
    }
    // A dyadic mesh lattice can accidentally coincide with 5/9/17/... height
    // samples and miss the terrain crease between them. Two Gauss nodes inside
    // every edge interval provide an independent phase, without another full
    // face grid. Shared edges are deduplicated above.
    for (const [start, end] of [[a, b], [b, c], [c, a]]) for (let j = 0; j < divisions; j++)
      for (const phase of [.211324865405187, .788675134594813]) add(p.copy(start).lerp(end, (j + phase) / divisions));
    // Non-dyadic interior probes also cover contact bands away from mesh edges.
    add(p.copy(a).add(b).add(c).multiplyScalar(1 / 3));
    for (const weights of [[.19, .37, .44], [.44, .19, .37], [.37, .44, .19]])
      add(p.copy(a).multiplyScalar(weights[0]).addScaledVector(b, weights[1]).addScaledVector(c, weights[2]));
  }
  const result = new Float32Array(points); cache.set(divisions, result); return result;
}

function bilinear(data: Uint16Array, resolution: number, bounds: Bounds, x: number, z: number) {
  const u = THREE.MathUtils.clamp((x - bounds[0]) / bounds[2], 0, 1) * (resolution - 1);
  const v = THREE.MathUtils.clamp((z - bounds[1]) / bounds[3], 0, 1) * (resolution - 1);
  const ix = Math.min(resolution - 2, Math.floor(u)), iz = Math.min(resolution - 2, Math.floor(v));
  const fx = u - ix, fz = v - iz, i = iz * resolution + ix;
  return (unhalf(data[i]) * (1 - fx) + unhalf(data[i + 1]) * fx) * (1 - fz)
    + (unhalf(data[i + resolution]) * (1 - fx) + unhalf(data[i + resolution + 1]) * fx) * fz;
}

function pack(tiles: Tile[], limit: number) {
  const ordered = tiles.filter(t => t.resolution > 0).sort((a, b) => b.resolution - a.resolution || a.source - b.source);
  if (!ordered.length) return {width: 1, height: 1};
  const area = ordered.reduce((sum, t) => sum + (t.resolution + 2) ** 2, 0);
  const first = 2 ** Math.ceil(Math.log2(Math.max(128, Math.sqrt(area))));
  for (let width = Math.min(first, limit); width <= limit; width *= 2) {
    let x = 0, y = 0, row = 0;
    for (const tile of ordered) {
      const size = tile.resolution + 2;
      if (size > width) throw new Error('Rock contact tile exceeds texture limit');
      if (x + size > width) {y += row; x = 0; row = 0;}
      tile.x = x + 1; tile.y = y + 1; x += size; row = Math.max(row, size);
    }
    const height = y + row;
    if (height <= limit) return {width, height};
  }
  throw new Error(`Rock contact atlas exceeds ${limit} × ${limit}; reduce entries or the tile budget`);
}

/**
 * Static material-height data only: it never changes terrain, seating, cast shadows or AO.
 * Heights are relative to (modelMatrix * instanceMatrix[3]).y, keeping half-float precision
 * near the contact even in elevated scenery. WebGL2 can linearly filter R16F without the
 * extension required for R32F linear filtering. One-pixel gutters and no mipmaps isolate tiles.
 *
 * rockContactBounds = (minWorldX, minWorldZ, width, depth)
 * rockContactTile = (first sample centre U/V, (resolution - 1) / atlas width/height).
 * A disabled row has tile.z = -1. Check it before sampling; never use it as a negative UV.
 * Probe errors are measured on the actual transformed mesh; they are not a formal bound
 * for an arbitrary discontinuous HeightSampler. Unsupported cliff contacts are disabled.
 */
export function createRockContactAtlas(owner: Resources, entries: readonly RockContactEntry[], options: RockContactOptions = {}) {
  if (owner.disposed) throw new Error('Resource owner destroyed');
  const config = {...defaults, ...options};
  if (!config.resolutions.length || config.resolutions.some((n, i, a) => !Number.isInteger(n) || n < 2 || n > 65 || (i > 0 && n <= a[i - 1]))
    || !finite([config.maxError, config.fallbackError, config.contactHeight, config.validationSpacing, config.maxTextureSize])
    || config.maxError <= 0 || config.fallbackError < config.maxError || config.contactHeight <= 0 || config.validationSpacing <= 0
    || config.maxTextureSize < 128 || !Number.isInteger(config.maxTextureSize) || (config.maxTextureSize & (config.maxTextureSize - 1)) !== 0)
    throw new RangeError('Invalid rock contact atlas options');
  if (new Set(entries.map(e => e.mesh)).size !== entries.length) throw new Error('A rock mesh may only occur once in an atlas');
  const started = performance.now(), all: Tile[] = [];
  const matrix = new THREE.Matrix4(), world = new THREE.Matrix4(), p = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let heightSamples = 0, contactProbes = 0, guardProbes = 0, subdivisionsAtLimit = 0;
  const records = entries.map(entry => {
    const mesh = entry.mesh, original = mesh.geometry, count = entry.count ?? mesh.count;
    if (!Number.isInteger(count) || count < 0 || count > mesh.instanceMatrix.count) throw new RangeError('Invalid rock source count');
    const positions = original.getAttribute('position'), indices = original.index;
    if (!positions || positions.itemSize !== 3) throw new Error('Rock contact geometry needs vec3 positions');
    const tiles: Tile[] = [];
    mesh.updateWorldMatrix(true, false);
    for (let instance = 0; instance < count; instance++) {
      mesh.getMatrixAt(instance, matrix); world.multiplyMatrices(mesh.matrixWorld, matrix);
      const baseY = world.elements[13];
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, edge = 0;
      for (let i = 0; i < positions.count; i++) {
        p.fromBufferAttribute(positions, i).applyMatrix4(world);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
      }
      for (let i = 0; i < (indices?.count ?? positions.count); i += 3) {
        a.fromBufferAttribute(positions, indices ? indices.getX(i) : i).applyMatrix4(world);
        b.fromBufferAttribute(positions, indices ? indices.getX(i + 1) : i + 1).applyMatrix4(world);
        c.fromBufferAttribute(positions, indices ? indices.getX(i + 2) : i + 2).applyMatrix4(world);
        edge = Math.max(edge, Math.hypot(a.x - b.x, a.z - b.z), Math.hypot(b.x - c.x, b.z - c.z), Math.hypot(c.x - a.x, c.z - a.z));
      }
      const bounds: Bounds = [minX - .002, minZ - .002, Math.max(.004, maxX - minX + .004), Math.max(.004, maxZ - minZ + .004)];
      // Match the Float32 attribute representation used by the shader before validation.
      for (let i = 0; i < bounds.length; i++) bounds[i] = Math.fround(bounds[i]);
      const tile: Tile = {bounds, baseY, resolution: 0, data: new Uint16Array(0), error: Infinity, relaxed: false, reason: 'invalid', source: all.length, x: 0, y: 0};
      tiles.push(tile); all.push(tile);
      if (!finite([...bounds, baseY, ...world.elements])) continue;
      const divisions = Math.min(16, Math.max(2, 2 ** Math.ceil(Math.log2(edge / config.validationSpacing))));
      if (divisions === 16 && edge / divisions > config.validationSpacing) subdivisionsAtLimit++;
      const local = localProbes(original, divisions), probes: Probe[] = [];
      let inBand = 0, invalid = false;
      for (let i = 0; i < local.length; i += 3) {
        p.fromArray(local, i).applyMatrix4(world); const ground = entry.heightAt(p.x, p.z); heightSamples++;
        if (!Number.isFinite(ground)) {invalid = true; break;}
        const delta = p.y - ground;
        if (delta < -.04) continue; // Hidden inside the authoritative ground mesh.
        probes.push([p.x, p.z, ground, delta]);
        if (delta <= config.contactHeight) inBand++;
      }
      contactProbes += inBand; guardProbes += probes.length - inBand;
      if (invalid) continue;
      if (!inBand) {tile.reason = 'no-contact'; tile.error = 0; continue;}
      let previous: {resolution: number; data: Uint16Array} | undefined;
      for (const resolution of config.resolutions) {
        const data = new Uint16Array(resolution * resolution);
        const ratio = previous ? (resolution - 1) / (previous.resolution - 1) : 0;
        let valid = true;
        for (let z = 0; z < resolution && valid; z++) for (let x = 0; x < resolution; x++) {
          const i = z * resolution + x;
          if (previous && Number.isInteger(ratio) && x % ratio === 0 && z % ratio === 0) {data[i] = previous.data[(z / ratio) * previous.resolution + x / ratio]; continue;}
          const h = entry.heightAt(bounds[0] + x / (resolution - 1) * bounds[2], bounds[1] + z / (resolution - 1) * bounds[3]) - baseY;
          heightSamples++;
          if (!Number.isFinite(h) || Math.abs(h) > 65504) {valid = false; break;}
          data[i] = half(h);
        }
        if (!valid) {tile.reason = 'invalid'; break;}
        let error = 0;
        for (const [x, z, ground, delta] of probes) {
          const sampled = baseY + bilinear(data, resolution, bounds, x, z), approximateDelta = ground + delta - sampled;
          // A guard sample above the real band must not acquire false soil from a bad height fit.
          if (delta <= config.contactHeight || approximateDelta <= config.contactHeight) error = Math.max(error, Math.abs(sampled - ground));
        }
        tile.error = error; tile.reason = 'accuracy';
        const relaxed = error > config.maxError;
        if (!relaxed || (resolution === config.resolutions.at(-1) && error <= config.fallbackError)) {
          Object.assign(tile, {resolution, data, relaxed, reason: 'accepted'}); break;
        }
        previous = {resolution, data};
      }
    }
    return {mesh, original, count, tiles};
  });
  const {width, height} = pack(all, config.maxTextureSize), data = new Uint16Array(width * height);
  for (const tile of all) {
    if (!tile.resolution) continue;
    const n = tile.resolution;
    for (let z = -1; z <= n; z++) for (let x = -1; x <= n; x++)
      data[(tile.y + z) * width + tile.x + x] = tile.data[Math.min(n - 1, Math.max(0, z)) * n + Math.min(n - 1, Math.max(0, x))];
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat, THREE.HalfFloatType);
  texture.name = 'terrain-relative-rock-contact-height'; texture.internalFormat = 'R16F';
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false; texture.flipY = false; texture.unpackAlignment = 1; texture.colorSpace = THREE.NoColorSpace; texture.needsUpdate = true;
  let disposed = false, attributeWrites = 0;
  const bindings: RockContactBinding[] = records.map(({mesh, original, count, tiles}) => {
    const capacity = mesh.instanceMatrix.count, geometry = original.clone();
    geometry.name = `${original.name || mesh.name || 'stone'}:contact`;
    const bounds = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    const tile = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    const sourceBounds = new Float32Array(count * 4), sourceTiles = new Float32Array(count * 4), slots = new Int32Array(capacity).fill(-1);
    for (let i = 0; i < capacity; i++) {bounds.setXYZW(i, 0, 0, 1, 1); tile.setXYZW(i, 0, 0, -1, 0);}
    tiles.forEach((t, i) => {
      sourceBounds.set(t.bounds, i * 4);
      sourceTiles.set(t.resolution ? [(t.x + .5) / width, (t.y + .5) / height, (t.resolution - 1) / width, (t.resolution - 1) / height] : [0, 0, -1, 0], i * 4);
    });
    geometry.setAttribute('rockContactBounds', bounds); geometry.setAttribute('rockContactTile', tile); mesh.geometry = geometry;
    const write = (source: number, target: number) => {
      if (!Number.isInteger(source) || source < 0 || source >= count || !Number.isInteger(target) || target < 0 || target >= capacity) throw new RangeError('Invalid rock contact source/draw slot');
      if (slots[target] === source) return false;
      (bounds.array as Float32Array).set(sourceBounds.subarray(source * 4, source * 4 + 4), target * 4);
      (tile.array as Float32Array).set(sourceTiles.subarray(source * 4, source * 4 + 4), target * 4);
      slots[target] = source; attributeWrites++; return true;
    };
    const dirty = () => {bounds.needsUpdate = true; tile.needsUpdate = true;};
    for (let i = 0; i < count; i++) write(i, i);
    dirty();
    return {
      mesh, geometry, sourceCount: count, bounds, tile,
      reorder(sourceIndices, length = sourceIndices.length) {
        if (disposed) return;
        if (!Number.isInteger(length) || length < 0 || length > sourceIndices.length || length > capacity) throw new RangeError('Invalid rock contact prefix');
        let changed = false; for (let i = 0; i < length; i++) changed = write(sourceIndices[i], i) || changed;
        if (changed) dirty();
      },
      copy(source, target) {if (!disposed && write(source, target)) dirty();},
      reset() {if (disposed) return; let changed = false; for (let i = 0; i < count; i++) changed = write(i, i) || changed; if (changed) dirty();},
      sample(source, x, z) {
        const t = tiles[source]; if (disposed || !t || !t.resolution || x < t.bounds[0] || z < t.bounds[1] || x > t.bounds[0] + t.bounds[2] || z > t.bounds[1] + t.bounds[3]) return null;
        return t.baseY + bilinear(t.data, t.resolution, t.bounds, x, z);
      },
    };
  });
  const byMesh = new Map(bindings.map(b => [b.mesh, b]));
  const resolutions: Record<string, number> = {}, rejected: Record<string, number> = {};
  for (const t of all) if (t.resolution) resolutions[t.resolution] = (resolutions[t.resolution] ?? 0) + 1; else rejected[t.reason] = (rejected[t.reason] ?? 0) + 1;
  const accepted = all.filter(t => t.resolution), buildMilliseconds = performance.now() - started;
  const stats = () => ({instances: all.length, meshes: bindings.length, accepted: accepted.length, rejected: {...rejected}, resolutions: {...resolutions},
    relaxed: accepted.filter(t => t.relaxed).length, maximumError: Math.max(0, ...accepted.map(t => t.error)),
    size: [width, height], textureBytes: data.byteLength, attributeBytes: bindings.reduce((sum, b) => sum + b.bounds.array.byteLength + b.tile.array.byteLength, 0),
    heightSamples, contactProbes, guardProbes, subdivisionsAtLimit, validationSpacing: config.validationSpacing,
    contactHeight: config.contactHeight, maxError: config.maxError, fallbackError: config.fallbackError,
    buildMilliseconds, attributeWrites, extraDrawCalls: 0, extraRenderPasses: 0, textureFetchesPerFragment: 1, disposed});
  return owner.own({texture, size: [width, height] as [number, number], bindings, getBinding: (mesh: THREE.InstancedMesh) => byMesh.get(mesh), stats,
    dispose() {
      if (disposed) return; disposed = true;
      bindings.forEach((binding, i) => {if (binding.mesh.geometry === binding.geometry) binding.mesh.geometry = records[i].original; binding.geometry.dispose();});
      texture.dispose(); byMesh.clear();
    },
  });
}
