import * as THREE from 'three';
import {FOREST_VIEW as V} from '../content/forest-detail.ts';

type Candidate={id:string;front:number;rootDepth:number;start:number;end:number};
const sector=THREE.MathUtils.degToRad(V.sectorDegrees);

// Ground intersections are soft focus hints. A miss denotes open sky or a
// distant ridge and can never remove a tree from the conservative frustum.
const samples=[[-.92,-.78],[0,-.78],[.92,-.78],[-.94,-.12],[0,-.12],[.94,-.12]] as const;
export function createTerrainFootprint(surfaceAt:(x:number,z:number)=>number){
  const eye=new THREE.Vector3(),direction=new THREE.Vector3(),point=new THREE.Vector3(),ndc=new THREE.Vector3();
  const previous=new THREE.Matrix4().makeScale(0,0,0),pv=new THREE.Matrix4();
  const depths:(number|null)[]=samples.map(()=>null);
  let focus=0;
  function sample(camera:THREE.PerspectiveCamera){
    camera.updateWorldMatrix(true,false);
    pv.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(pv.equals(previous))return;
    previous.copy(pv);eye.setFromMatrixPosition(camera.matrixWorld);
    for(const [i,[x,y]] of samples.entries()){
      direction.set(x,y,1).unproject(camera).sub(eye).normalize();
      const clearance=(d:number)=>{
        point.copy(eye).addScaledVector(direction,d);
        return point.y-surfaceAt(point.x,point.z);
      };
      depths[i]=null;
      let lo=camera.near;
      for(let hi=lo+1;hi<=camera.far;hi+=Math.min(28,1+hi*.24)){
        if(clearance(hi)<=0){
          for(let j=0;j<6;j++){
            const mid=(lo+hi)*.5;
            if(clearance(mid)>0)lo=mid;else hi=mid;
          }
          depths[i]=-point.copy(eye).addScaledVector(direction,hi).applyMatrix4(camera.matrixWorldInverse).z;
          break;
        }
        lo=hi;
      }
    }
  }
  return {
    update(camera:THREE.PerspectiveCamera,target:THREE.Vector3,subject:THREE.Object3D|undefined,dt:number){
      sample(camera);
      const base=Math.max(camera.near,eye.distanceTo(target));
      // The center path and the interaction point may move the plane gently.
      // Keep both the player and the footpath inside the unblurred band.
      let anchor=base;
      if(subject){
        subject.getWorldPosition(point);
        ndc.copy(point).project(camera);
        if(Math.max(Math.abs(ndc.x),Math.abs(ndc.y),Math.abs(ndc.z))<=1){
          const depth=-point.applyMatrix4(camera.matrixWorldInverse).z;
          if(depth>camera.near)anchor=depth;
        }
      }
      const road=depths[4]??depths[1]??base;
      const next=THREE.MathUtils.clamp(.5*base+.35*anchor+.15*road,.84*base,1.12*base);
      if(!focus||Math.abs(focus-base)>.35*base)focus=next;
      else if(Math.abs(focus-next)>.002*base)focus=THREE.MathUtils.damp(focus,next,12,Math.max(0,dt));
      return focus;
    },
    stats:()=>({depths:[...depths],focus}),
  };
}

/** The crown can cross several rays. Leaves never certify an occlusion. */
export function createForestLayers(camera:THREE.Camera){
  const items:Candidate[]=[],eye=new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const forward=camera.getWorldDirection(new THREE.Vector3());forward.y=0;forward.normalize();
  const right=new THREE.Vector3(-forward.z,0,forward.x);
  const side=new THREE.Vector3(),projection=camera.projectionMatrix.elements;
  const left=Math.atan((projection[8]-1)/projection[0]),rightEdge=Math.atan((projection[8]+1)/projection[0]);
  return {
    add(id:string,shape:THREE.Sphere,root:THREE.Vector3,crownRadius:number){
      side.subVectors(root,eye);
      const depth=side.dot(forward),x=side.dot(right),range=Math.hypot(x,depth);
      if(depth+crownRadius<=0)return;
      const angle=Math.atan2(x,depth),half=range<=crownRadius?Math.PI:Math.asin(crownRadius/range);
      const lo=Math.max(left,angle-half),hi=Math.min(rightEdge,angle+half);
      if(hi<lo)return;
      items.push({id,front:Math.max(0,range-Math.min(shape.radius,crownRadius)),rootDepth:range,
        start:Math.floor((lo-left)/sector),end:Math.floor((hi-left)/sector)});
    },
    resolve(){
      const first=new Set<string>(),second=new Set<string>();
      const rays:{depth:number;layer:1|2}[]=[];
      items.sort((a,b)=>a.front-b.front||a.rootDepth-b.rootDepth);
      for(const item of items)for(let bin=item.start;bin<=item.end;bin++){
        let ray=rays[bin];
        if(!ray)ray=rays[bin]={depth:item.rootDepth,layer:1};
        else if(item.rootDepth>ray.depth+V.layerDepth){
          if(ray.layer===2)continue;
          ray.depth=item.rootDepth;ray.layer=2;
        }
        if(ray.layer===1){first.add(item.id);second.delete(item.id);}
        else if(!first.has(item.id))second.add(item.id);
      }
      return {first,second,sectors:rays.filter(Boolean).length};
    },
  };
}
