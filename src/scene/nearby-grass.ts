import * as THREE from 'three';
import {NEARBY_GRASS as G,NEAR_DETAIL as D} from '../content/forest-detail.ts';
import {chunkKey} from '../world/regions.ts';
import {clayGrassTuft} from './understory-clay-geometry.js';
import {inDetailView} from './near-detail-view.ts';
import type {Resources} from './resources.ts';

type Point={x:number;z:number};
type Planted={id:number;matrix:THREE.Matrix4;color:THREE.Color;sphere:THREE.Sphere};

// A culled or not-yet-rendered mesh can have an upload pending. Merge the
// changed spans into that range until the renderer consumes it.
function upload(attribute:THREE.InstancedBufferAttribute,first:number,end:number){
  const size=attribute.itemSize,previous=attribute.updateRanges[0];
  let start=first*size,limit=end*size;
  if(previous){
    start=Math.min(start,previous.start);limit=Math.max(limit,previous.start+previous.count);
    attribute.clearUpdateRanges();
  }
  attribute.addUpdateRange(start,limit-start);attribute.needsUpdate=true;
}

/**
 * A habitat supplies cheap world-space seeds. Only the player's neighbourhood
 * earns a ground transform, colour and a slot in the shared draw. Camera
 * position can suppress that draw, never load a patch elsewhere on the map.
 */
