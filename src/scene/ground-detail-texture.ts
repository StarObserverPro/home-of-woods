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
/** Rasterize finite blades/leaves, including their wrapped copies. Shape, gaps and folds survive mip generation. */
function organicField(size:number,seed:number,kind:'grass'|'litter'){
  const field=new Float32Array(size*size),marks:OrganicMark[]=[];
  const random=(id:number,channel:number)=>hash(id,channel,seed);
  if(kind==='grass'){
    for(let colony=0;colony<64;colony++){
      const x=random(colony,1),y=random(colony,2),angle=random(colony,3)*Math.PI*2;
      // Neighboring roots share vigor: dense overlapping turf gives way to low
      // carpet and wide empty pockets, instead of repeating equal seven-leaf stamps.
      const vigor=smooth(.23,.69,noise(x,y,2,seed+71)*.72+noise(x,y,5,seed+73)*.28);
      if(random(colony,11)>.22+.78*vigor)continue;
      const blades=3+Math.floor(vigor*8+random(colony,12)*3),spread=.024+.030*vigor;
      for(let blade=0;blade<blades;blade++){
        const id=colony*14+blade,scale=.65+.55*vigor;
        marks.push({x:x+(random(id,4)-.5)*spread,y:y+(random(id,5)-.5)*spread,
          angle:angle+(random(id,6)-.5)*2.7,length:(.027+random(id,7)*.068)*scale,
          width:(.0036+random(id,8)*.0072)*(.55+.45*vigor),bend:(random(id,9)-.5)*.018*scale,
          height:(.30+.70*vigor)*(.58+random(id,10)*.40)});
      }
    }
  }else{
    for(let id=0;id<176;id++){
      const needle=random(id,6)<.31;
      marks.push({x:random(id,1),y:random(id,2),angle:random(id,3)*Math.PI*2,
        length:needle?.035+random(id,4)*.045:.045+random(id,4)*.088,
        width:needle?.0017+random(id,5)*.0015:.011+random(id,5)*.019,
        bend:(random(id,7)-.5)*.012,height:.39+random(id,8)*.55,needle});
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
      const arc=Math.sin(along*Math.PI),width=mark.width*(kind==='grass'?Math.pow(1-along,.55):Math.pow(arc,.65));
      const across=Math.abs(-dx*s+dy*c-mark.bend*arc)/Math.max(width,1e-5);
      if(across>=1)continue;
      const edge=1-smooth(.56,1,across),ridge=.28+.72*(1-across);
      const end=kind==='grass'?smooth(0,.08,along):Math.pow(arc,.27);
      const fold=kind==='litter'&&!mark.needle?.82+.18*Math.cos(along*11):1;
      const value=edge*ridge*end*mark.height*fold,index=wrap(iy,size)*size+wrap(ix,size);
      field[index]=Math.max(field[index],value);
    }
  }
  return field;
}

/** R earth, G stone, B rooted blade carpet, A overlapping litter. No common all-material noise channel. */
export function groundDetailData(size: number = GROUND_SURFACE.textureSize, seed: number = GROUND_SURFACE.seed) {
  const data = new Uint8Array(size * size * 4), cells = 5;
  const grass=organicField(size,seed+211,'grass'),litter=organicField(size,seed+307,'litter');
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    // A periodic warp breaks the lattice without a visible wrap seam or per-fragment noise work.
    const su = u + (noise(u,v,3,seed+101)-.5)*.19 + (noise(u,v,7,seed+103)-.5)*.035;
    const sv = v + (noise(u,v,3,seed+107)-.5)*.19 + (noise(u,v,7,seed+109)-.5)*.035;
    const coarse = noise(su,sv,7,seed+13), middle = noise(su,sv,19,seed+17);
    const fine = noise(su,sv,43,seed+23);
    const pores = smooth(.59,.84,noise(su+.19,sv-.37,29,seed+31))*smooth(.3,.68,coarse);
    const soil = clamp(.5+(coarse-.5)*.56+(middle-.5)*.38+(fine-.5)*.18-pores*.12);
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
    data[i + 2] = Math.round(grass[y*size+x]*255); data[i + 3] = Math.round(litter[y*size+x]*255);
  }
  return data;
}

const tiles = new WeakMap<Resources, {texture:THREE.DataTexture;users:number}>();
export function groundDetailTexture(owner: Resources) {
  if(owner.disposed)throw new Error('Ground detail owner destroyed');
  const cached = tiles.get(owner); if (cached) return cached.texture;
  const texture = owner.own(new THREE.DataTexture(groundDetailData(), GROUND_SURFACE.textureSize, GROUND_SURFACE.textureSize));
  texture.name = 'earth-rock-grass-litter-linear';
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
