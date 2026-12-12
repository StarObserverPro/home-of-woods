import * as THREE from 'three';
import type {Print} from '../content/garments.ts';
import type {Resources} from './resources.ts';

const byOwner=new WeakMap<Resources,WeakMap<THREE.DataTexture,Map<Print,THREE.DataTexture>>>();
/** Ink knocks back the neutral yarn dye only. All colours share the same
 * filtered print; the existing normal and roughness textures remain in place. */
export function clothPrint(r:Resources,source:THREE.DataTexture,print:Print){
  if(print==='plain')return source;
  let templates=byOwner.get(r);
  if(!templates){templates=new WeakMap();byOwner.set(r,templates);}
  let prints=templates.get(source);
  if(!prints){prints=new Map();templates.set(source,prints);}
  const ready=prints.get(print);
  if(ready)return ready;
  const {width:n,data}=source.image;
  if(!data)throw new Error("Missing cloth texture pixels");
  const color=new Uint8Array(data.length);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=(x+.5)/n,v=(y+.5)/n;
    const a=Math.abs(u-.5),b=Math.abs(v-.5);
    const bar=(t:number)=>t<.12?.81:t>.177&&t<.206?.71:t>.425&&t<.453?.89:1;
    const chevron=((u*8+Math.abs(v*4%1-.5)*2)%1);
    const ink=print==='check'?bar(a)*bar(b)
      :print==='pin'?((u*3)%1<.09?.72:(u*3)%1<.18?.93:1)
      :chevron<.42?.87:chevron<.56?.76:1;
    const i=(y*n+x)*4;
    color[i]=color[i+1]=color[i+2]=Math.round(data[i]*ink);color[i+3]=255;
  }
  const map=r.own(new THREE.DataTexture(color,n,n));
  map.name=source.name+'-'+print;map.channel=source.channel;map.colorSpace=source.colorSpace;
  map.minFilter=source.minFilter;map.magFilter=source.magFilter;map.generateMipmaps=true;
  map.wrapS=source.wrapS;map.wrapT=source.wrapT;map.anisotropy=source.anisotropy;
  map.repeat.copy(source.repeat);map.userData={...source.userData,print};map.needsUpdate=true;
  prints.set(print,map);
  return map;
}