export function createNearbyGrass<P extends Point>(owner:Resources,seeds:readonly P[],
  plant:(seed:P,transform:THREE.Object3D,color:THREE.Color)=>void,name:string){
  const cell=(x:number,z:number)=>x*65536+z;
  const bins=new Map<number,number[]>(),keys:string[]=[];
  for(const [i,p] of seeds.entries()){
    const key=cell(Math.floor(p.x/G.cell),Math.floor(p.z/G.cell));
    let list=bins.get(key);if(!list)bins.set(key,list=[]);
    list.push(i);keys.push(chunkKey(p));
  }
  const geometry=owner.geometry('rooted-grass-tuft',clayGrassTuft);
  if(!geometry.boundingSphere)geometry.computeBoundingSphere();
  const material=owner.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.9}));
  // Root positions and player coordinates belong to the same map. Only one
  // uniform moves while walking. Never rewrite a matrix just to taper a tuft.
  const playerXZ=new THREE.Vector2();
  material.onBeforeCompile=shader=>{
    shader.uniforms.howGrassPlayer={value:playerXZ};
    shader.vertexShader='uniform vec2 howGrassPlayer;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      vec2 rootDelta=instanceMatrix[3].xz-howGrassPlayer;
      float growth=1.-smoothstep(${((D.draw-D.fade)**2).toFixed(5)},${(D.draw**2).toFixed(5)},dot(rootDelta,rootDelta));
      transformed*=growth;`);
  };
  material.customProgramCacheKey=()=>`nearby-grass:${D.draw}:${D.fade}`;
  const capacity=Math.max(1,Math.min(G.maxTufts,seeds.length));
  const mesh=owner.own(new THREE.InstancedMesh(geometry,material,capacity));
  const transform=new THREE.Object3D(),tint=new THREE.Color();
  mesh.name=name;mesh.userData.nearGrass=true;mesh.receiveShadow=true;mesh.castShadow=false;
  mesh.count=0;mesh.visible=false;
  mesh.setColorAt(0,tint);mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  const resident=new Map<number,Planted>(),near:number[]=[],previous:number[]=[];
  const slots=new Int32Array(capacity),projection=new THREE.Matrix4(),frustum=new THREE.Frustum(),worldSphere=new THREE.Sphere();
  mesh.userData.nearGrassSlots=slots;
  let lastX=NaN,lastZ=NaN,oldChunks:ReadonlySet<string>|undefined,lastRevision:number|undefined;
  let loads=0,releases=0,writes=0;
  function refresh(player:Point,chunks?:ReadonlySet<string>){
    const {x,z}=player;near.length=0;
    for(let i=Math.floor((x-G.release)/G.cell);i<=Math.floor((x+G.release)/G.cell);i++){
      for(let j=Math.floor((z-G.release)/G.cell);j<=Math.floor((z+G.release)/G.cell);j++){
        const list=bins.get(cell(i,j));if(!list)continue;
        for(const k of list){
          const p=seeds[k],r=resident.has(k)?G.release:G.load;
          if((p.x-x)**2+(p.z-z)**2<=r*r&&(!chunks||chunks.has(keys[k])))near.push(k);
        }
      }
    }
    if(near.length>capacity){
      const d=(k:number)=>(seeds[k].x-x)**2+(seeds[k].z-z)**2;
      near.sort((a,b)=>d(a)-d(b)||a-b);near.length=capacity;
    }
    near.sort((a,b)=>a-b);
    if(near.length===previous.length&&near.every((k,i)=>k===previous[i]))return;
    const keep=new Set(near);
    for(const k of resident.keys())if(!keep.has(k)){resident.delete(k);releases++;}
    for(let i=0;i<near.length;i++){
      const k=near[i];
      if(!resident.has(k)){
        plant(seeds[k],transform,tint);transform.updateMatrix();
        const matrix=transform.matrix.clone();
        resident.set(k,{id:++loads,matrix,color:tint.clone(),sphere:geometry.boundingSphere!.clone().applyMatrix4(matrix)});
      }
      previous[i]=k;
    }
    previous.length=near.length;
  }
  return {mesh,capacity,chunkKeys:new Set(keys),
    update(player:Point,camera?:THREE.Camera,viewportHeight=0,chunks?:ReadonlySet<string>,revision?:number){
      const {x,z}=player;
      // At map scale even the closest leaf is subpixel. Never follow a
      // detached inspection camera to another part of the valley.
      const reach=camera?Math.max(2.5,Math.hypot(camera.position.x-x,camera.position.z-z)-G.release):0;
      const far=camera&&viewportHeight>0&&reach>0&&
        G.tipHeight*Math.abs(camera.projectionMatrix.elements[5])*viewportHeight/(2*reach)<G.minPixels;
      if(far){
        releases+=resident.size;resident.clear();previous.length=0;lastX=lastZ=NaN;
        mesh.count=0;mesh.visible=false;return 0;
      }
      if(lastX!==x||lastZ!==z||oldChunks!==chunks||revision!==lastRevision||(chunks&&revision===undefined)){
        refresh(player,chunks);lastX=x;lastZ=z;oldChunks=chunks;lastRevision=revision;
      }
      playerXZ.set(x,z);
      if(resident.size&&camera){
        camera.updateWorldMatrix(true,false);mesh.updateWorldMatrix(true,false);
        projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(projection,camera.coordinateSystem,camera.reversedDepth);
      }
      // Cache residency includes the exit margin. The compact prefix used by
      // both the colour pass and the ground shadows never includes that margin.
      let count=0,first=capacity,end=0;
      for(const k of previous){
        const p=seeds[k];
        if((p.x-x)**2+(p.z-z)**2>=D.draw**2)continue;
        const item=resident.get(k)!;
        if(camera&&!inDetailView(camera,frustum,worldSphere.copy(item.sphere).applyMatrix4(mesh.matrixWorld)))continue;
        if(slots[count]!==item.id){
          mesh.setMatrixAt(count,item.matrix);mesh.setColorAt(count,item.color);
          slots[count]=item.id;writes++;first=Math.min(first,count);end=count+1;
        }
        count++;
      }
      if(end){
        upload(mesh.instanceMatrix,first,end);upload(mesh.instanceColor!,first,end);
      }
      mesh.visible=count>0;
      if(end||mesh.count!==count){
        mesh.count=count;mesh.computeBoundingBox();mesh.computeBoundingSphere();
      }
      return mesh.count;
    },
    stats:()=>({seeds:seeds.length,capacity,resident:resident.size,submitted:mesh.count,loads,releases,writes})
  };
}
