import * as THREE from 'three';
import {expeditionHabitatAt,expeditionHeightAt,expeditionWaterAt} from '../world/forest-expedition.ts';
import type {ExpeditionLayout} from '../world/forest-expedition.ts';
import {groundCoverAt,roadEdgeOffset,roadPressure,routeFrameAt} from '../world/ground-cover.ts';

/** Terrain vertices and natural-stone contact colors share the same cover semantics. */
export function expeditionSurfaceCover(current:ExpeditionLayout,x:number,y:number,z:number,roadCoverage?:number,normalY?:number,water=expeditionWaterAt(current.id,z)){
  const habitat=expeditionHabitatAt(current,x,z);
  const bankDistance=Math.abs(x-water.x);
  const shore=1-THREE.MathUtils.smoothstep(bankDistance,current.definition.stream.halfWidth,current.definition.stream.bankWidth);
  let up=normalY===undefined?1:Math.abs(normalY);
  if(normalY===undefined){
    const span=.3,sample=(x:number,z:number)=>expeditionHeightAt(current.id,x,z);
    const dx=(sample(x+span,z)-sample(x-span,z))/(span*2),dz=(sample(x,z+span)-sample(x,z-span))/(span*2);
    up=1/Math.hypot(1,dx,dz);
  }
  const rock=1-THREE.MathUtils.smoothstep(up,.5,.86);
  const scree=shore*(1-rock)*THREE.MathUtils.smoothstep(y-water.y,-.1,.8)*(1-THREE.MathUtils.smoothstep(y-water.y,1.5,3.2));
  // A zero override requests the pre-road habitat for the terrain vertices.
  // Actual plants and rock contacts use the same corridors as the material.
  let roadDistance=0,roadHalfWidth:number|undefined;
  if(roadCoverage===undefined){
    let frame=routeFrameAt(current.routes[0].points,x,z,current.routes[0].halfWidth);
    for(const route of current.routes.slice(1)){
      const candidate=routeFrameAt(route.points,x,z,route.halfWidth);
      if(candidate.distance-candidate.width<frame.distance-frame.width)frame=candidate;
    }
    const stationDistance=Math.min(Math.hypot(x-current.spawn.x,z-current.spawn.z)*.53,Math.hypot(x-current.supply.x,z-current.supply.z)*.5);
    const station=1-THREE.MathUtils.smoothstep(stationDistance,1.2,3.2);
    roadDistance=frame.distance;roadHalfWidth=frame.width;
    roadCoverage=Math.max(roadPressure(roadDistance,roadHalfWidth,roadEdgeOffset(x,z)),station);
  }
  const cover=groundCoverAt(x,z,{forest:1-habitat.openness*.82,moisture:habitat.moisture,
    roadDistance,roadHalfWidth,roadCoverage,exposedRock:rock,scree,soilPocket:1-rock*.7});
  return {habitat,water,shore,rock,scree,cover};
}

// Both a direct entrance and a trail preview use exactly the same terrain
// buffers. The generator never touches a renderer, texture or scene owner.
export function* terrainSteps(current:ExpeditionLayout,grid:{positions:Float32Array;indices:Uint16Array|Uint32Array}=current.grid,
  waterAt?:(z:number)=>{x:number;y:number}):Generator<void,THREE.BufferGeometry> {
  const {positions,indices} = grid;
  const normals=new Float32Array(positions.length);
  const a=new THREE.Vector3(), b=new THREE.Vector3(), c=new THREE.Vector3();
  // Area-weighted vertex normals in index order, split across idle slices.
  for(let i=0;i<indices.length;i+=3){
    if(i%(3*512)===0)yield;
    b.fromArray(positions,indices[i+1]*3);
    a.fromArray(positions,indices[i]*3).sub(b);
    c.fromArray(positions,indices[i+2]*3).sub(b).cross(a);
    for(let k=i;k<i+3;k++){
      const vertex=indices[k]*3;
      normals[vertex]+=c.x; normals[vertex+1]+=c.y; normals[vertex+2]+=c.z;
    }
  }
  const colors=new Float32Array(positions.length),landforms=new Float32Array(colors.length/3*4);
  const palette=current.definition.palette,grassColor=new THREE.Color(palette.ground),shade=new THREE.Color(palette.shade);
  const bare=new THREE.Color('#8c795b'),litter=new THREE.Color('#77674b'),stone=new THREE.Color(palette.rock),color=new THREE.Color();
  for(let i=0;i<colors.length;i+=3){
    if(i%(3*128)===0)yield;
    a.fromArray(normals,i).normalize().toArray(normals,i);
    const x=positions[i],y=positions[i+1],z=positions[i+2];
    const {habitat,water,shore,rock,scree,cover}=expeditionSurfaceCover(current,x,y,z,0,normals[i+1],waterAt?.(z));
    const moisture=Math.max(habitat.moisture*.42,shore*(1-THREE.MathUtils.smoothstep(y-water.y,.18,2)));
    landforms.set([rock,scree,cover.forest,moisture],i/3*4);
    color.copy(bare).lerp(grassColor,cover.grass).lerp(litter,cover.litter).lerp(stone,Math.max(rock,scree));
    color.lerp(shade,habitat.moisture*.10);color.toArray(colors,i);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geometry.setIndex(new THREE.BufferAttribute(indices,1));
  geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3));
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  geometry.setAttribute('groundLandform',new THREE.BufferAttribute(landforms,4));
  return geometry;
}

export function finishTerrain<T>(steps:Generator<void,T>):T {
  for(;;){
    const next=steps.next();
    if(next.done)return next.value;
  }
}
