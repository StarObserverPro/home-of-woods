import * as THREE from 'three';
import {ConvexGeometry} from 'three/addons/geometries/ConvexGeometry.js';
import {treeSolidShadowVertexCount} from './tree-shadow-range.ts';
import {treeTrunkRadius} from '../world/tree-dimensions.ts';
import type {Tree} from '../world/layout.ts';
import {treeVisual} from '../world/tree-appearance.ts';

const whorlDirections=[
  [1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],
  [1,.45,1],[-1,-.45,1],[-1,.45,-1],[1,-.45,-1],
].map(axis=>new THREE.Vector3(...axis));
// Two staggered rings see the upper and lower shoulders of each lobe.
// A single equator collapses the side view into diamonds.
function shoulderDirections(sides:number,rise:number){
  const directions=[new THREE.Vector3(0,1,0),new THREE.Vector3(0,-1,0)];
  for(let i=0;i<sides;i++){
    const angle=2*i*Math.PI/sides;
    directions.push(new THREE.Vector3(Math.cos(angle),i%2 ? rise : -rise,Math.sin(angle)));
  }
  return directions;
}
const leafDirections=shoulderDirections(10,.45),sprayDirections=shoulderDirections(8,.60);

/** Recover the separate authored crown lobes from the packed, unindexed mesh.
 * Their actual extrema and tints survive; do not bridge gaps with one hull. */
function crownLobes(source:THREE.BufferGeometry,wood:number) {
  const p=source.getAttribute('position'),count=(p.count-wood)/3;
  const parent=Int32Array.from({length:count},(_,i)=>i),owner=new Map<string,number>();
  function find(i:number):number{
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}
    return i;
  }
  for(let i=wood;i<p.count;i++){
    const key=Math.round(p.getX(i)*1e4)+','+Math.round(p.getY(i)*1e4)+','+Math.round(p.getZ(i)*1e4);
    const face=Math.floor((i-wood)/3),other=owner.get(key);
    if(other===undefined)owner.set(key,face);else parent[find(face)]=find(other);
  }
  const parts=new Map<number,number[]>();
  for(let f=0;f<count;f++){
    const key=find(f),start=wood+f*3;
    let part=parts.get(key);if(!part){part=[];parts.set(key,part);}
    part.push(start,start+1,start+2);
  }
  return parts.values();
}

/** Static middle-distance template. Solid shadows still use the original wood. */
export function createTreeProfile(source:THREE.BufferGeometry,tree:Tree){
  const wood=treeSolidShadowVertexCount(source),p=source.getAttribute('position'),c=source.getAttribute('color');
  if(!wood||wood>=p.count)throw Error('Expected a packed standing tree');
  const species=treeVisual(tree).species,spray=!!tree.woodland&&tree.kind==='pine';
  const round=tree.woodland?!spray:species!==1&&species!==2;
  const directions=round ? leafDirections : spray ? sprayDirections : whorlDirections;
  const positions:number[]=[],colors:number[]=[],normals:number[]=[],point=new THREE.Vector3();
  const n=source.getAttribute('normal');
  function emitCrown(i:number){
    positions.push(p.getX(i),p.getY(i),p.getZ(i));
    colors.push(c.getX(i),c.getY(i),c.getZ(i));
    normals.push(n.getX(i),n.getY(i),n.getZ(i));
  }
  const stem=new THREE.Color().fromBufferAttribute(c,0);
  function emit(g:THREE.BufferGeometry,support?:THREE.Vector3[],sourceIds?:number[]){
    const attr=g.getAttribute('position'),normal=g.getAttribute('normal');
    for(let i=0;i<(g.index?.count??attr.count);i++){
      const j=g.index?g.index.getX(i):i;
      point.fromBufferAttribute(attr,j);
      if(support&&sourceIds){
        // A convex hull reorders the selected vertices but introduces no
        // new ones. Carry the original tint and smooth normal through the LOD.
        const sourceId=sourceIds[support.findIndex(v=>v.equals(point))];
        if(sourceId===undefined)throw Error('Tree profile lost a source crown vertex');
        emitCrown(sourceId);
      }else{
        positions.push(point.x,point.y,point.z);
        colors.push(stem.r,stem.g,stem.b);
        normals.push(normal.getX(j),normal.getY(j),normal.getZ(j));
      }
    }
    g.dispose();
  }
  const up=new THREE.Vector3(0,1,0);
  function limb(a:THREE.Vector3,b:THREE.Vector3,r:number,sides:number){
    const axis=b.clone().sub(a),length=axis.length();
    if(length<.025)return;
    const g=new THREE.CylinderGeometry(sides===3?0:r*.28,r,length,sides,1,true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,axis.normalize()));
    g.translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);emit(g);
  }
  const lobes:{center:THREE.Vector3;span:number}[]=[];
  for(const part of crownLobes(source,wood)){
    // Normalise the elevation for flat boughs and narrow, tall poplars.
    // The stacked cones keep their original rim and tip directions.
    let heightScale=1;
    if(round||spray){
      const box=new THREE.Box3();
      for(const i of part)box.expandByPoint(point.fromBufferAttribute(p,i));
      const size=box.getSize(new THREE.Vector3());
      // A distant broadleaf cluster may already be a single icosahedron.
      // Keep its closed shell at no extra cost over a twelve-point hull.
      if(round&&part.length<=60){
        for(const i of part)emitCrown(i);
        lobes.push({center:box.getCenter(new THREE.Vector3()),span:Math.max(size.x,size.z)});
        continue;
      }
      heightScale=(size.x+size.z)/Math.max(.001,2*size.y);
    }
    const best=directions.map(()=>-Infinity),support=directions.map(()=>new THREE.Vector3());
    const sourceIds:number[]=[];
    for(const i of part){
      point.fromBufferAttribute(p,i);
      for(let j=0;j<directions.length;j++){
        const d=directions[j];
        const score=point.x*d.x+point.z*d.z+point.y*d.y*heightScale;
        if(score>best[j]){best[j]=score;support[j].copy(point);sourceIds[j]=i;}
      }
    }
    const corners=support.filter((v,i)=>support.findIndex(w=>w.distanceToSquared(v)<1e-10)===i);
    if(corners.length<4)continue;
    const bounds=new THREE.Box3().setFromPoints(corners);
    const center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
    if(Math.min(size.x,size.y,size.z)<1e-4)continue;
    const hull=new ConvexGeometry(corners);
    emit(hull,support,sourceIds);
    lobes.push({center,span:Math.max(size.x,size.z)});
  }
  if(!lobes.length)throw Error('Missing closed tree crown');
  const tip=lobes.reduce((a,b)=>a.center.y>b.center.y?a:b).center;
  const r=treeTrunkRadius(tree)/tree.scale;
  const top=tip.clone();top.x*=.45;top.z*=.45;
  limb(new THREE.Vector3(0,-.05,0),top,r,5);
  for(const {center,span} of lobes){
    const base=top.clone().multiplyScalar(Math.max(.18,(center.y-span*.28)/top.y));
    // Needle pads already start on the bough. At profile scale only
    // genuinely separated tips need an extra three-face woody connection.
    if(Math.hypot(center.x-base.x,center.z-base.z)>span*(spray ? .62 : .32))limb(base,center,r*.28,3);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geometry.computeBoundingSphere();geometry.computeBoundingBox();
  return geometry;
}
