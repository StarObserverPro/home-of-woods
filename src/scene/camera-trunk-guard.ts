import * as THREE from 'three';

type Point={x:number;y:number;z:number};
type TrunkHit={name:string;instanceId:number|null;distance:number};
type Attribute=THREE.BufferAttribute|THREE.InterleavedBufferAttribute;
type WoodBounds={box:THREE.Box3;attributes:(Attribute|null|undefined)[];versions:number[]};
type Candidate={mesh:THREE.Mesh;box:THREE.Box3;instanceId:number|null;matrix:THREE.Matrix4};
const EYE_WINDOW=6,RAY_RADIUS=.25,EYE_CLEARANCE=.5;
const attributeVersion=(attribute:Attribute|null|undefined)=>!attribute?-1:
  attribute instanceof THREE.InterleavedBufferAttribute?attribute.data.version:attribute.version;

/** Keep the eye out of rendered wood without treating distant trees as walls. */
export function createCameraTrunkGuard(root:THREE.Object3D){
  const ray=new THREE.Raycaster(),direction=new THREE.Vector3(),right=new THREE.Vector3(),up=new THREE.Vector3();
  const origin=new THREE.Vector3(),worldUp=new THREE.Vector3(0,1,0),vertex=new THREE.Vector3();
  const segmentBox=new THREE.Box3(),worldBox=new THREE.Box3(),segmentStart=new THREE.Vector3(),boxHit=new THREE.Vector3();
  const segmentRay=new THREE.Ray(),instanceLocal=new THREE.Matrix4(),instanceWorld=new THREE.Matrix4();
  const instanceProxy=new THREE.Mesh(),bounds=new WeakMap<THREE.BufferGeometry,WoodBounds>();
  const candidates:Candidate[]=[],pool:Candidate[]=[],hits:THREE.Intersection[]=[];
  let wanted=0,limitedDistance=0,lastHit:TrunkHit|null=null,sceneMeshes=0;
  const woodBounds=(geometry:THREE.BufferGeometry)=>{
    const position=geometry.getAttribute('position'),solid=geometry.getAttribute('shadowSolidWeight'),bark=geometry.getAttribute('barkWeight');
    const attributes=[position,geometry.index,solid,bark],versions=attributes.map(attributeVersion),cached=bounds.get(geometry);
    if(cached&&attributes.every((attribute,i)=>attribute===cached.attributes[i]&&versions[i]===cached.versions[i]))return cached.box;
    const box=new THREE.Box3(),index=geometry.index,count=index?index.count:position.count;
    const weight=(i:number)=>Math.max(solid?.getX(i)??0,bark?.getX(i)??0);
    for(let i=0;i+2<count;i+=3){
      const a=index?index.getX(i):i,b=index?index.getX(i+1):i+1,c=index?index.getX(i+2):i+2;
      // Include the entire triangle when any vertex can contribute wood. A
      // bound made only from positive vertices would miss interpolated edges.
      if(Math.max(weight(a),weight(b),weight(c))<=.5)continue;
      for(const at of [a,b,c])box.expandByPoint(vertex.fromBufferAttribute(position,at));
    }
    bounds.set(geometry,{box,attributes,versions});return box;
  };
  const append=(mesh:THREE.Mesh,box:THREE.Box3,matrix:THREE.Matrix4,instanceId:number|null)=>{
    worldBox.copy(box).applyMatrix4(matrix);
    if(!worldBox.intersectsBox(segmentBox))return;
    const entry=pool[candidates.length]??{mesh,box:new THREE.Box3(),matrix:new THREE.Matrix4(),instanceId};
    entry.mesh=mesh;entry.instanceId=instanceId;entry.box.copy(worldBox);entry.matrix.copy(matrix);
    pool[candidates.length]=entry;candidates.push(entry);
  };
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
  // Existing forest geometry is prepared during scene entry. Later streamed
  // copies reuse these weakly held CPU bounds; no proxy is added to the scene.
  root.traverse(object=>{
    if(object instanceof THREE.Mesh&&(object.geometry.hasAttribute('shadowSolidWeight')||object.geometry.hasAttribute('barkWeight')))woodBounds(object.geometry);
  });
  return {
    limit(target:Point,position:Point){
      direction.set(position.x-target.x,position.y-target.y,position.z-target.z);
      wanted=direction.length();limitedDistance=wanted;lastHit=null;candidates.length=0;sceneMeshes=0;
      if(wanted<.001)return wanted;
      for(let ancestor:THREE.Object3D|null=root;ancestor;ancestor=ancestor.parent)if(!ancestor.visible)return wanted;
      direction.divideScalar(wanted);
      segmentStart.set(target.x,target.y,target.z).addScaledVector(direction,Math.max(0,wanted-EYE_WINDOW));
      segmentBox.setFromPoints([segmentStart,vertex.set(position.x,position.y,position.z).addScaledVector(direction,EYE_CLEARANCE)]).expandByScalar(RAY_RADIUS);
      root.updateWorldMatrix(true,true);
      root.traverseVisible(object=>{
        if(!(object instanceof THREE.Mesh)||!object.layers.test(ray.layers))return;
        if(object instanceof THREE.InstancedMesh&&object.count===0)return;
        if(!object.geometry.hasAttribute('shadowSolidWeight')&&!object.geometry.hasAttribute('barkWeight'))return;
        sceneMeshes++;
        const box=woodBounds(object.geometry);if(box.isEmpty())return;
        if(object instanceof THREE.InstancedMesh){
          for(let id=0;id<object.count;id++){
            object.getMatrixAt(id,instanceLocal);instanceWorld.multiplyMatrices(object.matrixWorld,instanceLocal);
            append(object,box,instanceWorld,id);
          }
        }else append(object,box,object.matrixWorld,null);
      });
      if(!candidates.length)return wanted;
      right.crossVectors(direction,worldUp);
      if(right.lengthSq()<1e-8)right.set(1,0,0);else right.normalize();
      up.crossVectors(right,direction).normalize();
      // Cast from the focus so an eye already inside a trunk still sees its
      // entering face. Look half a unit beyond the eye as well, so recovery
      // retains its clearance before contact instead of repeatedly hitting it.
      ray.near=Math.max(0,wanted-EYE_WINDOW);ray.far=wanted+EYE_CLEARANCE;
      for(const [horizontal,vertical] of [[0,0],[RAY_RADIUS,0],[-RAY_RADIUS,0],[0,RAY_RADIUS],[0,-RAY_RADIUS]]){
        origin.set(target.x,target.y,target.z).addScaledVector(right,horizontal).addScaledVector(up,vertical);
        ray.set(origin,direction);hits.length=0;
        segmentRay.copy(ray.ray).recast(ray.near);
        for(const candidate of candidates){
          if(!candidate.box.containsPoint(segmentRay.origin)){
            if(!segmentRay.intersectBox(candidate.box,boxHit)||boxHit.distanceTo(segmentRay.origin)>ray.far-ray.near)continue;
          }
          if(candidate.instanceId===null)candidate.mesh.raycast(ray,hits);
          else{
            instanceProxy.geometry=candidate.mesh.geometry;instanceProxy.material=candidate.mesh.material;
            instanceProxy.matrixWorld.copy(candidate.matrix);
            const first=hits.length;instanceProxy.raycast(ray,hits);
            for(let i=first;i<hits.length;i++){hits[i].object=candidate.mesh;hits[i].instanceId=candidate.instanceId;}
          }
        }
        hits.sort((a,b)=>a.distance-b.distance);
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
      hit:lastHit?{...lastHit}:null,candidates:candidates.length,sceneMeshes}),
  };
}
