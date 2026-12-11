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

type OrganicMark={x:number;y:number;angle:number;length:number;width:number;bend:number;height:number;needle?:boolean};
/** Soft, finite leaf impressions, including wrapped copies. No alpha cards or subpixel veins. */
function litterField(size:number,seed:number){
  const field=new Float32Array(size*size),marks:OrganicMark[]=[];
  const random=(id:number,channel:number)=>hash(id,channel,seed);
  for(let colony=0;colony<32;colony++){
    const x=random(colony,1),y=random(colony,2),angle=random(colony,3)*Math.PI*2;
    for(let leaf=0;leaf<3;leaf++){
      const id=colony*3+leaf,needle=random(id,6)<.16;
      marks.push({x:x+(random(id,11)-.5)*.11,y:y+(random(id,12)-.5)*.11,
        angle:angle+(random(id,3)-.5)*3.4,
        length:needle?.048+random(id,4)*.035:.065+random(id,4)*.075,
        width:needle?.0045+random(id,5)*.0025:.019+random(id,5)*.021,
        bend:(random(id,7)-.5)*.017,height:.42+random(id,8)*.45,needle});
    }
  }
  for(const mark of marks){
    const c=Math.cos(mark.angle),s=Math.sin(mark.angle),radius=mark.length+mark.width+Math.abs(mark.bend);
    const minX=Math.floor((mark.x-radius)*size),maxX=Math.ceil((mark.x+radius)*size);
    const minY=Math.floor((mark.y-radius)*size),maxY=Math.ceil((mark.y+radius)*size);
    for(let iy=minY;iy<=maxY;iy++)for(let ix=minX;ix<=maxX;ix++){
      const dx=(ix+.5)/size-mark.x,dy=(iy+.5)/size-mark.y;
      const along=(dx*c+dy*s)/mark.length;
      if(along<0||along>1)continue;
      const arc=Math.sin(along*Math.PI);
      const width=mark.width*Math.pow(arc,.52);
      const across=Math.abs(-dx*s+dy*c-mark.bend*arc)/Math.max(width,1e-5);
      if(across>=1)continue;
      const edge=1-smooth(.38,1,across),ridge=.62+.38*(1-across*across);
      const end=Math.pow(arc,.28);
      const fold=!mark.needle?.94+.06*Math.cos(along*Math.PI*2):1;
      const value=edge*ridge*end*mark.height*fold,index=wrap(iy,size)*size+wrap(ix,size);
      field[index]=Math.max(field[index],value);
    }
  }
  return field;
}

/** Overlapping, slightly faceted turf lobes in colonies, including toroidal
 * neighbours. Store the profile, so each patch can be cut at a different
 * level by wear. No extra tile or individually drawn grass blades. */
function turfField(size:number,seed:number){
  const field=new Float32Array(size*size);
  const random=(id:number,channel:number)=>hash(id,channel,seed);
  for(let group=0;group<74;group++){
    const x=random(group,0),y=random(group,1),heading=random(group,2)*Math.PI*2;
    const spread=.022+.026*random(group,3),strength=.65+.35*random(group,4);
    for(let j=0;j<5;j++){
      const id=group*5+j,angle=heading+(random(id,5)-.5)*1.7;
      const c=Math.cos(angle),s=Math.sin(angle),along=(random(id,6)-.5)*spread*2.5;
      const across=(random(id,7)-.5)*spread*2;
      const cx=x+along*c-across*s,cy=y+along*s+across*c;
      const length=spread*(.48+.68*random(id,8)),width=length*(.37+.40*random(id,9));
      const radius=length*1.28;
      for(let iy=Math.floor((cy-radius)*size);iy<Math.ceil((cy+radius)*size);iy++)
        for(let ix=Math.floor((cx-radius)*size);ix<Math.ceil((cx+radius)*size);ix++){
          const dx=(ix+.5)/size-cx,dy=(iy+.5)/size-cy;
          const a=(dx*c+dy*s)/length,b=(dy*c-dx*s)/width;
          const d=Math.max(Math.hypot(a,b),Math.abs(a+.55*b),Math.abs(b-.37*a));
          const index=wrap(iy,size)*size+wrap(ix,size);
          field[index]=Math.max(field[index],strength*(1-smooth(.18,1.24,d)));
        }
    }
  }
  return field;
}

/** R pressed earth, G stone, B turf profile and pigment, A grouped litter pigment. */
export function groundDetailData(size: number = GROUND_SURFACE.textureSize, seed: number = GROUND_SURFACE.seed) {
  const data = new Uint8Array(size * size * 4), cells = 5;
  const litter=litterField(size,seed+307),turf=turfField(size,seed+421);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    // A periodic warp breaks the lattice without a visible wrap seam or per-fragment noise work.
    const su = u + (noise(u,v,3,seed+101)-.5)*.19 + (noise(u,v,7,seed+103)-.5)*.035;
    const sv = v + (noise(u,v,3,seed+107)-.5)*.19 + (noise(u,v,7,seed+109)-.5)*.035;
    // Broad shallow finger-pressure marks replace the former 19/43-cell grit.
    // Their gentle shoulders own tone, relief and roughness together in the material.
    const coarse = noise(su,sv,5,seed+13), middle = noise(su,sv,11,seed+17);
    const pressure = smooth(.38,.78,noise(su+.19,sv-.37,6,seed+31));
    const soil = clamp(.5+(coarse-.5)*.70+(middle-.5)*.19-(pressure-.42)*.12);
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
    const stone = clamp(.5+(noise(su,sv,4,seed+61)-.5)*.62+(noise(su,sv,13,seed+29)-.5)*.3-crack*.24);
    const i = (y * size + x) * 4;
    data[i] = Math.round(soil * 255); data[i + 1] = Math.round(stone * 255);
    const meadow=clamp(.40+(noise(su,sv,3,seed+211)-.5)*.54+(noise(su,sv,8,seed+223)-.5)*.36+turf[y*size+x]*.43);
    data[i + 2] = Math.round(meadow*255); data[i + 3] = Math.round(litter[y*size+x]*255);
  }
  return data;
}

const tiles = new WeakMap<Resources, {texture:THREE.DataTexture;users:number}>();
export function groundDetailTexture(owner: Resources) {
  if(owner.disposed)throw new Error('Ground detail owner destroyed');
  const cached = tiles.get(owner); if (cached) return cached.texture;
  const texture = owner.own(new THREE.DataTexture(groundDetailData(), GROUND_SURFACE.textureSize, GROUND_SURFACE.textureSize));
  texture.name = 'earth-rock-meadow-litter-linear';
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
