import * as THREE from 'three';
import {createRockGeometry} from './rock-geometry.ts';
import type {ROAD_RELIEF} from '../content/road-relief.ts';

export type RoadStoneKind=(typeof ROAD_RELIEF.stoneTypes)[number]['name'];

/** Cleaved shards use a broken rim and a stepped cap, unlike the rounder
 * stones cut from the shared valley rock templates. All profiles are closed. */
function fracture(shale:boolean){
  const outline=shale?[[.97,-.19],[.53,.78],[-.54,.84],[-.97,.21],[-.85,-.49],[-.20,-.91],[.74,-.62]]:
    [[.95,-.08],[.26,.76],[-.73,.53],[-.79,-.54],[.21,-.96]];
  const vertices:number[]=[],indices:number[]=[],n=outline.length;
  for(const [r,y,dx,dz] of [[.77,-.66,0,0],[1,.12,0,0],shale?[.83,.56,.06,-.03]:[.52,.58,-.15,.04]]){
    for(const [x,z] of outline){
      const cut=shale?.14*x-.065*z:.23*x+.09*z;
      vertices.push(x*r+dx,y+cut*(y>0?1:.3),z*r+dz);
    }
  }
  // The perimeter advances clockwise as seen from above (+Y).
  for(let i=0;i<n;i++){
    const j=(i+1)%n;
    for(let layer=0;layer<2;layer++){
      const a=layer*n+i,b=layer*n+j;
      indices.push(a,a+n,b,b,a+n,b+n);
    }
    indices.push(3*n,i,j,3*n+1,2*n+j,2*n+i);
  }
  vertices.push(0,-.7,0,shale?.05:-.26,shale?.62:.82,0);
  const base=new THREE.BufferGeometry();
  base.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));base.setIndex(indices);
  const g=base.toNonIndexed();base.dispose();g.computeVertexNormals();return g;
}

export function roadStoneGeometry(kind:RoadStoneKind){
  const g=kind==='shale'||kind==='quartz'?fracture(kind==='shale'):
    createRockGeometry(kind==='andesite'?'talus':kind==='river'?'river':'field',kind==='ironstone'?2:1,'horizon');
  const p=g.getAttribute('position'),normals=g.getAttribute('normal'),colors=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++){
    const y=p.getY(i),cap=THREE.MathUtils.smoothstep(y,-.28,.62);
    const vein=kind==='shale'?Math.max(0,1-Math.abs(y-.14)*5)*.12:0;
    const face=.76+.20*cap+.12*Math.max(0,normals.getY(i))+vein;
    colors.set([face*(1+.055*(1-cap)),face,face*(.90+.12*cap)],3*i);
  }
  g.setAttribute('color',new THREE.BufferAttribute(colors,3));g.computeBoundingBox();g.computeBoundingSphere();
  g.name='path-'+kind;return g;
}
