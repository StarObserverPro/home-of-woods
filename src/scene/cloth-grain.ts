import {TENT_CLOTH} from '../content/tent.ts';

/** Same undyed felt as the tent. Keep the stepped tent border out of a shirt.
 * Cache just the scalar field, never a renderer's texture or UV transform. */
export const clothHash = (x:number,y:number) => {
  let value = Math.imul(x + 17, 374761393) ^ Math.imul(y + 113, 668265263);
  value = Math.imul(value ^ value >>> 13, 1274126177);
  return ((value ^ value >>> 16) >>> 0) / 4294967295;
};
let relief:Float32Array|undefined;
export function feltHeight() {
  if (relief) return relief;
  const n=TENT_CLOTH.fiberResolution;
  relief=new Float32Array(n*n);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)
    relief[y*n+x]=.42*clothHash(x,y)+.35*clothHash(Math.floor((x+y%7)/4),Math.floor(y/2))
      +.23*clothHash(Math.floor(x/11),Math.floor(y/11));
  return relief;
}
