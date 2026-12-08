import * as THREE from 'three';
import {J01_MOTION} from '../content/character-motion.ts';

/** Per-hand freedom: zero belongs to contact, one is a fully free hand. */
export type FreeHands=Readonly<{l:number;r:number}>;
const sides=['l','r'] as const;
const {clamp,lerp,degToRad}=THREE.MathUtils;
const settings=J01_MOTION.hands;

/**
 * Quiet free-hand fit for the admitted worker. Wrist swing is relaxed around
 * the actual bind frame; captured forearm twist and the entire arm path remain.
 * The three available finger chains keep their bind shape with small curls.
 * Restore before mixer/IK sampling; contact and idle-gesture owners run later.
 */
export function createJ01Hands(actor:THREE.Object3D,bones:ReadonlyMap<string,THREE.Bone>){
  const skin=actor.getObjectByProperty('isSkinnedMesh',true) as THREE.SkinnedMesh|undefined;
  if(!actor.userData.j01Gait||!skin)return null;
  function bind(bone:THREE.Bone){
    const index=skin!.skeleton.bones.indexOf(bone);
    if(index<0)return null;
    const position=new THREE.Vector3(),rotation=new THREE.Quaternion();
    skin!.skeleton.boneInverses[index].clone().invert().decompose(position,rotation,new THREE.Vector3());
    return {position,rotation:rotation.normalize()};
  }
  const hands=sides.flatMap(side=>{
    const hand=bones.get('hand_'+side),forearm=bones.get('lowerarm_'+side);
    const names=['thumb','index','middle'] as const;
    if(!hand||!forearm)return [];
    const handBind=bind(hand),forearmBind=bind(forearm);
    const chains=names.flatMap(name=>{
      const first=bones.get(name+'_01_'+side),second=bones.get(name+'_02_'+side);
      if(!first||!second)return [];
      const a=bind(first),b=bind(second);
      return a&&b?[{name,first,second,a,b}]:[];
    });
    if(!handBind||!forearmBind||chains.length!==3)return [];
    const handInverse=handBind.rotation.clone().invert();
    const middle=chains.find(chain=>chain.name==='middle')!,index=chains.find(chain=>chain.name==='index')!;
    const long=middle.a.position.clone().sub(handBind.position).normalize();
    const radial=index.a.position.clone().sub(middle.a.position);
    const normal=long.clone().cross(radial).normalize();
    // Both admitted hand frames put the palm on +Y; the cross-product sign
    // alone would reverse between the mirrored left and right mesh.
    const localPalmY=new THREE.Vector3(0,1,0).applyQuaternion(handBind.rotation);
    if(normal.dot(localPalmY)<0)normal.negate();
    const fingers=chains.map(({name,first,second,a,b})=>{
      const firstAxis=b.position.clone().sub(a.position).normalize();
      // These two-joint chains have no tip bone. Their verified distal
      // longitudinal axis is local +X on both sides of the fitted mesh.
      const secondAxis=new THREE.Vector3(1,0,0).applyQuaternion(b.rotation);
      const curl=[firstAxis.clone().cross(normal).normalize().applyQuaternion(a.rotation.clone().invert()),
        secondAxis.cross(normal).normalize().applyQuaternion(b.rotation.clone().invert())];
      const towardPalm=Math.sign(normal.dot(firstAxis.clone().cross(long)))||1;
      const adduct=normal.clone().multiplyScalar(towardPalm).applyQuaternion(a.rotation.clone().invert());
      return {name,bones:[first,second],curl,adduct};
    });
    const rest=forearmBind.rotation.clone().invert().multiply(handBind.rotation).normalize();
    const twistAxis=handBind.position.clone().sub(forearmBind.position).normalize().applyQuaternion(handInverse);
    const tracked=[hand,...fingers.flatMap(finger=>finger.bones)]
      .map(bone=>({bone,rotation:bone.quaternion.clone()}));
    return [{side,hand,rest,restInverse:rest.clone().invert(),twistAxis,fingers,tracked,
      applied:false,freedom:0,swingBefore:0,swingAfter:0}];
  });
  if(hands.length!==2)return null;
  const identity=new THREE.Quaternion(),relative=new THREE.Quaternion(),twist=new THREE.Quaternion();
  const swing=new THREE.Quaternion(),target=new THREE.Quaternion(),delta=new THREE.Quaternion();
  let running=0;

  function beforeAnimation(){
    for(const hand of hands){
      if(!hand.applied)continue;
      for(const saved of hand.tracked)saved.bone.quaternion.copy(saved.rotation);
      hand.applied=false;
    }
  }
  function apply(free:FreeHands,runWeight:number){
    beforeAnimation();
    running=Number.isFinite(runWeight)?clamp(runWeight,0,1):0;
    for(const hand of hands){
      const value=free[hand.side];
      hand.freedom=Number.isFinite(value)?clamp(value,0,1):0;
      hand.swingBefore=hand.swingAfter=0;
      if(hand.freedom<=0)continue;
      for(const saved of hand.tracked)saved.rotation.copy(saved.bone.quaternion);
      hand.applied=true;

      relative.copy(hand.restInverse).multiply(hand.hand.quaternion).normalize();
      if(relative.w<0)relative.set(-relative.x,-relative.y,-relative.z,-relative.w);
      const projection=relative.x*hand.twistAxis.x+relative.y*hand.twistAxis.y+relative.z*hand.twistAxis.z;
      twist.set(hand.twistAxis.x*projection,hand.twistAxis.y*projection,hand.twistAxis.z*projection,relative.w);
      if(twist.lengthSq()<1e-12)twist.identity();else twist.normalize();
      swing.copy(relative).multiply(delta.copy(twist).invert()).normalize();
      hand.swingBefore=identity.angleTo(swing);
      // Retain the motion within the captured wrist swing, instead of replacing
      // each frame with one frozen palm rotation. The cap is a model fit only.
      const keep=lerp(settings.wristSwingRetention.rest,settings.wristSwingRetention.run,running);
      const limit=degToRad(lerp(settings.wristSwingLimit.rest,settings.wristSwingLimit.run,running));
      const fitted=Math.min(hand.swingBefore*keep,limit);
      const retention=hand.swingBefore>1e-8?fitted/hand.swingBefore:1;
      target.copy(identity).slerp(swing,retention);
      target.premultiply(hand.rest).multiply(twist).normalize();
      hand.hand.quaternion.slerp(target,hand.freedom).normalize();
      hand.swingAfter=lerp(hand.swingBefore,fitted,hand.freedom);

      for(const finger of hand.fingers){
        const amount=settings.curl[finger.name];
        if(finger.name==='thumb'){
          const adduction=degToRad(lerp(settings.thumbAdduction.rest,settings.thumbAdduction.run,running))*hand.freedom;
          finger.bones[0].quaternion.multiply(delta.setFromAxisAngle(finger.adduct,adduction));
        }
        for(let joint=0;joint<2;joint++){
          const angle=degToRad(lerp(amount.rest[joint],amount.run[joint],running))*hand.freedom;
          finger.bones[joint].quaternion.multiply(delta.setFromAxisAngle(finger.curl[joint],angle)).normalize();
        }
      }
    }
  }
  function reset(){
    beforeAnimation();running=0;
    for(const hand of hands)hand.freedom=hand.swingBefore=hand.swingAfter=0;
  }
  return {beforeAnimation,apply,reset,
    stats:()=>({running,hands:Object.fromEntries(hands.map(hand=>[hand.side,{
      applied:hand.applied,freedom:hand.freedom,swingBefore:hand.swingBefore,swingAfter:hand.swingAfter,
    }]))}),
  };
}
