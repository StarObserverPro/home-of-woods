import type {BufferGeometry} from 'three';
import {MOUNTAINS} from '../content/environment.ts';
import {buildMountainSurface,mountainFromSurface,mountainLayout} from './mountain-geometry.js';
import type {MountainSurface} from './mountain-geometry.js';

// Increment the version for changes to carving, pigmentation or data layout.
// The ordered definitions also guard against stale positions, LOD or seeds.
const version=0x484d5401,headerWords=3;
const layouts=MOUNTAINS.map(mountainLayout);
const length=headerWords+layouts.reduce((n,m)=>n+3*m.vertices+m.faces,0);

function fingerprint(values:Uint8Array|Uint32Array){
  let key=2166136261;
  for(let i=0;i<values.length;i++)key=Math.imul(key^values[i],16777619);
  return key>>>0;
}
const definitions=fingerprint(new TextEncoder().encode(JSON.stringify(MOUNTAINS)));

export function packMountains():ArrayBuffer {
  const buffer=new ArrayBuffer(length*4),words=new Uint32Array(buffer);
  let offset=headerWords;
  for(const spec of MOUNTAINS){
    const {positions,faces}=buildMountainSurface(spec);
    new Float32Array(buffer,offset*4,positions.length).set(positions);
    offset+=positions.length;
    words.set(faces,offset);
    offset+=faces.length;
  }
  words.set([version,definitions,fingerprint(words.subarray(headerWords))]);
  return buffer;
}

export function unpackMountains(buffer:ArrayBuffer):BufferGeometry[]|undefined {
  if(buffer.byteLength!==length*4)return;
  const words=new Uint32Array(buffer);
  if(words[0]!==version||words[1]!==definitions||words[2]!==fingerprint(words.subarray(headerWords)))return;

  // Validate the full set before creating any resource. Counts always come
  // from the live definitions, never from externally supplied offsets.
  const surfaces:MountainSurface[]=[];
  let offset=headerWords;
  for(const [i,spec] of MOUNTAINS.entries()){
    const layout=layouts[i];
    const positions=new Float32Array(buffer,offset*4,3*layout.vertices);
    offset+=positions.length;
    const faces=words.subarray(offset,offset+layout.faces);
    offset+=faces.length;
    const [sx,sz]=spec.segments,[cx,cz]=spec.center,[rx,rz]=spec.radius;
    for(let k=0;k<layout.vertices-1;k++){
      const x=positions[k*3],y=positions[k*3+1],z=positions[k*3+2];
      // Each displaced sample must remain in its own cell. This bound
      // preserves winding and prevents folded or degenerate triangles.
      const dx=Math.abs(((x-cx)/rx+1)*sx/2-k%(sx+1));
      const dz=Math.abs(((z-cz)/rz+1)*sz/2-Math.floor(k/(sx+1)));
      if(!(dx<.25&&dz<.25&&y>=spec.baseY&&y<spec.baseY+spec.height*1.5))return;
    }
    const bottom=positions.length-3;
    if(positions[bottom]!==cx||positions[bottom+1]!==-65||positions[bottom+2]!==cz)return;
    for(let k=0;k<faces.length;k++)if((faces[k]>>>24)>2)return;
    surfaces.push({positions,faces});
  }
  return surfaces.map((surface,i)=>mountainFromSurface(MOUNTAINS[i],surface));
}
