import * as THREE from 'three';

type Point={x:number;y:number;z:number};
type TrunkHit={name:string;instanceId:number|null;distance:number};
const EYE_WINDOW=6,RAY_RADIUS=.25,EYE_CLEARANCE=.5;

/** Keep the eye out of rendered wood without treating distant trees as walls. */
export function createCameraTrunkGuard(root:THREE.Object3D){
  const ray=new THREE.Raycaster(),direction=new THREE.Vector3(),right=new THREE.Vector3(),up=new THREE.Vector3();
  const origin=new THREE.Vector3(),worldUp=new THREE.Vector3(0,1,0);
  const candidates:THREE.Mesh[]=[],hits:THREE.Intersection[]=[];
  let wanted=0,limitedDistance=0,lastHit:TrunkHit|null=null;
  const solid=(hit:THREE.Intersection)=>{
    const mesh=hit.object as THREE.Mesh,face=hit.face;
    if(!face)return false;
    const material=Array.isArray(mesh.material)?mesh.material[face.materialIndex]:mesh.material;
    if(!material?.visible)return false;
    const weights=hit.barycoord;
    for(const name of ['shadowSolidWeight','barkWeight']){
      const attribute=mesh.geometry.getAttribute(name);if(!attribute)continue;
      const a=attribute.getX(face.a),b=attribute.getX(face.b),c=attribute.getX(face.c);
      const weight=weights?a*weights.x+b*weights.y+c*weights.z:(a+b+c)/3;
      if(weight>.5)return true;
    }
    return false;
  };
  return {
    limit(target:Point,position:Point){
      direction.set(position.x-target.x,position.y-target.y,position.z-target.z);
      wanted=direction.length();limitedDistance=wanted;lastHit=null;candidates.length=0;
      if(wanted<.001)return wanted;
      for(let ancestor:THREE.Object3D|null=root;ancestor;ancestor=ancestor.parent)if(!ancestor.visible)return wanted;
      root.updateWorldMatrix(true,true);
      root.traverseVisible(object=>{
        if(!(object instanceof THREE.Mesh))return;
        if(object instanceof THREE.InstancedMesh&&object.count===0)return;
        if(object.geometry.hasAttribute('shadowSolidWeight')||object.geometry.hasAttribute('barkWeight'))candidates.push(object);
      });
      if(!candidates.length)return wanted;
      direction.divideScalar(wanted);
      right.crossVectors(direction,worldUp);
      if(right.lengthSq()<1e-8)right.set(1,0,0);else right.normalize();
      up.crossVectors(right,direction).normalize();
      // Cast from the focus so an eye already inside a trunk still sees its
      // entering face. Only contacts in the final six units can retract it.
      ray.near=Math.max(0,wanted-EYE_WINDOW);ray.far=wanted;
      for(const [horizontal,vertical] of [[0,0],[RAY_RADIUS,0],[-RAY_RADIUS,0],[0,RAY_RADIUS],[0,-RAY_RADIUS]]){
        origin.set(target.x,target.y,target.z).addScaledVector(right,horizontal).addScaledVector(up,vertical);
        ray.set(origin,direction);hits.length=0;ray.intersectObjects(candidates,false,hits);
        for(const hit of hits){
          if(!solid(hit))continue;
          const safe=Math.min(wanted,Math.max(.05,hit.distance-EYE_CLEARANCE));
          if(safe<limitedDistance){
            limitedDistance=safe;
            lastHit={name:hit.object.name,instanceId:hit.instanceId??null,distance:hit.distance};
          }
          break;
        }
      }
      return limitedDistance;
    },
    stats:()=>({wanted,distance:limitedDistance,limited:limitedDistance<wanted-1e-8,
      hit:lastHit?{...lastHit}:null,candidates:candidates.length}),
  };
}
