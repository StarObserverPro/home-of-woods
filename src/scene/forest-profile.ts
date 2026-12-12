import * as THREE from 'three';
import {ConvexGeometry} from 'three/addons/geometries/ConvexGeometry.js';
import {treeSolidShadowVertexCount} from './tree-shadow-range.ts';
import {treeTrunkRadius} from '../world/tree-dimensions.ts';
import type {Tree} from '../world/layout.ts';

const directions=[
  [1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],
  [1,.45,1],[-1,-.45,1],[-1,.45,-1],[1,-.45,-1],
].map(axis=>new THREE.Vector3(...axis));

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
  const positions:number[]=[],colors:number[]=[],point=new THREE.Vector3();
  const stem=new THREE.Color().fromBufferAttribute(c,0);
  function emit(g:THREE.BufferGeometry,support?:THREE.Vector3[],sourceIds?:number[]){
    const attr=g.getAttribute('position');
    for(let i=0;i<(g.index?.count??attr.count);i++){
      const j=g.index?g.index.getX(i):i;
      point.fromBufferAttribute(attr,j);
      positions.push(point.x,point.y,point.z);
      if(support&&sourceIds){
        // A convex hull reorders the selected vertices but introduces no
        // new ones. Carry the original top/underside colour through the LOD.
        const sourceId=sourceIds[support.findIndex(v=>v.equals(point))];
        if(sourceId===undefined)throw Error('Tree profile lost a source crown vertex');
        colors.push(c.getX(sourceId),c.getY(sourceId),c.getZ(sourceId));
      }else colors.push(stem.r,stem.g,stem.b);
    }
    g.dispose();
  }
  const up=new THREE.Vector3(0,1,0);
  function limb(a:THREE.Vector3,b:THREE.Vector3,r:number,sides:number){
    const axis=b.clone().sub(a),length=axis.length();
    if(length<.025)return;
    const g=new THREE.CylinderGeometry(r*.28,r,length,sides,1,true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,axis.normalize()));
    g.translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);emit(g);
  }
  const lobes:{center:THREE.Vector3;span:number}[]=[];
  for(const part of crownLobes(source,wood)){
    const best=directions.map(()=>-Infinity),support=directions.map(()=>new THREE.Vector3());
    const sourceIds:number[]=[];
    for(const i of part){
      point.fromBufferAttribute(p,i);
      for(let j=0;j<directions.length;j++){
        const score=point.dot(directions[j]);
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
    if(Math.hypot(center.x-base.x,center.z-base.z)>span*.32)limb(base,center,r*.28,3);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();geometry.computeBoundingSphere();geometry.computeBoundingBox();
  return geometry;
}
