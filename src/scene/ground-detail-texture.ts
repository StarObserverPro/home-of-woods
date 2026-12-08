import * as THREE from 'three';
import {GROUND_SURFACE} from '../content/ground-surfaces.ts';
import type {Resources} from './resources.ts';

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => {const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t);};
const wrap = (x: number, period: number) => ((x % period) + period) % period;
function hash(x: number, y: number, seed: number) {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function noise(u: number, v: number, period: number, seed: number) {
  const x = u * period, y = v * period, ix = Math.floor(x), iy = Math.floor(y);
  const fx = smooth(0, 1, x - ix), fy = smooth(0, 1, y - iy);
  const at = (dx: number, dy: number) => hash(wrap(ix + dx, period), wrap(iy + dy, period), seed);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(0, 0), at(1, 0), fx), THREE.MathUtils.lerp(at(0, 1), at(1, 1), fx), fy);
}

/** Periodic, deterministic granular fields. No color-space conversion or independent PBR noise. */
export function groundDetailData(size: number = GROUND_SURFACE.textureSize, seed: number = GROUND_SURFACE.seed) {
  const data = new Uint8Array(size * size * 4), cells = 11;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, px = u * cells, py = v * cells, ix = Math.floor(px), iy = Math.floor(py);
    let first = 9, second = 9, mineral = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy, wx = wrap(cx, cells), wy = wrap(cy, cells);
      const hx = .18 + hash(wx, wy, seed + 7) * .64, hy = .18 + hash(wx, wy, seed + 19) * .64;
      const distance = Math.hypot(px - cx - hx, py - cy - hy);
      if (distance < first) {second = first; first = distance; mineral = hash(wx, wy, seed + 37);}
      else if (distance < second) second = distance;
    }
    const structure = noise(u, v, 4, seed), grain = noise(u, v, 47, seed + 5);
    const clod = 1 - smooth(.1, .72, first);
    const crack = (1 - smooth(.018, .105, second - first)) * smooth(.25, .68, structure);
    const soil = clamp(.17 + clod * .48 + noise(u, v, 19, seed + 13) * .22 + grain * .13);
    const stone = clamp(.2 + structure * .28 + noise(u, v, 13, seed + 29) * .28 + clod * .24 - crack * .28);
    const grit = clamp((1 - smooth(.11, .4, first)) * (.3 + mineral * .7));
    const i = (y * size + x) * 4;
    data[i] = Math.round(soil * 255); data[i + 1] = Math.round(stone * 255);
    data[i + 2] = Math.round(grit * 255); data[i + 3] = Math.round(structure * 255);
  }
  return data;
}

const tiles = new WeakMap<Resources, THREE.DataTexture>();
export function groundDetailTexture(owner: Resources) {
  const cached = tiles.get(owner); if (cached) return cached;
  const texture = owner.own(new THREE.DataTexture(groundDetailData(), GROUND_SURFACE.textureSize, GROUND_SURFACE.textureSize));
  texture.name = 'soil-stone-grain-structure-linear';
  texture.colorSpace = THREE.NoColorSpace; texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.anisotropy = 4; texture.needsUpdate = true;
  tiles.set(owner, texture); return texture;
}
