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

/** Periodic fields with distinct soil and rock structure; no repeated pebble-cell stencil. */
export function groundDetailData(size: number = GROUND_SURFACE.textureSize, seed: number = GROUND_SURFACE.seed) {
  const data = new Uint8Array(size * size * 4), cells = 5;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    // A periodic warp breaks the lattice without a visible wrap seam or per-fragment noise work.
    const su = u + (noise(u,v,3,seed+101)-.5)*.19 + (noise(u,v,7,seed+103)-.5)*.035;
    const sv = v + (noise(u,v,3,seed+107)-.5)*.19 + (noise(u,v,7,seed+109)-.5)*.035;
    const coarse = noise(su,sv,7,seed+13), middle = noise(su,sv,19,seed+17);
    const fine = noise(su,sv,43,seed+23);
    const pores = smooth(.59,.84,noise(su+.19,sv-.37,29,seed+31))*smooth(.3,.68,coarse);
    const soil = clamp(.5+(coarse-.5)*.56+(middle-.5)*.38+(fine-.5)*.18-pores*.12);
    const structure = clamp(.5+(noise(su,sv,3,seed)-.5)*1.1+(coarse-.5)*.55);
    const grit = smooth(.56,.86,noise(su,sv,59,seed+5))*smooth(.3,.7,noise(su,sv,11,seed+37));
    // Open, unevenly spaced joints, with varied length and two loose fracture directions.
    // Only the coarse stone band uses these; soil has no cellular crack network.
    const px=su*cells,py=sv*cells,ix=Math.floor(px),iy=Math.floor(py);
    let crack=0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy, wx = wrap(cx, cells), wy = wrap(cy, cells);
      const active=hash(wx,wy,seed+41);if(active<.26)continue;
      const hx=.05+hash(wx,wy,seed+7)*.9,hy=.05+hash(wx,wy,seed+19)*.9;
      const angle=(active>.65?1.28:.18)+(hash(wx,wy,seed+43)-.5)*.8;
      const ax=Math.cos(angle),ay=Math.sin(angle),half=.12+hash(wx,wy,seed+47)*.53;
      const qx=px-cx-hx,qy=py-cy-hy,along=qx*ax+qy*ay;
      const t=Math.max(-half,Math.min(half,along));
      const distance=Math.hypot(qx-ax*t,qy-ay*t),width=.016+hash(wx,wy,seed+53)*.021;
      const taper=1-smooth(half*.65,half+width,Math.abs(along));
      crack=Math.max(crack,(1-smooth(width*.35,width*1.9,distance))*taper);
    }
    const stone = clamp(.5+(noise(su,sv,4,seed+61)-.5)*.62+(noise(su,sv,13,seed+29)-.5)*.3-crack*.22);
    const i = (y * size + x) * 4;
    data[i] = Math.round(soil * 255); data[i + 1] = Math.round(stone * 255);
    data[i + 2] = Math.round(grit * 255); data[i + 3] = Math.round(structure * 255);
  }
  return data;
}

const tiles = new WeakMap<Resources, {texture:THREE.DataTexture;users:number}>();
export function groundDetailTexture(owner: Resources) {
  if(owner.disposed)throw new Error('Ground detail owner destroyed');
  const cached = tiles.get(owner); if (cached) return cached.texture;
  const texture = owner.own(new THREE.DataTexture(groundDetailData(), GROUND_SURFACE.textureSize, GROUND_SURFACE.textureSize));
  texture.name = 'soil-stone-grain-structure-linear';
  texture.colorSpace = THREE.NoColorSpace; texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.anisotropy = 4; texture.needsUpdate = true;
  tiles.set(owner, {texture,users:0}); return texture;
}

export function retainGroundDetailTexture(owner: Resources) {
  const texture=groundDetailTexture(owner);tiles.get(owner)!.users++;return texture;
}

/** A vegetation factory can leave a live scene. Release the tile only after its final material leaves. */
export function releaseGroundDetailTexture(owner: Resources,texture:THREE.Texture) {
  const entry=tiles.get(owner);if(!entry||entry.texture!==texture)return;
  entry.users--;
  if(entry.users===0){tiles.delete(owner);owner.releaseOwned(texture);}
}
