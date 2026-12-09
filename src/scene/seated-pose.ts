import * as THREE from 'three';

export type SeatContact={x:number;z:number;facing:number;height?:number;surfaceY?:number;width?:number};
export const SEATED_SKIN_CLEARANCE=.012;

/** Aim the real cloned rig, preserving its authored twist and bone lengths. */
function aimJoint(player:THREE.Object3D,bone:THREE.Bone,child:THREE.Bone,worldDirection:THREE.Vector3){
  player.updateWorldMatrix(true,false);
  const from=bone.getWorldPosition(new THREE.Vector3()),to=child.getWorldPosition(new THREE.Vector3());
  const direction=to.sub(from);if(direction.lengthSq()<1e-10||worldDirection.lengthSq()<1e-10)return;
  const delta=new THREE.Quaternion().setFromUnitVectors(direction.normalize(),worldDirection.clone().normalize());
  const rotation=delta.multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  const parent=bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();bone.quaternion.copy(parent.multiply(rotation)).normalize();
}

/** Knees stay ahead of the seat edge; shins hang down instead of folding through the board. */
export function applySeatedLegPose(player:THREE.Object3D,bones:ReadonlyMap<string,THREE.Bone>){
  const rotation=player.getWorldQuaternion(new THREE.Quaternion());
  for(const side of ['l','r']){
    const thigh=bones.get('upperleg'+side),shin=bones.get('lowerleg'+side),foot=bones.get('foot'+side),toes=bones.get('toes'+side);
    if(!thigh||!shin||!foot||!toes)continue;
    // Keep the lower leg below the front edge without dropping the boot sole
    // into the uphill end of the checked foot envelope on low, wide benches.
    aimJoint(player,thigh,shin,new THREE.Vector3(0,-.30,.95).applyQuaternion(rotation));
    aimJoint(player,shin,foot,new THREE.Vector3(0,-1,0));
    aimJoint(player,foot,toes,new THREE.Vector3(0,-.15,1).applyQuaternion(rotation));
  }
}

export function poseLimbAt(player:THREE.Object3D,first:THREE.Bone,joint:THREE.Bone,tip:THREE.Bone,target:THREE.Vector3,pole:THREE.Vector3){
  player.updateWorldMatrix(true,false);
  const start=first.getWorldPosition(new THREE.Vector3()),middle=joint.getWorldPosition(new THREE.Vector3()),end=tip.getWorldPosition(new THREE.Vector3());
  const upperLength=start.distanceTo(middle),lowerLength=middle.distanceTo(end),difference=target.clone().sub(start);
  if(![upperLength,lowerLength,...difference.toArray(),...pole.toArray()].every(Number.isFinite))return;
  // An absent segment cannot form a bend plane. Aim the remaining segment
  // without stretching it or feeding a zero direction into the cosine rule.
  if(upperLength<1e-8){if(lowerLength>=1e-8)aimJoint(player,joint,tip,difference);return;}
  if(lowerLength<1e-8){aimJoint(player,first,joint,difference);return;}
  const requestedDistance=difference.length(),direction=difference;
  if(requestedDistance<1e-8){
    direction.copy(end).sub(start);
    if(direction.lengthSq()<1e-16)direction.copy(middle).sub(start);
  }
  direction.normalize();
  const margin=Math.min(1e-5,Math.min(upperLength,lowerLength)*1e-4);
  const distance=THREE.MathUtils.clamp(requestedDistance,Math.abs(upperLength-lowerLength)+margin,upperLength+lowerLength-margin);
  const reachable=start.clone().addScaledVector(direction,distance);
  const along=(upperLength*upperLength-lowerLength*lowerLength+distance*distance)/(2*distance);
  const height=Math.sqrt(Math.max(0,upperLength*upperLength-along*along));
  const bend=pole.clone().addScaledVector(direction,-pole.dot(direction));
  // The pole is a world direction, not a point. When it is parallel to the
  // reach, retain the existing elbow/knee side instead of losing the bend.
  if(bend.lengthSq()<1e-10*Math.max(1,pole.lengthSq())){
    bend.copy(middle).sub(start).addScaledVector(direction,-middle.clone().sub(start).dot(direction));
    if(bend.lengthSq()<1e-12){
      // A completely straight chain has no existing plane. Pick the actor
      // axis least aligned with the reach so the fallback follows its facing.
      const frame=player.getWorldQuaternion(new THREE.Quaternion());
      const axes=[new THREE.Vector3(0,0,1),new THREE.Vector3(1,0,0),new THREE.Vector3(0,1,0)]
        .map(axis=>axis.applyQuaternion(frame));
      axes.sort((a,b)=>Math.abs(a.dot(direction))-Math.abs(b.dot(direction)));
      bend.copy(axes[0]).addScaledVector(direction,-axes[0].dot(direction));
    }
  }
  bend.normalize();
  const desiredJoint=start.clone().addScaledVector(direction,along).addScaledVector(bend,height);
  aimJoint(player,first,joint,desiredJoint.sub(start));
  aimJoint(player,joint,tip,reachable.sub(joint.getWorldPosition(new THREE.Vector3())));
}

/** Two-bone reach to an explicit prop contact, rather than putting a prop inside resting arms. */
export function poseHandAt(player:THREE.Object3D,bones:ReadonlyMap<string,THREE.Bone>,side:'l'|'r',handContact:THREE.Vector3,gripContact:THREE.Vector3){
  const shoulder=bones.get('upperarm'+side),elbow=bones.get('lowerarm'+side),hand=bones.get('hand'+side),slot=bones.get('handslot'+side);
  if(!shoulder||!elbow||!hand)return;
  const bend=new THREE.Vector3(side==='l'?1:-1,-.15,0).applyQuaternion(player.getWorldQuaternion(new THREE.Quaternion()));
  poseLimbAt(player,shoulder,elbow,hand,player.localToWorld(handContact.clone()),bend);
  if(slot){
    const grip=player.localToWorld(gripContact.clone()).sub(hand.getWorldPosition(new THREE.Vector3()));aimJoint(player,hand,slot,grip);
  }
}
