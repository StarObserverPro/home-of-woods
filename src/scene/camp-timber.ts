import * as THREE from 'three';
import {woodToneHash} from '../content/wood-tones.ts';
import type {WoodFinish} from '../content/wood-grain.ts';
import {createCabinTimberGeometry} from './cabin/geometry.ts';
import type {CabinAxis,CabinSize} from './cabin/geometry.ts';
import {woodCoordinates} from './wood-grain.ts';

type BoardOptions={axis?:CabinAxis; finish?:WoodFinish; fitted?:boolean};

/** The original section and ends own the joints. Curvature lives between them. */
export function campBoard(size:CabinSize,seed:string|number,{axis,finish='weathered',fitted=false}:BoardOptions={}){
  const lengthAxis=axis??(['x','y','z'] as const)[size.indexOf(Math.max(...size))];
  const index=['x','y','z'].indexOf(lengthAxis),thickness=Math.min(...size.filter((_,i)=>i!==index));
  const direction=woodToneHash(seed)%2===0?1:-1;
  const shape=finish==='weathered' || finish==='split' ? 1 : .42;
  const bow=fitted?0:direction*Math.min(size[index]*.014,thickness*.15)*shape;
  const g=createCabinTimberGeometry(size,{
    axis:lengthAxis,seed,bevel:Math.min(thickness*.14,.032),edgeWear:fitted?0:Math.min(thickness*.068,.021)*shape,
    cup:fitted?0:thickness*.026*shape,flatTop:fitted,bow,
  });
  return woodCoordinates(g,'board',lengthAxis,seed,finish);
}

type RoundOptions={
  kind?:'log'|'branch'|'stump'|'turned';
  finish?:WoodFinish; end?:WoodFinish; sides?:number;
};

/** A seeded round section with fixed, planar end rings. Bark recession and
 * eccentricity are baked into the side rings, so shadow and ray hits agree. */
export function campRoundTimber(top:number,bottom:number,length:number,seed:string|number,{
  kind='log',finish=kind==='turned'?'worked':'bark',end='cut',sides=9,
}:RoundOptions={}){
  const rows=kind==='branch'?7:kind==='turned'?4:5;
  const g=new THREE.CylinderGeometry(top,bottom,length,sides,rows);
  woodCoordinates(g,kind==='turned'?'round-board':'raw','y',seed,(_,cut)=>cut?end:finish);
  const p=g.getAttribute('position'),uv=g.getAttribute('uv');
  const phase=woodToneHash(seed)/4294967296*Math.PI*2;
  const radius=Math.min(top,bottom);
  const curvature=kind==='branch'?.48:kind==='turned'?.24:kind==='stump'?0:.23;
  const bow=Math.min(length*.052,radius*curvature);
  const flank=kind==='turned'?.035:kind==='stump'?.16:.105;
  const variation=kind==='turned'?.025:kind==='stump'?.28:.08;
  // CylinderGeometry writes side rows first and duplicated cap vertices last.
  for(let j=1;j<rows;j++)for(let i=0;i<=sides;i++){
    const v=j*(sides+1)+i,t=1-uv.getY(v),a=i/sides*Math.PI*2;
    const envelope=Math.sin(Math.PI*t);
    const elbow=Math.min(t/.41,(1-t)/.59);
    const center=bow*(.64*envelope+.36*elbow);
    const flutes=.5+.5*Math.cos(3*a+phase+t*.68);
    const swell=Math.cos(2*a-phase+t*2.1)*variation;
    const r=1+envelope*(swell-flank*flutes);
    p.setXYZ(v,p.getX(v)*r+Math.cos(phase)*center,p.getY(v),p.getZ(v)*r+Math.sin(phase)*center);
  }
  g.computeVertexNormals();
  const n=g.getAttribute('normal');
  const a=new THREE.Vector3(),b=new THREE.Vector3();
  for(let j=0;j<=rows;j++){
    const first=j*(sides+1),last=first+sides;
    a.fromBufferAttribute(n,first).add(b.fromBufferAttribute(n,last)).normalize();
    n.setXYZ(first,a.x,a.y,a.z);n.setXYZ(last,a.x,a.y,a.z);
  }
  g.computeBoundingBox();g.computeBoundingSphere();
  g.userData.campRoundTimber={rows,sides,kind,bow};
  return g;
}

/** Turned bowl with a continuous bottom, wall, lip and hollow. */
export function campWoodBowl(radius:number,height:number,seed:string){
  const points=[
    [0,0],[.53,0],[.69,.11],[.91,.60],[1,.91],[.99,1],
    [.88,1],[.83,.83],[.66,.41],[.46,.23],[0,.23],
  ].map(([r,y])=>new THREE.Vector2(r*radius,y*height));
  return woodCoordinates(new THREE.LatheGeometry(points,12),'round-board','y',seed,'worked');
}
