import * as THREE from 'three';
import {NEAR_DETAIL} from '../content/forest-detail.ts';
import {inDetailView} from './near-detail-view.ts';
import type {RockContactBinding} from './rock-contact.ts';
import type {addRockContactTints} from './rock-contact-surface.ts';
import type {Resources} from './resources.ts';
import {createStoneSinkDepth} from './stone-sink.ts';

type Tint = ReturnType<typeof addRockContactTints>;
type Point = {x:number; z:number};

/** The registry is fixed. Only the draw slots of small, non-blocking stones move. */
export function createNearStoneView(owner:Resources){
  const clip=new THREE.Matrix4(),previous=new THREE.Matrix4(),frustum=new THREE.Frustum();
  const batches:((player:Point,camera:THREE.PerspectiveCamera,scale:number)=>void)[]=[];
  let lastX=NaN,lastZ=NaN,lastHeight=NaN;
  const sinkActor={value:new THREE.Vector2()};
  let sinkDepth:THREE.MeshDepthMaterial|undefined;
  function register(mesh:THREE.InstancedMesh,radii:number[],exposure:Float32Array,contact?:RockContactBinding,tint?:Tint){
    // A zero radius denotes scenery or an authoritative obstacle. Those rows
    // must survive both camera turns (including their shadows) and long views.
    if(!radii.some(r=>r>0))return;
    const heights=radii.every(r=>r>0)?exposure.slice():null;
    if(heights){
      mesh.userData.nearStone=true;
      mesh.userData.nearExposure=heights;
      mesh.castShadow=false;
    }else if(contact){
      sinkDepth??=createStoneSinkDepth(owner,sinkActor);
      mesh.customDepthMaterial=sinkDepth;
    }
    const matrices=mesh.instanceMatrix.array.slice(),colors=mesh.instanceColor!.array.slice();
    const ids:string[]=mesh.userData.rockIds,sourceIds=ids.slice();
    const slots=Int32Array.from(radii,(_,i)=>i),matrix=new THREE.Matrix4();
    const attributes=[mesh.instanceMatrix,mesh.instanceColor!];
    if(contact)attributes.push(contact.bounds,contact.tile);
    if(tint)attributes.push(mesh.geometry.getAttribute('rockContactTint') as THREE.InstancedBufferAttribute);
    for(const attribute of attributes)attribute.setUsage(THREE.DynamicDrawUsage);
    if(!mesh.geometry.boundingSphere)mesh.geometry.computeBoundingSphere();
    const bounds=radii.map((r,i)=>{
      if(!r)return null;
      mesh.getMatrixAt(i,matrix);
      return mesh.geometry.boundingSphere!.clone().applyMatrix4(matrix);
    });
    const drawn=new Uint8Array(radii.length);
    batches.push((player,camera,scale)=>{
      const view=camera.matrixWorldInverse.elements;
      let count=0,written=false;
      for(let i=0;i<bounds.length;i++){
        const bound=bounds[i];
        if(bound){
          const dx=matrices[16*i+12]-player.x,dz=matrices[16*i+14]-player.z;
          if(dx*dx+dz*dz>NEAR_DETAIL.draw**2||!inDetailView(camera,frustum,bound)){drawn[i]=0;continue;}
          const {x,y,z}=bound.center,depth=-(view[2]*x+view[6]*y+view[10]*z+view[14]);
          // CSS diameter of the footprint, not the whole buried bounding sphere.
          if(radii[i]*scale<(drawn[i]?2:2.6)*depth){drawn[i]=0;continue;}
          drawn[i]=1;
        }
        if(slots[count]!==i){
          slots[count]=i;
          mesh.instanceMatrix.array.set(matrices.subarray(i*16,i*16+16),count*16);
          mesh.instanceColor!.array.set(colors.subarray(i*3,i*3+3),count*3);
          if(heights)heights[count]=exposure[i];
          written=true;
        }
        if(ids[count]!==sourceIds[i])ids[count]=sourceIds[i];
        count++;
      }
      if(written){
        mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor!.needsUpdate=true;
        contact?.reorder(slots,count);tint?.reorder(slots.subarray(0,count));
        for(const attribute of attributes){
          // Keep any pending prefix if the previous draw was itself culled.
          const length=Math.max(count*attribute.itemSize,attribute.updateRanges[0]?.count??0);
          attribute.clearUpdateRanges();attribute.addUpdateRange(0,length);
        }
      }
      if(written||mesh.count!==count){
        mesh.count=ids.length=count;
        mesh.visible=count>0;
        mesh.computeBoundingBox();mesh.computeBoundingSphere();
      }
    });
  }
  function updateView(camera:THREE.PerspectiveCamera,height:number,player:Point){
    if(!batches.length)return;
    camera.updateWorldMatrix(true,false);
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(lastX===player.x&&lastZ===player.z&&lastHeight===height&&previous.equals(clip))return;
    sinkActor.value.set(player.x,player.z);
    lastX=player.x;lastZ=player.z;lastHeight=height;previous.copy(clip);
    frustum.setFromProjectionMatrix(clip,camera.coordinateSystem,camera.reversedDepth);
    const scale=height*Math.abs(camera.projectionMatrix.elements[5]);
    for(const submit of batches)submit(player,camera,scale);
  }
  return {register,updateView,sinkActor};
}
