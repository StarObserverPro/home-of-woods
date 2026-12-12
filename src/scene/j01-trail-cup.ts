import * as THREE from 'three';
import {poseLimbAt} from './seated-pose.ts';
import type {TrailCupPose} from './trail-rest-presentation.ts';

const {smoothstep,lerp}=THREE.MathUtils;
const vec=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const quat=()=>new THREE.Quaternion();
const down=vec(0,-1,0);
function basis(forward:THREE.Vector3,inward:THREE.Vector3){
  const along=forward.clone().normalize(),cross=along.clone().cross(inward).normalize();
  const normal=cross.clone().cross(along);
  return quat().setFromRotationMatrix(new THREE.Matrix4().makeBasis(along,normal,cross));
}

// The contact marker is inside the palm. Measure the actual marker to wrist
// segment and aim the curled skin at the handle, not the marker at the wall.
export function createTrailGrip(player:THREE.Object3D,bones:Map<string,THREE.Bone>,contacts:Map<string,THREE.Bone>){
  const arm=(['r','l'] as const).map(side=>{
    const upper=bones.get('upperarm_'+side)!,lower=bones.get('lowerarm_'+side)!,hand=bones.get('hand_'+side)!;
    const socket=contacts.get('handslot'+side)!;
    const axis=socket.position.clone().normalize();
    const inverse=basis(axis,vec(0,1,0)).invert();
    const length=player.worldToLocal(hand.getWorldPosition(vec())).distanceTo(player.worldToLocal(socket.getWorldPosition(vec())));
    return {side,upper,lower,hand,length,axis,inverse};
  });
  function turn(name:string,x:number,y:number,z:number,frame:THREE.Quaternion,weight:number){
    const joint=bones.get(name)!;
    const rotation=quat().setFromEuler(new THREE.Euler(x*weight,y*weight,z*weight,'YXZ'));
    rotation.premultiply(frame).multiply(frame.clone().invert()).multiply(joint.getWorldQuaternion(quat()));
    joint.quaternion.copy(joint.parent!.getWorldQuaternion(quat()).invert().multiply(rotation));
  }
  return function pose(p:TrailCupPose,seat:number){
    const frame=player.getWorldQuaternion(quat());
    const weight=smoothstep(seat,.10,.83);
    const {sip,reach,centered,tilt,wait,look,breathe,shift}=p;
    // The pelvis stays fixed. Bend from the ribs as the cup comes off
    // the seat, then settle into breathing and an occasional sideways glance.
    const lean=reach*(1-centered);
    turn('spine_01',.09*lean+wait*.075+.016*breathe,look*.17-.08*lean,.40*lean+.018*shift,frame,weight);
    turn('head',.14*reach*(1-sip)-.032*wait+.017*breathe,look-.26*lean,-.20*lean+.018*shift,frame,weight);
    for(const {side,upper,lower,hand,length,axis,inverse} of arm){
      const right=side==='r',sign=right?-1:1;
      const engage=right?reach:p.support;
      const resting=vec(sign*(.142+.014*shift),right?.212:.181,right?.225+.025*shift:.208-.016*shift);
      const palm=vec(p.x+sign*(right?.174:.164),p.y+(right?.022:-.018),p.z+.005);
      const swing=Math.sin(Math.PI*engage);
      const target=resting.lerp(palm,engage).lerp(vec(sign*.235,.118,.119),1-weight);
      if(right){
        target.y+=.145*swing;
        target.x-=.115*swing;
      }else {target.y+=.058*swing;target.x+=.024*swing;}
      // Palm normals face one another at the mug, with thumbs up. Allow the
      // handle hand to pivot down on pickup and follow the rim at the lips.
      const aim=lerp(lerp(1.12,.35,weight),right?1.30*(1-p.lift)-tilt:-tilt,engage);
      const forward=vec(-sign*.14*(1-engage),-Math.sin(aim),Math.cos(aim));
      const palmTurn=1-weight*(1-engage);
      const rotation=basis(forward,down.clone().lerp(vec(-sign,0,0),palmTurn));
      const orientation=rotation.multiply(inverse);
      const wrist=target.addScaledVector(axis.clone().applyQuaternion(orientation),-length);
      const pole=vec(sign*lerp(.38,.72,engage),-.78,-.65).applyQuaternion(frame);
      poseLimbAt(player,upper,lower,hand,player.localToWorld(wrist),pole);
      hand.quaternion.copy(lower.getWorldQuaternion(quat()).invert().multiply(frame).multiply(orientation));
    }
  };
}
