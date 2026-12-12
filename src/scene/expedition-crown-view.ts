import * as THREE from 'three';
import type {ExpeditionCrownVolume} from './expedition-vegetation.ts';
import {FOREST_VIEW} from '../content/forest-detail.ts';

type CrownBatch={mesh:THREE.InstancedMesh;ids:string[];opacity:THREE.InstancedBufferAttribute};

/** One map-local color stream. The original IDs, soft-shadow volumes and actor
 * fade channels keep their authored order, even when the camera turns away. */
export function createExpeditionCrownView(group:THREE.Group){
  const frustum=new THREE.Frustum(),vp=new THREE.Matrix4();
  const volumes=new Map((group.userData.crownVolumes as ExpeditionCrownVolume[]).map(v=>
    [v.id,new THREE.Sphere(new THREE.Vector3(...v.center),v.radius+FOREST_VIEW.guard)]));
  const batches=(group.userData.crownBatches as CrownBatch[]).map(({mesh,ids,opacity})=>{
    // Bind before first render. Geometry and both GPU attributes belong to
    // this map's existing mesh and are disposed by its vegetation owner.
    const matrices=mesh.instanceMatrix.array.slice();
    const fade=new THREE.InstancedBufferAttribute(new Float32Array(ids.length).fill(1),1);
    mesh.geometry.setAttribute('canopyFade',fade);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);fade.setUsage(THREE.DynamicDrawUsage);
    return {mesh,matrices,opacity,fade,bounds:ids.map(id=>volumes.get(id)!),rows:ids.map((_,i)=>i)};
  });
  let visible=0,writes=0,fadeWrites=0;
  return {
    update(camera:THREE.Camera){
      camera.updateWorldMatrix(true,false);
      frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth);
      visible=0;writes=0;fadeWrites=0;
      for(const {mesh,matrices,opacity,fade,bounds,rows} of batches){
        let count=0,changed=false,faded=false;
        for(let src=0;src<bounds.length;src++){
          // Never drop a caster in a scene that deliberately uses solid crowns.
          if(!mesh.castShadow&&!frustum.intersectsSphere(bounds[src]))continue;
          if(rows[count]!==src){
            mesh.instanceMatrix.array.set(matrices.subarray(src*16,src*16+16),count*16);
            rows[count]=src;changed=true;writes++;
          }
          const alpha=opacity.getX(src);
          if(fade.getX(count)!==alpha){fade.setX(count,alpha);faded=true;fadeWrites++;}
          count++;
        }
        if(changed)mesh.instanceMatrix.needsUpdate=true;
        if(faded)fade.needsUpdate=true;
        mesh.count=count;mesh.visible=count>0;visible+=count;
      }
    },
    stats:()=>({source:volumes.size,visible,writes,fadeWrites}),
  };
}
