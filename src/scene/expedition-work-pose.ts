import * as THREE from 'three';
import {createJ01Palm} from './j01-hands.ts';
import {poseHandAt} from './seated-pose.ts';

export type ExpeditionWorkHand = 'l'|'r';
export type ExpeditionHandTarget = {point:THREE.Vector3; weight:number};
export type ExpeditionWorkPose = {
  name:string;
  facing?:number;
  bend?:number;
  lookDown?:number;
  groundReach?:number;
  hands:Partial<Record<ExpeditionWorkHand,ExpeditionHandTarget>>;
};

/** Use the reach's height above the feet, including low bark and worktops. */
export function expeditionReachPosture(height:number,amount:number):Pick<ExpeditionWorkPose,'bend'|'groundReach'> {
  if(height>=1.16)return {};
  if(height>=1.02)return {bend:.32*amount};
  const depth=1-THREE.MathUtils.smoothstep(height,.19,1.06);
  return {groundReach:amount*depth};
}

/** Reuse real wrist/palm sockets and original limb lengths on both admitted player rigs. */
export function createExpeditionHandPose(frame:THREE.Group, body:THREE.Object3D, native:boolean) {
  const bones = new Map<string,THREE.Bone>();
  body.traverse(object => { if (object instanceof THREE.Bone) bones.set(object.name.replaceAll('.',''),object); });
  const contact = new Map<string,THREE.Bone>();
  for (const side of ['l','r'] as const) {
    for (const name of ['upperarm','lowerarm','hand']) {
      const bone = bones.get(native ? `${name}_${side}` : name + side);
      if (bone) contact.set(name+side,bone);
    }
    const palm = bones.get(native ? `J01-hand-contact-${side}` : 'handslot'+side);
    if (palm) contact.set('handslot'+side,palm);
  }
  const palms=native?{l:createJ01Palm(frame,contact,'l'),r:createJ01Palm(frame,contact,'r')}:null;
  const original = [...contact].filter(([name])=>!name.startsWith('handslot'))
    .map(([,bone])=>({bone,rotation:bone.quaternion.clone()}));
  const spine=bones.get(native?'spine_01':'spine');
  if(spine)original.push({bone:spine,rotation:spine.quaternion.clone()});
  const head=bones.get('head');
  if(head)original.push({bone:head,rotation:head.quaternion.clone()});
  const leftThigh=bones.get(native?'thigh_l':'upperlegl');
  const leftKnee=bones.get(native?'calf_l':'lowerlegl');
  const bracePoint=new THREE.Vector3(),bracingOffset=new THREE.Vector3(),braceRotation=new THREE.Quaternion();
  const goal=new THREE.Vector3(), palmPosition=new THREE.Vector3(), wrist=new THREE.Vector3(), shoulderPosition=new THREE.Vector3();
  const hinge=new THREE.Vector3(),fromHinge=new THREE.Vector3(),toHinge=new THREE.Vector3();
  const preferredContact=new THREE.Vector3(),preferredShoulder=new THREE.Vector3();
  const lean=new THREE.Quaternion(),axis=new THREE.Quaternion(),world=new THREE.Quaternion(),local=new THREE.Quaternion();
  let applied=false;
  let gaps:Partial<Record<ExpeditionWorkHand,number>>={};

  function leanIntoReach(pose:ExpeditionWorkPose) {
    if(!spine?.parent)return;
    let overreach=.008;
    for(const side of ['l','r'] as const){
      const target=pose.hands[side],palm=contact.get('handslot'+side),shoulder=contact.get('upperarm'+side);
      const elbow=contact.get('lowerarm'+side),hand=contact.get('hand'+side);
      if(!target||target.weight<=0||!palm||!shoulder||!elbow||!hand)continue;
      shoulder.getWorldPosition(shoulderPosition);elbow.getWorldPosition(goal);hand.getWorldPosition(wrist);palm.getWorldPosition(palmPosition);
      const length=shoulderPosition.distanceTo(goal)+goal.distanceTo(wrist)+wrist.distanceTo(palmPosition);
      const excess=(shoulderPosition.distanceTo(target.point)-length)*THREE.MathUtils.smoothstep(target.weight,.4,1);
      if(excess>overreach){overreach=excess;preferredShoulder.copy(shoulderPosition);preferredContact.copy(target.point);}
    }
    if(overreach<=.008)return;
    spine.getWorldPosition(hinge);
    fromHinge.subVectors(preferredShoulder,hinge);
    toHinge.subVectors(preferredContact,hinge);
    const distance=fromHinge.length();
    if(distance<.03||toHinge.lengthSq()<1e-6)return;
    axis.setFromUnitVectors(fromHinge.normalize(),toHinge.normalize());
    const tilt=Math.min(.33,overreach/distance),angle=axis.angleTo(lean.identity());
    lean.slerp(axis,Math.min(1,tilt/Math.max(.001,angle)));
    spine.getWorldQuaternion(world).premultiply(lean);
    spine.quaternion.copy(spine.parent.getWorldQuaternion(local).invert().multiply(world));
    applied=true;
  }
  return {
    restore() {
      if (applied) for (const {bone,rotation} of original) bone.quaternion.copy(rotation);
      applied=false;
    },
    palm(side:ExpeditionWorkHand,out:THREE.Vector3) {
      return contact.get('handslot'+side)?.getWorldPosition(out) ?? null;
    },
    apply(pose:ExpeditionWorkPose|null) {
      gaps={};
      if (!pose) return;
      for (const {bone,rotation} of original) rotation.copy(bone.quaternion);
      leanIntoReach(pose);
      if(pose.lookDown&&head?.parent){
        const horizontal=goal.set(1,0,0).applyQuaternion(frame.getWorldQuaternion(local));
        head.getWorldQuaternion(world).premultiply(axis.setFromAxisAngle(horizontal,pose.lookDown));
        head.quaternion.copy(head.parent.getWorldQuaternion(local).invert().multiply(world));
        applied=true;
      }
      let brace:ExpeditionHandTarget|undefined;
      if(pose.groundReach&&leftThigh&&leftKnee){
        bracePoint.copy(leftThigh.getWorldPosition(shoulderPosition)).lerp(leftKnee.getWorldPosition(wrist),.83);
        bracingOffset.set(.095,.075,.048).applyQuaternion(frame.getWorldQuaternion(braceRotation));
        brace={point:bracePoint.add(bracingOffset),weight:pose.groundReach};
      }
      for (const side of ['l','r'] as const) {
        const target=pose.hands[side]??(side==='l'?brace:undefined), palm=contact.get('handslot'+side), hand=contact.get('hand'+side), shoulder=contact.get('upperarm'+side);
        if (!target || !palm || !hand || !shoulder || target.weight<=0) continue;
        if(palms){
          palms[side].solve(target.point,target.weight);
          applied=true;
          gaps[side]=palm.getWorldPosition(palmPosition).distanceTo(target.point);
          continue;
        }
        palm.getWorldPosition(palmPosition);
        const palmLength=hand.getWorldPosition(wrist).distanceTo(palmPosition);
        goal.copy(palmPosition).lerp(target.point,target.weight);
        shoulder.getWorldPosition(shoulderPosition);
        wrist.copy(goal).sub(shoulderPosition).normalize().multiplyScalar(-palmLength).add(goal);
        poseHandAt(frame,contact,side,frame.worldToLocal(wrist),frame.worldToLocal(goal.clone()));
        gaps[side]=palm.getWorldPosition(palmPosition).distanceTo(target.point);
        applied=true;
      }
    },
    stats:()=>gaps,
  };
}
