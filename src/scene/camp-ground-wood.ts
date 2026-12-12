import * as THREE from 'three';
import type {Point} from '../content/world.ts';

type Ground=(x:number,z:number)=>number;
const UP=new THREE.Vector3(0,1,0), Z=new THREE.Vector3(0,0,1);
const SKIN_CLEARANCE=.012;

function groundLean(center:Point,height:Ground){
  const dx=(height(center.x+.16,center.z)-height(center.x-.16,center.z))/.32;
  const dz=(height(center.x,center.z+.16)-height(center.x,center.z-.16))/.32;
  return new THREE.Quaternion().setFromUnitVectors(UP,new THREE.Vector3(-dx,1,-dz).normalize());
}
function clearanceAt(geometry:THREE.BufferGeometry,matrix:THREE.Matrix4,height:Ground){
  const vertices=geometry.getAttribute('position'),point=new THREE.Vector3();
  let clearance=Infinity;
  for(let i=0;i<vertices.count;i++){
    point.fromBufferAttribute(vertices,i).applyMatrix4(matrix);
    clearance=Math.min(clearance,point.y-height(point.x,point.z));
  }
  return clearance;
}

/** Fit a rigid piece to its own patch of terrain, then clear all of its vertices. */
export function supportedWood(geometry:THREE.BufferGeometry,center:Point,rotation:THREE.Quaternion,
    scale:THREE.Vector3,height:Ground,clearanceGoal=SKIN_CLEARANCE){
  const lean=groundLean(center,height).multiply(rotation);
  const place=new THREE.Vector3(center.x,height(center.x,center.z),center.z);
  const matrix=new THREE.Matrix4().compose(place,lean,scale);
  place.y+=clearanceGoal-clearanceAt(geometry,matrix,height);
  return matrix.setPosition(place);
}

/** Preserve the bundle and its lashing as a unit. Every vertex is checked in its final X/Z position. */
export function supportBundle(pieces:THREE.Mesh[],origin:THREE.Vector3,height:Ground){
  const lean=groundLean(origin,height),matrix=new THREE.Matrix4(),position=new THREE.Vector3();
  let lowest=Infinity;
  for(const piece of pieces){
    piece.position.applyQuaternion(lean);
    piece.quaternion.premultiply(lean);
    matrix.compose(position.copy(piece.position).add(origin),piece.quaternion,piece.scale);
    lowest=Math.min(lowest,clearanceAt(piece.geometry,matrix,height));
  }
  for(const piece of pieces)piece.position.y+=SKIN_CLEARANCE-lowest;
}

/** The actual scrap portions have independent support and stay together only when held. */
export function supportedScraps(geometry:THREE.BufferGeometry,origin:Point,yaw:number,height:Ground,portions:number){
  return Array.from({length:Math.min(5,portions)},(_,i)=>{
    const offset=new THREE.Vector3(i===0?0:Math.sin(i*2.3)*.32,0,i===0?0:Math.cos(i*2.7)*.25).applyAxisAngle(UP,yaw);
    const rotation=new THREE.Quaternion().setFromAxisAngle(UP,yaw+i*2.4)
      .multiply(new THREE.Quaternion().setFromAxisAngle(Z,Math.PI/2+.1*(i%2)));
    return supportedWood(geometry,{x:origin.x+offset.x,z:origin.z+offset.z},rotation,new THREE.Vector3(1+(i%3)*.12,1,1),height);
  });
}
